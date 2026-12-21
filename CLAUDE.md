# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

A rewrite of the OpenStack Skyline console (Vite 5, React 18, antd 5, Zustand, plain JS/JSX, no TypeScript).
It is a port of the legacy console at `D:\sonbq\skyline-console\src` (React + MobX + antd 4, webpack), and it talks
to the Skyline apiserver (`/api`), which proxies to the OpenStack services.

The repo also holds two independent Node services that the console depends on in production:
- `audit-proxy/`: reverse proxy in front of `/api`. It records every POST/PUT/PATCH/DELETE into MariaDB (SQLite in
  dev) and serves `/audit-api` for the Audit Logs page. Node >= 24, depends only on `mysql2`.
- `backup-scheduler/`: Cinder volume backup schedules with retention, served under `/scheduler-api` → `/api/v1`.
  Node >= 20. State in a JSON file (`STORE=file`, no npm dependency) or, for HA on the controllers, in MariaDB with
  a leader lease (`STORE=mariadb`, `mysql2`).

Read `docs/PORTING.md` before adding or porting any page. It is the authoritative guide to the building blocks.
`docs/PORT_AUDIT.md` and `docs/ADMIN_AUDIT.md` list known gaps against legacy. `docs/BACKUP_SCHEDULER.md`,
`docs/NETWORK_LOGS.md` and `deploy/README.md` (Vietnamese) cover the side services and the lab deployment.

## Commands

Console (repo root):
```bash
npm run dev        # Vite on http://127.0.0.1:3000; proxies /api to http://10.0.29.10:9999 (lab Skyline)
npm run build      # -> dist/
npm run lint       # ESLint (eslint.config.js), src/ only; must stay at 0 errors and 0 warnings
npm run format     # Prettier (.prettierrc.json: single quotes, width 120, es5 commas); format:check in CI
npm test           # Vitest, src/**/*.test.{js,jsx} (pure logic: api helpers, menu gating, probe rules)
npx vitest run src/api/core/paging.test.js   # a single test file
```
- Dev proxy env vars: `AUDIT_PROXY_URL` (send `/api` and `/audit-api` through a local audit-proxy) and `SCHEDULER_URL`
  (backup-scheduler, default `:8787`). See `vite.config.js`.
- Tests that import modules using `@/store/authStore` mock it and stub `globalThis.localStorage` (see `src/api/core/endpoints.test.js`).
- Pages are checked by building into a private directory and running the Playwright smoke script. It mocks every
  `/api` call and fakes an admin token, then prints OK/FAIL per path (a page without `h1.page-title`, such as
  `/network/topo`, reports FAIL even when it renders fine):
  ```bash
  npx vite build --outDir .build-<name> --emptyOutDir
  npx vite preview --outDir .build-<name> --port <port> --strictPort
  MSYS_NO_PATHCONV=1 SMOKE_PORT=<port> node scripts/smoke.mjs /storage/volume /network/networks-admin
  ```
  Delete `.build-<name>` afterwards. These dirs are gitignored, and the private dir lets parallel sessions build without clashing.

Side services (each in its own dir):
```bash
npm test                              # node --test (all tests)
node --test test/mapper.test.js       # a single test file
npm start
```
- audit-proxy in local dev: `DB_DRIVER=sqlite SQLITE_PATH=./data/audit.sqlite KEYSTONE_URL=... npm start`.
- backup-scheduler refuses to start without `KEYSTONE_URL` and `SCHEDULER_SECRET` (>= 16 chars).

Deploy to the lab (deployment node `10.0.29.5`, port 8080, built with Docker on the node): `deploy/redeploy.sh [console|audit-proxy|backup-scheduler]`.
The script runs the local tests first. `SKIP_TESTS=1` skips them.

## Architecture

**Request path.** `src/api/core/client.js` is the single axios instance (`baseURL: /api`). It attaches `X-Auth-Token`
from `localStorage.keystone_token` and an `X-Openstack-Request-Id` that must match `req-<uuid>`. It unwraps
`response.data`, and on a 401 or an expired token it redirects to `/auth/login?redirect=...`. In production, nginx
sends `/api`, `/scheduler-api` and `/audit-api` to audit-proxy (`nginx.conf`).

