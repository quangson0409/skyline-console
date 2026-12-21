#!/usr/bin/env bash
# Rebuild and restart the console stack (see deploy/README.md, sections 3 and 4).
# Run from the root of the repository (Git Bash / Linux / macOS). Needs SSH access to the deployment node; no Docker on
# this machine. Images are always built on the deployment node (it has internet access and the registry).
#
# Lab mode (default): console + audit-proxy on the deployment node 10.0.29.5, port 8080. backup-scheduler is not
# deployed there any more (HA Phase B: it runs on the controllers; the old instance is kept for rollback only).
#   deploy/redeploy.sh                       # test, upload, build and restart console + audit-proxy
#   deploy/redeploy.sh console               # only the console (UI changes)
#
# Controllers mode (HA): console + audit-proxy (active/active, http://10.0.29.10:8090) and backup-scheduler
# (leader/standby, http://10.0.29.10:8787) on lab-controller-00/01/02 behind Kolla HAProxy. Images are tagged
# <version>-<git sha>, copied to each node (docker save/load) and rolled out one controller at a time; a node that does
# not come back healthy stops the rollout.
#   TARGET=controllers deploy/redeploy.sh                # all three services
#   TARGET=controllers deploy/redeploy.sh console        # only the console
#   TARGET=controllers deploy/redeploy.sh backup-scheduler
#   TARGET=controllers NODES="10.0.29.12" deploy/redeploy.sh
#
#   SKIP_TESTS=1 deploy/redeploy.sh          # skip the local test run
#   HOST=root@10.0.29.5 REMOTE_DIR=/opt/skyline-console-new deploy/redeploy.sh
#
# Nothing secret is read or sent from this machine: passwords live in /etc/kolla/audit-proxy on the deployment node
# (compose env_file); controllers mode copies those files node to node into /etc/skyline-console when missing.
set -euo pipefail

HOST="${HOST:-root@10.0.29.5}"
REMOTE_DIR="${REMOTE_DIR:-/opt/skyline-console-new}"
REGISTRY="${REGISTRY:-10.0.29.5:5000}"
TARGET="${TARGET:-lab}"
NODES="${NODES:-10.0.29.11 10.0.29.12 10.0.29.13}"
VIP="${VIP:-10.0.29.10}"
COMPOSE="docker compose -f docker-compose.lab.yml"
SSH="ssh -o BatchMode=yes"

