# Adjutant: quota and project requests

Neither OpenStack core nor legacy Skyline has an approval flow for resources. The console adds one with
[Adjutant](https://opendev.org/openstack/adjutant) 12.0.0 (OpenStack 2026.1). Users send requests, an admin
approves or cancels each one, and nothing changes in the cloud before the approval.

| Request | Who can send it | What approval does |
|---|---|---|
| Quota size (`small`, `medium`, `large`) | `project_admin`, `project_mod` or `admin` on the project | Sets every resource of that size on Nova, Cinder and Neutron |
| Custom quota (a value per resource) | same | Sets only the requested resources |
| New project | any logged-in user | Creates the project in the requester's domain, gives the requester `member` + `project_admin` |

No request is approved automatically. There is no email: users see the state of their requests on the Requests
page and admins see pending requests on the Request Approval page.

Contents:

1. [What is upstream and what is ours](#1-what-is-upstream-and-what-is-ours)
2. [Using it](#2-using-it)
3. [Architecture](#3-architecture)
4. [Roles](#4-roles)
5. [API reference](#5-api-reference)
6. [Custom quota in detail](#6-custom-quota-in-detail)
7. [Quota sizes](#7-quota-sizes)
8. [Configuration](#8-configuration)
9. [Audit log](#9-audit-log)
10. [Files](#10-files)
11. [Install, update, remove](#11-install-update-remove)
12. [Operations](#12-operations)
13. [Troubleshooting](#13-troubleshooting)
14. [Limits](#14-limits)
15. [Security](#15-security)

## 1. What is upstream and what is ours

Upstream, unchanged (`python-adjutant==12.0.0` from the opendev tarball; the PyPI package named `adjutant` is a
different project):

- The size request: delegate API `UpdateProjectQuotas` (`/v1/openstack/quotas`), task `update_quota`.
- The task API (`/v1/tasks`): list, approve, cancel.
- `NewProjectAction` (creates a project for the current Keystone user) and `QuotaManager` (reads and sets quota on
  Nova, Cinder, Neutron).

Ours, in the plugin `adjutant/plugin/skyline_adjutant` (about 300 lines), loaded through Adjutant's official extension
point, the `adjutant.feature_sets` entry point. Adjutant itself is not forked:

| Plugin piece | Why |
|---|---|
| Task `request_project` + API `RequestProject` | Adjutant's sign-up (`create_project_and_user`) is anonymous and finishes with an emailed token. The lab has no SMTP and only logged-in users may ask for a project. |
| Task `request_custom_quota` + action `UpdateProjectQuotasCustomAction` + API `RequestCustomQuota` | Adjutant's quota request only takes a size name. |

Also ours: the Docker image (Kolla 2026.1 ships no Adjutant image and no kolla-ansible role), the config template,
the provisioning and deploy scripts, the audit-proxy route and the two console pages.

## 2. Using it

### 2.1. Users: Requests page

Menu **Project → Requests** (`/management/request`), two tabs (`?tab=quota|project`).

**Quota tab.** Only shown in full to `project_admin`, `project_mod` or `admin` of the current project. Others see a
note that asks them to contact the project owner. The request applies to the **current project** (the one selected
in the header).

1. The table lists each resource with **Used** and **Current Quota**.
2. Pick a mode:
   - **Quota size**: the table also shows the value of each size; choose a size in the select box.
   - **Custom values**: the table gets a **Requested** column. Type the new value of each resource you need and leave
     the others empty. The minimum of a field is the current usage. A reason (optional, 500 characters) helps the
     admin decide.
3. **Request Quota Change** and confirm. The button is disabled while another quota request of the project is
   waiting.
4. **Recent quota requests** lists both kinds, newest first: the size, or each resource as `old → new`, with reason,
   requester, date and status (Awaiting Approval, Completed, Cancelled).

**Project tab.** Any logged-in user. Enter a project name (and a description), send. **My project requests** lists the
caller's last 10 requests. After approval the project shows in the project switcher (log out and in again if it does
not).

### 2.2. Admins: Request Approval page

Menu **Identity → Request Approval** (`/management/request-admin`). Needs the `admin` role.

- **Pending** shows open requests; **All** shows every request, so it is also the history.
- Columns: type (Quota Change, Custom Quota, New Project), the request (size; `old → new` per resource plus the
  reason; project name plus description), requester, project, date, status.
- A warning icon next to the status means Adjutant marked the request invalid (for example, usage is now above the
  requested value). Expand the row to read the notes.
- **Approve** applies the change at once. **Cancel** drops the request; nothing changes.

The expanded row shows the request ID, the project ID, the regions and every note Adjutant wrote while validating
and applying.

## 3. Architecture

```
Browser --/adjutant-api--> audit-proxy (records POST/PUT/DELETE) --> HAProxy 10.0.29.10:5050 --> adjutant x3
                                                                                                  |--> Keystone, Nova, Cinder, Neutron (VIP)
                                                                                                  \--> MariaDB `adjutant` (Galera, via ProxySQL)
```

- **Console.** `src/api/console/adjutant.js` is an axios client on `/adjutant-api`. It sends the user's Keystone token.
  When Adjutant does not answer (no route, 502/503/504, HTML body) the pages show "Request service is not available".
- **nginx / vite.** `location /adjutant-api/` goes to audit-proxy (`nginx.conf`). In `npm run dev` the vite proxy
  sends it through `AUDIT_PROXY_URL` if set, else to `ADJUTANT_URL` (default `http://10.0.29.10:5050`).
- **audit-proxy.** `UPSTREAM_ADJUTANT=http://10.0.29.10:5050`. `/adjutant-api/<path>` goes to `<upstream>/<path>`.
  Without the variable `/adjutant-api` answers 404.
- **Adjutant.** One container per controller (10.0.29.11/12/13), active/active behind Kolla HAProxy on the VIP.
  Tasks live in the `adjutant` database, so any instance can serve any request. gunicorn, 3 workers, timeout 120 s.
- **Host network.** Kolla runs Docker with `"iptables": false`, so a compose bridge network gets no NAT and cannot
  reach the VIP. The container uses `network_mode: host` and gunicorn binds the node address only, because HAProxy
  holds port 5050 on the VIP.
- **Auth.** Adjutant validates each token with keystonemiddleware and takes user, project and roles from it, never
  from the request body. It acts on OpenStack with its own service user `adjutant` (role `admin` on project
  `service`).
- **Catalog.** Service `adjutant`, type `admin-logic`, endpoints `http://10.0.29.10:5050/v1` (public, internal, admin),
  region `HN`. Skyline's login payload lists only the services of its `service_mapping`, never Adjutant, so the menu
  entries are not gated on the catalog.

## 4. Roles

| Role | Where | Can |
|---|---|---|
| any role | any project | request a project, see own project requests |
| `project_admin`, `project_mod` | the project | request a quota change for that project, see its quota requests, cancel its requests |
| `admin` | any | everything above, list all tasks, approve, cancel |

`project_admin` and `project_mod` were created in Keystone by the provisioning script. Give `project_admin` to whoever
owns a project:

```bash
openstack role add --project <project> --user <user> project_admin
```

The requester of an approved new project gets `member` and `project_admin` on it
(`workflow.action_defaults.NewProjectAction.default_roles`).

## 5. API reference

Base URL: `http://10.0.29.10:5050` (or `/adjutant-api` through the console). Every call except `GET /v1` needs
`X-Auth-Token`. Only these delegate APIs are active (`api.active_delegate_apis`); Adjutant's sign-up and user
management APIs are off.

| Method and path | Role | Task type | Notes |
|---|---|---|---|
| `GET /v1` | none | | version document, used as health check |
| `GET /v1/openstack/quotas` | project_admin, project_mod, admin | | current quota, usage and size per region, the sizes, the last 5 open size requests |
| `POST /v1/openstack/quotas` | same | `update_quota` | `{"size": "medium", "regions": ["HN"]}` |
| `GET /v1/actions/RequestCustomQuota` | same | | the project's last 10 custom requests |
| `POST /v1/actions/RequestCustomQuota` | same | `request_custom_quota` | see §6 |
| `GET /v1/actions/RequestProject` | any logged-in user | | the caller's last 10 project requests |
| `POST /v1/actions/RequestProject` | any logged-in user | `request_project` | `{"project_name": "team-a", "description": "..."}` |
| `GET /v1/tasks` | admin | | `?filters={"task_type":{"in":[...]},"cancelled":{"exact":false}}&page=1&tasks_per_page=50` |
| `GET /v1/tasks/<uuid>` | admin, or project_admin/project_mod of the task's project | | one task with `actions[].data`, `task_notes`, `action_notes` |
| `POST /v1/tasks/<uuid>` | admin | | `{"approved": true}`: validates again, then applies |
| `DELETE /v1/tasks/<uuid>` | admin, or project_admin/project_mod of the task's project | | cancel |

Answers: a new request returns `202 {"notes": ["task created"]}`. A body error returns
`400 {"errors": {...}}`. The same open request sent twice returns `409 {"errors": ["This Task already exists."]}`.
A missing role returns `403`, a missing token `401`.

A task (`GET /v1/tasks/<uuid>`) has: `uuid`, `task_type`, `keystone_user` (requester), `project_id`, `actions`
(`action_name`, `data`, `valid`), `task_notes`, `action_notes`, `approved`, `approved_by`, `completed`, `cancelled`,
`created_on`, `approved_on`, `completed_on`. Status: cancelled, else completed, else approved, else pending.

## 6. Custom quota in detail

Request:

```http
POST /v1/actions/RequestCustomQuota
X-Auth-Token: <token scoped to the project>

{"quota": {"nova": {"cores": 40, "ram": 102400}, "cinder": {"gigabytes": 2000}},
 "regions": ["HN"],
 "reason": "CI runners for team A"}
```

- `quota` (required): `{service: {resource: value}}`. Only the resources given here change.
- `regions` (optional): defaults to every region of the catalog.
- `reason` (optional): up to 500 characters.
- The project is always the token's project; a `project_id` in the body is ignored.

Checks when the request is sent (400 when one fails):

- Every service and resource must appear in at least one quota size (§7). The sizes therefore define what can be
  requested. Example error: `{"quota": ["Unknown resource: nova.bogus"]}`.
- Values are integers >= 0. Unlimited (`-1`) cannot be requested.
- At least one value.

Checks done by the action when the request is sent and again on approval (a failure marks the request invalid and
writes a note, it is not rejected):

- The project exists, the regions exist, quota management is enabled for them (`quota.services`).
- No requested value is below the current usage, for example
  `Region HN: nova.cores usage 24 is above the requested 20`. An invalid request cannot be applied; cancel it.

Stored with the task:

- `previous`: the quota of each requested resource at the moment of the request, per region
  (`{"HN": {"nova": {"cores": 20}}}`). It is read by the server, never taken from the body. The approval page shows it
  as the old value.

On approval `QuotaManager.set_region_quota(region, quota)` calls the quota API of each service with only the
requested keys, then writes a note such as `Project quota for region HN set: cinder.gigabytes=2000, nova.cores=40`.

The same values for the same project cannot be requested twice while the first request is open (409). The console
also disables its button while any quota request of the project (size or custom) is open.

## 7. Quota sizes

`small` is the lab's default quota at install time. `medium` doubles most values and `large` doubles them again.
Defined in `quota.sizes` of `adjutant/adjutant.yaml.tmpl`.

| Service | Resource | small | medium | large |
|---|---|---:|---:|---:|
| nova | instances | 10 | 20 | 40 |
| nova | cores | 20 | 40 | 80 |
| nova | ram (MiB) | 51200 | 102400 | 204800 |
| nova | key_pairs | 100 | 100 | 100 |
| nova | metadata_items | 128 | 128 | 128 |
| nova | injected_files | 5 | 5 | 5 |
| nova | injected_file_content_bytes | 10240 | 10240 | 10240 |
| nova | server_groups | 10 | 20 | 40 |
| nova | server_group_members | 10 | 20 | 40 |
| cinder | volumes | 10 | 20 | 40 |
| cinder | gigabytes | 1000 | 2000 | 4000 |
| cinder | snapshots | 10 | 20 | 40 |
| cinder | backups | 10 | 20 | 40 |
| cinder | backup_gigabytes | 1000 | 2000 | 4000 |
| neutron | network, subnet, port, router, floatingip, security_group, security_group_rule | see the template | | |

Adjutant matches a project's current quota to the closest size within 10 %
(`UpdateProjectQuotasAction.size_difference_threshold`). A project that matches none shows as **custom**. Such a
project can still request any size or custom values.

To add a resource that users may request (for example `octavia`), add it to every size and add the service to
`quota.services`, then re-render the config and redeploy (§11.2).

## 8. Configuration

The template is `adjutant/adjutant.yaml.tmpl`. `provision.sh` renders it to
`/etc/kolla/audit-proxy/adjutant/adjutant.yaml` on the deployment node, and `deploy/adjutant.sh` copies that file to
`/etc/skyline-console/adjutant.yaml` on each controller (0600, owner 42480), mounted read-only at
`/etc/adjutant/adjutant.yaml`.

| Section | Value | Meaning |
|---|---|---|
| `django.secret_key` | generated | Django secret |
| `django.databases.default` | mysql `adjutant@10.0.29.10:3306/adjutant`, utf8mb4 | via ProxySQL to Galera |
| `django.email` | dummy backend | no SMTP in the lab |
| `identity.auth` | user `adjutant`, project `service`, `http://10.0.29.10:5000/v3` | the service user |
| `identity.can_edit_users`, `username_is_email` | `false`, `false` | user management off |
| `api.active_delegate_apis` | `UpdateProjectQuotas`, `RequestProject`, `RequestCustomQuota` | the only active APIs |
| `notifications` | no handlers | |
| `workflow.tasks.*.allow_auto_approve` | `false` for `update_quota`, `request_project`, `request_custom_quota` | an admin approves everything |
| `workflow.action_defaults.NewProjectAction.default_roles` | `member`, `project_admin` | roles of the requester on a new project |
| `quota` | sizes, order, services | §7 |

Secrets are placeholders (`@@DJANGO_SECRET@@`, `@@DB_PASSWORD@@`, `@@KEYSTONE_PASSWORD@@`, `@@VIP@@`) filled from
`/etc/kolla/audit-proxy/adjutant/secrets.env` (0600). The render fails if a placeholder is left.

## 9. Audit log

Requests sent through the console pass audit-proxy and show on the Audit Logs page with service `adjutant`:

| Call | Action | Resource type | Resource name |
|---|---|---|---|
| `POST openstack/quotas` | Request Quota Change | Quota Request | the size |
| `POST actions/RequestCustomQuota` | Request Custom Quota | Quota Request | `nova.cores=40, cinder.gigabytes=2000` |
| `POST actions/RequestProject` | Request Project | Project Request | the project name |
| `POST tasks/<uuid>` `{"approved": true}` | Approve Request | Request | (id = task uuid) |
| `DELETE tasks/<uuid>` | Cancel Request | Request | (id = task uuid) |
| `PUT tasks/<uuid>` | Update Request | Request | (id = task uuid) |

Calls sent straight to `:5050` (CLI, curl) do not pass audit-proxy and are not in that log. Adjutant still keeps every
task with requester, approver and times, so the **All** view of Request Approval is the complete history of requests.
The quota and project changes Adjutant makes are not in the audit log either, because Adjutant calls the OpenStack
APIs directly.

## 10. Files

| Path | What |
|---|---|
| `adjutant/Dockerfile` | python 3.12-slim, `python-adjutant==12.0.0`, `mysqlclient`, gunicorn, uid/gid 42480 |
| `adjutant/plugin/skyline_adjutant/__init__.py` | the plugin: `RequestProject`, `RequestCustomQuota` and their tasks |
| `adjutant/plugin/pyproject.toml` | package `skyline-adjutant`, entry point `adjutant.feature_sets: skyline` |
| `adjutant/adjutant.yaml.tmpl` | the config, with placeholders for the secrets |
| `adjutant/scripts/provision.sh` | DB and user, ProxySQL user file, Keystone user/roles/service/endpoints, renders the config |
| `deploy/adjutant.sh` | `provision`; default action: build, migrate, rolling update on the controllers |
| `deploy/docker-compose.adjutant.yml` | compose project `skyline-adjutant` on each controller (host network) |
| `deploy/haproxy/skyline-adjutant.cfg` | HAProxy frontend `10.0.29.10:5050`, health check `GET /v1` |
| `audit-proxy/src/server.js`, `mapper.js` | route `/adjutant-api`, audit actions |
| `nginx.conf`, `vite.config.js` | `/adjutant-api` to audit-proxy |
| `src/api/console/adjutant.js` | console client and helpers |
| `src/pages/Management/Requests/` | `RequestsPage.jsx`, `RequestApprovalPage.jsx`, `QuotaChanges.jsx`, `requestHelpers.js` (+ tests) |
| `src/locales/modules/requests.{en,vi}.json` | strings |

## 11. Install, update, remove

Run from the repository root (Git Bash) with SSH to the deployment node `10.0.29.5`; the scripts reach the controllers
from there.

### 11.1. First install

1. `bash deploy/adjutant.sh provision`
   - On 10.0.29.5: creates the database `adjutant` (utf8mb4) and the user `adjutant@10.0.29.%`.
   - Creates the Keystone user `adjutant` (admin on `service`), the roles `project_admin` and `project_mod`, the
     service `adjutant` and its 3 endpoints.
   - Writes `/etc/kolla/audit-proxy/adjutant/{secrets.env,adjutant.yaml,proxysql-adjutant.yaml}` (0600).
   - Then `deploy/proxysql-user.sh` adds the DB user to ProxySQL on the three controllers without a restart.
2. `bash deploy/adjutant.sh`
   - Builds `10.0.29.5:5000/skyline/adjutant:12.0.0-<git sha>` on 10.0.29.5.
   - For each controller: copies the config and the compose file, ships the image (`docker save | docker load`),
     writes `.env.adjutant` (`NODE_IP`, `ADJUTANT_IMAGE`) in `/opt/skyline-console-new`.
   - Runs `adjutant-api migrate` on the first node only, then starts the containers node by node and waits for `/v1`
     to answer 200.
3. `bash deploy/haproxy/install.sh install skyline-adjutant.cfg`
4. audit-proxy and console: `UPSTREAM_ADJUTANT` is in `deploy/docker-compose.controller.yml` and
   `deploy/docker-compose.lab.yml`. Deploy them with `TARGET=controllers bash deploy/redeploy.sh audit-proxy console`
   and `bash deploy/redeploy.sh`.

Both scripts can run again. Secrets of an earlier run are kept, and Keystone objects are only created when missing.
The Keystone password of `adjutant` is set again to the stored value.

### 11.2. Update

| Change | Run |
|---|---|
| plugin code, Dockerfile | `bash deploy/adjutant.sh` |
| `adjutant.yaml.tmpl` (sizes, APIs, roles) | `bash deploy/adjutant.sh provision`, then `bash deploy/adjutant.sh` |
| console pages | `TARGET=controllers bash deploy/redeploy.sh console` and `bash deploy/redeploy.sh console` |
| audit-proxy mapping | `TARGET=controllers bash deploy/redeploy.sh audit-proxy` and `bash deploy/redeploy.sh audit-proxy` |

The rolling update keeps two nodes serving while the third restarts. Open requests are kept (they are in the
database).

### 11.3. Remove

In this order:

1. `bash deploy/haproxy/install.sh remove skyline-adjutant.cfg`
2. On each controller, in `/opt/skyline-console-new`:
   `docker compose --env-file .env.adjutant -f docker-compose.adjutant.yml down`, then
   `rm /etc/skyline-console/adjutant.yaml .env.adjutant`.
3. Remove `UPSTREAM_ADJUTANT` from the audit-proxy compose files and redeploy audit-proxy. The pages then show
   "Request service is not available".
4. Keystone: delete the service `adjutant` (its endpoints go with it) and the user `adjutant`. Delete the roles
   `project_admin` / `project_mod` only if no one holds them.
5. Drop the database and the user `adjutant`, and remove `/etc/kolla/proxysql/users/adjutant.yaml` on the controllers.

Removing the database deletes the request history.

## 12. Operations

Health:

```bash
curl -s -o /dev/null -w '%{http_code}\n' http://10.0.29.10:5050/v1         # VIP, expect 200
curl -s -o /dev/null -w '%{http_code}\n' http://10.0.29.11:5050/v1         # one node
curl -s -o /dev/null -w '%{http_code}\n' http://10.0.29.10:8090/adjutant-api/v1   # through the console
```

Containers and logs on a controller:

```bash
docker ps --filter name=skyline-adjutant
journalctl -t skyline-adjutant-adjutant-1 -n 100 --no-pager   # syslog driver; also in OpenSearch
```

Pending requests and approval from the CLI (on 10.0.29.5, admin credentials; the token stays in the shell):

```bash
. /etc/kolla/admin-openrc.sh
T=$(openstack token issue -f value -c id)
F='{"task_type":{"in":["update_quota","request_custom_quota","request_project"]},"cancelled":{"exact":false},"approved":{"exact":false}}'
curl -s -G -H "X-Auth-Token: $T" --data-urlencode "filters=$F" http://10.0.29.10:5050/v1/tasks | python3 -m json.tool
curl -s -X POST -H "X-Auth-Token: $T" -H 'Content-Type: application/json' -d '{"approved": true}' \
  http://10.0.29.10:5050/v1/tasks/<uuid>
curl -s -X DELETE -H "X-Auth-Token: $T" http://10.0.29.10:5050/v1/tasks/<uuid>
```

A custom request from the CLI (token scoped to the project, role project_admin):

```bash
T=$(OS_PROJECT_NAME=<project> openstack token issue -f value -c id)
curl -s -X POST -H "X-Auth-Token: $T" -H 'Content-Type: application/json' \
  -d '{"quota":{"nova":{"cores":40}},"reason":"..."}' http://10.0.29.10:5050/v1/actions/RequestCustomQuota
```

## 13. Troubleshooting

| Symptom | Cause | Check / fix |
|---|---|---|
| Pages show "Request service is not available" | audit-proxy has no `UPSTREAM_ADJUTANT`, or Adjutant / HAProxy is down | `curl http://10.0.29.10:5050/v1`; `docker exec <audit-proxy> env \| grep ADJUTANT` |
| 504 on every call with a token, `/v1` works | the container cannot reach the VIP (Keystone) | the container must use the host network; `docker inspect skyline-adjutant-adjutant-1 --format '{{.HostConfig.NetworkMode}}'` shows `host` |
| Quota tab says only project administrators can request | the user has only `member` | `openstack role add --project <p> --user <u> project_admin` |
| 403 on `/v1/tasks` | the user is not `admin` | approvals need the admin role |
| 409 "This Task already exists." | the same request is still open | approve or cancel the open one |
| Request shows the warning icon, approval does nothing | the request is invalid (usage above the requested value, project deleted ...) | read the notes in the expanded row, cancel it |
| New project not in the project switcher | the token predates the role assignment | log out and in |
| A node has no container after `deploy/adjutant.sh` | the script stopped on that node | rerun; read the per-node output (`health <ip>: 200` per node) |
| Errors after changing the template | config not re-rendered | `deploy/adjutant.sh provision` before `deploy/adjutant.sh` |

## 14. Limits

- Requests and approvals sent straight to `:5050` are not in the audit-proxy log (§9). The changes Adjutant makes
  are not in it either.
- No email: users must open the Requests page to see the result.
- A quota request always applies to the token's project; there is no "request for another project".
- The approval page shows old values of the first region only; requests go to every region by default (the lab has
  one region, `HN`).
- `member` cannot request a quota change (Adjutant's `mod_or_admin`).
- The menu entries are always shown (Skyline's catalog never lists Adjutant); the pages report when the service is
  missing.

## 15. Security

- Every secret (Django `secret_key`, DB password, Keystone password of `adjutant`) is generated on the deployment node
  and lives only in `/etc/kolla/audit-proxy/adjutant/` and `/etc/skyline-console/adjutant.yaml` (0600). They are
  never in git, a command line or the dev machine.
- The `adjutant` service user is a cloud admin (it creates projects and sets quotas). Protect its config like
  Kolla's `passwords.yml`.
- The requester, project and roles always come from the validated token, never from the request body. `previous`
  is read by the server.
- Port 5050 listens on each controller's own address and on the VIP, inside the management network only.
