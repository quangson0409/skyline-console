# Security Group Logging Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Admins manage Neutron network log objects from the console, and the lab writes and ships the matching
OVN ACL log lines to OpenSearch.

**Architecture:** A new admin list and detail page under `network/network-log-admin`, built on `ResourcePage` and
`ResourceDetail` like `src/pages/Network/RbacPolicies/`. The menu and route are gated on the Neutron `logging`
extension through a new service check that extends `hasEndpoint`. The audit-proxy mapper names the calls. The lab
side is Kolla config, applied last by the leader session after the user says go.

**Tech Stack:** React 18, antd 5, Vitest; audit-proxy on Node 24 with `node --test`; Kolla-Ansible 22 (OVN).

**Spec:** `docs/superpowers/specs/2026-12-04-security-group-logging-design.md`

## Global Constraints

- Lab changes only through `/etc/kolla/globals.yml` and `/etc/kolla/config/**` on `10.0.29.5`, never inside containers.
- `kolla-ansible reconfigure -t neutron` restarts neutron-server on 3 controllers. Run it only after the user confirms, in a quiet window. `-t common` comes after it.
- Every action uses the runner schema (`type: 'modal' | 'confirm'`, `title`, `onSubmit`). Pass the Neutron policy names `get_log`, `create_log`, `update_log` and `delete_log` as given.
- New strings go in `src/locales/modules/network.{en,vi,zh}.json`, with `vi` complete. Do not edit `src/locales/{en,vi,zh}.json`.
- Imports use `@/`. Never import from another module's page folder.
- `npm run lint` must report 0 errors and 0 warnings. `npm test` must pass.
- Files are UTF-8 without BOM, LF. Never write them with PowerShell `Set-Content` / `Out-File`.
- `VITE_LOG_DASHBOARD_URL` empty means the "View logs" button is hidden. The lab build sets it to `http://10.0.29.10:5601`.

## Review Focus

1. Neutron without the `logging` extension: the menu entry is hidden and a direct URL shows "Service unavailable", not a page full of 404 errors. Task 1 test: `isServiceAvailable('neutron-ext:logging')` is false once the loaded list lacks `logging`.
2. Extension list not loaded yet, or its request failed: the check is optimistic, like `hasEndpoint` with an empty catalog, and a failed load is retried rather than cached. Task 1 tests.
3. Create with neither a security group nor a port: this logs every security group of the project, so it is accepted only with the explicit "All security groups of the project" scope. Task 2 test: `validateScope`.
4. A log name with quotes or `!` in the "View logs" URL must not break the OpenSearch query. Task 2 test: `logDashboardUrl` escaping.
5. Edit must send only `name`, `description` and `enabled`. Neutron rejects the immutable fields. Task 2 test: `buildUpdatePayload`.

---

### Task 1: Neutron logging API and extension gating

**Files:**
- Modify: `src/api/neutron.js` (add `logs: crud('log/logs', 'log')` to `neutronResources`; add `listLoggableResources`)
- Create: `src/api/neutronExtensions.js`, `src/api/serviceCheck.js`
- Test: `src/api/serviceCheck.test.js`
- Modify: `src/layouts/menuConfig.jsx` (`MENU_ENDPOINTS`), `src/components/Layout/SidebarNav.jsx`, `src/layouts/MainLayout.jsx`, `src/components/CommandPalette/index.jsx`
- Modify: `src/core/policy.js` (neutron prefixes: add `'create_log'`, `'get_log'`, `'update_log'`, `'delete_log'`. Matching uses `rule.includes(key)`, so `get_log` also covers `get_loggable_resource`.)

