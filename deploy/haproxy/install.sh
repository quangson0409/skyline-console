#!/usr/bin/env bash
# Install (or remove) an HAProxy service of the new console on the three controllers without restarting anything:
# the file goes where Kolla keeps it (so a later `kolla-ansible reconfigure -t loadbalancer` renders the same thing),
# is checked with the haproxy binary of Kolla's container, then the haproxy master reloads (SIGUSR2, -W mode):
# open connections stay on the old workers and a config that fails the check is never loaded.
#
# `kolla-ansible reconfigure -t loadbalancer` would also work, but it stops and starts haproxy, proxysql and
# keepalived on every node, which drops the VIP and every DB connection for a moment.
#
#   deploy/haproxy/install.sh                                  # install / update skyline-console-v2.cfg (:8090)
#   deploy/haproxy/install.sh install skyline-scheduler.cfg    # the backup-scheduler leader (:8787)
#   deploy/haproxy/install.sh install skyline-adjutant.cfg     # Adjutant, quota and project requests (:5050)
#   deploy/haproxy/install.sh remove [file]                    # take it out again
# Run from the repository root; needs SSH to the deployment node, which reaches the controllers.
set -euo pipefail

HOST="${HOST:-root@10.0.29.5}"
NODES="${NODES:-10.0.29.11 10.0.29.12 10.0.29.13}"
VIP="${VIP:-10.0.29.10}"
ACTION="${1:-install}"
NAME="${2:-skyline-console-v2.cfg}"
SRC="deploy/haproxy/$NAME"
SSH="ssh -o BatchMode=yes"
case "$NAME" in
  skyline-console-v2.cfg) CHECK_URL="http://$VIP:8090/audit-api/health" ;;
  skyline-scheduler.cfg)  CHECK_URL="http://$VIP:8787/api/v1/leader" ;;
  skyline-adjutant.cfg)   CHECK_URL="http://$VIP:5050/v1" ;;
  *) echo "unknown service file: $NAME" >&2; exit 1 ;;
esac

[[ -f "$SRC" ]] || { echo "run this from the repository root" >&2; exit 1; }
[[ "$ACTION" == install || "$ACTION" == remove ]] || { echo "usage: $0 [install|remove] [file]" >&2; exit 1; }

if [[ "$ACTION" == install ]]; then
  scp -q -o BatchMode=yes "$SRC" "$HOST:/etc/kolla/config/haproxy/services.d/$NAME"
else
  $SSH "$HOST" "rm -f /etc/kolla/config/haproxy/services.d/$NAME"
fi

# standby nodes first, the node holding the VIP last
ordered=""; last=""
for n in $NODES; do
  if $SSH "$HOST" "ssh -o BatchMode=yes root@$n \"ip -4 -o addr show | grep -q ' $VIP/'\""; then last="$n"; else ordered="$ordered $n"; fi
done
ordered="$ordered $last"

for n in $ordered; do
  echo "-- $n"
  [[ "$ACTION" == install ]] && $SSH "$HOST" "scp -q -o BatchMode=yes /etc/kolla/config/haproxy/services.d/$NAME root@$n:/tmp/$NAME"
  $SSH "$HOST" "ssh -o BatchMode=yes root@$n bash -s" <<EOF
set -euo pipefail
host=/etc/kolla/haproxy/services.d/$NAME   # mounted in the container as /var/lib/kolla/config_files/services.d/
live=/etc/haproxy/services.d/$NAME         # what the running haproxy reads (copied there by kolla_start)
if [ "$ACTION" = install ]; then
  install -m 0660 /tmp/$NAME "\$host"; rm -f /tmp/$NAME
  docker exec -u root haproxy cp /var/lib/kolla/config_files/services.d/$NAME "\$live"
else
  rm -f "\$host"
  docker exec -u root haproxy rm -f "\$live"
fi
if ! docker exec haproxy haproxy -c -q -f /etc/haproxy/haproxy.cfg -f /etc/haproxy/services.d/; then
  # never leave a file that fails the check where the next container start would load it
  rm -f "\$host"; docker exec -u root haproxy rm -f "\$live"
  echo "haproxy check failed on \$(hostname): nothing reloaded" >&2; exit 1
fi
docker exec -u root haproxy sh -c 'kill -USR2 "\$(cat /run/haproxy.pid)"'
sleep 2
docker exec haproxy sh -c 'kill -0 "\$(cat /run/haproxy.pid)"' && echo "reloaded"
EOF
done

if [[ "$ACTION" == install ]]; then
  $SSH "$HOST" "for i in 1 2 3 4 5; do curl -sf --max-time 5 $CHECK_URL && break; sleep 3; done; echo"
fi
