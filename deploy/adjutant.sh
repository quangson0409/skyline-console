#!/usr/bin/env bash
# Build and roll out Adjutant on the three controllers (see docs/ADJUTANT.md). Run from the repository root; needs SSH
# to the deployment node, which reaches the controllers. No secret is read or sent from this machine.
#
#   deploy/adjutant.sh provision      # once: DB, ProxySQL user, Keystone user/roles/service, config (on 10.0.29.5)
#   deploy/adjutant.sh                # build the image, migrate the database, rolling update on the controllers
#   NODES="10.0.29.12" deploy/adjutant.sh
set -euo pipefail

HOST="${HOST:-root@10.0.29.5}"
REMOTE_DIR="${REMOTE_DIR:-/opt/skyline-console-new}"
REGISTRY="${REGISTRY:-10.0.29.5:5000}"
NODES="${NODES:-10.0.29.11 10.0.29.12 10.0.29.13}"
SECRETS_DIR="${SECRETS_DIR:-/etc/kolla/audit-proxy/adjutant}"
SSH="ssh -o BatchMode=yes"
ACTION="${1:-deploy}"

[[ -f adjutant/Dockerfile && -f deploy/docker-compose.adjutant.yml ]] || { echo "run this from the repository root" >&2; exit 1; }

echo "== upload to ${HOST}:${REMOTE_DIR}"
$SSH "$HOST" "mkdir -p '$REMOTE_DIR'"
tar -cf - adjutant | $SSH "$HOST" "rm -rf '$REMOTE_DIR/adjutant' && tar -xf - -C '$REMOTE_DIR'"
scp -q -o BatchMode=yes deploy/docker-compose.adjutant.yml "$HOST:$REMOTE_DIR/"

if [[ "$ACTION" == provision ]]; then
  $SSH "$HOST" "cd '$REMOTE_DIR/adjutant' && SECRETS_DIR='$SECRETS_DIR' bash scripts/provision.sh"
  bash deploy/proxysql-user.sh "$SECRETS_DIR/proxysql-adjutant.yaml"
  exit 0
fi
[[ "$ACTION" == deploy ]] || { echo "usage: $0 [deploy|provision]" >&2; exit 1; }

REV="$(git rev-parse --short=8 HEAD)"
[[ -z "$(git status --porcelain)" ]] || REV="${REV}-dirty$(date +%Y%m%d%H%M%S)"
IMAGE="$REGISTRY/skyline/adjutant:12.0.0-$REV"

echo "== build $IMAGE"
$SSH "$HOST" "test -f '$SECRETS_DIR/adjutant.yaml'" || { echo "run deploy/adjutant.sh provision first" >&2; exit 1; }
$SSH "$HOST" "cd '$REMOTE_DIR' && docker build -q -t '$IMAGE' adjutant"

first=1
for node in $NODES; do
  echo "-- $node"
  # the registry needs a login the controllers do not have: ship the image and the config node to node
  $SSH "$HOST" "set -e
    ssh -o BatchMode=yes root@$node 'install -d -m 0700 /etc/skyline-console && mkdir -p $REMOTE_DIR'
    scp -q -o BatchMode=yes -p '$SECRETS_DIR/adjutant.yaml' root@$node:/etc/skyline-console/adjutant.yaml
    scp -q -o BatchMode=yes '$REMOTE_DIR/docker-compose.adjutant.yml' root@$node:$REMOTE_DIR/
    ssh -o BatchMode=yes root@$node \"docker image inspect $IMAGE >/dev/null 2>&1\" \
      || docker save $IMAGE | ssh -o BatchMode=yes root@$node 'docker load -q'"
  $SSH "$HOST" "ssh -o BatchMode=yes root@$node bash -s" <<EOF
set -euo pipefail
chown 42480:42480 /etc/skyline-console/adjutant.yaml && chmod 0600 /etc/skyline-console/adjutant.yaml
cd '$REMOTE_DIR'
printf 'NODE_IP=%s\nADJUTANT_IMAGE=%s\n' '$node' '$IMAGE' > .env.adjutant
C="docker compose --env-file .env.adjutant -f docker-compose.adjutant.yml"
\$C config -q
if [ $first = 1 ]; then
  # one node applies the Django migrations before any instance of the new image serves
  # -T and </dev/null: without them `run` reads stdin, which is the rest of this script
  \$C run --rm --no-deps -T adjutant adjutant-api migrate --noinput </dev/null
fi
\$C up -d --pull never
for i in \$(seq 1 45); do
  [ "\$(curl -s -o /dev/null -w '%{http_code}' http://$node:5050/v1)" = 200 ] && break; sleep 2
done
code=\$(curl -s -o /dev/null -w '%{http_code}' http://$node:5050/v1)
echo "health $node: \$code"
[ "\$code" = 200 ] || { \$C ps; \$C logs --tail 40; exit 1; }
EOF
  first=0
done
echo "done: $IMAGE"