**Interfaces:**
- Produces:
  - `neutronApi.resources.logs`, which is `crud('log/logs', 'log')` (list/show/create/update/delete).
  - `neutronApi.listLoggableResources()`, which calls `GET /v2.0/log/loggable-resources` and returns `{ loggable_resources: [{ type }] }`.
  - `neutronExtensions.js`:
    - `loadNeutronExtensions(): Promise<string[] | null>`. Fetches `neutronApi.listExtensions()` once per page load and caches the aliases. A failure resolves `null` and is not cached.
    - `getNeutronExtensions(): string[] | null`.
    - `subscribeNeutronExtensions(fn): () => void`.
    - `resetNeutronExtensions()`, for tests and region switch.
  - `serviceCheck.js`:
    - `isServiceAvailable(key: string): boolean`. A `neutron-ext:<alias>` key requires `hasEndpoint('neutron')` and either an unknown list (optimistic) or `alias` in the list. Any other key goes to `hasEndpoint(key)`.
    - `useServiceCheck(): (key) => boolean`, a hook that calls `loadNeutronExtensions()` on mount and re-renders on load through `useSyncExternalStore`.
    - `serviceLabel(key): string`, which maps `neutron-ext:logging` to `neutron (logging)`.
  - `MENU_ENDPOINTS['/network/network-log-admin'] = 'neutron-ext:logging'`.

`serviceCheck.js` imports `neutronExtensions.js`, which imports `neutron.js`. `endpoints.js` must not import either of them, to avoid an import cycle.

- [ ] **Step 1: Write the failing tests** in `src/api/serviceCheck.test.js`. Mock `@/api/neutron` and `@/api/endpoints` with `vi.mock`, then:
  - `isServiceAvailable('neutron-ext:logging')` is `true` before any load (optimistic).
  - After `listExtensions` resolves `{ extensions: [{ alias: 'qos' }] }` and `await loadNeutronExtensions()`, it is `false`. With `{ alias: 'logging' }` (after `resetNeutronExtensions()`), it is `true`.
  - With `hasEndpoint('neutron')` mocked to `false`, it is `false` whatever the list.
  - When `listExtensions` rejects, `loadNeutronExtensions()` resolves `null` and a second call fetches again (`listExtensions` called twice).
  - `isServiceAvailable('cinder')` delegates to `hasEndpoint('cinder')`.
- [ ] **Step 2: Run `npx vitest run src/api/serviceCheck.test.js`.** Expected: FAIL, module not found.
- [ ] **Step 3: Implement** `neutronExtensions.js`, `serviceCheck.js` and the `neutron.js` additions.
- [ ] **Step 4: Wire the check into the UI.**
  - SidebarNav, CommandPalette and MainLayout replace the `hasEndpoint` they pass or call with `useServiceCheck()`.
  - MainLayout's "Service unavailable" subtitle uses `serviceLabel(endpoint)`.
  - Add the `MENU_ENDPOINTS` entry and the policy prefixes.
  - Call `resetNeutronExtensions()` where the region or endpoints change: next to `saveEndpoints` callers, found with `grep -rn saveEndpoints src`.
- [ ] **Step 5: Run `npx vitest run src/api src/layouts src/core` and `npm run lint`.** Expected: all pass, 0 warnings. Check that the existing `menuConfig` tests still pass.
- [ ] **Step 6: Commit** with `git commit -m "feat(network): neutron logging API and extension-gated menus"`.

### Task 2: Network log helpers (payloads, scope, columns, actions)

**Files:**
- Create: `src/pages/Network/NetworkLog/helpers.jsx`
- Test: `src/pages/Network/NetworkLog/helpers.test.js`
- Modify: `src/locales/modules/network.{en,vi,zh}.json`

