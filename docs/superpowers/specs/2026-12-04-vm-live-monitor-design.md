# VM live monitor (instance detail "Monitor" tab)

Date: 2026-12-04. Status: approved by the user (approach C, Nova policy change allowed).

## Intent

Every user can watch live usage of the VMs they manage, the way Proxmox shows a VM summary: CPU, memory, disk and
network, updated every few seconds, with history behind it. Today the instance detail page has no monitoring at
all; admins have only host-level charts in Monitor Center.

## Goals

- A `Monitor` tab on the instance detail page (`?tab=monitor`), on both project (`/compute/instance/detail/:id`)
  and admin (`/compute/instance-admin/detail/:id`) routes.
- Live mode: refresh every 5 s for any user who can see the VM (project member or admin).
- History mode: 1h / 6h / 24h / 7d from Prometheus.
- Per-device detail: each disk and each NIC separately, NICs labelled with their port/IP/network.

## Non-goals

- Guest-internal metrics (processes, filesystem usage inside the VM): no guest agent work.
- Alerts, thresholds, notifications.
- A fleet-wide "all my VMs" dashboard. One VM per page only.
- Changing Monitor Center pages.

## Anti-goals (a failure even if it "works")

- A user sees metrics of a VM outside their project.
- Duplicated or doubled numbers (see the two-job issue below).
- The tab keeps polling Nova when the tab or the browser tab is hidden, or after leaving the page.
- Breaking existing tabs, legacy `?tab=` keys, or the page layout.

## Facts checked on the lab (2026-12-04)

Data sources:
1. **Nova server diagnostics**: `GET /servers/{id}/diagnostics`, sent with compute 2.79 via
   `novaApi.getServerDiagnostics` (`src/api/nova.js:92`).
   - It answers in about 0.9 s and returns 409 when the VM is not running.
   - Sample (2.48+ format):
     `{state, uptime, num_cpus, num_nics, num_disks, cpu_details:[{id, time(ns), utilisation:null}],
     disk_details:[{read_bytes, read_requests, write_bytes, write_requests, errors_count}],
     nic_details:[{mac_address, rx_octets, rx_packets, rx_errors, rx_drop, tx_octets, tx_packets, tx_errors, tx_drop}],
     memory_details:{maximum, used}}`.
   - Every counter is cumulative.
   - `memory_details` is in whole GiB (a 2 GiB VM reports used 2 / maximum 2), so it is useless for a chart.
   - `disk_details` carries no device name; the order follows the libvirt disk order.
   - Default policy is admin only.
2. **Prometheus** through the Skyline proxy (`src/api/monitor.js`: `/query`, `/query_range`).
   - `libvirt_exporter` runs on all 3 computes and exposes 61 `libvirt_domain_*` metrics.
   - Scrape interval is 60 s.
   - Every exporter is scraped by TWO jobs, `libvirt_exporter` and `watcher_libvirt_metrics`. Every query MUST
     filter `job="libvirt_exporter"`.
   - `libvirt_domain_openstack_info{instance_id, project_id, domain, compute_host, ...}` maps a libvirt domain to the
     Nova instance. The other metrics carry only `domain` and `compute_host`, plus `target_device` for
     disks and NICs.
   - The Skyline proxy filters results for non-admins: it keeps only series whose `project_id` label equals the
     user's project (`skyline_apiserver/api/v1/prometheus.py`). So every query must carry `project_id` in its result,
     joined from `libvirt_domain_openstack_info`.
3. **Nova policy file**: none exists today. `/etc/kolla/config/nova/` has no policy.yaml.

## Approaches considered

- A. Prometheus only. Every user, history included, but 60 s resolution: not live. Rejected as the only source.
- B. Nova diagnostics only. Live at 5 s, but no history and admin only by default. Rejected as the only source.
- **C. Chosen: hybrid.** Live from Nova diagnostics, with the policy opened to project members. History, and live
  memory, from Prometheus. Falls back to Prometheus when diagnostics is denied or fails.

## Design

### Live mode (default when the VM is ACTIVE)

