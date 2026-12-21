#!/usr/bin/env bash
# Add (or update) one MariaDB user in Kolla's ProxySQL on the three controllers WITHOUT restarting proxysql:
#   1. the user file goes to /etc/kolla/proxysql/users/<user>.yaml, so the next proxysql start (it runs --initial and
#      rebuilds its users from these files) keeps the user, also after a Kolla reconfigure;
#   2. the running proxysql gets it through its admin socket (LOAD MYSQL USERS TO RUNTIME).
# The restart of section 3.3 does the same, but it drops every DB connection of the node for a moment.
#
#   deploy/proxysql-user.sh /etc/kolla/audit-proxy/proxysql-scheduler_app.yaml
# The argument is a file on the deployment node written by a provision-db.sh. Run from the repository root; needs
# SSH to the deployment node, which reaches the controllers. No password passes through this machine or a command
# line: the ProxySQL admin password is read on each controller from the running /etc/proxysql.cnf, the user's from the file, and
# both reach the client through MYSQL_PWD / stdin.
set -euo pipefail

HOST="${HOST:-root@10.0.29.5}"
NODES="${NODES:-10.0.29.11 10.0.29.12 10.0.29.13}"
CLIENT_IMAGE="${MARIADB_CLIENT_IMAGE:-10.0.29.5:5000/openstack.kolla/mariadb-server:2026.1-ubuntu-noble}"
FILE="${1:-}"
SSH="ssh -o BatchMode=yes"

[[ "$FILE" =~ ^/[A-Za-z0-9_./-]+/proxysql-([A-Za-z0-9_]+)\.yaml$ ]] || { echo "usage: $0 /path/proxysql-<user>.yaml" >&2; exit 1; }
USER_NAME="${BASH_REMATCH[1]}"

for n in $NODES; do
  echo "-- $n"
  $SSH "$HOST" "scp -q -o BatchMode=yes -p '$FILE' root@$n:/etc/kolla/proxysql/users/$USER_NAME.yaml"
  $SSH "$HOST" "ssh -o BatchMode=yes root@$n bash -s" <<EOF
set -euo pipefail
f=/etc/kolla/proxysql/users/$USER_NAME.yaml
chmod 640 "\$f"
pw=\$(sed -n 's/^ *password: *"\(.*\)"\$/\1/p' "\$f")
# the file the running proxysql was started with (rendered by kolla_start from /etc/kolla/proxysql/proxysql.yaml)
admin=\$(docker exec proxysql cat /etc/proxysql.cnf | sed -n 's/^ *admin_credentials *= *"\([^;"]*\).*/\1/p')
[ -n "\$pw" ] && [ -n "\$admin" ] || { echo "cannot read the user or the admin credentials" >&2; exit 1; }
sql="DELETE FROM mysql_users WHERE username = '$USER_NAME';
INSERT INTO mysql_users (username, password, default_hostgroup, transaction_persistent, active) VALUES ('$USER_NAME', '\$pw', 0, 1, 1);
LOAD MYSQL USERS TO RUNTIME;
SAVE MYSQL USERS TO DISK;
SELECT username, default_hostgroup, active FROM runtime_mysql_users WHERE username = '$USER_NAME';"
printf '%s\n' "\$sql" | MYSQL_PWD="\${admin#*:}" docker run --rm -i -u 0 -e MYSQL_PWD -v proxysql_socket:/sock "$CLIENT_IMAGE" \
  mariadb -S /sock/admin.sock -u"\${admin%%:*}" --table
EOF
done
