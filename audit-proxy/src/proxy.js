/**
 * Streaming reverse proxy. Requests are forwarded untouched (no buffering of bodies, so large
 * image / object uploads are fine); for mutating methods a bounded copy of a JSON body is peeked to name
 * the action. The audit event is queued when the response is finished and never blocks or fails the request.
 */
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { Transform } from 'node:stream';
import { timingSafeEqual } from 'node:crypto';
import { classify, MUTATING } from './mapper.js';
import { cleanPath, createdResource, errorMessage, fieldNames, requestDetails } from './redact.js';
import { RateLimiter, reportRefusal, isExempt } from './ratelimit.js';
import { createMfa, isMfaDetail } from './mfa.js';

const HOP = new Set(['connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization', 'te', 'trailer', 'transfer-encoding', 'upgrade', 'host']);
const AUDIT_HEADERS = ['x-audit-secret', 'x-audit-actor', 'x-audit-on-behalf-of'];
const PEEK_ERROR_BYTES = 4096;
const PEEK_SESSION_BYTES = 262144;
const PEEK_CREATE_BYTES = 16384; // a create answer carries the new id near the top; bigger ones are skipped
const LOGIN_BODY_BYTES = 65536; // a login / login/totp body, and a refused login answer, are read whole up to this size
const SESSION_PATH = /\/skyline\/api\/v1\/(login|switch_project)|\/auth\/tokens$/;
const TOKEN_IN_BODY = /"keystone_token"\s*:\s*"([^"]+)"/;

class Peek extends Transform {
  constructor(limit) {
    super();
    this.limit = limit;
    this.chunks = [];
    this.size = 0;
    this.truncated = false;
  }

  _transform(chunk, _enc, cb) {
    this.add(chunk);
    cb(null, chunk);
  }

  /** keep a bounded copy of chunk */
  add(chunk) {
    if (this.size < this.limit) {
      const take = chunk.subarray(0, this.limit - this.size);
      this.chunks.push(take);
      this.size += take.length;
      if (take.length < chunk.length) this.truncated = true;
    } else {
      this.truncated = true;
    }
  }

  text() {
    return Buffer.concat(this.chunks).toString('utf8');
  }

  json() {
    if (this.truncated || !this.size) return null;
    try {
      return JSON.parse(this.text());
    } catch {
      return null;
    }
  }
}

export const safeEqual = (a, b) => {
  const x = Buffer.from(String(a || ''));
  const y = Buffer.from(String(b || ''));
  return x.length === y.length && timingSafeEqual(x, y);
};

const headerOne = (v) => (Array.isArray(v) ? v[0] : v);

const LOGIN_PATH = /^\/api\/openstack\/skyline\/api\/v1\/login(\/totp)?\/?$/;
const KEYSTONE_AUTH_PATH = /^\/api\/openstack\/[^/]+\/keystone\/v3\/auth\/tokens\/?$/;
const MAX_PATH = 2048;
const PRIVATE_PEER = /^(127[.]|10[.]|192[.]168[.]|172[.](1[6-9]|2[0-9]|3[01])[.]|::1$|f[cd][0-9a-f]{2}:|fe80:)/i;

/** peer is loopback or a private address, i.e. the nginx hop in front of the service */
const isPrivatePeer = (addr) => PRIVATE_PEER.test(String(addr || '').replace(/^::ffff:/i, ''));

/** Path as the upstream sees it: percent-decoded, repeated slashes collapsed, . and .. resolved. null = undecodable. */
export function normalizePath(path) {
  let decoded;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    return null;
  }
  const out = [];
  for (const seg of decoded.split('/')) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') out.pop();
    else out.push(seg);
  }
  return '/' + out.join('/');
}

/**
 * true when a request goes to the per-IP login bucket: skyline login and login/totp, a POST to keystone
 * auth/tokens, and (fail closed) any path that cannot be decoded or is longer than MAX_PATH.
 * rawPath is the untruncated path without query string.
 */
export function isLoginRequest(rawPath, method) {
  if (rawPath.length > MAX_PATH) return true;
  const norm = normalizePath(rawPath);
  if (norm === null) return true;
  return LOGIN_PATH.test(norm) || (method === 'POST' && KEYSTONE_AUTH_PATH.test(norm));
}

/** 'login' | 'totp' for a POST to skyline login or login/totp (see mfa.js), otherwise null */
export function skylineLoginKind(rawPath, method) {
  if (method !== 'POST' || rawPath.length > MAX_PATH) return null;
  const m = LOGIN_PATH.exec(normalizePath(rawPath) || '');
  return m ? (m[1] ? 'totp' : 'login') : null;
}