- Poll `getServerDiagnostics(id)` every 5 s. Never overlap: wait for the response before scheduling the next poll.
- Pause when `document.hidden`, when the Monitor tab is not active, when the user presses Pause, or when the VM
  is not ACTIVE. Resume on return.
- Rates come from consecutive samples, `delta / elapsed seconds`, using the client receive time.
  - A counter that went backwards (VM reboot or migration) resets that series: emit no point.
  - CPU % = `sum(delta cpu_details[].time ns) / (elapsed_ns * num_cpus) * 100`, clamped to 0-100.
  - Disk: read/write bytes per second and IOPS per disk index.
  - NIC: rx/tx bits per second, packets per second, and drops and errors per second, per MAC.
- Keep a rolling buffer of the last 10 minutes (120 points) in memory only.
- Memory: diagnostics memory is too coarse. In live mode, poll Prometheus `/query` every 60 s for:
  - `libvirt_domain_memory_stats_used_percent`
  - `libvirt_domain_memory_stats_usable_bytes`
  - `libvirt_domain_memory_stats_maximum_bytes`
  - fallback `libvirt_domain_info_memory_usage_bytes` / `libvirt_domain_info_maximum_memory_bytes`

  Label the memory card "updated every 60 s".
- Fallback: when diagnostics answers 403 (policy), or fails 3 times in a row, switch the whole tab to Prometheus at
  60 s and show an inline notice "Live (5 s) is not available; showing 60 s data".
  - A 409 (not running) shows "VM is not running" and stops polling.

### History mode (1h / 6h / 24h / 7d)

- `query_range` with step 15 s / 60 s / 300 s / 1800 s.
- Every query uses this join (illustration; the builder may adjust):
  `rate(libvirt_domain_block_stats_read_bytes_total{job="libvirt_exporter"}[5m])
   * on(domain, compute_host) group_left(instance_id, project_id)
   libvirt_domain_openstack_info{job="libvirt_exporter", instance_id="<uuid>"}`.
- CPU % = `rate(libvirt_domain_info_cpu_time_seconds_total[5m]) / libvirt_domain_info_virtual_cpus * 100`, joined the
  same way.
- Disk series are keyed by `target_device` (vda, vdb...). NIC series are keyed by `target_device` (tapXXXXXXXX-XX).
  - Map a tap name to its port: a Neutron port id starts with the 11 characters after `tap`.
  - Show port name, IP and network. `InstanceDetail.jsx` already loads the ports
    (`neutronApi.listPorts({ device_id })`, `ports` state); pass `ports` to the Monitor tab as a prop.
  - Live NICs are keyed by MAC; match them to ports by `mac_address`.
- Live disk labels:
  - Diagnostics disks have no names. The config drive, ephemeral and swap are disks too, so the volume list cannot
    be used.
  - Match each diagnostics disk to a Prometheus `target_device` by cumulative counters. Prometheus is at most 60 s
    behind, so pick the device whose `read_bytes` + `write_bytes` totals are closest without exceeding the live
    values.
  - Label it "Disk N" when there is no unambiguous match.
  - Never label a disk with a volume name it was not matched to.

### Layout

```
[Live ● 5s] [1h] [6h] [24h] [7d]                                  [Pause]
┌ CPU 23% ┐ ┌ Memory 1.2 / 2 GiB ┐ ┌ Disk R/W 1.1 / 0.3 MB/s ┐ ┌ Net ↓2.4 ↑0.8 Mbps ┐
 CPU %  (line)                      Memory used / usable (line)
 Disk throughput + IOPS, one series per disk (vda, vdb)
 Network bps + pps, one series per NIC (port name / IP), drops+errors as a small table
```

The UI follows existing patterns: antd 5, theme tokens, light and dark mode, and the empty and error states of
other tabs.

### Code placement (project rules: never import another module's page folder)

- Move the chart primitives used here (`LineChart`, `useSeriesColors`) from `src/pages/Monitor/charts.jsx` into the
  new folder `src/components/charts/`.
  - Move `formatTick` / `formatFullTime` from `src/pages/Monitor/lib.js` with them, into for example
    `src/components/charts/format.js`.
  - The shared component must not import from a page folder.
  - Re-export everything from the old locations so Monitor Center is unchanged.
