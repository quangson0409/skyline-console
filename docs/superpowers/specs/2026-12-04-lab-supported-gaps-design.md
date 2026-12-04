# Lab-supported gaps: Evacuate, Config Drive, QoS minimum bandwidth rule

Date: 2026-12-04. Status: approved by the user; first in order (security-group logging and API rate limiting,
which need lab changes, come after this).
Source: the product review ("Góp ý về nội dung SP"), items the lab already supports but the console lacks.

## Intent

The review asks the PoC to test Evacuate, Config Drive and QoS guarantees. The lab (Kolla-Ansible 22, Nova max
microversion 2.103, Neutron OVN with `qos` and `qos-bw-minimum-ingress`) supports all three, but the console has no
UI for them, so testers would have to use the CLI. Neither does the legacy console. This adds the missing UI, so
every review item the lab supports can be run from the console.

## Goals

1. **Evacuate** an instance whose compute host is down (admin only).
2. **Config Drive** option in the Create Instance wizard.
3. **Minimum bandwidth rule** on QoS policies: create, edit and delete, shown next to the existing bandwidth-limit
   and DSCP rules.

## Non-goals

- Host-level "evacuate all instances on this host" (Horizon has it on the hypervisor page). One instance at a time.
- Packet-rate rules (`packet_rate_limit`, `minimum_packet_rate`): the lab's OVN driver does not list them in
  `openstack network qos rule type list`.
- Placement-enforced bandwidth scheduling (configuring `resource_provider_bandwidths` on the hosts).

## Anti-goals

- A tester can create a min-bandwidth policy, attach it to a port, and then cannot boot a VM with it, with no
  hint why. The UI must warn about this (see 3).
- Evacuate offered on a healthy host. Nova rejects it (`409`/`400`), and a click that always fails wastes test time.

## Constraints

- Porting rules (`CLAUDE.md`): features only added. The existing create-instance payload stays identical when the
  new option is left at its default.
- Actions use the runner schema (`confirm` / `modal`), `policy` names from Nova/Neutron, and `@/` imports.
- New strings in `src/locales/modules/<module>.{en,vi,zh}.json`, `vi` complete.

## Design

### 1. Evacuate

- **Where:** instance row actions and the instance detail "more actions", in the same group as `migrate` /
  `live_migrate` in `src/pages/Instances/actions/configActions.jsx`. Admin routes only (`adminOnly: true`),
  `policy: 'os_compute_api:os-evacuate'`.
- **When it shows:** for admins, on any instance not in `BUILD`. (The action runner has no disabled state and
  `allowed()` is synchronous per row, so the host check happens in the modal, not in the row.)
- **Host check in the modal (my call):** when the modal opens it loads `GET /os-services?binary=nova-compute`. If
  the instance's host service is `up` and not `forced_down`, the modal shows an error alert "The compute host is up;
  use Migrate instead" and submitting returns that error without calling Nova (the runner's modal has no per-action
  "disable OK" hook). This meets the anti-goal without changing shared components.
- **Form (`modal`):**
  - Target host: optional select of enabled, up `nova-compute` hosts other than the current one. Empty means "let
    the scheduler choose".
  - Admin password: optional, same field as rebuild.
- **Request:** `POST /servers/{id}/action` `{"evacuate": {"host"?: string, "adminPass"?: string}}` with the header
  `X-OpenStack-Nova-API-Version: 2.95` on this call only (my call: `versionHeaders('nova')` is a fixed table that
  returns 2.79 and has no discovery; the lab supports up to 2.103). If Nova answers `406`/`400` for the version,
  retry once with the default version and use a neutral success message. At 2.95 the success message says the
  instance will be in `SHUTOFF` on the new host.
- **API helper:** `novaApi.evacuate(id, body)` in `src/api/nova.js`.

### 2. Config Drive

- **Where:** Create Instance wizard, "Advanced/Other" step next to user data (`src/pages/Instances/Create/`).
- **Field:** checkbox "Enable config drive", default off. A short help line: "Exposes metadata and user data as a
  read-only disk, for images without a metadata service".
