#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
diff -u install.sh web/apps/website/public/install.sh >/dev/null || {
  echo "install.sh and web/apps/website/public/install.sh differ" >&2
  diff -u install.sh web/apps/website/public/install.sh | sed -n '1,120p' >&2
  exit 1
}
for f in install.sh web/apps/website/public/install.sh; do
  bash -n "$f"
  if grep -n 'if ! wait_for_services_convergence' "$f"; then
    echo "bad convergence exit-code pattern in $f" >&2
    exit 1
  fi
  grep -q 'wait_for_services_convergence .* || rc=\$?' "$f" || { echo "missing rc capture in $f" >&2; exit 1; }
  grep -q 'service_task_snapshot_dir "$update_snapshot_dir" notploy-api notploy' "$f" || { echo "missing snapshot capture in $f" >&2; exit 1; }
  grep -q 'cleanup_update_snapshot' "$f" || { echo "missing snapshot cleanup in $f" >&2; exit 1; }
done
echo "installers: OK"
