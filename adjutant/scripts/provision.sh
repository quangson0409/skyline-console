#!/usr/bin/env bash
# Provision Adjutant for the Skyline console. Run as root on the deployment node (10.0.29.5), from a copy of the
# adjutant/ directory; safe to run again (secrets of an earlier run are kept, Keystone objects are only created
# when missing). See docs/ADJUTANT.md.
#
#   1. MariaDB (Galera, through ProxySQL on the VIP): database `adjutant`, user adjutant@10.0.29.% with ALL on it
#      (Django migrations create and alter the tables). Writes proxysql-adjutant.yaml for deploy/proxysql-user.sh.
#   2. Keystone: user `adjutant` (role admin on project service), roles project_admin and project_mod, service
#      `adjutant` of type admin-logic with public/internal/admin endpoints http://<VIP>:5050/v1 in region $REGION.
#   3. Renders adjutant.yaml.tmpl into $SECRETS_DIR/adjutant.yaml (0600, owner 42480 = the container user).
#
# Secrets are generated here, kept in $SECRETS_DIR/secrets.env (0600) and never printed or put on a command line:
# MariaDB gets them through stdin / MYSQL_PWD, Keystone through the environment of a python process.
#
#   ./scripts/provision.sh               # apply
#   DRY_RUN=1 ./scripts/provision.sh     # show what would be done, change nothing
set -euo pipefail

HERE="$(cd "$(dirname "$0")/.." && pwd)"
VIP="${VIP:-10.0.29.10}"
REGION="${REGION:-HN}"
SECRETS_DIR="${SECRETS_DIR:-/etc/kolla/audit-proxy/adjutant}"
OPENRC="${OPENRC:-/etc/kolla/admin-openrc.sh}"
PASSWORDS_YML="${PASSWORDS_YML:-/etc/kolla/passwords.yml}"
MARIADB_USER="${MARIADB_USER:-root_shard_0}"
MARIADB_CLIENT_IMAGE="${MARIADB_CLIENT_IMAGE:-10.0.29.5:5000/openstack.kolla/mariadb-server:2026.1-ubuntu-noble}"
ALLOWED_HOST="${ALLOWED_HOST:-10.0.29.%}"
CONTAINER_UID="${CONTAINER_UID:-42480}"
DRY_RUN="${DRY_RUN:-0}"

[[ "$ALLOWED_HOST" =~ ^[A-Za-z0-9_.%:-]+$ ]] || { echo "invalid ALLOWED_HOST" >&2; exit 1; }
[[ -r "$HERE/adjutant.yaml.tmpl" ]] || { echo "adjutant.yaml.tmpl not found next to scripts/" >&2; exit 1; }
[[ -r "$OPENRC" ]] || { echo "cannot read $OPENRC" >&2; exit 1; }

umask 077
mkdir -p "$SECRETS_DIR"
# keep the secrets of an earlier run: the database user, Keystone and running containers already use them
if [[ -r "$SECRETS_DIR/secrets.env" ]]; then
  # shellcheck disable=SC1091
  . "$SECRETS_DIR/secrets.env"
fi
DB_PASSWORD="${DB_PASSWORD:-$(openssl rand -hex 24)}"
KEYSTONE_PASSWORD="${KEYSTONE_PASSWORD:-$(openssl rand -hex 24)}"
DJANGO_SECRET="${DJANGO_SECRET:-$(openssl rand -hex 32)}"

if [[ "$DRY_RUN" == 1 ]]; then
  echo "would create: database adjutant, user adjutant@${ALLOWED_HOST}; Keystone user adjutant (admin on service),"
  echo "roles project_admin/project_mod, service adjutant (admin-logic) at http://${VIP}:5050/v1 in ${REGION};"
  echo "files: ${SECRETS_DIR}/{secrets.env,adjutant.yaml,proxysql-adjutant.yaml}"
  exit 0
fi

printf 'DB_PASSWORD=%s\nKEYSTONE_PASSWORD=%s\nDJANGO_SECRET=%s\n' "$DB_PASSWORD" "$KEYSTONE_PASSWORD" "$DJANGO_SECRET" \
  > "$SECRETS_DIR/secrets.env"

echo "== 1/3 MariaDB"
ROOT_PW="$(awk -F': ' '$1=="database_password"{print $2; exit}' "$PASSWORDS_YML")"
[[ -n "$ROOT_PW" ]] || { echo "cannot read database_password" >&2; exit 1; }
MYSQL_PWD="$ROOT_PW" docker run --rm -i --network host -e MYSQL_PWD "$MARIADB_CLIENT_IMAGE" \
  mariadb -h"$VIP" -P3306 -u"$MARIADB_USER" <<SQL
