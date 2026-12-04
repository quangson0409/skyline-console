# VM Live Monitor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a `Monitor` tab to the instance detail page. It shows live (5 s) CPU, disk and network data from Nova
diagnostics, memory and 1h/6h/24h/7d history from Prometheus, and works for every user who can see the VM.

**Architecture:**
- Pure logic lives in `src/utils/` and is unit-tested:
  - rates from diagnostics counters
  - disk and port matching
  - PromQL builders
  - a non-overlapping poller
- A thin hook (`src/hooks/useVmLiveMetrics.js`) wires the poller to React.
- `MonitorTab.jsx` renders with chart primitives moved to `src/components/charts/`.

**Tech Stack:**
- React 18, antd 5, Vite 5, plain JS.
- Vitest 2 (node environment, no DOM testing library).
- The existing SVG `LineChart`.

**Spec:** `docs/superpowers/specs/2026-12-04-vm-live-monitor-design.md` (read it before any task).

## Global Constraints

- Follow `CLAUDE.md` and `docs/PORTING.md`. Use the `@/` alias. Never import from another module's page folder.
- Prometheus queries always filter `job="libvirt_exporter"` and join
  `libvirt_domain_openstack_info{job="libvirt_exporter", instance_id="<uuid>"}` on `(domain, compute_host)` with
  `group_left(instance_id, project_id)`.
- Only a UUID validated by `/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i` is put into PromQL.
- Live poll every 5000 ms, never overlapping. Memory poll every 60000 ms. Buffer of 120 points.
- History: `1h` step 15, `6h` step 60, `24h` step 300, `7d` step 1800 (seconds).
- Do not gate on `checkActionPolicy`. A 403 switches to fallback; a 409 means "VM is not running" and stops polling.
- Put new strings in `src/locales/modules/instance.{en,vi,zh}.json`. Keep `vi` complete. Never edit `src/locales/{en,vi,zh}.json`.
- Files must be UTF-8 without BOM, with LF line endings. Never write them with PowerShell `Set-Content`.
- `npm test`, `npm run lint` (0 errors, 0 warnings) and `npm run format:check` must pass after every task.
- Do not commit. The orchestrator commits.

## Review Focus

1. VM reboot or live migration resets counters between two samples. Expect no negative or huge spike; that
   point is skipped. (Task 2 test `skips a series whose counter went backwards`.)
2. A VM with a config drive has more diagnostics disks than volumes. Expect the extra disk labelled `Disk 2`, never
   a volume name. (Task 2 test `labels an unmatched disk Disk N`.)
3. A slow Nova (response > 5 s) must not stack requests. Expect the next poll to start only after the previous one
   resolves. (Task 4 test `never overlaps`.)
4. The user switches the browser tab away or leaves the page. Expect no further diagnostics calls. (Task 4 tests
   `pauses while paused() is true` and `stop() cancels the pending timer`.)
5. Prometheus returns both scrape jobs or no `project_id`. Expect builders to always include the job filter and the
   join. (Task 3 test `every query filters the job and joins openstack_info`.)

---

### Task 1: Shared chart primitives

**Files:**
- Create: `src/components/charts/LineChart.jsx`, `src/components/charts/format.js`, `src/components/charts/index.js`
- Modify: `src/pages/Monitor/charts.jsx` (import and re-export `LineChart`, `useSeriesColors`); `src/pages/Monitor/lib.js` (re-export `formatTick`, `formatFullTime` from the new file)
- Test: `src/components/charts/format.test.js`

**Interfaces:**
- Produces:
  - `LineChart({ data: Array<{type: string, x: number /* unix s */, y: number}>, height?, yFormatter?, spanMs?, xFormatter?, tooltipXFormatter? })`
  - `useSeriesColors(): string[]`
  - `formatTick(sec, spanMs): string`
  - `formatFullTime(sec): string`

  All of them are exported from `@/components/charts`.

