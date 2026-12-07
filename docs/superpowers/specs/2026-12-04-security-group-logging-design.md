# Security group logging (Neutron packet logging)

Date: 2026-12-04. Status: plan written 2026-12-07 (code tasks first; lab tasks wait for the user's go).
Source: the product review, PHASE 11 "Security Group Logging: check the log of packets blocked by the firewall".

## Intent

Testers and operators must be able to prove which packets a security group accepted or dropped. Today the lab has
no Neutron `logging` extension, and neither this console nor the legacy one has a UI for network logs. This work
turns the feature on in the lab and adds a console page to manage log objects, so the review test can be run end
to end.

## Goals

1. Lab: Neutron packet logging enabled on the OVN backend, log lines collected centrally.
2. Console: an admin page **Network → Network Logs** to list, create, edit (name, description, enabled) and
   delete log objects.
3. A documented test case: a blocked packet appears in the log within one minute.

## Non-goals

- An in-console viewer for the log lines. Lines live in `ovn-controller` logs on each chassis and in OpenSearch; the
  console links to OpenSearch Dashboards instead (see 3).
- Logging for firewall groups (FWaaS v2 `firewall_group` resource type). FWaaS is not enabled on the lab.
- Project-user access. Neutron's default policy makes the logging API admin-only; this stays.

## Anti-goals

- Logging floods the chassis or OpenSearch and slows the dataplane. Rate limits must be set (see 1).
- A log object is created and silently logs nothing. The page must show which ports or security groups it covers.

## Constraints

- Lab changes go through Kolla-Ansible config (`/etc/kolla/globals.yml`, `/etc/kolla/config/neutron/`), never by
  hand-editing containers, so `kolla-ansible reconfigure` keeps them.
- Enabling the service plugin restarts `neutron-server` on 3 controllers: a short API blip. Do it in a quiet window.
- Console rules as in `CLAUDE.md` (runner actions, policy names, locales, `hasEndpoint`/extension gating).

## Design

### 1. Lab enablement (Kolla-Ansible 22, OVN)

- `globals.yml`: `enable_neutron_packet_logging: true`. In Kolla 22 this adds the `log` service plugin and the
  `log` agent extension (`roles/neutron/defaults/main.yml`).
- `/etc/kolla/config/neutron.conf` (or `config/neutron/neutron.conf`): `[network_log] rate_limit = 100`,
  `burst_limit = 25` (packets per second logged per chassis; OVN meter). The builder confirms the section and option
  names for the OVN driver on this release before applying.
- Apply: `kolla-ansible -i multinode reconfigure -t neutron` from `10.0.29.5`.
- Verify: `openstack extension list --network | grep -w logging`, `openstack network loggable resources list`
  shows `security_group`.
- Log lines: on the chassis hosting the port, `/var/log/kolla/openvswitch/ovn-controller.log`, entries with
  `acl_log` and the log object's name.
- Shipping: the lab has Kolla central logging (`enable_central_logging: "yes"`, OpenSearch Dashboards behind the VIP
  on `10.0.29.10:5601`). Kolla 22's fluentd input `10-openvswitch.conf` reads only `ovs-vswitchd.log` and
  `ovsdb-server.log`, **not** `ovn-controller.log`. Add a custom input
  `/etc/kolla/config/fluentd/input/20-ovn-controller.conf` (tag `infra.ovn_controller`) and reconfigure fluentd
  (`kolla-ansible reconfigure -t common`).

### 2. Console page

- **Route:** `network/network-log-admin` (list) and `network/network-log-admin/detail/:id`, in
  `src/routes/modules/network.jsx`, admin menu under Network. Gated on the Neutron `logging` extension.
  `MENU_ENDPOINTS` only checks catalog endpoints, so the builder adds an extension check (`GET /v2.0/extensions`,
  cached) for this entry: when `logging` is missing, the menu is hidden and the route shows "Service unavailable".
- **API** (`src/api/neutron.js`): `logs` CRUD on `/v2.0/log/logs`, `loggableResources()` on
  `/v2.0/log/loggable-resources`.
- **List columns:** name, project, resource type, target (security group and/or port, linked), event
  (`ALL` / `ACCEPT` / `DROP`), enabled, created at. Filters: name, event, enabled.
- **Create (`modal`):**
  - Name, description.
  - Resource type: `security_group` (only type the lab lists; options come from loggable-resources).
  - Scope, one of: a security group (`resource_id`), a port (`target_id`), or both. At least one is required;
    a log object with neither logs every security group of the project, so it needs an explicit
    "All security groups of the project" choice with a warning.
  - Project (admin creates on behalf of a project; the log applies to that project's resources).
  - Event: `ALL` (default) / `ACCEPT` / `DROP`.
  - Enabled: on by default.
- **Edit:** name, description, enabled (the only mutable fields in the API).
- **Delete:** confirm, batch allowed.
- **Detail:** fields above plus a "View logs" button.
- **Audit:** the existing audit-proxy records these POST/PUT/DELETE calls; add mapper entries so they show as
  "Create/Update/Delete Network Log".

### 3. Viewing log lines

"View logs" opens OpenSearch Dashboards Discover in a new tab, with a query on the log object's name. The URL
base is a build-time variable `VITE_LOG_DASHBOARD_URL` (my call: the console has no runtime config, and Skyline's
settings API only accepts keys predefined in its own config). Empty means the button is hidden. The lab build in
`deploy/redeploy.sh` sets it to `http://10.0.29.10:5601`. No proxying of OpenSearch through the console.

### 4. Test case (for the review document)

1. Create a VM in a security group that allows only SSH.
2. Create a log object: that security group, event `DROP`.
3. From another VM, `curl` port 80 of the first VM (blocked) and `ssh` (allowed).
4. Within 1 minute the `ovn-controller.log` of the VM's compute host (and OpenSearch) shows a `drop` entry for port
   80 and no entry for SSH.
5. Disable the log object; repeat step 3; no new entries.

## Approaches considered

- Log viewing: (a) link to OpenSearch Dashboards (chosen: the lab already ships Kolla logs there, no new backend);
  (b) a small backend that tails `ovn-controller.log` over SSH (rejected: new privileged service on every
  compute); (c) console queries OpenSearch directly (rejected for now: needs OpenSearch auth and CORS work).
- Placement of the page: Network admin (chosen: it is a Neutron resource) vs. inside the Security Group detail as
  a tab (could be added later as a filtered view of the same list).

## Left to the builder

- Exact `[network_log]` option names and the fluentd wiring, after checking the release.
- Column widths, copy, and icons.
- Unit tests for the pure helpers (payload builder, scope validation, mapper entries).