CREATE DATABASE IF NOT EXISTS \`adjutant\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER IF NOT EXISTS 'adjutant'@'${ALLOWED_HOST}' IDENTIFIED BY '${DB_PASSWORD}';
ALTER USER 'adjutant'@'${ALLOWED_HOST}' IDENTIFIED BY '${DB_PASSWORD}';
GRANT ALL PRIVILEGES ON \`adjutant\`.* TO 'adjutant'@'${ALLOWED_HOST}';
FLUSH PRIVILEGES;
SQL
cat > "$SECRETS_DIR/proxysql-adjutant.yaml" <<YAML
mysql_users:
  - username: "adjutant"
    password: "$DB_PASSWORD"
    default_hostgroup: 0
    transaction_persistent: 1
    active: 1
YAML
echo "database adjutant, user adjutant@${ALLOWED_HOST}"

echo "== 2/3 Keystone"
# shellcheck disable=SC1090
. "$OPENRC" >/dev/null
export ADJ_KEYSTONE_PASSWORD="$KEYSTONE_PASSWORD" ADJ_VIP="$VIP" ADJ_REGION="$REGION"
python3 - <<'PY'
import os
import openstack

conn = openstack.connect()  # OS_* from admin-openrc
idp = conn.identity
password = os.environ["ADJ_KEYSTONE_PASSWORD"]
vip, region = os.environ["ADJ_VIP"], os.environ["ADJ_REGION"]

domain = idp.find_domain("default")
user = idp.find_user("adjutant", domain_id=domain.id)
if user:
    idp.update_user(user, password=password)
    print("user adjutant: password set")
else:
    user = idp.create_user(name="adjutant", password=password, domain_id=domain.id,
                           description="Adjutant service user (Skyline console requests)")
    print("user adjutant: created")
project = idp.find_project("service", domain_id=domain.id)
admin = idp.find_role("admin")
idp.assign_project_role_to_user(project, user, admin)
print("role admin on project service: assigned")

for name in ("project_admin", "project_mod"):
    if idp.find_role(name):
        print("role %s: exists" % name)
    else:
        idp.create_role(name=name)
        print("role %s: created" % name)

service = idp.find_service("adjutant")
if not service:
    service = idp.create_service(name="adjutant", type="admin-logic",
                                 description="Adjutant: quota and project requests")
    print("service adjutant (admin-logic): created")
url = "http://%s:5050/v1" % vip
have = {(e.interface, e.region_id) for e in idp.endpoints(service_id=service.id)}
for interface in ("public", "internal", "admin"):
    if (interface, region) in have:
        print("endpoint %s: exists" % interface)
    else:
        idp.create_endpoint(service_id=service.id, interface=interface, url=url, region_id=region)
        print("endpoint %s %s: created" % (interface, url))
PY
unset ADJ_KEYSTONE_PASSWORD

echo "== 3/3 adjutant.yaml"
python3 - "$HERE/adjutant.yaml.tmpl" "$SECRETS_DIR/adjutant.yaml" <<PY
import re, sys
src, dst = sys.argv[1], sys.argv[2]
values = {
    "@@DJANGO_SECRET@@": "${DJANGO_SECRET}",
    "@@DB_PASSWORD@@": "${DB_PASSWORD}",
    "@@KEYSTONE_PASSWORD@@": "${KEYSTONE_PASSWORD}",
    "@@VIP@@": "${VIP}",
}
text = open(src, encoding="utf-8").read()
for k, v in values.items():
    text = text.replace(k, v)
left = re.findall(r"@@[A-Z_]+@@", text)
assert not left, "unreplaced placeholder: %s" % left
with open(dst, "w", encoding="utf-8") as f:
    f.write(text)
PY
chown "$CONTAINER_UID:$CONTAINER_UID" "$SECRETS_DIR/adjutant.yaml"
chmod 0600 "$SECRETS_DIR/adjutant.yaml" "$SECRETS_DIR/secrets.env" "$SECRETS_DIR/proxysql-adjutant.yaml"
echo "OK: secrets (0600) in ${SECRETS_DIR}: secrets.env adjutant.yaml proxysql-adjutant.yaml"
echo "next: deploy/proxysql-user.sh ${SECRETS_DIR}/proxysql-adjutant.yaml"