/** reads a whole request or response body; null when it is larger than limit */
const readAll = async (stream, limit) => {
  const chunks = [];
  let size = 0;
  for await (const c of stream) {
    size += c.length;
    if (size > limit) return null;
    chunks.push(c);
  }
  return Buffer.concat(chunks);
};

/**
 * Real client address: X-Real-IP (set by nginx from its socket) when the peer is loopback / private,
 * otherwise the socket address. X-Forwarded-For is never read: a client can forge it.
 */
export function clientIp(req) {
  const peer = req.socket.remoteAddress || '';
  const real = headerOne(req.headers['x-real-ip']);
  return real && isPrivatePeer(peer) ? String(real).trim() : peer;
}

export function createProxy({ cfg, resolver, store, log, fetchImpl = fetch }) {
  const mfa = createMfa({ cfg, log, fetchImpl });
  const rl = cfg.rateLimit;
  const apiLimiter = rl?.enabled ? new RateLimiter({ rate: rl.rps, burst: rl.burst, maxKeys: rl.maxKeys }) : null;
  const loginLimiter = rl?.enabled ? new RateLimiter({ rate: rl.loginPerMin / 60, burst: rl.loginPerMin, maxKeys: rl.maxKeys }) : null;
  const agents = { 'http:': new http.Agent({ keepAlive: true }), 'https:': new https.Agent({ keepAlive: true }) };

  /** route: { kind, target: URL string, ... } built by server.js */
  function forwardHeaders(req, target) {
    const headers = {};
    for (const [k, v] of Object.entries(req.headers)) if (!HOP.has(k) && !AUDIT_HEADERS.includes(k)) headers[k] = v;
    headers.host = target.host;
    const ip = req.socket.remoteAddress;
    headers['x-forwarded-for'] = req.headers['x-forwarded-for'] ? `${req.headers['x-forwarded-for']}, ${ip}` : ip;
    return headers;
  }

  /** Applies the rate limit to an api request; true when it was refused (429 already sent). */
  function limited(req, res, path, method) {
    const ip = clientIp(req);
    const token = headerOne(req.headers['x-auth-token']);
    let limiter = apiLimiter;
    let bucket = 'api';
    let key = `ip:${ip}`;
    let id;
    // the untruncated path: `path` (cleanPath) is cut at 500 chars, after which a padded login would normalize elsewhere
    if (isLoginRequest(String(req.url).split(/[?#]/)[0], method)) {
      limiter = loginLimiter;
      bucket = 'login';
    } else if (token) {
      id = resolver.peek(token);
      if (isExempt(id?.roles, rl.exemptRoles)) return false;
      // only a cached, valid identity gets its own bucket: unknown or invalid tokens are charged to the IP
      if (id) key = 'user:' + id.user_id;
    }
    const r = limiter.take(key);
    if (r.ok) {
      // never awaited: a slow Keystone must not delay proxying; only allowed requests cause a lookup
      if (token && id === undefined && limiter === apiLimiter) resolver.resolve(token);
      return false;
    }
    const headers = { 'content-type': 'application/json', 'retry-after': String(r.retryAfter) };
    if (Number(req.headers['content-length']) > 0 || req.headers['transfer-encoding']) headers.connection = 'close';
    res.writeHead(429, headers);
    res.end(JSON.stringify({ error: 'rate_limited', retry_after: r.retryAfter }));
    const refused = reportRefusal(`${bucket}:${key}`);
    if (refused) {
      store.record({
        ts: new Date(),
        actor: 'user',
        user_id: id?.user_id || null,
        user_name: id?.user_name || null,
        project_id: id?.project_id || null,
        project_name: id?.project_name || null,
        roles: id?.roles || null,
        service: 'audit-proxy',
        method,
        path,
        action: 'Rate Limited',
        resource_type: null,
        http_status: 429,
        outcome: 'failed',
        error: `rate limited (${r.retryAfter} s), ${refused} refused since the previous report`,
        client_ip: ip,
        user_agent: headerOne(req.headers['user-agent']) || null,
        source: req.headers['sec-fetch-mode'] || req.headers.referer ? 'ui' : 'api',
      });
    }
    return true;
  }

  function handle(req, res, route) {
    const started = Date.now();
    const target = new URL(route.url);
    const method = req.method.toUpperCase();
    const cleanedPath = cleanPath(req.url);

    // internal cinder route is only for trusted services holding the shared secret
    let actor = null;
    if (route.kind === 'cinder') {
      if (!cfg.internalSecret || !safeEqual(req.headers['x-audit-secret'], cfg.internalSecret)) {
        res.writeHead(403, { 'content-type': 'application/json' }).end('{"error":"forbidden"}');
        return;
      }
      actor = { actor: String(headerOne(req.headers['x-audit-actor']) || 'service').slice(0, 32), on_behalf_of: headerOne(req.headers['x-audit-on-behalf-of']) || null };
    }

    if (apiLimiter && route.kind === 'api' && limited(req, res, cleanedPath, method)) return;

    const audited = MUTATING.has(method) && !(cfg.skipRegex && cfg.skipRegex.test(cleanedPath));
    const token = headerOne(req.headers['x-auth-token']);
    const identityP = audited && token ? resolver.resolve(token) : Promise.resolve(null);
    const type = String(req.headers['content-type'] || '');
    const loginKind = route.kind === 'api' ? skylineLoginKind(String(req.url).split(/[?#]/)[0], method) : null;
    // a login body is also read for the MFA step: the password step is repeated against Keystone
    const reqPeek = (audited || loginKind === 'login') && /json/i.test(type) ? new Peek(loginKind ? LOGIN_BODY_BYTES : cfg.bodyPeekBytes) : null;
    let resPeek = null;
    let status = 0;
    let finished = false;
    let upstreamError = null;
    let respHeaders = {};

    const record = async () => {
      if (finished || !audited) return;
      finished = true;
      try {
        const body = reqPeek ? reqPeek.json() : null;
        const c = classify({ kind: route.kind, method, path: cleanedPath, body });
        if (!c) return;
        let identity = await identityP;
        // login has no token yet; switch_project re-scopes it: the answer carries the new token
        if ((c.login || c.session) && status > 0 && status < 400) {
          const fresh = headerOne(respHeaders['x-subject-token']) || (resPeek && TOKEN_IN_BODY.exec(resPeek.text())?.[1]);
          if (fresh) identity = (await resolver.resolve(fresh)) || identity;
        }
        const failed = status >= 400 || status === 0;
        const aborted = status === 0 && !upstreamError;
        let error = null;
        if (upstreamError) error = upstreamError;
        else if (failed && resPeek) {
          let json = null;
          try {
            json = JSON.parse(resPeek.text());
          } catch {
            /* not json */
          }
          error = errorMessage(json, json ? '' : resPeek.text());
        }
        // a create: the id (and name) of the new resource come from the answer
        const created = !failed && method === 'POST' && resPeek && !c.login && !c.session ? createdResource(resPeek.json()) : null;
        const loginName = c.login && body ? body.username || body.auth?.identity?.password?.user?.name || null : null;
        const requestId = headerOne(req.headers['x-openstack-request-id']) || respHeaders['x-openstack-request-id'] || respHeaders['x-compute-request-id'] || null;
        store.record({
          ts: new Date(started),
          actor: actor ? actor.actor : 'user',
          on_behalf_of: actor?.on_behalf_of || null,
          user_id: identity?.user_id || null,
          user_name: identity?.user_name || loginName || null,
          project_id: identity?.project_id || null,
          project_name: identity?.project_name || null,
          roles: identity?.roles || null,
          service: c.service,
          method,
          path: cleanedPath,
          action: actor ? `${c.action} (scheduled)` : c.action,
          resource_type: c.resource_type,
          resource_id: c.resource_id || created?.id || null,
          resource_name: c.session ? identity?.project_name || null : c.resource_name || created?.name || null,
          request_id: requestId,
          http_status: status || null,
          outcome: aborted ? 'aborted' : failed ? 'failed' : status === 202 ? 'accepted' : 'success',
          error,
          duration_ms: Date.now() - started,
          client_ip: clientIp(req),
          user_agent: headerOne(req.headers['user-agent']) || null,
          source: actor ? 'scheduler' : route.kind === 'scheduler' ? 'ui' : req.headers['sec-fetch-mode'] || req.headers.referer ? 'ui' : 'api',
          fields: reqPeek ? fieldNames(body) : null,
          details: reqPeek ? requestDetails(body) : null,
        });
      } catch (e) {
        log('error', `audit record failed: ${e.message}`); // never affects the proxied request
      }
    };

    // login / switch_project: the response body is read to find the new token; a create: to find the new id.
    // Either must not be compressed.
    const readsAnswer = audited && (SESSION_PATH.test(cleanedPath) || method === 'POST');
    const sessionHeaders = (h) => (readsAnswer ? { ...h, 'accept-encoding': 'identity' } : h);

    let upReq = null; // the upstream request; login/totp has none
    res.on('close', () => {
      if (!res.writableFinished) upReq?.destroy();
      record();
    });
    res.on('finish', record);

    /** login/totp is answered here (mfa.js), never forwarded */
    if (loginKind === 'totp') {
      (async () => {
        const body = await readAll(req, LOGIN_BODY_BYTES);
        if (body && reqPeek) reqPeek.add(body);
        const out = body ? await mfa.loginTotp(body.toString('utf8'), headerOne(req.headers['x-openstack-request-id'])) : { status: 413, headers: { 'content-type': 'application/json' }, body: '{"detail":"too large"}' };
        status = out.status;
        respHeaders = out.headers;
        resPeek = new Peek(status >= 400 ? PEEK_ERROR_BYTES : PEEK_SESSION_BYTES);
        resPeek.add(Buffer.from(out.body));
        res.writeHead(status, { ...out.headers, 'content-length': Buffer.byteLength(out.body) });
        res.end(out.body);
      })().catch((e) => {
        log('error', `login/totp failed: ${e.message}`);
        status = 500;
        if (!res.headersSent) res.writeHead(500, { 'content-type': 'application/json' });
        res.end('{"detail":"internal error"}');
      });
      return;
    }

    /**
     * A refused login is read whole: Keystone's MFA answer becomes the console's TOTP prompt (mfa.js).
     * The audit keeps Skyline's own message, never the receipt.
     */
    const refusedLogin = async (upRes, outHeaders) => {
      const text = (await readAll(upRes, LOGIN_BODY_BYTES))?.toString('utf8') ?? '{"detail":"login refused"}';
      resPeek = new Peek(PEEK_ERROR_BYTES);
      resPeek.add(Buffer.from(text));
      let body = text;
      const credential = isMfaDetail(text) && reqPeek ? reqPeek.json() : null;
      const r = credential ? await mfa.receipt(credential) : null;
      if (r) body = JSON.stringify({ detail: { totp_required: true, receipt: r.receipt, required_auth_methods: r.required } });
      const headers = { ...outHeaders, 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) };
      delete headers['content-encoding'];
      res.writeHead(status, headers);
      res.end(body);
    };

    upReq = (target.protocol === 'https:' ? https : http).request(
      {
        protocol: target.protocol,
        hostname: target.hostname,
        port: target.port || undefined,
        method,
        path: `${target.pathname}${target.search}`,
        headers: sessionHeaders(forwardHeaders(req, target)),
        agent: agents[target.protocol],
        rejectUnauthorized: false, // internal endpoints use private CAs (same as nginx proxy_pass today)
      },
      (upRes) => {
        status = upRes.statusCode;
        respHeaders = upRes.headers;
        const outHeaders = { ...upRes.headers };
        for (const h of HOP) delete outHeaders[h];
        if (loginKind === 'login' && status === 401) {
          refusedLogin(upRes, outHeaders).catch((e) => {
            log('error', `refused login handling failed: ${e.message}`);
            if (!res.headersSent) res.writeHead(502, { 'content-type': 'application/json' });
            res.end('{"detail":"login failed"}');
          });
          return;
        }
        res.writeHead(status, outHeaders);
        const json = /json/i.test(String(upRes.headers['content-type'] || ''));
        if (audited && (status >= 400 || SESSION_PATH.test(cleanedPath) || (method === 'POST' && json))) {
          // errors: short message; login / switch_project: the profile carries the new keystone_token;
          // a create: the new resource's id
          resPeek = new Peek(status >= 400 ? PEEK_ERROR_BYTES : SESSION_PATH.test(cleanedPath) ? PEEK_SESSION_BYTES : PEEK_CREATE_BYTES);
          upRes.pipe(resPeek).pipe(res);
        } else {
          upRes.pipe(res);
        }
      }
    );

    upReq.on('error', (e) => {
      upstreamError = 'upstream unavailable';
      status = 502;
      log('error', `upstream ${target.host} failed: ${e.cause?.code || e.code || e.message}`);
      if (!res.headersSent) res.writeHead(502, { 'content-type': 'application/json' });
      res.end('{"error":"upstream unavailable"}');
    });
    if (reqPeek) req.pipe(reqPeek).pipe(upReq);
    else req.pipe(upReq);
  }

  /** WebSocket / upgrade passthrough (not audited) */
  function handleUpgrade(req, socket, head, route) {
    const target = new URL(route.url);
    const upSocket = net.connect(Number(target.port) || (target.protocol === 'https:' ? 443 : 80), target.hostname, () => {
      const lines = [`${req.method} ${target.pathname}${target.search} HTTP/1.1`, `Host: ${target.host}`];
      for (const [k, v] of Object.entries(req.headers)) if (k !== 'host') lines.push(`${k}: ${Array.isArray(v) ? v.join(', ') : v}`);
      upSocket.write(`${lines.join('\r\n')}\r\n\r\n`);
      if (head?.length) upSocket.write(head);
      socket.pipe(upSocket).pipe(socket);
    });
    const close = () => {
      socket.destroy();
      upSocket.destroy();
    };
    upSocket.on('error', close);
    socket.on('error', close);
  }

  return { handle, handleUpgrade };
}