**Service endpoints.** Skyline's login/profile payload returns the per-region service `endpoints`, stored in
`localStorage.skyline_endpoints`. In `src/api/<service>.js`, resolve every URL with `serviceBase('nova')` /
`serviceEndpoint(...)` from `src/api/core/endpoints.js` **per call, never at import time**, because the region and
endpoints change after login. Microversion headers come from `versionHeaders(service)`. Use `hasEndpoint()` to
gate optional services.

**Routing.** `src/routes/index.jsx` auto-registers every `src/routes/modules/*.jsx` with `import.meta.glob`. Each
module default-exports `[{ path, component | element }]`, and the paths are the legacy URLs (for example
`storage/volume`, `storage/volume-admin/detail/:id`). These module routes render before the placeholders and
redirects in `src/App.jsx`. Sidebar menus are in `src/layouts/menuConfig.jsx`. Add the module's paths to
`MENU_ENDPOINTS` there when the service is optional: the menu entry is then hidden and the route shows "Service
unavailable" when the endpoint is missing.

**Admin vs project pages.** The same page component serves `foo` and `foo-admin`. `ctx.isAdmin` is true on `*-admin`
routes. Admin routes need a system admin or reader role (`useAuthStore().hasAdminPageRole`).

**Policy.** `src/core/policy.js` loads skyline `GET /policies`. Actions declare legacy rule names (`policy` /
`aliasPolicy`) and are hidden when the rule is denied. Hide admin-only actions with `adminOnly: true` / `allowed`.

**Pages.** There is no global data store; Zustand is used only for auth, theme and locale. A list page is
`src/pages/<Group>/<Res>/<Res>List.jsx` built on `components/ResourcePage`, which receives `fetch(ctx)`,
`columns(ctx)` and action factories. A detail page is `<Res>Detail.jsx` built on `components/ResourceDetail`, with
tabs synced to `?tab=`. Actions are declarative objects (`confirm` / `modal` / `custom`) run by the action runner,
and the form fields are rendered by `ActionModal`. Large lists use server-side paging
(`hooks/useServerPaging.js`, `api/paging.js`) with the legacy marker semantics. Polling is built in. The reference
implementation is `src/pages/Storage/Backups/`. Reuse the shared pieces in `src/components` (SelectTable, Wizard,
form/*, network/*, Quota, MetadataEditor, CodeBlock …) and never import from another module's page folder.

**i18n.** `t('English source string')` from `@/core/i18n` (or `useTranslation`) uses the same keys as legacy.
Put new strings in `src/locales/modules/<module>.{en,vi,zh}.json`, which are merged over the base dictionaries;
do not edit `src/locales/{en,vi,zh}.json`. Only `en` is currently enabled (`ENABLED_LOCALES` in `src/core/i18n.js`),
but keep `vi` complete for new strings.

**Actions.** Row, primary and detail actions must use the runner schema (`type: 'confirm' | 'modal' | 'custom'`,
`title` / `buttonText`, `onSubmit` / `onExecute`). An object with only `label` + `onClick` (or `type: 'primary'`) is
silently ignored by `useActionRunner`. `ResourceDetail` `actions` returns `{ firstAction, moreActions }`, not an
array, and its `breadcrumb` entries are strings or `{ title, path }`.

**Browser-global names.** `globals.browser` defines `model`, `name`, `status`, `event`, `location`... so `no-undef`
cannot catch a missing local or prop with such a name; `no-restricted-globals` turns their bare use into an error.
Keep it when moving JSX into new components.

**Encoding.** Files are UTF-8 without BOM, LF (`.gitattributes`). Never rewrite source or locale files with Windows
PowerShell `Set-Content` / `Out-File`: it re-encodes them (this once destroyed every Vietnamese string in `vi.json`).

## Porting rules

- Features are only ever added, never removed. Every legacy column, filter, action, detail tab and form field must
  exist in the ported page, and request payloads must stay identical to the legacy `onSubmit`.
- Keep legacy URLs so that the menus and deep links keep working.
- Use the `@/` alias for `src/`.
