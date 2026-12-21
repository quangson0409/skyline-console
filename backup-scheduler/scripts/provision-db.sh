#!/usr/bin/env bash
# Provision the backup-scheduler HA database on the Kolla MariaDB (Galera) cluster. Run ONCE, as root, on the
# deployment node (same layout as audit-proxy/scripts/provision-db.sh).
#
#   - creates database  skyline_scheduler + tables schedules, runs, leases (sql/schema.sql)
#   - creates user      scheduler_app : SELECT, INSERT, UPDATE, DELETE on skyline_scheduler.*
#   - writes $SECRETS_DIR/scheduler-db.env (DB_PASSWORD) and proxysql-scheduler_app.yaml, mode 0600: ProxySQL only
#     lets in users it knows (see deploy/README.md, section 3.3)
#
# The MariaDB root password is read from /etc/kolla/passwords.yml (database_password) or MARIADB_ROOT_PASSWORD_FILE;
# passwords are never printed or put on a command line (MYSQL_PWD goes through the environment).
#
# Usage:  MARIADB_HOST=10.0.29.10 ./provision-db.sh      # apply through ProxySQL on the VIP
#         DRY_RUN=1 ./provision-db.sh                    # print the SQL with the password masked, change nothing
set -euo pipefail

MARIADB_HOST="${MARIADB_HOST:-}"
MARIADB_USER="${MARIADB_USER:-root_shard_0}"
MARIADB_CLIENT_IMAGE="${MARIADB_CLIENT_IMAGE:-10.0.29.5:5000/openstack.kolla/mariadb-server:2026.1-ubuntu-noble}"
CONTAINER="${MARIADB_CONTAINER:-mariadb}"
ALLOWED_HOST="${ALLOWED_HOST:-10.0.29.%}"
SECRETS_DIR="${SECRETS_DIR:-/etc/kolla/audit-proxy}"
PASSWORDS_YML="${PASSWORDS_YML:-/etc/kolla/passwords.yml}"
SCHEMA="${SCHEMA:-$(dirname "$0")/../sql/schema.sql}"
DRY_RUN="${DRY_RUN:-0}"

if [[ ! "$ALLOWED_HOST" =~ ^[A-Za-z0-9_.%:-]+$ ]]; then echo "invalid ALLOWED_HOST" >&2; exit 1; fi
[[ -r "$SCHEMA" ]] || { echo "schema not found: $SCHEMA" >&2; exit 1; }

if [[ -n "${MARIADB_ROOT_PASSWORD_FILE:-}" ]]; then
  ROOT_PW="$(<"$MARIADB_ROOT_PASSWORD_FILE")"
else
  ROOT_PW="$(awk -F': ' '$1=="database_password"{print $2; exit}' "$PASSWORDS_YML")"
fi
[[ -n "$ROOT_PW" ]] || { echo "cannot read the MariaDB root password" >&2; exit 1; }

# keep the password of an earlier run: the instances already use it
if [[ -z "${SCHEDULER_DB_PASSWORD:-}" && -r "$SECRETS_DIR/scheduler-db.env" ]]; then
  SCHEDULER_DB_PASSWORD="$(awk -F= '$1=="DB_PASSWORD"{print $2; exit}' "$SECRETS_DIR/scheduler-db.env")"
fi
APP_PW="${SCHEDULER_DB_PASSWORD:-$(openssl rand -hex 24)}"

SQL="$(cat <<SQL
$(cat "$SCHEMA")
CREATE USER IF NOT EXISTS 'scheduler_app'@'${ALLOWED_HOST}' IDENTIFIED BY '${APP_PW}';
ALTER USER 'scheduler_app'@'${ALLOWED_HOST}' IDENTIFIED BY '${APP_PW}';
REVOKE ALL PRIVILEGES, GRANT OPTION FROM 'scheduler_app'@'${ALLOWED_HOST}';
GRANT SELECT, INSERT, UPDATE, DELETE ON \`skyline_scheduler\`.* TO 'scheduler_app'@'${ALLOWED_HOST}';
FLUSH PRIVILEGES;
SQL
)"

if [[ "$DRY_RUN" == "1" ]]; then
  printf '%s\n' "$SQL" | sed -e "s/${APP_PW}/********/g"
  exit 0
fi

# SQL goes through stdin, the password through the environment (not argv / ps)
mariadb_client() {
  if [[ -n "$MARIADB_HOST" ]]; then
    MYSQL_PWD="$ROOT_PW" docker run --rm -i --network host -e MYSQL_PWD "$MARIADB_CLIENT_IMAGE" \
      mariadb -h"$MARIADB_HOST" -P3306 -u"$MARIADB_USER"
  else
    MYSQL_PWD="$ROOT_PW" docker exec -i -e MYSQL_PWD "$CONTAINER" mariadb -uroot
  fi
}

printf '%s\n' "$SQL" | mariadb_client

umask 077
mkdir -p "$SECRETS_DIR"
printf 'DB_PASSWORD=%s\n' "$APP_PW" > "$SECRETS_DIR/scheduler-db.env"
# ProxySQL user definition (same layout as /etc/kolla/proxysql/users/*.yaml)
cat > "$SECRETS_DIR/proxysql-scheduler_app.yaml" <<YAML
mysql_users:
  - username: "scheduler_app"
    password: "$APP_PW"
    default_hostgroup: 0
    transaction_persistent: 1
    active: 1
YAML
echo "OK: database skyline_scheduler, user scheduler_app (host ${ALLOWED_HOST})"
echo "secrets (0600) in ${SECRETS_DIR}: scheduler-db.env proxysql-scheduler_app.yaml"

echo "--- grants ---"
printf "SHOW GRANTS FOR 'scheduler_app'@'%s';\n" "$ALLOWED_HOST" | mariadb_client
