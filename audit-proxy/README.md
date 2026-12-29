# audit-proxy

Reverse proxy in front of the Skyline API that records every **POST, PUT, PATCH and DELETE** (who, when, which
resource, result) into MariaDB. Requests are streamed through untouched; GET is never recorded.
Node >= 24, one dependency (`mysql2`).

```text
browser -> nginx (console) -+- /api/            -> audit-proxy -> Skyline API (UPSTREAM_API)
                            +- /scheduler-api/  -> audit-proxy -> backup-scheduler (rewritten to /api/v1/*)
                            +- /audit-api/      -> audit-proxy (read API for the Audit Logs page)
backup-scheduler -- CINDER_URL=http://audit-proxy:8788/upstream/cinder/v3/{project_id} --> audit-proxy -> Cinder
```

## What is stored

Per event: time (UTC), user / project / roles (taken from the Keystone token, never from the client), service,
HTTP method + path (no query string), readable action (`Reboot Instance`, `Delete Volume`...), resource type / id /
name, request id, HTTP status, outcome (`success`, `accepted` = 202, `failed`, `aborted`), error message, duration,
client IP, user agent, source (`ui`, `api`, `scheduler`), the **names** of the changed fields and `details`: the
request values as JSON (at most 2 KB, strings cut at 200 characters, lists at 10 items, depth 4).
In `details`, **the value of every key that looks secret is replaced by `***`**, at any depth: passwords, tokens,
credentials, private / public keys, `user_data`, certificates, signatures, payloads, `personality`, file contents
(`src/redact.js`, `SECRET_KEY`). A whole object under such a key is masked (`application_credential`, `auth`
password blocks). Values under keys that do not look secret are kept: do not put secrets in names, descriptions or
free-form metadata. For a create (POST), the new resource's id and name are read from the answer (the first 16 KB,
uncompressed) when the request did not name one.

The `details` column is added by `src/maintenance.js` (`ADD COLUMN IF NOT EXISTS`, maintenance account): run it
once **before** deploying a proxy that writes it, or every insert fails (`deploy/README.md`, section 4).

## Database (MariaDB / Galera)

`scripts/provision-db.sh` (run once as root on one controller) creates database `skyline_audit`, table `audit_events`
(monthly partitions) and two users, passwords generated and saved to `/etc/kolla/audit-proxy/db.env` (proxy) and `maint.env` (retention job), mode 0600:

| User | Grants | Used by |
|---|---|---|
| `audit_app` | `INSERT, SELECT` on `skyline_audit.audit_events` only | the proxy (cannot update or delete) |
| `audit_maint` | `SELECT, INSERT, ALTER, DROP, CREATE, INDEX` on `skyline_audit.*` | daily retention job |

```bash
DRY_RUN=1 ALLOWED_HOST='10.0.29.%' ./scripts/provision-db.sh   # show the SQL, masked, change nothing
ALLOWED_HOST='10.0.29.%' ./scripts/provision-db.sh              # apply
```

## Run

```bash
docker build -t audit-proxy .
docker run -d --name audit-proxy --restart always -p 8788:8788 --env-file /etc/kolla/audit-proxy/db.env \
  -e KEYSTONE_URL=http://10.0.29.10:5000 -e UPSTREAM_API=http://10.0.29.10:9999 \
  -e UPSTREAM_SCHEDULER=http://backup-scheduler:8787 -e UPSTREAM_CINDER=http://10.0.29.10:8776 \
  -e DB_HOST=10.0.29.10 -e AUDIT_INTERNAL_SECRET_FILE=/run/secrets/audit_internal \
  -v /etc/kolla/audit-proxy/internal.secret:/run/secrets/audit_internal:ro audit-proxy
```

Retention (daily, host cron): `docker run --rm --env-file /etc/kolla/audit-proxy/maint.env -e KEYSTONE_URL=http://10.0.29.10:5000 -e DB_HOST=10.0.29.10 audit-proxy node src/maintenance.js`
(adds the next 3 monthly partitions, drops those older than `RETENTION_DAYS`).

