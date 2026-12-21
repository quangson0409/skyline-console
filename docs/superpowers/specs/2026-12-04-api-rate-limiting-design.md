# API rate limiting (HAProxy + audit-proxy)

Date: 2026-12-04. Status: plan written 2026-12-07 (code tasks first; lab tasks wait for the user's go).
Source: the product review, PHASE 11 "Rate Limiting API: does the system block floods of API requests (API DDoS)?".

## Intent

Today nothing stops a single client from flooding the OpenStack APIs. HAProxy 2.8 on the 3 controllers (Kolla 22,
VIP `10.0.29.10`) has only `maxconn`, no request-rate rules. A runaway script or an attacker can overload
`nova-api`/`keystone`, and the lab has already seen what that costs: on 2026-11-07 a `502` from `nova-api` left two
orphaned Octavia amphora VMs. The goal is to answer flooding clients with `429 Too Many Requests`, while OpenStack's
own service-to-service traffic and normal console use never get limited.

## Goals

1. **Per-client-IP limits at HAProxy** on the API frontends of the internal VIP.
2. **A stricter limit on token creation** (`POST /v3/auth/tokens` on keystone `:5000`), against password guessing.
3. **Per-user limits for console traffic in audit-proxy**, because console requests reach HAProxy from the
   controllers' IPs and can't be told apart there.
4. Clear `429` responses with `Retry-After`, shown in the console as a readable message.
5. A repeatable test that shows the flood being blocked and normal traffic passing.

## Non-goals

- Editing limits from the console UI. Limits are config (Kolla files and audit-proxy env). HAProxy has no REST API,
  and a runtime path through the stats socket would be lost on every `kolla-ansible reconfigure`. A later read-only
  status page is possible but not in scope.
- Per-project quotas on API calls (Keystone/oslo has no such feature; this is not a billing limit).
- Volumetric (L3/L4) DDoS protection. That belongs to the network edge, not HAProxy on the controllers.
- Sharing counters between the 3 HAProxy instances (`peers`). Only the VIP holder takes traffic; counters reset on
  a VIP failover, which is acceptable.

## Anti-goals

- Any limit that hits service traffic: nova↔neutron/cinder/glance/placement, Octavia, Magnum/CAPI, the
  backup-scheduler, Skyline itself. A `429` there breaks VM builds the same way the `502` did on 2026-11-07.
- Blocking the console for everyone because one user floods it (would happen with a per-IP limit on Skyline's
  traffic).
- Changes that disappear on the next `kolla-ansible reconfigure`.

## Constraints

- All lab HAProxy changes go through Kolla-supported hooks on `10.0.29.5`, never frozen copies of generated files:
  - `haproxy_frontend_http_extra` in `/etc/kolla/globals.yml`. Kolla 22 adds this list to **every** HTTP frontend
    (`roles/haproxy-config/defaults/main.yml`). Its default is `["option httplog", "option forwardfor"]`; the
    override must keep both lines.
  - A new file `/etc/kolla/config/haproxy/services.d/ratelimit.cfg` for the stick-table backends. Kolla copies
    custom `services.d/*.cfg` next to the generated ones; a new name replaces nothing.
- No external VIP exists (`kolla_external_vip_address` unset); all clients use the internal VIP `10.0.29.10`.
- The external network `public1` is also `10.0.29.0/24`. Floating IPs and router SNAT addresses of tenant VMs share
  the hosts' /24, so the allow-list lists single host IPs, never the /24.
- Applying: `kolla-ansible -i multinode reconfigure -t loadbalancer`, which validates the config
  (`haproxy -c`) before reloading. HAProxy reload is hitless.
- audit-proxy: Node ≥ 24, no new npm dependencies (only `mysql2`), config through env like the rest of
  `audit-proxy/src/config.js`.

## Design

### 1. Traffic sources (who must never be limited)

| Source | IPs | Why |
| :--- | :--- | :--- |
| Controllers (all OpenStack services, Skyline apiserver, Octavia, Magnum) | `10.0.29.11–13` | Service-to-service calls through the VIP |
| VIP itself | `10.0.29.10` | Local health checks and proxied calls |
| Compute nodes (nova-compute, ovn-metadata) | `10.0.29.14–16` | Calls to nova/neutron/placement/glance/cinder |
| Deployment node (console, audit-proxy, backup-scheduler, kolla CLI) | `10.0.29.5` | Console traffic is limited in audit-proxy instead |
| Ceph nodes (RGW → keystone) | `10.0.29.21–23` | Keystone token validation for RGW |

These are written inline as single IPs in the ACL (Kolla only copies `*.cfg` files into the container, so an
external `-f` list file is not used).

Tenant traffic (Magnum workload clusters' OCCM/cinder-csi/autoscaler, users' VMs) arrives from floating IPs or
router SNAT addresses, so one limit applies per router, not per VM. It is **not** exempted (my call): the
observe-only step measures the real peaks of these sources, and the limits are raised if a cluster comes close.

### 2. HAProxy rules

Stick tables in the new custom file `services.d/ratelimit.cfg`:

```
backend st_api_ip
    stick-table type ip size 100k expire 10m store http_req_rate(10s)
backend st_auth_ip
    stick-table type ip size 100k expire 30m store http_req_rate(1m)
```

The rules go into every HTTP frontend through `haproxy_frontend_http_extra` in `globals.yml`. A destination-port
ACL limits them to the API ports in scope:

```yaml
haproxy_frontend_http_extra:
  - "option httplog"
  - "option forwardfor"
  - "acl rl_allow src 10.0.29.5 10.0.29.10 10.0.29.11 10.0.29.12 10.0.29.13 10.0.29.14 10.0.29.15 10.0.29.16 10.0.29.21 10.0.29.22 10.0.29.23"
  - "acl rl_api dst_port 5000 8774 9696 8776 9292 8780 8004 8000 9511 9876 9311 9322 9998 9999"
  - "acl rl_ks_port dst_port 5000"
  - "acl rl_ks_path path_beg /v3/auth/tokens"
  - "acl rl_post method POST"
  - "http-request track-sc0 src table st_api_ip if rl_api !rl_allow"
  - "http-request deny deny_status 429 hdr Retry-After 10 if rl_api !rl_allow { sc_http_req_rate(0,st_api_ip) gt 200 }"
  - "http-request track-sc1 src table st_auth_ip if rl_ks_port rl_ks_path rl_post !rl_allow"
  - "http-request deny deny_status 429 hdr Retry-After 60 if rl_ks_port rl_ks_path rl_post !rl_allow { sc_http_req_rate(1,st_auth_ip) gt 20 }"
```

Starting limits (my call, tunable): **200 requests / 10 s per IP** on each API frontend, **20 token requests /
minute per IP** on keystone. Frontends in scope: keystone `5000`, nova `8774`, neutron `9696`, cinder `8776`,
glance `9292`, placement `8780`, heat `8004`/`8000`, magnum `9511`, octavia `9876`, barbican `9311`, watcher
`9322`, skyline-apiserver `9998`/`9999`. Out of scope: rabbitmq, etcd, mariadb, metadata `8775`, noVNC `6080`,
Grafana/Prometheus/OpenSearch, Horizon `80`.

Rollout in two steps: first **observe only** (track lines only, no deny lines; read the peaks with
`show table st_api_ip` / `show table st_auth_ip` on the stats socket) for at least one day, then add the deny
lines with limits set from the observed peaks. Before turning on deny, every non-allow-listed source seen in the
tables is identified: Magnum workload clusters, Octavia, test VMs.

### 3. audit-proxy per-user limit (console traffic)

- New module `audit-proxy/src/ratelimit.js`: in-memory token bucket keyed by the Keystone user ID when the identity
  is cached (the token cache audit-proxy already keeps); otherwise (unknown or invalid token, or no token) by the
  client IP.
- Applied to `/api/*` before proxying. Defaults: `RATE_LIMIT_RPS=20`, `RATE_LIMIT_BURST=60`,
  `RATE_LIMIT_ENABLED=true`, `RATE_LIMIT_EXEMPT_ROLES=` (empty). The login endpoints (skyline `login`,
  `login/totp`, and `POST` keystone `auth/tokens`) use a per-IP login bucket: `RATE_LIMIT_LOGIN_PER_MIN=10`.
  Undecodable paths and paths longer than 2048 characters are charged to the login bucket too (fail closed).
- audit-proxy today resolves tokens only for mutating requests; the limiter needs the user for GETs too, through
  the same token cache.
- **The client IP must not be spoofable.** The console's nginx on `10.0.29.5:8080` is the edge (browsers connect
  to it directly). Today it uses `$proxy_add_x_forwarded_for`, which keeps any `X-Forwarded-For` the client sends,
  and audit-proxy takes the first hop. Change nginx to `proxy_set_header X-Forwarded-For $remote_addr;` and
  `proxy_set_header X-Real-IP $remote_addr;`, and make audit-proxy read `X-Real-IP` (falling back to the socket
  address). The audit `client_ip` uses the same source, which fixes the same flaw in Audit Logs.
