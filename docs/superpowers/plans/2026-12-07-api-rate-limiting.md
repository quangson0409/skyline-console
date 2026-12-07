# API Rate Limiting Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Flooding clients get `429 Too Many Requests` with a `Retry-After` header. Two layers do it: HAProxy limits
per client IP, and audit-proxy limits console traffic per user. OpenStack's service traffic is never limited.

**Architecture:**
- audit-proxy gets an in-memory token-bucket limiter.
  - The bucket is keyed by the Keystone user ID when the token is already cached, otherwise by the token hash.
  - Login requests have their own per-IP bucket.
- nginx passes the real client IP, so audit-proxy can no longer be fooled by a forged `X-Forwarded-For`.
- The console reads `429`: it shows one notice and pauses polling.
- HAProxy gets stick tables through Kolla hooks. They are rolled out observe-only first, then with deny rules.
  - The lab steps are run last by the leader session, after the user says go.

**Tech Stack:** Node 24 (`node --test`, no new deps); React 18 / antd 5 / Vitest; nginx; HAProxy 2.8 via Kolla-Ansible 22.

**Spec:** `docs/superpowers/specs/2026-12-04-api-rate-limiting-design.md`

## Global Constraints

- audit-proxy depends only on `mysql2`. Config comes through env in `audit-proxy/src/config.js`.
- Defaults:
  - `RATE_LIMIT_ENABLED=true`
  - `RATE_LIMIT_RPS=20`
  - `RATE_LIMIT_BURST=60`
  - `RATE_LIMIT_LOGIN_PER_MIN=10`
  - `RATE_LIMIT_EXEMPT_ROLES=` (empty)
- Over the limit, the response is `429`, with header `Retry-After: <int seconds>` and body `{"error":"rate_limited","retry_after":N}`.
- The "Rate Limited" audit event is written at most once per bucket key per minute.
- HAProxy changes go only through `haproxy_frontend_http_extra` in `/etc/kolla/globals.yml`. That list must keep `"option httplog"` and `"option forwardfor"`. The stick tables live in the new file `/etc/kolla/config/haproxy/services.d/ratelimit.cfg`.
- HAProxy allow-list: `10.0.29.5 10.0.29.10 10.0.29.11 10.0.29.12 10.0.29.13 10.0.29.14 10.0.29.15 10.0.29.16 10.0.29.21 10.0.29.22 10.0.29.23`. List single IPs only, never the /24.
- Port ACL: `5000 8774 9696 8776 9292 8780 8004 8000 9511 9876 9311 9322 9998 9999`.
- Starting limits:
  - 200 requests per 10 s per IP (`st_api_ip`).
  - 20 `POST /v3/auth/tokens` per minute per IP on `:5000` (`st_auth_ip`).
- Rollout: observe-only (track lines) for at least 1 day, then add the deny lines.
- Console: `npm run lint` 0/0 and `npm test` green. New strings go in `src/locales/modules/layout.{en,vi}.json`; create the file if it is missing, following the other module files. `vi` must be complete.
- Do not deploy audit-proxy before Task 2 is merged.

## Review Focus

1. A token that is not cached yet must never wait on Keystone before being proxied. The limiter keys it by the token hash at once and resolves the user in the background. Task 2 test: an upstream answer arrives while Keystone is slow.
2. A forged `X-Forwarded-For` from the browser must not change the login bucket or the audit `client_ip`. Task 2 test.
3. Polling must stop during `Retry-After` and resume afterwards. A user's own click (a non-quiet load) still runs. Task 3 tests.
4. A user with an exempt role, such as the backup-scheduler's service user if it ever comes through audit-proxy, is never limited. Task 1 test.
5. Memory stays bounded when many tokens are used once: the bucket map is capped. Task 1 test.

---

### Task 1: Token-bucket limiter module and config

**Files:**
- Create: `audit-proxy/src/ratelimit.js`
- Test: `audit-proxy/test/ratelimit.test.js`
- Modify: `audit-proxy/src/config.js` (add the `rateLimit` block)

