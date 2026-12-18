#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../../.." && pwd)"
# shellcheck source=/dev/null
NOTPLOY_SOURCE_ONLY=1 source "$ROOT/install.sh"

fail(){ echo "FAIL: $*" >&2; exit 1; }

make_mock_docker() {
  local dir="$1"
  mkdir -p "$dir/bin"
  cat > "$dir/bin/docker" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
cmd="$1"; shift
case "$cmd" in
  service)
    sub="$1"; shift
    case "$sub" in
      ps)
        svc=""; format=""; filter=""
        while [ $# -gt 0 ]; do
          case "$1" in
            --no-trunc) shift;;
            --format) format="$2"; shift 2;;
            --filter) filter="$2"; shift 2;;
            -q) format="{{.ID}}"; shift;;
            *) svc="$1"; shift;;
          esac
        done
        file="${MOCK_DOCKER_DIR}/${svc}.ps"
        [ -f "$file" ] || exit 0
        if [ "$format" = "{{.ID}}" ]; then awk -F'|' '{print $1}' "$file"; exit 0; fi
        while IFS='|' read -r id state err image desired; do
          [ -n "$id" ] || continue
          if [ "$filter" = "desired-state=running" ] && [ "$desired" != "running" ]; then continue; fi
          case "$format" in
            '{{.CurrentState}}|{{.Error}}') printf '%s|%s\n' "$state" "$err" ;;
            '{{.ID}}|{{.CurrentState}}|{{.Error}}') printf '%s|%s|%s\n' "$id" "$state" "$err" ;;
            '{{.CurrentState}}') printf '%s\n' "$state" ;;
            '{{.Image}}') printf '%s\n' "$image" ;;
            *) printf '%s\n' "$state" ;;
          esac
        done < "$file"
        ;;
      inspect)
        svc=""; format=""
        while [ $# -gt 0 ]; do
          case "$1" in
            --format) format="$2"; shift 2;;
            *) svc="$1"; shift;;
          esac
        done
        file="${MOCK_DOCKER_DIR}/${svc}.inspect"
        [ -f "$file" ] || { echo "not found" >&2; exit 1; }
        # shellcheck disable=SC1090
        source "$file"
        case "$format" in
          *UpdateStatus.State*) printf '%s\n' "${UPDATE_STATE:-}" ;;
          *Replicas*) printf '%s\n' "${REPLICAS:-1}" ;;
          *ContainerSpec.Image*) printf '%s\n' "${IMAGE:-}" ;;
          *) printf '%s\n' "${IMAGE:-}" ;;
        esac
        ;;
      *) exit 0 ;;
    esac
    ;;
  *) exit 0 ;;
esac
EOF
  chmod +x "$dir/bin/docker"
}

TMP="$(mktemp -d /tmp/opencode/notploy-installer.XXXXXX)"
cleanup(){ rm -rf "$TMP"; }
trap cleanup EXIT
export MOCK_DOCKER_DIR="$TMP"
make_mock_docker "$TMP"
export PATH="$TMP/bin:$PATH"
export SUDO_CMD=""
export NOTPLOY_DNS_HOST_PORT=53

# Scenario 1: historical failed task exists, but newest task is running => no failure without snapshot
cat > "$TMP/notploy.ps" <<'PS'
new1|Running 10 seconds ago||ghcr.io/skygenesisenterprise/notploy:v1.4.5|running
old1|Failed 2 hours ago|boom|ghcr.io/skygenesisenterprise/notploy:old|shutdown
PS
out="$(service_task_failure notploy)"
[ -z "$out" ] || fail "historical failure should be ignored when newest task is running"

# Scenario 2: snapshot-aware ignores historical and sees only new
cat > "$TMP/snap.ids" <<'ID'
old1
ID
out="$(service_task_failure notploy "$TMP/snap.ids")"
[ -z "$out" ] || fail "snapshot should ignore historical failed task"

# Scenario 3: new deployment has a failed current task after snapshot
cat > "$TMP/notploy2.ps" <<'PS'
new2|Failed 1 second ago|port already used|ghcr.io/skygenesisenterprise/notploy:v1.4.5|shutdown
old1|Failed 2 hours ago|boom|ghcr.io/skygenesisenterprise/notploy:old|shutdown
PS
cat > "$TMP/snap2.ids" <<'ID'
old1
ID
out="$(service_task_failure notploy2 "$TMP/snap2.ids")"
[ -n "$out" ] || fail "current deployment failure must be reported"
echo "$out" | grep -q "port already used" || fail "failure details missing"

