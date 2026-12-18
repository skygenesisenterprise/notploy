#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../../.." && pwd)"
TMP="$(mktemp -d "${TMPDIR:-/tmp}/notploy-installer.XXXXXX")"
cleanup(){ rm -rf "$TMP"; }
trap cleanup EXIT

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

export MOCK_DOCKER_DIR="$TMP"
make_mock_docker "$TMP"
export PATH="$TMP/bin:$PATH"
export SUDO_CMD=""
export NOTPLOY_DNS_HOST_PORT=53

run_suite() {
  local installer="$1"
  local name
  name="$(basename "$(dirname "$installer")")/$(basename "$installer")"
  # shellcheck source=/dev/null
  NOTPLOY_SOURCE_ONLY=1 source "$installer"
  [ "$(resolve_docker_image latest)" = "$NOTPLOY_IMAGE:latest" ] || fail "latest"
  [ "$(resolve_docker_image v1.4.5)" = "$NOTPLOY_IMAGE:v1.4.5" ] || fail "version tag"
  [ "$(NOTPLOY_IMAGE=local/app@sha256:pin resolve_docker_image latest)" = local/app@sha256:pin ] || fail "pinned digest"

  # Scenario 1: historical failed task exists, but newest task is running => no failure without snapshot
  cat > "$TMP/notploy.ps" <<'PS'
new1|Running 5 seconds ago||ghcr.io/skygenesisenterprise/notploy:v1.4.5|running
old1|Failed 2 hours ago|boom|ghcr.io/skygenesisenterprise/notploy:old|shutdown
PS
  out="$(service_task_failure notploy)"
  [ -z "$out" ] || fail "$name: historical failed task should not fail convergence: $out"

  # Scenario 2: snapshot hides historical failure
  cat > "$TMP/snap.ids" <<'ID'
old1
ID
  out="$(service_task_failure notploy "$TMP/snap.ids")"
  [ -z "$out" ] || fail "$name: snapshot should ignore historical failed task"

  # Scenario 3: new deployment has a failed current task after snapshot
  cat > "$TMP/notploy2.ps" <<'PS'
new2|Failed 1 second ago|port already used|ghcr.io/skygenesisenterprise/notploy:v1.4.5|shutdown
old1|Failed 2 hours ago|boom|ghcr.io/skygenesisenterprise/notploy:old|shutdown
PS
  cat > "$TMP/snap2.ids" <<'ID'
old1
ID
  out="$(service_task_failure notploy2 "$TMP/snap2.ids")"
  [ -n "$out" ] || fail "$name: current deployment failure must be reported"
  echo "$out" | grep -q "port already used" || fail "$name: failure details missing"

  # Scenario 4: newest task bad (restart loop) with no snapshot => fail fast
  cat > "$TMP/notploy3.ps" <<'PS'
newbad|Failed 1 second ago|restart loop|ghcr.io/skygenesisenterprise/notploy:v1.4.5|shutdown
oldok|Running 1 hour ago||ghcr.io/skygenesisenterprise/notploy:old|running
PS
  out="$(service_task_failure notploy3)"
  echo "$out" | grep -q "restart loop" || fail "$name: newest bad task should fail fast"

  # Scenario 5: convergence success with expected image
  cat > "$TMP/notploy.inspect" <<'INS'
UPDATE_STATE=completed
REPLICAS=1
IMAGE=ghcr.io/skygenesisenterprise/notploy:v1.4.5
INS
  cat > "$TMP/notploy-api.inspect" <<'INS'
UPDATE_STATE=completed
REPLICAS=1
IMAGE=ghcr.io/skygenesisenterprise/notploy:v1.4.5
INS
  cat > "$TMP/notploy-api.ps" <<'PS'
api1|Running 2 seconds ago||ghcr.io/skygenesisenterprise/notploy:v1.4.5|running
PS
  if ! wait_for_services_convergence 1 "notploy-api notploy" "" "ghcr.io/skygenesisenterprise/notploy:v1.4.5" >"$TMP/npconv.out" 2>&1; then
    cat "$TMP/npconv.out" >&2; fail "$name: convergence should succeed"
  fi

  # Scenario 6: image mismatch fails (wrong running digest)
  cat > "$TMP/notploy.ps" <<'PS'
new1|Running 5 seconds ago||ghcr.io/skygenesisenterprise/notploy@sha256:wrong|running
PS
  if wait_for_services_convergence 1 "notploy" "" "ghcr.io/skygenesisenterprise/notploy@sha256:expected" >"$TMP/npconv2.out" 2>&1; then
    fail "$name: image mismatch should fail"
  fi

  # Scenario 7: paused update fails
  cat > "$TMP/notploy.inspect" <<'INS'
UPDATE_STATE=paused
REPLICAS=1
IMAGE=ghcr.io/skygenesisenterprise/notploy:v1.4.5
INS
  if wait_for_services_convergence 1 "notploy" "" "ghcr.io/skygenesisenterprise/notploy:v1.4.5" >"$TMP/npconv3.out" 2>&1; then
    fail "$name: paused update should fail"
  fi

  # Scenario 8: multiple replicas, one bad digest must fail
  cat > "$TMP/notploy.inspect" <<'INS'
UPDATE_STATE=completed
REPLICAS=2
IMAGE=ghcr.io/skygenesisenterprise/notploy@sha256:expected
INS
  cat > "$TMP/notploy.ps" <<'PS'
r1|Running 5 seconds ago||ghcr.io/skygenesisenterprise/notploy@sha256:expected|running
r2|Running 4 seconds ago||ghcr.io/skygenesisenterprise/notploy@sha256:wrong|running
PS
  if wait_for_services_convergence 1 "notploy" "" "ghcr.io/skygenesisenterprise/notploy@sha256:expected" >"$TMP/npconv4.out" 2>&1; then
    fail "$name: mixed replica digests should fail"
  fi

  # A healthy first task or a cached startup message cannot mask a bad replica.
  (
    sleep(){ :; }
    service_running_count(){ echo 2; }
    service_task_failure(){ :; }
    curl(){ echo 200; }
    docker(){
      case "$1" in
        ps) printf 'first\nsecond\n' ;;
        service) echo 2 ;;
        logs) echo 'Server Started on:' ;;
        exec) [ "$2" = first ] || [ "$second" = healthy ] ;;
      esac
    }
    second=unhealthy
    if wait_for_api_ready 1 >/dev/null 2>&1; then fail "accepted unhealthy replica"; fi
    second=healthy
    wait_for_api_ready 1 >/dev/null || fail "healthy replicas rejected"
    service_task_failure(){ echo "Failed|restart"; }
    rc=0
    wait_for_api_ready 1 >/dev/null 2>&1 || rc=$?
    [ "$rc" = 2 ] || fail "lost readiness failure code"
  )

  # Exercise the actual updater, including its exit trap and CLI failure codes.
  for expected_rc in 0 2 3 4; do
    rc=0
    (
      export TMPDIR="$TMP"
      PRETTY=0
      NOTPLOY_INSTALLED=1
      NOTPLOY_API_READY_TIMEOUT=2
      for fn in setup_log print_header step ok require_elevation assert_docker_ready ensure_config_dir \
        detect_notploy_installation service_exists pull_notploy_image pull_support_images notploy_product_env \
        api_internal_url_value write_api_routes_manifest wait_for_postgres_ready wait_for_redis_ready \
        verify_notploy_service_ports on_exit; do
        eval "$fn(){ :; }"
      done
      detect_version(){ echo v1.4.5; }
      resolve_docker_image(){ echo registry.local:5000/app:v1.4.5; }
      for role in notploy notploy-api; do
        echo 'old|Failed yesterday|historic|old|shutdown' > "$TMP/$role.ps"
      done
      ensure_api_routes_mount(){
        grep -qx old "$update_snapshot_dir/notploy.ids" && grep -qx old "$update_snapshot_dir/notploy-api.ids"
      }
      wait_for_api_ready(){
        grep -qx old "$2" && touch "$TMP/ready"
      }
      docker(){
        case "$1 $2" in
          "image inspect") printf '%s\n' other/app@sha256:bad registry.local:5000/app@sha256:good ;;
          "service update")
            [ "$3" = --image ] || return 0
            [ "$4" = registry.local:5000/app:v1.4.5@sha256:good ] || return 1
            local role="${!#}" image="$4" state=completed
            if [ "$role" = notploy ]; then
              case "$expected_rc" in
                2) echo 'new|Rejected now|no node|old|shutdown' >> "$TMP/$role.ps";;
                3) state=rollback_completed;;
                4) image=registry.local:5000/app:v1.4.5@sha256:bad;;
              esac
            fi
            printf 'REPLICAS=1\nUPDATE_STATE=%s\nIMAGE=%s\n' "$state" "$4" > "$TMP/$role.inspect"
            echo "current|Running now||$image|running" >> "$TMP/$role.ps"
            ;;
          *) command docker "$@" ;;
        esac
      }
      update_notploy
    ) > "$TMP/updater.log" 2>&1 || rc=$?
    [ "$rc" = "$expected_rc" ] || { cat "$TMP/updater.log"; fail "updater returned $rc instead of $expected_rc"; }
    if [ "$rc" = 0 ]; then
      [ -f "$TMP/ready" ] || fail "readiness was skipped"
      rm "$TMP/ready"
    else
      [ ! -f "$TMP/ready" ] || fail "readiness after failed convergence"
    fi
    ! compgen -G "$TMP/notploy-update.*" >/dev/null || fail "snapshot leak"
  done
}

run_suite "$ROOT/install.sh"
run_suite "$ROOT/web/apps/website/public/install.sh"
echo "installer regression: OK"