- [ ] **Step 1: Write the failing test.** Name it `format.test.js › formatTick and formatFullTime keep the Monitor Center output`. It asserts that the new functions return exactly what `@/pages/Monitor/lib` returned before, for `sec = 1796350830` with `spanMs` 3600000 and 7*86400000.
- [ ] **Step 2: Run it.** `npx vitest run src/components/charts/format.test.js` should FAIL (module not found).
- [ ] **Step 3: Move the code.**
  - Move `formatTick` / `formatFullTime` into `format.js` unchanged.
  - Move `LineChart`, `useSeriesColors` and their private helpers (`useWidth`, `niceMax`, `defaultFormat`, the series palettes) into `LineChart.jsx` unchanged.
  - Keep re-exports at the old paths so every Monitor Center import still resolves.
- [ ] **Step 4: Verify.**
  - The test passes and `npm test`, `npm run lint` and `npm run format:check` pass.
  - Smoke with `/monitor-center/overview-admin` still reports OK (build to `.build-t1`, then preview, then `scripts/smoke.mjs`, then delete `.build-t1`).

### Task 2: Diagnostics rates and matching (`src/utils/vmMetrics.js`)

**Files:**
- Create: `src/utils/vmMetrics.js`
- Test: `src/utils/vmMetrics.test.js`
- Modify: none in Topology. Import `nicCounters` only if you move it to `src/utils/` and re-export it from `probeTelemetry.js`.

**Interfaces:**
- Produces:
  - `diagRates(prev, cur, elapsedSec)` returns
    `{ cpuPercent: number|null, disks: Array<{index, readBps, writeBps, readIops, writeIops}>, nics: Array<{mac, rxBps, txBps, rxPps, txPps, rxDropPs, txDropPs, rxErrPs, txErrPs}> }`.
    - `prev` and `cur` are raw diagnostics objects in the 2.48 format (see the spec sample).
    - It returns `null` when `prev` is missing.
    - A field whose counter went backwards is `null`.
    - Bps here means bits per second for NICs and bytes per second for disks. Name the fields exactly as listed.
  - `createBuffer(max = 120)` returns `{ push(sample), points(): sample[] }`.
  - `matchDisks(liveDisks, promTotals)` returns `string[]` labels.
    - `liveDisks` is `disk_details`.
    - `promTotals` is `Array<{device, readBytes, writeBytes}>`.
    - For each live disk index, pick the device with the largest `readBytes + writeBytes` that is ≤ the live total and not used yet. Otherwise use `` `Disk ${index + 1}` ``.
  - `portForTap(ports, tapDevice)` returns the port or `null`. The match is `port.id.startsWith(tapDevice.slice(3))`.
  - `portForMac(ports, mac)` returns the port or `null`. The match is case-insensitive.

- [ ] **Step 1: Write the failing tests.**
  - `diagRates computes CPU % from cpu_details time`: 1 vCPU, Δtime 2.5e9 ns over 5 s gives 50. 2 vCPUs, Δ 2.5e9 per vCPU over 5 s gives 50. The result is clamped to 0-100.
  - `diagRates computes per-disk bytes/s and IOPS`: Δread_bytes 5_000_000 over 5 s gives `readBps` 1_000_000. Δread_requests 50 gives `readIops` 10.
  - `diagRates computes per-NIC bits/s keyed by mac`: Δrx_octets 625_000 over 5 s gives `rxBps` 1_000_000.
  - `skips a series whose counter went backwards`: `cur.rx_octets < prev.rx_octets` gives `rxBps === null`, and the other NIC fields are still computed.
  - `returns null without a previous sample`.
  - `createBuffer keeps the last 120 samples`.
  - `matchDisks matches by cumulative totals`: live `[{read 300, write 0}, {read 100, write 0}]` and prom `[{vda, 290, 0}, {hda, 100, 0}]` give `['vda', 'hda']`.
  - `labels an unmatched disk Disk N`: prom has only `vda` and live has 2 disks, so the result is `['vda', 'Disk 2']`.
  - `portForTap maps tap926d25e7-59 to the port whose id starts with 926d25e7-59`.
  - `portForMac matches case-insensitively`.
