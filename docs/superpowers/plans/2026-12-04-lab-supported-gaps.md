# Lab-supported gaps (Evacuate, Config Drive, QoS minimum bandwidth) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add Evacuate, a Config Drive option and the QoS minimum-bandwidth rule to the console, so every review item the lab supports can be tested from the UI.

**Architecture:** Each feature reuses an existing pattern: Evacuate copies the `Migrate` admin action in `configActions.jsx`, Config Drive adds one key to the shared server-body builders, and the minimum-bandwidth rule mirrors the bandwidth-limit rule actions in `QoSPolicy/helpers.jsx`. Decision logic lives in small pure functions that Vitest tests directly (`environment: 'node'`, no React rendering).

**Tech Stack:** React 18, antd 5, plain JS/JSX, Vitest, axios client `src/api/client.js`.

**Spec:** `docs/superpowers/specs/2026-12-04-lab-supported-gaps-design.md`

## Global Constraints

- Features are only added. With Config Drive unchecked, the create-instance payload is byte-identical to today's.
- Actions use the runner schema (`type: 'modal' | 'confirm'`, `title`/`titleKey`, `onSubmit`) and Nova/Neutron policy names.
- `@/` imports. Never import from another module's page folder.
- New strings go in `src/locales/modules/instance.{en,vi,zh}.json` (Tasks 2, 3) and `src/locales/modules/network.{en,vi,zh}.json` (Task 5). `vi` must be complete. Do not edit `src/locales/{en,vi,zh}.json`.
- Files are UTF-8 without BOM, LF. Never write them with PowerShell `Set-Content`/`Out-File`.
- `npm run lint` must stay at 0 errors and 0 warnings. `npm run format:check` must pass.
- Evacuate microversion: `2.95` on that call only. Bandwidth input in Mbps, sent as `min_kbps = Mbps × 1024`.

## Review Focus

1. A QoS policy that already has an egress **bandwidth-limit** rule and an egress **minimum-bandwidth** rule: the bandwidth-limit create/edit/delete actions must still target the bandwidth-limit rule, and the rules column must show both correctly (Task 4 test).
2. Evacuate on an instance whose host is `forced_down` but whose `state` is still `up`: this counts as down (Task 1 test).
3. Nova rejects microversion 2.95 with `406`: the action retries once at the default version and still succeeds (Task 1 test).
4. Config Drive on the bare-metal wizard: `buildIronicBody` carries `config_drive: true` the same way as `buildServerBody` (Task 3 test).
5. A lab without `minimum_bandwidth` in its rule types (or without `qos-bw-minimum-ingress`): no min-bandwidth actions, or no `ingress` option (Task 5 test).

## Execution tracks (leader orchestration)

- **Track A** (Tasks 1 → 2 → 3): `src/api/nova.js`, `src/pages/Instances/**`, `locales/modules/instance.*`.
- **Track B** (Tasks 4 → 5): `src/api/neutron.js`, `src/pages/Network/QoSPolicy/**`, `locales/modules/network.*`.
- **Task 0** runs on the lab, owned by the leader session, in parallel with both tracks.
- Track A and Track B touch disjoint files and may run in parallel worktrees. Task 6 runs after both are merged.

---

### Task 0: Lab check of minimum-bandwidth behaviour (leader, lab admin)

**Files:**
- Modify: `docs/superpowers/specs/2026-12-04-lab-supported-gaps-design.md` (record the result under section 3)

- [ ] **Step 1: Create throwaway resources** on `10.0.29.5` with `admin-openrc`: policy `tmp-minbw` with `openstack network qos rule create --type minimum-bandwidth --min-kbps 10240 --egress tmp-minbw`. Create two ports with `--qos-policy tmp-minbw`: one on `public1` (`physnet1`, flat) and one on a Geneve tenant network.
- [ ] **Step 2: Boot one `cirros` VM on each port**, wait 2 minutes, then record the `status` and `fault` of each VM.
- [ ] **Step 3: Delete everything**: both VMs, both ports, the policy. Verify with `openstack network qos policy list` (no `tmp-minbw`).
- [ ] **Step 4: Write the observed result** (ACTIVE or `NoValidHost`, per network type) into the spec, and set the exact warning text that Task 5 uses.