# Scenario 4: newest task bad (restart loop) with no snapshot => fail fast
cat > "$TMP/notploy3.ps" <<'PS'
newbad|Failed 1 second ago|restart loop|ghcr.io/skygenesisenterprise/notploy:v1.4.5|shutdown
oldok|Running 1 hour ago||ghcr.io/skygenesisenterprise/notploy:old|running
PS
out="$(service_task_failure notploy3)"
echo "$out" | grep -q "restart loop" || fail "newest bad task should fail fast"

# Scenario 5: convergence success with expected image
cat > "$TMP/notploy.inspect" <<'INS'
UPDATE_STATE=completed
REPLICAS=1
IMAGE=ghcr.io/skygenesisenterprise/notploy:v1.4.5
INS
cat > "$TMP/notploy-api.ps" <<'PS'
api1|Running 5 seconds ago||ghcr.io/skygenesisenterprise/notploy:v1.4.5|running
PS
cat > "$TMP/notploy-api.inspect" <<'INS'
UPDATE_STATE=completed
REPLICAS=1
IMAGE=ghcr.io/skygenesisenterprise/notploy:v1.4.5
INS
mkdir -p "$TMP/snapdir"
printf 'oldx\n' > "$TMP/snapdir/notploy-api.ids"
printf 'old1\n' > "$TMP/snapdir/notploy.ids"
wait_for_services_convergence 1 "notploy-api notploy" "$TMP/snapdir" "ghcr.io/skygenesisenterprise/notploy:v1.4.5" || fail "convergence should succeed"

# Scenario 6: paused/rollback state fails
cat > "$TMP/notploy.inspect" <<'INS'
UPDATE_STATE=paused
REPLICAS=1
IMAGE=ghcr.io/skygenesisenterprise/notploy:v1.4.5
INS
set +e
wait_for_services_convergence 1 "notploy" "$TMP/snapdir" "ghcr.io/skygenesisenterprise/notploy:v1.4.5" >"$TMP/npconv.out" 2>&1
rc=$?
set -e
[ "$rc" -eq 3 ] || fail "paused update should return code 3, got $rc"

# Scenario 7: rollback_completed fails
cat > "$TMP/notploy.inspect" <<'INS'
UPDATE_STATE=rollback_completed
REPLICAS=1
IMAGE=ghcr.io/skygenesisenterprise/notploy:v1.4.5
INS
set +e
wait_for_services_convergence 1 "notploy" "$TMP/snapdir" "ghcr.io/skygenesisenterprise/notploy:v1.4.5" >"$TMP/npconv3.out" 2>&1
rc=$?
set -e
[ "$rc" -eq 3 ] || fail "rollback should return code 3, got $rc"

# Scenario 8: wrong image fails
cat > "$TMP/notploy.inspect" <<'INS'
UPDATE_STATE=completed
REPLICAS=1
IMAGE=ghcr.io/skygenesisenterprise/notploy:wrong
INS
set +e
wait_for_services_convergence 1 "notploy" "$TMP/snapdir" "ghcr.io/skygenesisenterprise/notploy:v1.4.5" >"$TMP/npconv2.out" 2>&1
rc=$?
set -e
[ "$rc" -eq 4 ] || fail "image mismatch should return code 4, got $rc"

# Scenario 9: missing running replica times out
cat > "$TMP/notploy.inspect" <<'INS'
UPDATE_STATE=completed
REPLICAS=1
IMAGE=ghcr.io/skygenesisenterprise/notploy:v1.4.5
INS
cat > "$TMP/notploy.ps" <<'PS'
new1|Starting 1 second ago||ghcr.io/skygenesisenterprise/notploy:v1.4.5|starting
PS
set +e
wait_for_services_convergence 1 "notploy" "$TMP/snapdir" "ghcr.io/skygenesisenterprise/notploy:v1.4.5" >"$TMP/npconv4.out" 2>&1
rc=$?
set -e
[ "$rc" -eq 1 ] || fail "non-converged service should timeout with code 1, got $rc"

echo "installer regression: OK"