- [ ] **Step 2: Run them.** `npx vitest run src/utils/vmMetrics.test.js` should FAIL.
- [ ] **Step 3: Implement the functions** with the signatures above.
- [ ] **Step 4: Verify.** The tests pass and `npm test`, lint and format pass.

### Task 3: PromQL builders (`src/utils/vmPromql.js`)

**Files:**
- Create: `src/utils/vmPromql.js`
- Test: `src/utils/vmPromql.test.js`

**Interfaces:**
- Produces:
  - `isUuid(s): boolean`
  - `HISTORY_RANGES = { '1h': {seconds: 3600, step: 15}, '6h': {seconds: 21600, step: 60}, '24h': {seconds: 86400, step: 300}, '7d': {seconds: 604800, step: 1800} }`
  - `vmQueries(uuid)` throws `Error('invalid instance id')` when `!isUuid(uuid)`. Otherwise it returns PromQL strings under these keys:
    - `cpuPercent` (rate of `libvirt_domain_info_cpu_time_seconds_total`[5m] / `libvirt_domain_info_virtual_cpus` * 100)
    - `memUsedPercent`, `memUsableBytes`, `memMaxBytes`, `memUsageBytesFallback`, `memMaxBytesFallback`
    - `diskReadBps`, `diskWriteBps`, `diskReadIops`, `diskWriteIops`, `diskReadTotal`, `diskWriteTotal` (the totals are raw counters, used by `matchDisks`)
    - `netRxBps`, `netTxBps` (bits: `* 8`), `netRxPps`, `netTxPps`, `netRxDropPs`, `netTxDropPs`, `netRxErrPs`, `netTxErrPs`

    Rates use `[5m]`.

- [ ] **Step 1: Write the failing tests.**
  - `rejects a non-uuid`: `../x`, `"a\" or 1"` and an empty string all throw.
  - `every query filters the job and joins openstack_info`: each value contains `job="libvirt_exporter"` at least twice, plus `group_left(instance_id, project_id)` and `instance_id="<the uuid>"`.
  - `net bps are bits`: `netRxBps` contains `* 8`.
  - `HISTORY_RANGES steps match the spec`.
- [ ] **Step 2: Run them.** `npx vitest run src/utils/vmPromql.test.js` should FAIL.
- [ ] **Step 3: Implement** with a private `joinInfo(expr, uuid)` helper that builds the join in one place.
- [ ] **Step 4: Verify.** The tests pass and `npm test`, lint and format pass.

### Task 4: Poller and live hook

**Files:**
- Create: `src/utils/poller.js`, `src/hooks/useVmLiveMetrics.js`
- Test: `src/utils/poller.test.js`

**Interfaces:**
- Consumes: `diagRates`, `createBuffer` (Task 2); `novaApi.getServerDiagnostics(id)` (`src/api/nova.js`).
- Produces:
  - `createPoller({ run: () => Promise<any>, intervalMs, paused: () => boolean, onResult(value), onError(err) })` returns `{ start(), stop() }`.
    - Each run is scheduled `intervalMs` after the previous one settles.
    - When `paused()` returns true at fire time, the poller skips the run and reschedules.
  - `useVmLiveMetrics({ serverId, enabled })` returns `{ mode: 'live'|'fallback'|'stopped', reason: null|'forbidden'|'not_running'|'errors', points: Array<{t: number /* unix s */, ...diagRates result}>, latest, raw }`.
    - It pauses while `document.hidden`.
    - After 3 consecutive non-409 errors it sets `mode: 'fallback', reason: 'errors'`.
    - A 403 sets `mode: 'fallback', reason: 'forbidden'`.
    - A 409 sets `mode: 'stopped', reason: 'not_running'`.
    - It stops on unmount and when `enabled` becomes false.