**Interfaces:**
- Produces:
  - `cfg.rateLimit = { enabled: boolean, rps: number, burst: number, loginPerMin: number, exemptRoles: string[], maxKeys: 20000 }`.
    - `enabled` is false only when `RATE_LIMIT_ENABLED` is `false` or `0`.
    - `exemptRoles` is the comma split of `RATE_LIMIT_EXEMPT_ROLES`, trimmed, with empty entries dropped.
  - `class RateLimiter`, built with `{ rate: number /* tokens per second */, burst: number, maxKeys: number, now = Date.now }`.
    - `take(key: string): { ok: boolean, retryAfter: number }`. `retryAfter` is whole seconds, at least 1, when `ok` is false, and 0 otherwise.
    - `size: number`.
  - `shouldReport(key: string, now = Date.now()): boolean`. True at most once per key per 60 000 ms. It keeps its own capped map.
  - `isExempt(roles: string[] | null, exemptRoles: string[]): boolean`.

**Behaviour:**
- A bucket starts full (`burst`) and refills continuously at `rate`.
- When the map reaches `maxKeys`, delete buckets that are full again. If none are full, delete the oldest insertion.
- For login, use `rate = loginPerMin / 60` and `burst = loginPerMin`.

- [ ] **Step 1: Write the failing tests**, with a fake clock (`let t = 0; now: () => t`):
  - `burst then refuse`: with `rate: 20, burst: 60`, 60 `take('u')` calls are ok. The 61st is `{ ok: false, retryAfter: 1 }`.
  - `refill`: after `t += 1000`, 20 more calls are ok and the next one is refused.
  - `login bucket`: with `rate: 10/60, burst: 10`, the 11th call is refused with `retryAfter: 6`.
  - `keys are independent`: once `'a'` is drained, `'b'` is still ok.
  - `bounded`: with `maxKeys: 100`, after 1000 distinct keys, `size <= 100`.
  - `shouldReport`: true, then false at +59 s, then true at +60 s.
  - `isExempt(['member','service'], ['service'])` is true. `isExempt(null, ['service'])` is false. `isExempt(['admin'], [])` is false.
  - The config test `loadConfig({ KEYSTONE_URL: 'http://k', DB_DRIVER: 'sqlite' }).rateLimit` deep-equals the defaults, and `RATE_LIMIT_ENABLED: 'false'` gives `enabled: false`.
- [ ] **Step 2: Run `cd audit-proxy && node --test test/ratelimit.test.js`.** Expected: FAIL, module not found.
- [ ] **Step 3: Implement `ratelimit.js`** and the config block.
- [ ] **Step 4: Run `node --test`.** Expected: all audit-proxy tests pass.
- [ ] **Step 5: Commit** with `git commit -m "feat(audit-proxy): token bucket rate limiter"`.

### Task 2: Apply the limiter in the proxy, real client IP, nginx

**Files:**
- Modify: `audit-proxy/src/auth.js`. Add `peek(token): identity | null | undefined`, a synchronous cache read. `undefined` means not cached.
- Modify: `audit-proxy/src/proxy.js` (`handle`). Also add the exported `clientIp(req): string`.
- Modify: `audit-proxy/src/index.js` / `server.js`, only as needed to build the two limiters from `cfg.rateLimit` and pass them to `createProxy`.
- Modify: `nginx.conf`. In all three `location` blocks, set `proxy_set_header X-Forwarded-For $remote_addr;`. Keep `X-Real-IP $remote_addr`.
- Modify: `audit-proxy/README.md` (or the env table wherever the other vars are documented). Document the 5 vars.
- Test: `audit-proxy/test/e2e.test.js`

**Interfaces:**
- Consumes: `RateLimiter`, `shouldReport`, `isExempt` and `cfg.rateLimit` from Task 1.
- `clientIp(req)` returns:
  - the `x-real-ip` header, when the socket peer is loopback or a private address (the nginx hop),
  - otherwise `req.socket.remoteAddress`.
  - It never reads `x-forwarded-for`.
  - It is used for the audit `client_ip` and for the login bucket.
- Limiting applies only to `route.kind === 'api'` and runs before the upstream request is opened. The checks run in this order:
  1. When `!cfg.rateLimit.enabled`, skip.
  2. When the path matches `/api/openstack/skyline/api/v1/login`, use the login limiter with key `ip:<clientIp>`.
  3. When a token is present:
     - Run `id = resolver.peek(token)`.
     - When `id` is `undefined`, fire `resolver.resolve(token)` without awaiting it.
     - When `isExempt(id?.roles, cfg.rateLimit.exemptRoles)`, skip.
     - The key is `user:<id.user_id>` if `id` is set, else `tok:<sha256(token).slice(0,16)>`.
  4. When there is no token, use key `ip:<clientIp>`.