**Interfaces:**
- Consumes: `neutronApi.resources.logs`, `neutronApi.listLoggableResources` and `useServiceCheck` from Task 1.
- Produces:
  - `LOG_EVENTS = ['ALL', 'ACCEPT', 'DROP']`.
  - `SCOPES = { sg: 'security_group', port: 'port', both: 'both', all: 'all' }`.
  - `validateScope(values): string | null`. Returns an error message, or null when the values are valid.
  - `buildCreatePayload(values): object` and `buildUpdatePayload(values): object`.
  - `logDashboardUrl(base: string, log: { id, name }): string | null`.
  - `fetchNetworkLogs(ctx): Promise<Row[]>` and `fetchNetworkLogDetail(id): Promise<Row>`.
    - A row is the Neutron log plus `project_name`, `sg_name` and `port_name`.
    - Projects, security groups and ports are loaded once per fetch with `Promise.all`. Each of these loads falls back to `[]` on error.
  - `networkLogColumns(ctx)` and `networkLogFilters()`.
  - Actions: `createNetworkLogAction()`, `editNetworkLogAction()`, `deleteNetworkLogAction()` and `networkLogRowActions()` (returns `{ firstAction, moreActions }`).

**Payload rules:**
- **Create:** `{ name, description, resource_type, event, enabled, project_id }`, with `resource_type` defaulting to `'security_group'`.
  - Scope `sg` adds `resource_id`.
  - Scope `port` adds `target_id`.
  - Scope `both` adds both.
  - Scope `all` adds neither.
  - Empty `description` is omitted.
- **Update:** exactly `{ name, description, enabled }`.
- `validateScope` returns an error when:
  - scope is missing,
  - scope is `sg` or `both` and has no `resource_id`,
  - scope is `port` or `both` and has no `target_id`.