- **Request:** when checked, `server.config_drive = true`. When unchecked, the key is absent, so the payload is
  identical to today's.
- **Bare metal:** the same checkbox in `IronicCreate.jsx`, which builds its own server body (my call: config drive
  matters most on bare metal).
- **Detail page:** show "Config Drive: Yes/No" from `config_drive` in the instance detail info card.

### 3. QoS minimum bandwidth rule

- **API:** `minimumBandwidthRules: subCrud('qos/policies', 'minimum_bandwidth_rules', 'minimum_bandwidth_rule')` in
  `src/api/neutron.js`.
- **Actions** in `src/pages/Network/QoSPolicy/helpers.jsx`, mirroring the bandwidth-limit rule actions:
  "Create Minimum Bandwidth Rule", "Edit Minimum Bandwidth Rule", "Delete Minimum Bandwidth Rule".
  - Fields: bandwidth in **Mbps** with the same `SliderInput` (1–10000) as the bandwidth-limit rule, sent as
    `min_kbps = Mbps × 1024`, exactly like the existing bandwidth-limit payload (my call: consistent with the
    existing rule; 0 is meaningless for a guarantee). `direction`: `egress` | `ingress`; `ingress` is shown only
    when the `qos-bw-minimum-ingress` extension exists.
  - Gate on the rule type: show the actions only when `GET /qos/rule-types` lists `minimum_bandwidth`.
- **Detail/list:** the rules column and policy detail list the new rule like the others, in Mbps
  ("Min bandwidth egress: N Mbps").
- **Fix required in existing code:** the bandwidth-limit helpers find rules by direction only
  (`helpers.jsx` `findEgressRule` / `findIngressRule` and the create/edit/delete actions). Once an egress
  minimum-bandwidth rule exists they would pick it up. All rule lookups must match on `type` and `direction`.
- **Warning** on the create form and the policy detail when the policy has a minimum-bandwidth rule: "On OVN this
  is enforced only for egress traffic on flat/VLAN (physical) networks. On Geneve tenant networks it has no
  effect. Ports with this policy may fail to boot (No valid host) unless the compute hosts report bandwidth to
  Placement."
- **Lab check (plan task, run by the leader session with lab admin access, in parallel with the UI work):** create
  a throwaway policy with a minimum-bandwidth rule, attach it to a port on the provider network (`physnet1`) and on
  a Geneve network, boot a `cirros` VM on each, record the result (ACTIVE or `NoValidHost`), then delete everything.
  Only the warning text depends on the result; the feature ships as full create/edit/delete either way, since the
  review asks for QoS tests (my call).
- **Lab check result (2026-12-04):** both ports got a Placement `resource_request` (`NET_BW_EGR_KILOBIT_PER_SEC:
  10240`; the flat port requires `CUSTOM_PHYSNET_PHYSNET1`, the Geneve port `CUSTOM_NETWORK_TUNNEL_PROVIDER`). Both
  VMs went to `ERROR` with `No valid host was found.` All test resources were deleted.
- **Final warning text** (create/edit forms and policy detail):
  "Instances booted with a port that uses this policy fail with \"No valid host\" on this cloud, because the compute
  hosts do not report network bandwidth to Placement. On OVN the guarantee only applies to egress traffic on
  flat/VLAN networks."

## Approaches considered

- Evacuate: (a) per-instance action (chosen: the review tests one VM moving off a dead host, and it matches the
  existing migrate actions); (b) host-level "evacuate host" on the hypervisor page (more useful in production, more
  work; left for later).
- Minimum bandwidth: (a) full CRUD with a warning (chosen: the review asks for QoS tests, and the API exists);
  (b) not exposing it because of the scheduling risk (rejected: hides a lab capability the review asks for).

## Left to the builder

- Exact placement of the Config Drive checkbox inside the wizard step.
- Copy of tooltips and success messages, as long as the facts above are kept.
- Unit tests for the pure helpers (enable condition for Evacuate, rule formatting).