- [ ] **Step 1: Write the failing tests** with `vi.useFakeTimers()`.
  - `never overlaps`: `run` resolves after 12 s while `intervalMs` is 5 s. After advancing 30 s, `run` has been called 3 times or fewer, never twice concurrently. Track that with an in-flight counter whose maximum stays at 1.
  - `pauses while paused() is true`.
  - `stop() cancels the pending timer`: no calls after `stop()`.
  - `reports errors through onError and keeps polling`.
- [ ] **Step 2: Run them.** `npx vitest run src/utils/poller.test.js` should FAIL.
- [ ] **Step 3: Implement `createPoller`.** Then implement the hook on top of it.
  - Use `visibilitychange` for `document.hidden`.
  - Read the HTTP status from the axios error (`err.response?.status`, or the shape `src/api/client.js` rejects with; check there).
- [ ] **Step 4: Verify.** The tests pass and `npm test`, lint and format pass.

### Task 5: Monitor tab

**Files:**
- Create: `src/pages/Instances/detail/MonitorTab.jsx`
- Modify:
  - `src/pages/Instances/InstanceDetail.jsx`: add an item `{ key: 'monitor', label: t('Monitor'), children: activeTab === 'monitor' ? <MonitorTab item={actionItem} ports={ports} /> : null }`, shown when `!ironic`.
  - The locale module files.
  - `docs/PORT_AUDIT.md`: add 2 notes, the `label_replace` known risk and the Packet Probe query gap (both from the spec).
- Test: smoke only (no DOM test library). The logic is covered by Tasks 2-4.

**Interfaces:**
- Consumes: everything above; `monitorApi.query`, `monitorApi.queryRange` (`src/api/monitor.js`).
- Behaviour, as in the spec "Layout" and "Live mode" sections:
  - A segmented control: `Live`, `1h`, `6h`, `24h`, `7d`. Default is `Live` when `item.status === 'ACTIVE'`, otherwise `1h`.
  - Pause/Resume in live mode.
  - Stat cards: CPU %, Memory (used / max, captioned "Updated every 60 s"), Disk R/W, Network ↓/↑.
  - Charts:
    - CPU %
    - Memory
    - Disk throughput per disk (labels from `matchDisks`, using `diskReadTotal`/`diskWriteTotal` fetched once on mount)
    - Disk IOPS
    - Network bps per NIC (label: port name, or the first fixed IP, or the MAC/tap, via `portForMac`/`portForTap`)
    - A drops/errors table
  - Inline antd `Alert`s:
    - fallback `forbidden`/`errors`: "Live (5 s) is not available; showing 60 s data"
    - `not_running`: "VM is not running"
  - Fallback mode: refresh the latest values from Prometheus `/query` every 60 s.
  - History: `queryRange(q, now - seconds, now, step)` for each needed key. Parse with `resultOf` from `@/pages/Monitor/lib`, or better, move `resultOf` into `src/components/charts/format.js` in this task and import it from there (no page-folder import).

- [ ] **Step 1: Implement `MonitorTab.jsx`** and register the tab.
- [ ] **Step 2: Add the i18n strings** (`en`, `vi`, `zh`).
- [ ] **Step 3: Add the 2 notes** to `docs/PORT_AUDIT.md`.
- [ ] **Step 4: Verify.** `npm test`, lint and format pass. Smoke `/compute/instance/detail/<any-id>?tab=monitor` and `/compute/instance-admin/detail/<any-id>?tab=monitor`, each with `h1.page-title` present (build to `.build-t5`; delete it afterwards).

---

## Orchestrator-only steps (not for builder agents)

1. After Tasks 1-5, review the whole diff, then commit.
2. Apply the lab policy: `/etc/kolla/config/nova/policy.yaml` gets `"os_compute_api:os-server-diagnostics": "rule:project_member_or_admin"`, then run `kolla-ansible reconfigure -i /etc/kolla/multinode --tags nova`.
3. Do a read-only real-lab check (admin and a project user):
   - web live rates within ±10% of the raw diagnostics deltas;
   - memory and history equal to Prometheus;
   - no doubled series;
   - polling stops when the tab is hidden;
   - another project's VM is denied.
4. Run the security review, then deploy the console.