### Task 1: Evacuate API and pure helpers

**Files:**
- Modify: `src/api/nova.js` (next to `liveMigrateServer`, ~line 76)
- Create: `src/pages/Instances/actions/evacuate.js`
- Test: `src/api/nova.test.js`, `src/pages/Instances/actions/evacuate.test.js`

**Interfaces:**
- Produces: `novaApi.evacuateServer(id: string, body: {host?: string, adminPass?: string}, microversion = '2.95') => Promise`
- Produces (in `evacuate.js`):
  - `isComputeHostDown(services: Service[], host: string) => boolean`
  - `evacuateTargetHosts(services: Service[], currentHost: string) => string[]`
  - `buildEvacuateBody({ host?: string, adminPass?: string }) => object`
  - `submitEvacuate(api, id: string, values) => Promise<{ microversionUsed: '2.95' | 'default' }>`

  Here `Service` is an `os-services` entry `{ host, binary, state, status, forced_down }`.

- [ ] **Step 1: Write the failing tests**

`src/api/nova.test.js`, new `describe('evacuateServer')`:

```js
it('posts evacuate with microversion 2.95 headers', async () => {
  await novaApi.evacuateServer('srv-1', { host: 'lab-compute-01' });
  const [url, body, conf] = post.mock.calls.at(-1);
  expect(url).toMatch(/\/servers\/srv-1\/action$/);
  expect(body).toEqual({ evacuate: { host: 'lab-compute-01' } });
  expect(conf.headers['OpenStack-API-Version']).toBe('compute 2.95');
  expect(conf.headers['X-OpenStack-Nova-API-Version']).toBe('2.95');
});
```

`src/pages/Instances/actions/evacuate.test.js`:

```js
const svc = (host, state, extra = {}) => ({ host, binary: 'nova-compute', state, status: 'enabled', forced_down: false, ...extra });

it('host down when state is down', () => expect(isComputeHostDown([svc('c0', 'down')], 'c0')).toBe(true));
it('host down when forced_down even if state is up', () =>
  expect(isComputeHostDown([svc('c0', 'up', { forced_down: true })], 'c0')).toBe(true));
it('host up', () => expect(isComputeHostDown([svc('c0', 'up')], 'c0')).toBe(false));
it('unknown host is not down', () => expect(isComputeHostDown([svc('c1', 'down')], 'c0')).toBe(false));
it('targets exclude current, down and disabled hosts', () =>
  expect(evacuateTargetHosts([svc('c0', 'down'), svc('c1', 'up'), svc('c2', 'up', { status: 'disabled' })], 'c0')).toEqual(['c1']));
it('body omits empty fields', () => expect(buildEvacuateBody({ host: '', adminPass: '' })).toEqual({}));
it('body keeps host and password', () =>
  expect(buildEvacuateBody({ host: 'c1', adminPass: 'x' })).toEqual({ host: 'c1', adminPass: 'x' }));
it('retries once at default version on 406', async () => {
  const api = { evacuateServer: vi.fn().mockRejectedValueOnce({ response: { status: 406 } }).mockResolvedValueOnce({}) };
  await expect(submitEvacuate(api, 'srv', { host: 'c1' })).resolves.toEqual({ microversionUsed: 'default' });
  expect(api.evacuateServer.mock.calls[1][2]).toBeNull();
});
it('does not retry on other errors', async () => {
  const api = { evacuateServer: vi.fn().mockRejectedValue({ response: { status: 409 } }) };
  await expect(submitEvacuate(api, 'srv', {})).rejects.toBeTruthy();
  expect(api.evacuateServer).toHaveBeenCalledTimes(1);
});
```

- [ ] **Step 2: Run the tests and confirm they fail**

Run: `npx vitest run src/api/nova.test.js src/pages/Instances/actions/evacuate.test.js`
Expected: FAIL (`evacuateServer` is not a function; the module is not found).

- [ ] **Step 3: Implement**
  - `evacuateServer`: `microversion === null` means "no override" and uses the plain `novaConf()`. Otherwise pass `novaConf({ headers: { 'OpenStack-API-Version': \`compute ${mv}\`, 'X-OpenStack-Nova-API-Version': mv } })`.
  - `submitEvacuate`: call with `'2.95'`. On `error.response.status` of `406`, or `400` whose message mentions "version", retry once with `null`.