**Create modal fields, in order:**
1. `name` (input, required).
2. `description` (textarea).
3. `project_id` (select, required, from keystone projects).
4. `resource_type` (select. Options come from `listLoggableResources()`; when that fails, `security_group` only. Default `security_group`.)
5. `scope` (radio: "Security group", "Port", "Security group and port", "All security groups of the project").
6. `resource_id` (select of the chosen project's security groups, visible for `sg` / `both`).
7. `target_id` (select of the project's ports, visible for `port` / `both`).
8. An `alert` field, visible for `all`: "This log object covers every security group of the project, current and future. It can produce a large volume of log lines."
9. `event` (radio `ALL` / `ACCEPT` / `DROP`, default `ALL`).
10. `enabled` (switch, default on).

`onSubmit` throws `new Error(validateScope(values))` when `validateScope` returns a message, then calls `logs.create(buildCreatePayload(values))`.

**Edit and delete:**
- Edit modal: `name`, `description`, `enabled`. Policy `update_log`.
- Delete: `deleteAction` from `@/components/ResourcePage` with policy `delete_log`. Batch allowed.

**Columns:**
- Name (link to `/network/network-log-admin/detail/:id`).
- Project.
- Resource type.
- Target: the security group (link to `/network/security-group-admin/detail/:id`) and/or the port (link to `/network/port-admin/detail/:id`). When neither is set, show "All security groups".
- Event.
- Enabled (Yes/No).
- Created at.

Filters: name, event (options from `LOG_EVENTS`) and enabled (Yes/No).

**`logDashboardUrl`:**
- Returns `null` when `base` is empty.
- Otherwise it returns `` `${base}/app/discover#/?_g=(time:(from:now-1h,to:now))&_a=(query:(language:kuery,query:'${q}'))` `` where `q` is `"<id>" or "<name>"`.
  - Rison-escape first: `!` becomes `!!` and `'` becomes `!'`.
  - Then `encodeURIComponent` the query value.
  - `"` inside the name is escaped as `\"`.
- Task 5 confirms which of the two terms appears in the real log line and may drop the other.

- [ ] **Step 1: Write the failing tests:**
  - `buildCreatePayload` for each of the 4 scopes, with exact `deepEqual` objects, for example scope `sg` gives `{ name: 'l1', resource_type: 'security_group', resource_id: 'sg1', event: 'DROP', enabled: true, project_id: 'p1' }`.
  - `buildUpdatePayload({ name: 'a', description: 'd', enabled: false, event: 'DROP', resource_id: 'x' })` equals `{ name: 'a', description: 'd', enabled: false }`.
  - `validateScope` returns non-null for `{ scope: 'sg' }`, `{ scope: 'both', resource_id: 'x' }` and `{}`, and null for `{ scope: 'all' }`.
  - `logDashboardUrl('', log)` is `null`.
  - `logDashboardUrl('http://h:5601', { id: 'i1', name: "it's!" })` starts with `http://h:5601/app/discover#/?_g=` and contains `encodeURIComponent("'\"i1\" or \"it!'s!!\"'")`.
- [ ] **Step 2: Run `npx vitest run src/pages/Network/NetworkLog`.** Expected: FAIL.
- [ ] **Step 3: Implement `helpers.jsx`** and add the en/vi/zh strings.
- [ ] **Step 4: Run the tests and `npm run lint`.** Expected: PASS, 0 warnings.
- [ ] **Step 5: Commit** with `git commit -m "feat(network): network log helpers, payloads and actions"`.

### Task 3: Network log pages, route, menu and dashboard link

**Files:**
- Create: `src/pages/Network/NetworkLog/NetworkLogList.jsx`, `src/pages/Network/NetworkLog/NetworkLogDetail.jsx`
- Modify: `src/routes/modules/network.jsx` (add `network/network-log-admin` and `network/network-log-admin/detail/:id`. These are admin only, so do not use `both()`.)
- Modify: `src/layouts/menuConfig.jsx` (admin Network group, label `t('Network Logs')`, right after Security Groups)
- Modify: `Dockerfile` (builder stage: `ARG VITE_LOG_DASHBOARD_URL=` then `ENV VITE_LOG_DASHBOARD_URL=$VITE_LOG_DASHBOARD_URL`, before `npm run build`)
- Modify: `deploy/redeploy.sh` (console build: add `--build-arg VITE_LOG_DASHBOARD_URL="${LOG_DASHBOARD_URL-http://10.0.29.10:5601}"`)
- Modify: `src/locales/modules/network.{en,vi,zh}.json`

**Interfaces:**
- Consumes all of Task 2's exports.
- The list page is `ResourcePage` with:
  - `policy="get_log"`.
  - Title `t('Network Logs')`.
  - Description `t('Log the packets that security groups accept or drop.')`.
  - Create as the primary action, delete as the batch action, and `networkLogRowActions()`.
- The detail page is `ResourceDetail` with:
  - Info: ID, project ID, enabled.
  - Tab "Detail" listing every field from the list, plus description, `updated_at`, `target_id` and `resource_id`.
  - Actions: `networkLogRowActions()`.
  - When `logDashboardUrl(import.meta.env.VITE_LOG_DASHBOARD_URL, d)` is non-null, an extra item renders a "View logs" link (`target="_blank" rel="noreferrer"`).

- [ ] **Step 1: Add the pages, route, menu entry and build arg.**
- [ ] **Step 2: Run `npm run lint && npm test`.** Expected: 0 warnings, all pass.
- [ ] **Step 3: Smoke test:**
  - `npx vite build --outDir .build-netlog --emptyOutDir`.
  - `npx vite preview --outDir .build-netlog --port 4311 --strictPort`.
  - `MSYS_NO_PATHCONV=1 SMOKE_PORT=4311 node scripts/smoke.mjs /network/network-log-admin /network/security-group-admin`.
  - Expected: `OK` for both paths. Delete `.build-netlog` afterwards.
- [ ] **Step 4: Commit** with `git commit -m "feat(network): network logs admin page"`.

### Task 4: Audit names for network log calls

**Files:**
- Modify: `audit-proxy/src/mapper.js`
- Test: `audit-proxy/test/mapper.test.js`

Today `POST .../neutron/v2.0/log/logs` maps to "Run Action on Log" with resource id `logs`.

- [ ] **Step 1: Write the failing test** `network log calls are named`. Use `api()` on `/api/openstack/regionone/neutron/v2.0/log/logs[/<uuid>]` and assert `[action, resource_type, resource_id, resource_name]`:
  - POST `{ log: { name: 'l1' } }` gives `['Create Network Log', 'Network Log', null, 'l1']`.
  - PUT `/<uuid>` gives `['Update Network Log', 'Network Log', <uuid>, null]`.
  - DELETE `/<uuid>` gives `['Delete Network Log', 'Network Log', <uuid>, null]`.
- [ ] **Step 2: Run `cd audit-proxy && node --test test/mapper.test.js`.** Expected: FAIL.
- [ ] **Step 3: Implement.** In `classify`, when `service === 'neutron'` and `segs[0] === 'log'`, drop that segment before the generic logic. Add `logs: 'Network Log'` to `TYPES`.
- [ ] **Step 4: Run `node --test`** (all audit-proxy tests). Expected: PASS.
- [ ] **Step 5: Commit** with `git commit -m "feat(audit-proxy): name neutron network log calls"`.

### Task 5: Lab enablement (leader session, after the user's go)

Run from `10.0.29.5`. First confirm with the user that neutron-server may restart now.

- [ ] **Step 1: Check the release.**
  - `grep -n packet_logging /root/kolla-venv/share/kolla-ansible/ansible/roles/neutron/defaults/main.yml`. Find the path with `pip show kolla-ansible` if it differs. Expected: `enable_neutron_packet_logging` adds `log` to the service plugins.
  - `grep -rn "network_log" .../neutron` inside the neutron-server image: `docker exec neutron_server python -c "import neutron.services.logapi.common.constants"` and `grep -rn rate_limit /var/lib/kolla/venv/lib/python*/site-packages/neutron/conf/services/logging.py`. Expected: options `rate_limit` and `burst_limit` in `[network_log]`.
- [ ] **Step 2: Back up.** `cp /etc/kolla/globals.yml /etc/kolla/globals.yml.bak-$(date +%F)`. Then set `enable_neutron_packet_logging: "yes"`.
- [ ] **Step 3: Add the rate limits.** In `/etc/kolla/config/neutron.conf`, add (merging if the file exists):
  ```
  [network_log]
  rate_limit = 100
  burst_limit = 25
  ```
- [ ] **Step 4: Add the fluentd input** `/etc/kolla/config/fluentd/input/20-ovn-controller.conf`:
  ```
  <source>
    @type tail
    path /var/log/kolla/openvswitch/ovn-controller.log
    pos_file /var/run/fluentd/ovn-controller.pos
    tag infra.ovn_controller
    <parse>
      @type none
    </parse>
  </source>
  ```
- [ ] **Step 5: Apply.**
  - `kolla-ansible -i multinode reconfigure -t neutron`, then `kolla-ansible -i multinode reconfigure -t common`.
  - Expected: `failed=0` on every host.
  - Check that `openstack network list` works afterwards.
- [ ] **Step 6: Verify.**
  - `openstack extension list --network -c Alias -f value | grep -x logging`.
  - `openstack network loggable resources list` shows `security_group`.
- [ ] **Step 7: Record** the confirmed option names and any deviation in the spec under "Lab result". Commit with `git commit -m "docs(spec): security group logging lab result"`.

### Task 6: End-to-end test case and deploy

- [ ] **Step 1: Deploy.** `bash deploy/redeploy.sh console audit-proxy`. Expected: console 200, audit-health ok.
- [ ] **Step 2: Run spec section 4, steps 1–5,** using the console page to create and disable the log object.
- [ ] **Step 3: Check the log lines.**
  - On the compute host, run `grep acl_log /var/log/kolla/openvswitch/ovn-controller.log | tail`.
  - Note which of the log ID or name appears in the line.
  - Set `logDashboardUrl` to query only that term. Change its test to match.
  - Confirm that the "View logs" link finds the line in OpenSearch Dashboards.
- [ ] **Step 4: Check Audit Logs.** The Audit Logs page shows "Create Network Log" and "Update Network Log".
- [ ] **Step 5: Record and commit.** Record the results in the spec ("Test result") and commit.
