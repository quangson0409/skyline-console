#!/usr/bin/env bash
# Daily audit log retention (audit-proxy/src/maintenance.js: add next months' partitions, drop expired ones).
# Installed by deploy/redeploy.sh on the three controllers as /opt/skyline-console-new/audit-maint.sh with
#   /etc/cron.d/skyline-audit-maint:  17 3 * * * root /opt/skyline-console-new/audit-maint.sh
# It runs only on the node that holds the VIP, so the three nodes never reorganize partitions at the same time.
# Output goes to syslog (tag skyline-audit-maint).
set -euo pipefail

VIP="${VIP:-10.0.29.10}"
DIR="${DIR:-/opt/skyline-console-new}"

ip -4 -o addr show | grep -q " ${VIP}/" || exit 0

# shellcheck disable=SC1091
source "$DIR/.env" # AUDIT_PROXY_IMAGE
# host network: Kolla's dockerd runs with "bridge": "none", so a plain `docker run` has no network (ENETUNREACH)
docker run --rm --log-driver none --network host \
  --env-file /etc/skyline-console/db.env --env-file /etc/skyline-console/maint.env \
  -e DB_DRIVER=mariadb -e DB_HOST="$VIP" -e DB_NAME=skyline_audit \
  -e KEYSTONE_URL="http://$VIP:5000" -e RETENTION_DAYS=180 \
  "$AUDIT_PROXY_IMAGE" node src/maintenance.js 2>&1 | logger -t skyline-audit-maint