- [ ] **Step 4: Run the tests and confirm they pass**

Run: `npx vitest run src/api/nova.test.js src/pages/Instances/actions/evacuate.test.js`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/api/nova.js src/api/nova.test.js src/pages/Instances/actions/evacuate.js src/pages/Instances/actions/evacuate.test.js
git commit -m "feat(instances): evacuate API and host-state helpers"
```

### Task 2: Evacuate action on instance list and detail (admin)

**Files:**
- Modify: `src/pages/Instances/actions/configActions.jsx` (new `Evacuate` after `LiveMigrate`, ~line 556; add it to the returned object)
- Modify: `src/pages/Instances/actions/index.jsx` (lines 62–63, 82 and 101: add `c.Evacuate` after `c.LiveMigrate`; export `EvacuateAction = project.Evacuate` near line 158)
- Modify: `src/locales/modules/instance.{en,vi,zh}.json`

**Interfaces:**
- Consumes: the Task 1 helpers, plus `novaApi.listServicesV({ binary: 'nova-compute' })` (returns `{ services: Service[] }`).
- Produces: `Evacuate` action (`id: 'evacuate'`).

- [ ] **Step 1: Define `Evacuate`**
  - Use `define({ id: 'evacuate', type: 'modal', titleKey: 'Evacuate', buttonTextKey: 'Evacuate', adminOnly: true, policy: 'os_compute_api:os-evacuate', width: 800 })`.
  - `allowed: (item) => item.status?.toLowerCase() !== 'build' && isNotDeleting(item) && !isIronicInstance(item)`.
  - `getFormItems` is async:
    - Load the services.
    - If `!isComputeHostDown(services, item.host)`, return `[tipsAlert(t('The compute host is up; use Migrate instead'), 'error'), instanceLabel()]` plus a `__blocked` hidden marker in the default values.
    - Otherwise return the alert `t('Evacuate rebuilds the instance on another host. Use it only when its compute host is down.')`, then `instanceLabel()`, the current host label, a `host` select fed by `evacuateTargetHosts` with `t('Let the scheduler choose')` as the empty option, and an optional `adminPass` password field. The password field uses the same `instancePasswordRule` as `ChangePassword`, but is not required.
  - `onSubmit`:
    - If `values.__blocked`, throw `new Error(t('The compute host is up; use Migrate instead'))` without calling Nova (the runner shows the error).
    - Otherwise `await submitEvacuate(novaApi, item.id, values)` and return a success message: `t('Instance will be rebuilt on the new host and left in SHUTOFF state')` when `microversionUsed === '2.95'`, else `t('Evacuation started')`.
- [ ] **Step 2: Add the strings** above (plus `Evacuate`, `Let the scheduler choose`) to `instance.en.json`, `instance.vi.json` and `instance.zh.json`. vi: `Sơ tán`, `Để bộ lập lịch tự chọn`, `Host compute đang hoạt động; hãy dùng Di chuyển`, `Sơ tán sẽ dựng lại máy ảo trên host khác. Chỉ dùng khi host compute của nó đã ngừng hoạt động.`, `Máy ảo sẽ được dựng lại trên host mới và ở trạng thái SHUTOFF`, `Đã bắt đầu sơ tán`.
- [ ] **Step 3: Verify**

Run: `npm run lint && npx vitest run src/pages/Instances`
Expected: 0 errors, 0 warnings; tests PASS.

- [ ] **Step 4: Commit**

```bash
git add src/pages/Instances/actions/configActions.jsx src/pages/Instances/actions/index.jsx src/locales/modules/instance.*.json
git commit -m "feat(instances): evacuate action for instances on a down host"
```

### Task 3: Config Drive in the create wizards and detail page

**Files:**
- Modify: `src/pages/Instances/Create/utils.js` (`buildServerBody` ~line 504, `buildIronicBody` ~line 568)
- Modify: `src/pages/Instances/Create/steps/SystemStep.jsx` (inside the `more` block, after `userData`, ~line 381; default `configDrive: false` in `getSystemDefaults`)
- Modify: `src/pages/Instances/resources.jsx` (~line 370: map `configDrive`)
- Modify: `src/pages/Instances/InstanceDetail.jsx` (next to "SSH Keypair", ~line 1224)
- Modify: `src/locales/modules/instance.{en,vi,zh}.json`
- Test: `src/pages/Instances/Create/utils.test.js` (new)

**Interfaces:**
- Produces: form value `configDrive: boolean`; server body key `config_drive: true` only when checked; row field `configDrive: boolean`.

- [ ] **Step 1: Write the failing tests** in `utils.test.js`. Mock `@/store/authStore` and stub `globalThis.localStorage` as in `src/api/endpoints.test.js`. Build a minimal values fixture for a keypair login with one network.

```js
it('adds config_drive when checked', () => expect(buildServerBody({ ...base, configDrive: true }).body.server.config_drive).toBe(true));
it('payload unchanged when unchecked', () => expect('config_drive' in buildServerBody(base).body.server).toBe(false));
it('ironic adds config_drive when checked', () => expect(buildIronicBody({ ...ironicBase, configDrive: true }).body.server.config_drive).toBe(true));
it('ironic unchanged when unchecked', () => expect('config_drive' in buildIronicBody(ironicBase).body.server).toBe(false));
it('maps config_drive "True" to configDrive true', () => expect(toInstanceRow({ config_drive: 'True' }).configDrive).toBe(true));
it('maps empty config_drive to false', () => expect(toInstanceRow({ config_drive: '' }).configDrive).toBe(false));
```

Use the real row mapper exported from `resources.jsx`: check its name at ~line 360 and import that instead of `toInstanceRow` if it differs.

- [ ] **Step 2: Run the tests and confirm they fail**

Run: `npx vitest run src/pages/Instances/Create/utils.test.js`
Expected: FAIL on the `config_drive` assertions.

- [ ] **Step 3: Implement**
  - In both builders: `if (values.configDrive) server.config_drive = true;`.
  - In the row mapper: `configDrive: srv.config_drive === true || String(srv.config_drive).toLowerCase() === 'true'`.
  - In `SystemStep`: `<Form.Item name="configDrive" valuePropName="checked" label={t('Config Drive')} extra={t('Exposes metadata and user data as a read-only disk, for images without a metadata service')}><Checkbox>{t('Enable config drive')}</Checkbox></Form.Item>`.
  - In the detail page: `<Descriptions.Item label={t('Config Drive')}>{instance.configDrive ? t('Yes') : t('No')}</Descriptions.Item>`.
- [ ] **Step 4: Add the locale strings.** vi: `Config Drive` (keep as is), `Bật config drive`, `Đưa metadata và user data vào máy ảo dưới dạng ổ đĩa chỉ đọc, dùng cho image không có metadata service`.
- [ ] **Step 5: Run the tests and lint**

Run: `npx vitest run src/pages/Instances && npm run lint`
Expected: PASS; 0 errors, 0 warnings.

- [ ] **Step 6: Commit**

```bash
git add src/pages/Instances src/locales/modules/instance.*.json
git commit -m "feat(instances): config drive option in create wizards and detail"
```

### Task 4: QoS rule helpers match on rule type (bug fix before the new rule)

**Files:**
- Modify: `src/pages/Network/QoSPolicy/helpers.jsx` (`getRuleValue` lines 26–37; `allowed` in `createBandwidthLimitRuleAction` ~302, `editBandwidthRuleAction` ~342, `deleteBandwidthRuleAction` ~374)
- Test: `src/pages/Network/QoSPolicy/helpers.test.js` (new)

**Interfaces:**
- Produces: `hasBandwidthRule(item, direction: 'egress' | 'ingress') => boolean` (exported); `getRuleValue(rule)` handles `type === 'minimum_bandwidth'`.

- [ ] **Step 1: Write the failing tests**

```js
const policy = { id: 'p', rules: [
  { id: 'r1', type: 'minimum_bandwidth', direction: 'egress', min_kbps: 10240 },
  { id: 'r2', type: 'bandwidth_limit', direction: 'ingress', max_kbps: 2048, max_burst_kbps: 1024 },
] };
it('min-bw egress does not count as a bandwidth-limit egress rule', () => expect(hasBandwidthRule(policy, 'egress')).toBe(false));
it('create bandwidth-limit still allowed with only ingress limit + egress min-bw', () =>
  expect(createBandwidthLimitRuleAction().allowed(policy)).toBe(true));