- When `take` is refused:
  - Respond `429` with headers `content-type: application/json` and `retry-after`, and body `{"error":"rate_limited","retry_after":N}`.
  - When `shouldReport(key)` is true, call `store.record({...})` with:
    - `action: 'Rate Limited'`, `service: 'audit-proxy'`, `outcome: 'failed'`, `http_status: 429`
    - `path`, `method`
    - the user fields from `id`, if any
    - `resource_type: null`
    - `error: 'rate limited (N s)'`
    - `client_ip`
    - `source: 'ui'` or `source: 'api'`, by the same rule as today
  - Do not proxy the request.
- WebSocket upgrades are not limited.

- [ ] **Step 1: Write the failing e2e tests.** Start the service with `RATE_LIMIT_RPS=1`, `RATE_LIMIT_BURST=3` and `RATE_LIMIT_LOGIN_PER_MIN=2`. Pass these through the env the existing `before()` gives `startService`, or start a second service in the new tests.
  - `GET flood with one token`: four GETs with `tok-user`. The first 3 get 200. The 4th gets 429 with a `retry-after` header and body `.error === 'rate_limited'`. A GET with `tok-admin` right after it gets 200.
  - `rate limited event is audited once`: after two refused requests, `/audit-api/events` (as admin) holds exactly one `Rate Limited` event for `bob`.
  - `login per IP`: the 3rd `POST /api/openstack/skyline/api/v1/login` gets 429.
  - `forged X-Forwarded-For is ignored`:
    - Send a login with `X-Forwarded-For: 1.2.3.4` and `X-Real-IP: 9.9.9.9`. Then send a login with no headers, which comes from `127.0.0.1` with no `x-real-ip`, so it falls to the socket address.
    - The recorded `client_ip` is `9.9.9.9` for the first and `127.0.0.1` for the second.
  - `slow keystone does not delay proxying`: make the keystone stub wait 2 s for token `tok-slow`. A GET with `tok-slow` answers in under 500 ms.
  - Existing tests still pass: their request counts stay under the burst, or they run with limiting disabled.
- [ ] **Step 2: Run `cd audit-proxy && node --test`.** Expected: the new tests FAIL.
- [ ] **Step 3: Implement.** Add `peek`, `clientIp` and the limiter in `handle`. Change the `client_ip` field to use `clientIp(req)`. Make the nginx change. Document the env vars.
- [ ] **Step 4: Run `node --test`.** Expected: all pass. Check the nginx file has no BOM: `head -c3 nginx.conf | od -An -tx1` must not print `ef bb bf`.
- [ ] **Step 5: Commit** with `git commit -m "feat(audit-proxy): per-user rate limit, real client IP"`.

### Task 3: Console handling of 429

**Files:**
- Create: `src/api/rateLimit.js`
- Test: `src/api/rateLimit.test.js`
- Modify: `src/api/client.js` (response error interceptor)
- Modify: `src/hooks/useResource.js` (interval tick), `src/hooks/useAutoRefresh.js` (quiet refetch timers)
- Modify: `src/locales/modules/layout.{en,vi}.json`

**Interfaces:**
- Produces:
  - `parseRetryAfter(value): number`. Takes seconds or an HTTP date. Returns whole seconds, minimum 1, default 10 when it cannot be parsed.
  - `noteRateLimited(seconds: number, now = Date.now()): void`.
  - `rateLimitedFor(now = Date.now()): number` (ms left, 0 when free).
- In `client.js`, on `error.response?.status === 429`:
  - Compute `s = parseRetryAfter(headers['retry-after'] ?? data?.retry_after)`.
  - Call `noteRateLimited(s)`.
  - Call `message.warning({ key: 'rate-limited', content: t('Too many requests, please wait {seconds} s.', { seconds: s }) })`.
  - Reject as today. No automatic retry.
- In `useResource` / `useAutoRefresh`, a quiet (poll) refetch is skipped while `rateLimitedFor() > 0`. Non-quiet loads are not affected.

