# Adjutant: quota and project requests

Neither OpenStack core nor legacy Skyline has an approval flow. The console uses
[Adjutant](https://opendev.org/openstack/adjutant) 12.0.0 (OpenStack 2026.1) for two requests, both approved by an
admin before anything changes:

- **Quota increase**: a project user asks for one of the predefined quota sizes (`small`, `medium`, `large`), an
  admin approves, Adjutant sets the new quota on nova, cinder and neutron.
- **New project**: a logged-in user asks for a project, an admin approves, Adjutant creates it in the requester's
  domain and gives the requester `member` + `project_admin` on it.

Kolla 2026.1 ships no Adjutant image and no kolla-ansible role, so the console builds its own image (`adjutant/`) and
runs it next to its other services on the controllers.

## Architecture

```
Browser --/adjutant-api--> audit-proxy (records the request) --> HAProxy 10.0.29.10:5050 --> adjutant x3 --> Keystone, Nova, Cinder, Neutron
                                                                                              \--> MariaDB `adjutant` (Galera, via ProxySQL)
```

- One container per controller (10.0.29.11/12/13, port 5050 on the node address), active/active behind Kolla
  HAProxy on the VIP (`deploy/haproxy/skyline-adjutant.cfg`). Tasks live in the `adjutant` database, so any instance
  can serve any request.
- The container uses the host network and gunicorn binds the node address only (HAProxy holds the same port on the
  VIP). Kolla runs Docker with `"iptables": false`, so a compose bridge network gets no NAT and cannot reach the VIP.
- Every request carries the user's Keystone token; Adjutant validates it with keystonemiddleware and takes the user,
  project and roles from it. Admin calls (list, approve, cancel tasks) need the `admin` role.
- Adjutant acts with its own service user `adjutant` (role `admin` on project `service`).
- Keystone catalog: service `adjutant`, type `admin-logic`, endpoints `http://10.0.29.10:5050/v1`, region `HN`.

## What is enabled

Only two delegate APIs are active (`api.active_delegate_apis`); Adjutant's anonymous sign-up and its user management
APIs are off.

| API | Who | Task | Notes |
|---|---|---|---|
| `GET /v1/openstack/quotas` | `project_admin`, `project_mod`, `admin` | | current quota and usage per region, the sizes, the last 5 quota requests |
| `POST /v1/openstack/quotas` `{"size": "medium", "regions": ["HN"]}` | same | `update_quota` | `allow_auto_approve: false` |
| `GET /v1/actions/RequestProject` | any logged-in user | | the caller's last 10 project requests |
| `POST /v1/actions/RequestProject` `{"project_name", "description"}` | any logged-in user | `request_project` | requester and domain come from the token |
| `GET /v1/tasks?...` | `admin` | | all tasks, filters as in Adjutant (`task_type__exact`, `approved__exact`, `cancelled__exact` ...) |
| `POST /v1/tasks/<uuid>` `{"approved": true}` | `admin` | | approve: the change is applied at once |
| `DELETE /v1/tasks/<uuid>` | `admin` (or the project's `project_admin`/`project_mod`) | | cancel |

Quota requests need `project_admin` or `project_mod` on the project (Adjutant's `mod_or_admin`): a plain `member`
gets 403. The roles were created in Keystone by the provisioning script; give `project_admin` to whoever owns a
project. The requester of an approved new project gets it automatically.

`request_project` is not part of Adjutant: it is the feature set in `adjutant/plugin/skyline_adjutant`, which binds
Adjutant's own `NewProjectAction` ("creates a new project for the current keystone_user") to an authenticated API.
Adjutant's sign-up (`create_project_and_user`) was not used because it is anonymous and ends with an emailed token.

Quota sizes (`adjutant/adjutant.yaml.tmpl`): `small` is the lab's default quota at install time (20 cores, 50 GiB
RAM, 10 instances, 1000 GB volumes ...), `medium` doubles it, `large` doubles it again. A project whose current quota
matches none of the sizes (within 10 %) shows as custom; an admin can still approve any size.

There is no SMTP server in the lab: mails go to Django's dummy backend and all notification handlers are off. The
console's admin page is where pending requests are seen.

## Files

| Path | What |
|---|---|
| `adjutant/Dockerfile` | python 3.12-slim, `python-adjutant==12.0.0`, `mysqlclient`, gunicorn on :5050, uid 42480 |
| `adjutant/plugin/` | the `skyline_adjutant` feature set (entry point `adjutant.feature_sets`) |
| `adjutant/adjutant.yaml.tmpl` | the config, with `@@...@@` placeholders for the secrets |
| `adjutant/scripts/provision.sh` | DB + user, ProxySQL user file, Keystone user/roles/service/endpoints, renders the config |
| `deploy/adjutant.sh` | `provision` once; then build, migrate, rolling update on the controllers |
| `deploy/docker-compose.adjutant.yml` | compose project `skyline-adjutant` on each controller |
| `deploy/haproxy/skyline-adjutant.cfg` | HAProxy frontend `10.0.29.10:5050` |

## Install (lab)

From the repository root (Git Bash), with SSH to the deployment node:

1. `deploy/adjutant.sh provision`
   - on 10.0.29.5: creates database `adjutant` and user `adjutant@10.0.29.%`, the Keystone objects above, and
     `/etc/kolla/audit-proxy/adjutant/{secrets.env,adjutant.yaml,proxysql-adjutant.yaml}` (0600);
   - then `deploy/proxysql-user.sh` adds the DB user to ProxySQL on the three controllers without a restart.
2. `deploy/adjutant.sh`: builds `10.0.29.5:5000/skyline/adjutant:12.0.0-<git sha>`, copies the image and
   `/etc/skyline-console/adjutant.yaml` (0600, owner 42480) to each controller, runs `adjutant-api migrate` once on
   the first node, then starts the container node by node and waits for `/v1` to answer 200.
3. `deploy/haproxy/install.sh install skyline-adjutant.cfg`

Both scripts can be run again: secrets of an earlier run are kept and Keystone objects are only created when missing.

Health: `curl http://10.0.29.10:5050/v1` (anonymous, 200). Logs: `docker logs skyline-adjutant-adjutant-1` on a
controller, also in OpenSearch (syslog tag = container name).

## Remove

In reverse order: `deploy/haproxy/install.sh remove skyline-adjutant.cfg`; on each controller
`docker compose --env-file .env.adjutant -f docker-compose.adjutant.yml down` in `/opt/skyline-console-new` and
`rm /etc/skyline-console/adjutant.yaml`; delete the Keystone service `adjutant` (its endpoints go with it), the user
`adjutant` and, if no one holds them, the roles `project_admin` / `project_mod`; drop database and user `adjutant`;
remove `/etc/kolla/proxysql/users/adjutant.yaml` on the controllers.

## Security notes

- Every secret (Django `secret_key`, DB password, Keystone password) is generated on the deployment node and lives in
  `/etc/kolla/audit-proxy/adjutant/` and `/etc/skyline-console/adjutant.yaml` (0600). Never in git, a command line or
  the dev machine.
- The `adjutant` service user is a cloud admin (it must create projects and set quotas): protect its config like
  Kolla's `passwords.yml`.
- Port 5050 is published on each controller's own address and on the VIP, inside the management network only.