Backup scheduler: set `CINDER_URL=http://audit-proxy:8788/upstream/cinder/v3/{project_id}` and the same
`AUDIT_INTERNAL_SECRET` so its automatic backups are recorded as actor `backup-scheduler` (`... (scheduled)`).

Local development / tests use SQLite: `DB_DRIVER=sqlite SQLITE_PATH=./data/audit.sqlite KEYSTONE_URL=... npm start`, `npm test`.

## Environment

| Variable | Default | Meaning |
|---|---|---|
| `PORT` / `HOST` | `8788` / `0.0.0.0` | listen address |
| `KEYSTONE_URL` | (required) | token validation |
| `UPSTREAM_API` | `http://10.0.29.10:9999` | Skyline API |
| `UPSTREAM_SCHEDULER` | `http://127.0.0.1:8787` | backup-scheduler |
| `UPSTREAM_ADJUTANT` | empty (`/adjutant-api` answers 404) | Adjutant, quota and project requests; `/adjutant-api/*` is sent to `<url>/*` (docs/ADJUTANT.md) |
| `UPSTREAM_CINDER` | (empty = route disabled) | Cinder endpoint for `/upstream/cinder/*` |
| `AUDIT_INTERNAL_SECRET[_FILE]` | | shared secret that lets backup-scheduler name itself as actor |
| `DB_DRIVER` | `mariadb` | `mariadb` or `sqlite` |
| `DB_HOST` `DB_PORT` `DB_NAME` `DB_USER` | `127.0.0.1` `3306` `skyline_audit` `audit_app` | |
| `DB_PASSWORD[_FILE]` | (required for mariadb) | |
| `DB_MAINT_USER` `DB_MAINT_PASSWORD[_FILE]` | `audit_maint` | maintenance job only |
| `ADMIN_ROLE` | `admin` | role that may read every user's events |
| `RETENTION_DAYS` | `180` | partitions older than this are dropped |
| `BODY_PEEK_BYTES` | `16384` | max JSON body bytes read to name the action |
| `AUDIT_SKIP_REGEX` | | extra paths never audited |
| `RATE_LIMIT_ENABLED` | `true` | per-user rate limit on `/api`; `false` or `0` turns it off |
| `RATE_LIMIT_RPS` | `20` | sustained requests per second per user (per client IP without a token) |
| `RATE_LIMIT_BURST` | `60` | bucket size: requests allowed in a burst |
| `RATE_LIMIT_LOGIN_PER_MIN` | `10` | login attempts per minute per client IP |
| `RATE_LIMIT_EXEMPT_ROLES` | (empty) | comma-separated Keystone roles that are never limited |
| `OPENSEARCH_URL` | (empty = 503) | central log store searched by `/audit-api/network-logs` (Kolla OpenSearch, `http://<vip>:9200`) |
| `OPENSEARCH_INDEX` | `flog-*` | index pattern of the Kolla logs |
| `OPENSEARCH_USER` `OPENSEARCH_PASSWORD[_FILE]` | (none) | basic auth, when the store requires it |

Rate limit buckets: a request with a token whose identity is cached is charged to that Keystone user; an unknown or
invalid token, or no token, is charged to the client IP. The login bucket (`RATE_LIMIT_LOGIN_PER_MIN`, per client IP)
takes, after the path is percent-decoded and its slashes and dot segments are normalized:

- `/api/openstack/skyline/api/v1/login` and `/api/openstack/skyline/api/v1/login/totp` (any method, optional trailing slash);
- `POST /api/openstack/<region>/keystone/v3/auth/tokens` (optional trailing slash).

It fails closed: a path that cannot be percent-decoded, or a raw path longer than 2048 characters, is also charged to the
login bucket, since it cannot be told apart from a disguised login. A refused request is recorded as a `Rate Limited`
event at most once per minute per bucket and key; its error gives the number of refusals since the previous report.