- [ ] **Step 1: Write the failing tests:**
  - `parseRetryAfter('7')` is 7.
  - `parseRetryAfter('0')` is 1.
  - `parseRetryAfter('abc')` is 10.
  - `parseRetryAfter(new Date(Date.now() + 30000).toUTCString())` is between 29 and 31.
  - `noteRateLimited(5, 1000)` makes `rateLimitedFor(3000)` equal 3000 and `rateLimitedFor(7000)` equal 0.
  - Stub `localStorage` and mock the auth store, as `src/api/endpoints.test.js` does.
- [ ] **Step 2: Run `npx vitest run src/api/rateLimit.test.js`.** Expected: FAIL.
- [ ] **Step 3: Implement** `rateLimit.js`, the interceptor branch, the hook guards and the locale strings.
- [ ] **Step 4: Run `npm test && npm run lint`.** Expected: green, 0 warnings.
- [ ] **Step 5: Commit** with `git commit -m "feat(console): handle 429 with one notice and paused polling"`.

### Task 4: HAProxy observe-only (leader session, after the user's go)

Run from `10.0.29.5`. A HAProxy reload is hitless, but confirm the window with the user first.

- [ ] **Step 1: Read the current values.** Run `grep -n haproxy_frontend_http_extra /etc/kolla/globals.yml` and `ls /etc/kolla/config/haproxy/services.d/`. Expected: no override yet, and no `ratelimit.cfg`.
- [ ] **Step 2: Back up** `globals.yml`.
- [ ] **Step 3: Create** `/etc/kolla/config/haproxy/services.d/ratelimit.cfg` holding the two `backend st_api_ip` / `backend st_auth_ip` stick tables from spec section 2.
- [ ] **Step 4: Add `haproxy_frontend_http_extra` to globals.yml.**
  - Keep the 2 default lines.
  - Add the `acl` lines and the two `http-request track-sc0/track-sc1` lines from spec section 2.
  - Leave out the two `http-request deny` lines.
- [ ] **Step 5: Apply.**
  - Run `kolla-ansible -i multinode reconfigure -t loadbalancer`. Expected: `failed=0`.
  - Run `docker exec haproxy haproxy -c -f /etc/haproxy/haproxy.cfg -f /etc/haproxy/services.d`. Expected: `Configuration file is valid`.
- [ ] **Step 6: Verify.**
  - On the VIP holder, run `echo "show table st_api_ip" | docker exec -i haproxy socat stdio /var/lib/kolla/haproxy/haproxy.sock`. Find the socket path in `haproxy.cfg` `stats socket` if it differs.
  - Expected: entries with `http_req_rate(10000)=` for client IPs.
  - `openstack server list` still works.
- [ ] **Step 7: Collect peaks.**
  - Save the table dumps every 5 min for at least 1 day with a temporary cron to `/root/rl-observe/`.
  - Record the peak per source in the spec under "Observed peaks".
  - Identify every non-allow-listed IP seen.
  - Remove the cron.

### Task 5: HAProxy deny step and end-to-end test (leader session)

- [ ] **Step 1: Set the final limits.** Base them on Task 4's peaks: at least 3× the highest legitimate peak, and no lower than the spec's starting values unless the user agrees. Write them in the spec "Final limits".
- [ ] **Step 2: Add the deny lines.** Add the two `http-request deny deny_status 429 hdr Retry-After ...` lines with those limits. Run `reconfigure -t loadbalancer` and the `haproxy -c` check.
  - If HAProxy 2.8 rejects `hdr` on `deny`, use `http-request return status 429 content-type application/json string '{"error":"rate_limited"}' hdr Retry-After 10 if ...` instead.
  - Record which form was used.
- [ ] **Step 3: Deploy the console side.** `bash deploy/redeploy.sh console audit-proxy`. Expected: console 200, audit-health ok, audit-proxy healthy.
- [ ] **Step 4: Run test-case steps 1–5 from spec section 5.**
  - For step 3, open 10 tabs. Step 3 may need `RATE_LIMIT_RPS` lowered temporarily in `/etc/kolla/audit-proxy/*.env` to trigger. Restore it afterwards.
- [ ] **Step 5: Record and commit.** Record the outputs (status counts from `hey`, the audit events, VM/LB results) in the spec "Test result". Commit with `git commit -m "docs(spec): api rate limiting lab result"`.
