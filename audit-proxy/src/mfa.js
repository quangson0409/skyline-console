/**
 * Two-factor (TOTP) login for Skyline apiserver releases without /login/totp (8.x answers 404 there).
 *
 * Step 1, POST .../login: the proxy forwards it as usual. When Skyline answers 401 with Keystone's
 * "Not all required auth rules were satisfied", the user has MFA rules: the proxy repeats the password
 * step against Keystone itself to get the auth receipt (the password was right, so this is not a failed
 * attempt) and answers 401 { detail: { totp_required: true, receipt } }, which the console understands.
 *
 * Step 2, POST .../login/totp { domain, username, passcode, receipt }: answered here. Keystone completes
 * the receipt with the passcode and issues an unscoped token; Skyline's POST /websso turns that token into
 * its normal session (cookie), and GET /profile gives the same answer as /login.
 * /websso uses `openstack.sso_region` from skyline.yaml: it must name the real region (default RegionOne).
 */

export const MFA_DETAIL = 'Not all required auth rules were satisfied';
const SKYLINE = '/api/openstack/skyline/api/v1';
const REQUEST_ID = /^req-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const RECEIPT = /^[A-Za-z0-9_=-]{16,4096}$/;
const PASSCODE = /^\d{6,8}$/;
const TIMEOUT_MS = 10000;

const parse = (text) => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

const str = (v, max = 255) => (typeof v === 'string' && v.length > 0 && v.length <= max ? v : null);

/** true when a Skyline /login error body is Keystone's MFA answer */
export function isMfaDetail(text) {
  const detail = parse(text)?.detail;
  return typeof detail === 'string' && detail.startsWith(MFA_DETAIL);
}

const answer = (status, body, headers = {}) => ({
  status,
  headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers },
  body: JSON.stringify(body),
});

/** "name=value; Path=/; ..." x n -> "name=value; name2=value2" */
export const cookieHeader = (setCookies) => setCookies.map((c) => c.split(';')[0].trim()).filter(Boolean).join('; ');

export function createMfa({ cfg, log, fetchImpl = fetch }) {
  const keystoneTokens = (headers, identity) =>
    fetchImpl(`${cfg.keystoneUrl}/v3/auth/tokens?nocatalog`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json', ...headers },
      body: JSON.stringify({ auth: { identity } }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });

  /**
   * Password step against Keystone for a user with MFA rules.
   * Returns { receipt, required } when a rule needs TOTP, otherwise null.
   */
  async function receipt(credential) {
    const username = str(credential?.username);
    const password = str(credential?.password, 4096);
    const domain = str(credential?.domain) || 'Default';
    if (!username || !password) return null;
    try {
      const res = await keystoneTokens({}, { methods: ['password'], password: { user: { name: username, domain: { name: domain }, password } } });
      const value = res.headers.get('openstack-auth-receipt');
      const body = parse(await res.text());
      if (res.status !== 401 || !value) {
        if (res.ok) log('error', 'mfa: Keystone issued a token on the password step that Skyline refused');
        return null;
      }
      const required = Array.isArray(body?.required_auth_methods) ? body.required_auth_methods : [];
      if (!required.some((rule) => Array.isArray(rule) && rule.includes('totp'))) return null;
      return { receipt: value, required };
    } catch (e) {
      log('error', `mfa: Keystone password step failed: ${e.cause?.code || e.message}`);
      return null;
    }
  }

  /** POST .../login/totp: returns { status, headers, body } for the client */
  async function loginTotp(rawBody, requestId) {
    const input = parse(rawBody);
    const username = str(input?.username);
    const domain = str(input?.domain) || 'Default';
    const passcode = typeof input?.passcode === 'string' && PASSCODE.test(input.passcode) ? input.passcode : null;
    const value = typeof input?.receipt === 'string' && RECEIPT.test(input.receipt) ? input.receipt : null;
    if (!username || !passcode) return answer(400, { detail: 'invalid_totp' });
    if (!value) return answer(401, { detail: 'receipt_expired' });

    let token;
    try {
      const res = await keystoneTokens(
        { 'openstack-auth-receipt': value },
        { methods: ['totp'], totp: { user: { name: username, domain: { name: domain }, passcode } } }
      );
      const body = parse(await res.text());
      if (res.status !== 201) {
        const message = String(body?.error?.message || '');
        // Keystone: ReceiptNotFound "Failed to validate receipt" (expired, or signed with a rotated key)
        if (/validate receipt|receipt .*expired/i.test(message)) return answer(401, { detail: 'receipt_expired' });
        if (res.status >= 500) log('error', `mfa: Keystone answered ${res.status} on the TOTP step`);
        return answer(401, { detail: 'invalid_totp' });
      }
      token = res.headers.get('x-subject-token');
      if (!token) throw new Error('no X-Subject-Token');
    } catch (e) {
      log('error', `mfa: Keystone TOTP step failed: ${e.cause?.code || e.message}`);
      return answer(502, { detail: 'Keystone unavailable' });
    }

    const skyHeaders = REQUEST_ID.test(requestId || '') ? { 'x-openstack-request-id': requestId } : {};
    try {
      const sso = await fetchImpl(`${cfg.upstreamApi}${SKYLINE}/websso`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded', 'accept-encoding': 'identity', ...skyHeaders },
        body: new URLSearchParams({ token }).toString(),
        redirect: 'manual',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      const setCookies = sso.headers.getSetCookie();
      if (sso.status !== 302 || !setCookies.length) {
        const detail = parse(await sso.text())?.detail;
        log('error', `mfa: Skyline /websso answered ${sso.status} (${typeof detail === 'string' ? detail : 'no detail'}); check openstack.sso_region in skyline.yaml`);
        return answer(502, { detail: 'Skyline could not open the session' });
      }
      await sso.arrayBuffer().catch(() => {});
      const profile = await fetchImpl(`${cfg.upstreamApi}${SKYLINE}/profile`, {
        headers: { cookie: cookieHeader(setCookies), accept: 'application/json', 'accept-encoding': 'identity', ...skyHeaders },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      const text = await profile.text();
      if (!profile.ok || !parse(text)?.keystone_token) {
        log('error', `mfa: Skyline /profile answered ${profile.status} after /websso`);
        return answer(502, { detail: 'Skyline could not open the session' });
      }
      return { status: 200, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'set-cookie': setCookies }, body: text };
    } catch (e) {
      log('error', `mfa: Skyline session exchange failed: ${e.cause?.code || e.message}`);
      return answer(502, { detail: 'Skyline unavailable' });
    }
  }

  return { receipt, loginTotp };
}