- Over the limit: `429` with `Retry-After` and JSON `{"error":"rate_limited","retry_after":N}`, recorded as an audit
  event "Rate Limited" (user, path, count) at most once per user per minute.
- The backup-scheduler calls Keystone and Cinder directly (`backup-scheduler/src/openstack.js`), not through
  audit-proxy, so it needs no exemption here; at HAProxy it comes from `10.0.29.5`, which is allow-listed.

### 4. Console behaviour

`src/api/client.js`: on `429`, show one notification "Too many requests, retrying in N s" (deduplicated), and do not
auto-retry mutating requests. Polling hooks (`useServerPaging`, detail polling) back off to the `Retry-After` value.

### 5. Test case (for the review document)

1. From a host outside the allow-list (a test VM with a floating IP, or a laptop on `192.168.x`), run
   `hey -z 30s -c 50 -H "X-Auth-Token: $T" http://10.0.29.10:8774/v2.1/servers`. Expect `429` after the limit,
   while `openstack server list` from `10.0.29.5` keeps working.
2. Run 30 wrong-password logins with `openstack token issue` from that host in one minute. Expect `429` after 20.
3. In the console, open 10 tabs refreshing the instance list. Expect the `429` notice for that user only; another
   user's console keeps working.
4. During steps 1–3, boot 5 VMs and create one Octavia LB. All succeed (service traffic not limited).
5. Check HAProxy logs (`/var/log/kolla/haproxy/` via fluentd) and the Audit Logs page for the `Rate Limited` events.