declare -A TAG=( [audit-proxy]=1.0.0 [backup-scheduler]=1.0.0 [console]=2.0.0 )
TARGETS=("$@")
case "$TARGET" in
  lab)
    [[ ${#TARGETS[@]} -gt 0 ]] || TARGETS=(audit-proxy console)
    for t in "${TARGETS[@]}"; do
      # a second, file based scheduler next to the controllers' leader would fire every schedule twice
      [[ "$t" != backup-scheduler ]] || { echo "backup-scheduler runs on the controllers (TARGET=controllers)" >&2; exit 1; }
    done ;;
  controllers) [[ ${#TARGETS[@]} -gt 0 ]] || TARGETS=(audit-proxy backup-scheduler console) ;;
  *) echo "unknown TARGET: $TARGET (lab | controllers)" >&2; exit 1 ;;
esac
for t in "${TARGETS[@]}"; do [[ -n "${TAG[$t]:-}" ]] || { echo "unknown service: $t (audit-proxy | backup-scheduler | console)" >&2; exit 1; }; done
has() { local x; for x in "${TARGETS[@]}"; do [[ "$x" == "$1" ]] && return 0; done; return 1; }

[[ -f package.json && -d audit-proxy && -d backup-scheduler && -f deploy/docker-compose.lab.yml ]] \
  || { echo "run this from the repository root" >&2; exit 1; }

# controllers mode: an image per commit, so a rollback is just the previous tag; a dirty tree gets a timestamp
if [[ "$TARGET" == controllers ]]; then
  REV="$(git rev-parse --short=8 HEAD)"
  [[ -z "$(git status --porcelain)" ]] || REV="${REV}-dirty$(date +%Y%m%d%H%M%S)"
  for t in "${TARGETS[@]}"; do TAG[$t]="${TAG[$t]}-${REV}"; done
fi

echo "== 1/5 local checks"
if [[ "${SKIP_TESTS:-0}" != "1" ]]; then
  has audit-proxy       && (cd audit-proxy && node --test >/dev/null && echo "audit-proxy tests ok")
  has backup-scheduler  && (cd backup-scheduler && node --test >/dev/null && echo "backup-scheduler tests ok")
  has console           && { npx vite build --outDir "${TMPDIR:-/tmp}/skybuild" --emptyOutDir >/dev/null && echo "console builds"; }
fi
# nginx.conf must not start with a UTF-8 BOM (nginx refuses it: unknown directive "server")
if has console && [[ "$(head -c 3 nginx.conf | od -An -tx1 | tr -d ' ')" == "efbbbf" ]]; then
  echo "nginx.conf has a BOM; remove it first" >&2; exit 1
fi

echo "== 2/5 upload to ${HOST}:${REMOTE_DIR}"
$SSH "$HOST" "mkdir -p '$REMOTE_DIR'"
scp -q -o BatchMode=yes deploy/docker-compose.lab.yml deploy/docker-compose.controller.yml deploy/audit-maint.sh \
  "$HOST:$REMOTE_DIR/"
dirs=()
has audit-proxy      && dirs+=(audit-proxy)
has backup-scheduler && dirs+=(backup-scheduler)
if [[ ${#dirs[@]} -gt 0 ]]; then
  tar --exclude=node_modules --exclude=data --exclude='*.sqlite' -cf - "${dirs[@]}" | $SSH "$HOST" "tar -xf - -C '$REMOTE_DIR'"
fi
if has console; then
  tar --exclude=node_modules --exclude=dist --exclude=audit-proxy --exclude=backup-scheduler --exclude=.git \
      --exclude=scripts/.real.mjs --exclude=docs --exclude=mockups --exclude=deploy --exclude='.build-*' -cf - . \
    | $SSH "$HOST" "rm -rf '$REMOTE_DIR/console' && mkdir -p '$REMOTE_DIR/console' && tar -xf - -C '$REMOTE_DIR/console'"
fi

echo "== 3/5 build images on the deployment node"
for t in "${TARGETS[@]}"; do
  $SSH "$HOST" "cd '$REMOTE_DIR' && docker build -q -t '$REGISTRY/skyline/$t:${TAG[$t]}' '$t'"
done

if [[ "$TARGET" == lab ]]; then
  echo "== 4/5 restart"
  $SSH "$HOST" "cd '$REMOTE_DIR' && $COMPOSE config -q && $COMPOSE up -d"

  echo "== 5/5 health"
  $SSH "$HOST" "cd '$REMOTE_DIR'; for s in audit-proxy; do
      c=\$($COMPOSE ps -q \$s); for i in \$(seq 1 40); do
        [ \"\$(docker inspect -f '{{.State.Health.Status}}' \$c)\" = healthy ] && break; sleep 2; done
      echo \"\$s: \$(docker inspect -f '{{.State.Health.Status}}' \$c)\"; done
    $COMPOSE ps --format '{{.Name}} {{.Status}}'
    curl -s -o /dev/null -w 'console           %{http_code}\n' http://127.0.0.1:8080/
    curl -s -o /dev/null -w 'scheduler-health  %{http_code}\n' http://127.0.0.1:8080/scheduler-api/health
    printf 'audit-health       '; curl -s http://127.0.0.1:8080/audit-api/health; echo"
  echo "done. In the browser press Ctrl+F5 to drop the cached JavaScript."
  exit 0
fi

# ---- controllers mode ------------------------------------------------------------------------------------------
# Every controller command runs from the deployment node (its SSH key reaches the controllers); the script for one
# node is sent on stdin, so nothing is quoted twice.
SET_CONSOLE=""; SET_AUDIT=""; SET_SCHED=""
has console          && SET_CONSOLE="$REGISTRY/skyline/console:${TAG[console]}"
has audit-proxy      && SET_AUDIT="$REGISTRY/skyline/audit-proxy:${TAG[audit-proxy]}"
has backup-scheduler && SET_SCHED="$REGISTRY/skyline/backup-scheduler:${TAG[backup-scheduler]}"

echo "== 4/5 rolling update: $NODES"
for node in $NODES; do
  echo "-- $node"
  $SSH "$HOST" "set -e
    scp -q -o BatchMode=yes '$REMOTE_DIR/docker-compose.controller.yml' '$REMOTE_DIR/audit-maint.sh' root@$node:/tmp/
    ssh -o BatchMode=yes root@$node 'test -f /etc/skyline-console/db.env && test -f /etc/skyline-console/scheduler.env \
      && test -f /etc/skyline-console/maint.env' || {
      echo 'copying secrets to /etc/skyline-console'
      ssh -o BatchMode=yes root@$node 'install -d -m 0700 /etc/skyline-console'
      scp -q -o BatchMode=yes -p /etc/kolla/audit-proxy/db.env /etc/kolla/audit-proxy/scheduler.env \
        /etc/kolla/audit-proxy/maint.env root@$node:/etc/skyline-console/
      ssh -o BatchMode=yes root@$node 'chmod 0600 /etc/skyline-console/*.env'
    }
    # scheduler_app password (backup-scheduler/scripts/provision-db.sh, HA Phase B)
    ssh -o BatchMode=yes root@$node 'test -f /etc/skyline-console/scheduler-db.env' || {
      test -f /etc/kolla/audit-proxy/scheduler-db.env || { echo 'run backup-scheduler/scripts/provision-db.sh first' >&2; exit 1; }
      ssh -o BatchMode=yes root@$node 'install -d -m 0700 /etc/skyline-console'
      scp -q -o BatchMode=yes -p /etc/kolla/audit-proxy/scheduler-db.env root@$node:/etc/skyline-console/
      ssh -o BatchMode=yes root@$node 'chmod 0600 /etc/skyline-console/scheduler-db.env'
    }
    # the registry needs a login the controllers do not have (Kolla passes it per pull): ship the image instead
    for img in $SET_CONSOLE $SET_AUDIT $SET_SCHED; do
      ssh -o BatchMode=yes root@$node \"docker image inspect \$img >/dev/null 2>&1\" \
        || docker save \$img | ssh -o BatchMode=yes root@$node 'docker load -q'
    done"
  $SSH "$HOST" "ssh -o BatchMode=yes root@$node bash -s" <<EOF
set -euo pipefail
mkdir -p '$REMOTE_DIR' && cd '$REMOTE_DIR'
install -m 0644 /tmp/docker-compose.controller.yml docker-compose.controller.yml
install -m 0755 /tmp/audit-maint.sh audit-maint.sh
rm -f /tmp/docker-compose.controller.yml /tmp/audit-maint.sh
# .env keeps the image of a service this run does not touch
touch .env
cur() { sed -n "s/^\$1=//p" .env; }
console_img='${SET_CONSOLE}'; audit_img='${SET_AUDIT}'; sched_img='${SET_SCHED}'
[ -n "\$console_img" ] || console_img="\$(cur CONSOLE_IMAGE)"
[ -n "\$audit_img" ] || audit_img="\$(cur AUDIT_PROXY_IMAGE)"
[ -n "\$sched_img" ] || sched_img="\$(cur SCHEDULER_IMAGE)"
[ -n "\$console_img" ] && [ -n "\$audit_img" ] && [ -n "\$sched_img" ] \
  || { echo "no image yet for console, audit-proxy or backup-scheduler: deploy all three once" >&2; exit 1; }
printf 'NODE_IP=%s\nCONSOLE_IMAGE=%s\nAUDIT_PROXY_IMAGE=%s\nSCHEDULER_IMAGE=%s\n' '$node' "\$console_img" "\$audit_img" "\$sched_img" > .env.new
mv .env.new .env
C="docker compose -f docker-compose.controller.yml"
\$C config -q
\$C up -d --pull never --remove-orphans
for i in \$(seq 1 45); do
  [ "\$(curl -s -o /dev/null -w '%{http_code}' http://$node:8091/audit-api/health)" = 200 ] && break; sleep 2
done
code=\$(curl -s -o /dev/null -w '%{http_code}' http://$node:8091/audit-api/health)
echo "health $node: \$code"
[ "\$code" = 200 ] || { \$C ps; exit 1; }
for i in \$(seq 1 30); do
  [ "\$(curl -s -o /dev/null -w '%{http_code}' http://$node:8787/api/v1/health)" = 200 ] && break; sleep 2
done
role=\$(curl -s http://$node:8787/api/v1/health | sed -n 's/.*"role":"\([a-z]*\)".*/\1/p')
echo "scheduler $node: \${role:-down}"
[ -n "\$role" ] || { docker logs --tail 20 "\$(\$C ps -q backup-scheduler)"; exit 1; }
echo '17 3 * * * root $REMOTE_DIR/audit-maint.sh' > /etc/cron.d/skyline-audit-maint
chmod 0644 /etc/cron.d/skyline-audit-maint
EOF
done

echo "== 5/5 through the VIP"
$SSH "$HOST" "curl -s -o /dev/null -w 'console via VIP     %{http_code}\n' http://$VIP:8090/ || true
  printf 'audit-health via VIP '; curl -s --max-time 5 http://$VIP:8090/audit-api/health || echo 'not reachable (HAProxy service not installed yet?)'; echo
  curl -s -o /dev/null -w 'scheduler via VIP   %{http_code}\n' http://$VIP:8090/scheduler-api/health || true
  printf 'scheduler leader    '; curl -s --max-time 5 http://$VIP:8787/api/v1/leader || echo 'not reachable (skyline-scheduler.cfg not installed yet?)'; echo"
echo "done: ${TARGETS[*]} at ${REV} on $NODES. In the browser press Ctrl+F5 to drop the cached JavaScript."