it('edit/delete egress limit hidden when only min-bw egress exists', () => {
  expect(editBandwidthEgressRuleAction().allowed(policy)).toBe(false);
  expect(deleteBandwidthEgressRuleAction().allowed(policy)).toBe(false);
});
it('formats min-bw rule in Mbps', () => expect(getRuleValue(policy.rules[0])).toContain('10 Mbps'));
```

Mock `@/core/i18n` so that `t` returns its key.

- [ ] **Step 2: Run the tests and confirm they fail**

Run: `npx vitest run src/pages/Network/QoSPolicy/helpers.test.js`
Expected: FAIL (`hasBandwidthRule` is undefined; the egress assertions are wrong).

- [ ] **Step 3: Implement**
  - `hasBandwidthRule` filters `type === 'bandwidth_limit'`.
  - The three `allowed` checks use it.
  - `getRuleValue` returns `` `${t('Minimum Bandwidth')} ${t(rule.direction === 'ingress' ? 'Ingress' : 'Egress')}: ${rule.min_kbps / 1024} Mbps` `` for `minimum_bandwidth`. The existing branches are unchanged.
- [ ] **Step 4: Run the tests and confirm they pass**

Run: `npx vitest run src/pages/Network/QoSPolicy/helpers.test.js`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/pages/Network/QoSPolicy/helpers.jsx src/pages/Network/QoSPolicy/helpers.test.js
git commit -m "fix(qos): bandwidth-limit rule actions match on rule type"
```