- Pure logic, with unit tests:
  - `src/utils/vmMetrics.js`: diagnostics to rates, counter reset, CPU %, buffer.
  - The PromQL builders.
  - Tap-to-port mapping.
  - Reuse or move helpers from `src/pages/Network/Topology/probeTelemetry.js` into shared code instead of
    duplicating them.
- The polling hook goes in `src/hooks/useVmLiveMetrics.js`, with visibility pause, no overlap and cleanup on unmount.
- `src/pages/Instances/detail/MonitorTab.jsx`, added as an item in `InstanceDetail.jsx`'s tabs `items` array, with
  key `monitor`.
  - Hide the tab for ironic (bare metal) instances (`isIronicInstance`).
  - Mount the tab content only while it is active, so it cannot poll in the background.
- Policy gating: do NOT gate the tab or the live mode on the console policy layer (`checkActionPolicy`). Skyline's
  `/policies` copy of the Nova rules does not know the lab override. Always try diagnostics, and fall back on
  403.
- `src/utils/` is a new folder.
- i18n: new strings in `src/locales/modules/<module>.{en,vi,zh}.json`; `vi` complete.

### Lab change (approved by the user; done by the orchestrator, not by builder agents)

- Lab runs Nova 33.0.3 (`openstack_release: "2026.1"`). Its defaults are:
  - `os-server-diagnostics: rule:context_is_admin`
  - `project_member_or_admin: rule:project_member_api or rule:context_is_admin`
  - `project_member_api: role:member and project_id:%(project_id)s`
- Create `/etc/kolla/config/nova/policy.yaml` with
  `"os_compute_api:os-server-diagnostics": "rule:project_member_or_admin"`.
  - Do NOT use `project_member_api` alone: it would lock admins out of other projects' VMs.
  - Project readers (reader role only) stay on the 60 s fallback by design.
- Run `kolla-ansible reconfigure -i /etc/kolla/multinode --tags nova`. This restarts the Nova API services.
- Verify: a project member can read diagnostics of their own VM, and gets 403 or 404 for a VM of another project.
- Optional, NOT in this scope: lower the libvirt scrape interval to 15 s.

## Known gap, recorded but not fixed here

The Packet Probe fallback (`src/pages/Network/Topology/PacketProbeModal.jsx:154-157`) has a bad query:
- It filters libvirt metrics by `instance_id`, which those series do not carry.
- It has no job filter.

So it returns nothing or doubled values. Record it in docs/PORT_AUDIT.md. A later task can point it at the shared
PromQL builder.

## Security

- Live: Nova enforces ownership on `/servers/{id}/diagnostics`. Diagnostics adds host-side counters only, with no
  credentials.
- History: Skyline filters by the `project_id` label.
- **Known risk, pre-existing, out of scope.** A user can craft PromQL with `label_replace` to stamp their own
  `project_id` onto another project's series, then read its performance metrics. Record it in docs/PORT_AUDIT.md.
  Fixing it needs a query-checking proxy, which is a separate task.
- The console never builds PromQL from user-typed text. Only the instance UUID from the route goes in, validated as
  a UUID before use.

## Verification (read-only on the lab)

- Unit tests for the rates, resets, CPU %, PromQL builders and tap mapping. Run `npm test`, `npm run lint` (0/0) and
  `npm run format:check`.
- Smoke: `/compute/instance/detail/<id>?tab=monitor`.
- Real lab, read-only (no action buttons):
  - Admin and a project user each open the tab for an ACTIVE VM.
  - Compare the web numbers with the CLI:
    - `openstack server show --diagnostics` style raw counters, delta over the same 5 s window: CPU, disk and
      NIC rates within ±10%.
    - Prometheus `/query` for memory and history.
  - Confirm no doubled series.
  - Confirm polling stops when the tab is hidden.
  - Confirm the project user cannot open another project's VM.
- Security review of the diff.

## Left to the builder

- Exact chart composition, colours and number formatting within the existing chart component.
- Buffer size details, step choices, and the retry and backoff numbers within the limits above.