## Two-factor login (TOTP)

Skyline apiserver 8.x has no `/login/totp`, so audit-proxy provides the TOTP step of the console login (`src/mfa.js`):

1. `POST .../skyline/api/v1/login` is forwarded as usual. When Skyline refuses it with Keystone's
   `Not all required auth rules were satisfied: ...`, the user has MFA rules. audit-proxy repeats the password step
   against `KEYSTONE_URL` to get the auth receipt (the password was right, so this is not a failed attempt) and answers
   `401 { "detail": { "totp_required": true, "receipt": "...", "required_auth_methods": [...] } }`.
   Any other refused login is passed through unchanged.
2. `POST .../skyline/api/v1/login/totp` `{ domain, username, passcode, receipt }` is answered by audit-proxy and never
   forwarded. Keystone completes the receipt with the passcode (`methods: ["totp"]`) and issues an unscoped token.
   Skyline's `POST /api/v1/websso` turns that token into its normal session cookie, and `GET /api/v1/profile` gives
   the same answer as `/login`. Errors: `401 invalid_totp` (wrong passcode), `401 receipt_expired` (the console goes back
   to the password step), `400` (malformed passcode), `502` (Keystone or Skyline unavailable).

Both steps use the login rate-limit bucket. The audit records `Login` (with Skyline's MFA message) and `Login (TOTP)`;
the password, passcode and receipt are never stored.

Requirements on the cloud, both set by the operator (Kolla overrides, then `kolla-ansible reconfigure`):

- Keystone accepts the `totp` method: `[auth] methods = external,password,token,oauth1,mapped,application_credential,totp`
  in `/etc/kolla/config/keystone.conf`.
- Skyline's `/websso` looks up Keystone in `openstack.sso_region` (default `RegionOne`): set it to the real region in
  `/etc/kolla/config/skyline/skyline.yaml`. This does not enable SSO (`sso_enabled` stays `false`).

Without them, do not enable 2FA for a user: the password step alone is refused, so the user can no longer log in to the
console. An administrator can undo it with `openstack user set --disable-multi-factor-auth <user>`.

## Read API (`X-Auth-Token` = the user's Keystone token)

`GET /audit-api/events?limit=50&before_id=<id>&action=&user=&project=&service=&outcome=&source=&resource_id=&q=&from=&to=`
returns `{ events, has_more, next_before_id, is_admin }`, newest first. Administrators see everyone; other users only their own events.
`GET /audit-api/network-logs/<log id>/entries?limit=100&before=<ms>&verdict=allow|drop&direction=to-lport|from-lport&ip=&port=&from=&to=`
returns the packets logged by one Neutron network log object (ML2/OVN `acl_log` lines of `ovn-controller`, tagged
`name="neutron-<log id>"`), newest first and parsed into fields: `{ entries, total, total_is_lower_bound, has_more,
next_before }`. Admins only (`ADMIN_ROLE`). The browser never reaches OpenSearch itself: it has no auth on the lab.

`GET /audit-api/health` needs no token.

`POST /audit-api/internal/events` (header `X-Audit-Secret` = `AUDIT_INTERNAL_SECRET`) lets a trusted service report what it did on its own,
e.g. backup-scheduler reports each run and each volume (`Backup Schedule Run (manual|scheduled)`, `Backup Volume (...)`) with outcome
`success`, `partial`, `failed` or `skipped`. These are the results the HTTP proxy cannot see because the run is asynchronous (202).

## Notes and limits

- `202 Accepted` means OpenStack accepted the call, not that the operation finished.
- Only traffic that goes through the console's `/api/` is seen. CLI / Horizon calls straight to OpenStack are not
  (Keystone CADF audit would cover those; not part of this service).
- If audit-proxy is down the console answers 502: run it with `--restart always` and watch `/audit-api/health`.
- Behind nginx the client IP comes from `X-Forwarded-For`; do not expose audit-proxy directly to untrusted clients.