### 6. Lab rollout and results (2026-12-08)

Observed peaks, 24 h of HAProxy logs (about 390k requests), before deny:

| Source | Peak / 10 s | Peak token POST / min | Note |
|---|---|---|---|
| Controllers `.11`–`.13` (allow-listed) | 128 | 25 | Above 20/min, so the allow-list is required |
| `10.0.29.5` (allow-listed) | 46 | 23 | Deployment node, backup-scheduler, console |
| `10.0.29.4` | 34 | 4 | Proxmox host, mostly Octavia API |
| `10.0.29.217` | 8 | - | SNAT of `demo-router` |
| `192.168.11.27` | - | - | Workstation, Dashboards and noVNC only |

The non-allow-listed peaks are 5–6× under the starting limits, so the observe-only day was skipped and the
limits were kept: **200 / 10 s** and **20 token POST / min** per IP. The applied `globals.yml` uses inline ACLs
(`{ dst_port 5000 } rl_ks_auth METH_POST`) instead of the three `rl_ks_*` / `rl_post` lines above; same effect.

Rollout note: `ratelimit.cfg` must end with a newline. Without it HAProxy 2.8 stops with `Missing LF on last
line, file might have been truncated` and the container restart-loops. On the lab, `.11` and `.12` looped while
`.13` kept the old config and the VIP.

Test result (from `192.168.11.27`, outside the allow-list; VIP on `.11`):

1. 300 parallel `GET :5000/v3` in 762 ms: 200 × `200`, 100 × `429`. Nova `:8774` from the same IP is also `429`
   (one counter for all API ports), with `Retry-After: 10`. After 11 s: `200` again. Denied requests are counted
   too, so a client that keeps hammering stays blocked.
2. 25 `POST /v3/auth/tokens` with an unknown user: 20 × `400`, then 5 × `429` with `Retry-After: 60`. `GET /v3` from
   the same IP stays `200` meanwhile.
3. 300 parallel `GET :5000/v3` from `10.0.29.5`: 300 × `200`, and `.5` never enters the stick table.

Limits: the stick tables are local to each HAProxy (no `peers` section), so a VIP failover resets the counters.

## Approaches considered

- (a) **HAProxy per-IP + audit-proxy per-user (chosen).** It covers both CLI/SDK clients and console users, keeps
  service traffic out through the allow-list, and uses only config plus a small Node module.
- (b) HAProxy only, keyed on `X-Auth-Token`. Rejected: OpenStack services also send tokens, so a busy service user
  (nova during a 50-VM stress test) would be limited.
- (c) oslo middleware in each API service (`ratelimit` paste filters). Rejected: there is no maintained per-request
  limiter in current OpenStack, and patching 10 services' paste pipelines in Kolla is fragile.
- (d) Editable limits from the console through the HAProxy stats socket. Rejected for now: runtime-only, lost on
  reconfigure, needs a privileged agent on all 3 controllers.

## Left to the builder

- Exact HAProxy 2.8 syntax checks (`deny_status` + `hdr`, `dst_port` on the VIP binds), validated with
  `haproxy -c` before applying.
- Bucket implementation details and memory cap in audit-proxy.
- Final limits after the observe-only step, recorded in this document.
