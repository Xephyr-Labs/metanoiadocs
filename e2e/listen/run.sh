#!/usr/bin/env bash
# Listen checks (browser) against a fresh stack.
#   e2e/listen/run.sh          build, run every check, tear down
#   KEEP=1 e2e/listen/run.sh   leave the stack up afterwards
set -euo pipefail
cd "$(dirname "$0")/../.."
STACK="docker compose -p mdocs-listen -f docker-compose.yaml -f e2e/listen/compose.yml"
export DB_PASSWORD=listentest
trap '[ -n "${KEEP:-}" ] || $STACK down -v' EXIT
$STACK down -v --remove-orphans
$STACK up -d --build
for i in $(seq 1 90); do
  curl -sf -o /dev/null http://localhost:8114/health && break
  if [ "$i" = 90 ]; then echo "server never became healthy"; $STACK logs server | tail -80; exit 1; fi
  sleep 2
done
status=0
(cd e2e && node listen/run.mjs) || status=1
[ "$status" = 0 ] || $STACK logs server | tail -60
exit $status