### Task 5: Minimum-bandwidth rule actions, capability gating, detail card

**Files:**
- Modify: `src/api/neutron.js` (next to `createBandwidthLimitRule`, ~line 179)
- Modify: `src/pages/Network/QoSPolicy/helpers.jsx`
- Modify: `src/pages/Network/QoSPolicy/QosPolicyDetail.jsx` (`RulesTab`, lines 27–40)
- Modify: `src/locales/modules/network.{en,vi,zh}.json`
- Test: `src/pages/Network/QoSPolicy/helpers.test.js`

**Interfaces:**
- Consumes: `hasBandwidthRule` and `getRuleValue` from Task 4. Warning text from Task 0.
- Produces:
  - `neutronApi.listQosRuleTypes()` → `GET /qos/rule-types`
  - `neutronApi.createMinimumBandwidthRule(id, body)`, `updateMinimumBandwidthRule(id, ruleId, body)`, `deleteMinimumBandwidthRule(id, ruleId)` on `/qos/policies/{id}/minimum_bandwidth_rules`
  - In `helpers.jsx`:
    - `loadQosCapabilities() => Promise<{ minBandwidth: boolean, minBandwidthIngress: boolean }>` (cached per page load; `listExtensions` alias `qos-bw-minimum-ingress`)
    - `qosCapabilities() => { minBandwidth, minBandwidthIngress }` (sync read of the cache, both `false` before load)
    - `findMinBandwidthRule(item, direction)`
    - `createMinimumBandwidthRuleAction()`, `editMinimumBandwidthRuleAction(direction)`, `deleteMinimumBandwidthRuleAction(direction)`

- [ ] **Step 1: Write the failing tests** (append to `helpers.test.js`, mocking `@/api/neutron`):

```js
it('no min-bw actions before capabilities load', () => expect(createMinimumBandwidthRuleAction().allowed(policy)).toBe(false));
it('create allowed when supported and a direction is free', async () => {
  neutronApi.listQosRuleTypes.mockResolvedValue({ rule_types: [{ type: 'minimum_bandwidth' }] });
  neutronApi.listExtensions.mockResolvedValue({ extensions: [{ alias: 'qos-bw-minimum-ingress' }] });
  await loadQosCapabilities();
  expect(createMinimumBandwidthRuleAction().allowed(policy)).toBe(true);
});
it('direction options exclude ingress without the extension', async () => { /* extensions: [] -> options = ['egress'] */ });
it('create sends min_kbps = Mbps x 1024', async () => {
  await createMinimumBandwidthRuleAction().onSubmit({ min_kbps: 10, direction: 'egress' }, policy);
  expect(neutronApi.createMinimumBandwidthRule).toHaveBeenCalledWith('p', { minimum_bandwidth_rule: { min_kbps: 10240, direction: 'egress' } });
});
it('edit targets the min-bw rule, not the bandwidth-limit rule', async () => {
  await editMinimumBandwidthRuleAction('egress').onSubmit({ min_kbps: 20 }, policy);
  expect(neutronApi.updateMinimumBandwidthRule).toHaveBeenCalledWith('p', 'r1', { minimum_bandwidth_rule: { min_kbps: 20480 } });
});
```

- [ ] **Step 2: Run the tests and confirm they fail**

Run: `npx vitest run src/pages/Network/QoSPolicy/helpers.test.js`
Expected: FAIL (the new exports are undefined).

- [ ] **Step 3: Implement the API helpers and the actions**
  - Policies: `create_policy_minimum_bandwidth_rule` / `update_policy_minimum_bandwidth_rule` / `delete_policy_minimum_bandwidth_rule`.
  - The create form uses `typeLabel(t('QoS Minimum Bandwidth'))`, a `min_kbps` field rendered with `SliderInput` (Mbps, 1–10000, default 1), and a `direction` select built from the capabilities.
  - Show the warning alert from Task 0 in the create and edit forms (`tipsAlert` style, `type: 'warning'`).
  - `allowed`: create needs `qosCapabilities().minBandwidth` and a free direction among those offered; edit and delete need an existing rule in that direction.
- [ ] **Step 4: Wire it in**
  - Call `await loadQosCapabilities()` at the start of `fetchQosPoliciesPage` and `fetchQosPolicyDetail`.
  - Add the five min-bw actions to `qosRowActions` after the bandwidth-limit ones, for project and admin pages.
  - In `RulesTab`, add `DetailCard`s "Minimum Bandwidth Egress"/"Minimum Bandwidth Ingress" (value in Mbps) when the rule exists, plus the warning text when either exists.
- [ ] **Step 5: Add the locale strings** to `network.{en,vi,zh}.json`. vi: `Băng thông tối thiểu`, `QoS băng thông tối thiểu`, `Tạo rule băng thông tối thiểu`, `Sửa rule băng thông tối thiểu`, `Xóa rule băng thông tối thiểu`, plus the warning translated in full.
- [ ] **Step 6: Run the tests and lint**

Run: `npx vitest run src/pages/Network/QoSPolicy && npm run lint`
Expected: PASS; 0 errors, 0 warnings.

- [ ] **Step 7: Commit**

```bash
git add src/api/neutron.js src/pages/Network/QoSPolicy src/locales/modules/network.*.json
git commit -m "feat(qos): minimum bandwidth rule with capability gating and warning"
```

### Task 6: Whole-branch verification and lab smoke

**Files:** none (verification only)

- [ ] **Step 1: Run the full checks**

Run: `npm run lint && npm run format:check && npm test`
Expected: 0 errors, 0 warnings; format clean; all tests PASS.

- [ ] **Step 2: Build and run the smoke script**

```bash
npx vite build --outDir .build-labgaps --emptyOutDir
npx vite preview --outDir .build-labgaps --port 4710 --strictPort
MSYS_NO_PATHCONV=1 SMOKE_PORT=4710 node scripts/smoke.mjs /compute/instance /compute/instance-admin /compute/instance/create /network/qos-policy /network/qos-policy-admin
```

Expected: OK for every path. Afterwards delete `.build-labgaps`.

- [ ] **Step 3: Manual check on `npm run dev`** (lab API) as admin:
  - Create an instance with Config Drive checked, and confirm `config_drive: true` in the request.
  - Open Evacuate on a running instance and confirm the "host is up" block.
  - Create, edit and delete a min-bandwidth rule on a throwaway policy, and confirm the bandwidth-limit actions are unaffected.
  - Delete the throwaway resources.
- [ ] **Step 4: Report the results to the leader.** Deploying with `deploy/redeploy.sh console` is the user's call.
