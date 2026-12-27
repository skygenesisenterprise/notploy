#!/usr/bin/env bash
set -euo pipefail

# Isolated Docker Swarm update/rollback integration harness.
#
# A disposable Docker-in-Docker daemon (DOCKER_HOST points at it) runs its own
# single-node Swarm and a local registry. The host Docker daemon and any
# existing Swarm cluster are never modified. Locally built disposable test
# images are used; nothing is pushed to an external registry.
#
# Covered:
# - real Swarm services named notploy / notploy-api plus an unrelated service;
# - successful update to a new immutable image digest;
# - service convergence and structured verification through the real
#   verifyPlatformServices() implementation;
# - Docker automatic rollback to the previous digest (rolled_back);
# - missing platform service detection;
# - preservation of the unrelated service and disposable cleanup.
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$DIR/../../../../.." && pwd)"
DIND_NAME="notploy-v149-dind-$$"
REGISTRY_IMAGE="${NOTPLOY_SWARM_TEST_REGISTRY_IMAGE:-registry:2}"
BASE_IMAGE="${NOTPLOY_SWARM_TEST_BASE_IMAGE:-busybox:1.36.1}"
DIND_IMAGE="${NOTPLOY_SWARM_TEST_DIND_IMAGE:-docker:27-dind}"
LOCAL_REGISTRY="127.0.0.1:5000"
TEST_IMAGE="$LOCAL_REGISTRY/notploy-swarm-test"
TEMP_DIR="$(mktemp -d "${TMPDIR:-/tmp}/notploy-v149-swarm.XXXXXX")"

ORIGINAL_DOCKER_HOST="${DOCKER_HOST-}"
host_docker() {
  if [ -n "$ORIGINAL_DOCKER_HOST" ]; then
    DOCKER_HOST="$ORIGINAL_DOCKER_HOST" docker "$@"
  else
    env -u DOCKER_HOST -u DOCKER_CONTEXT docker "$@"
  fi
}

cleanup() {
  if [ -n "${DOCKER_HOST:-}" ] && [[ "${DOCKER_HOST}" == tcp://127.0.0.1:* ]]; then
    for svc in notploy notploy-api customer-unrelated; do
      docker service rm "$svc" >/dev/null 2>&1 || true
    done
  fi
  host_docker rm -f "$DIND_NAME" >/dev/null 2>&1 || true
  rm -rf "$TEMP_DIR"
}
trap cleanup EXIT

if ! command -v docker >/dev/null 2>&1; then
  echo "Docker is required for the isolated Swarm harness." >&2
  exit 1
fi

echo "Starting disposable Docker-in-Docker daemon ($DIND_IMAGE)..."
host_docker run -d --privileged --name "$DIND_NAME" \
  -e DOCKER_TLS_CERTDIR= \
  -p "127.0.0.1::2375" \
  "$DIND_IMAGE" >/dev/null
API_PORT="$(host_docker port "$DIND_NAME" 2375/tcp 2>/dev/null | head -n 1 | sed -E 's/.*:([0-9]+)$/\1/')"
if [ -z "$API_PORT" ]; then
  echo "Could not resolve the disposable Docker daemon port." >&2
  host_docker logs --tail 60 "$DIND_NAME" >&2 || true
  exit 1
fi
unset DOCKER_TLS_VERIFY DOCKER_CERT_PATH DOCKER_CONTEXT
export DOCKER_HOST="tcp://127.0.0.1:${API_PORT}"

ready=0
for attempt in $(seq 1 90); do
  state="$(host_docker inspect --format '{{.State.Running}}' "$DIND_NAME" 2>/dev/null || echo false)"
  if [ "$state" != "true" ]; then
    echo "Disposable Docker daemon exited during startup." >&2
    host_docker logs --tail 80 "$DIND_NAME" >&2 || true
    exit 1
  fi
  if docker info >/dev/null 2>&1; then
    ready=1
    break
  fi
  sleep 1
done
if [ "$ready" != "1" ]; then
  echo "Disposable Docker daemon did not become ready." >&2
  host_docker logs --tail 80 "$DIND_NAME" >&2 || true
  exit 1
fi

echo "Initializing disposable single-node Swarm..."
docker swarm init --advertise-addr eth0 >/dev/null

echo "Pulling disposable images..."
docker pull "$BASE_IMAGE" >/dev/null
docker pull "$REGISTRY_IMAGE" >/dev/null

echo "Starting local disposable registry on the isolated daemon..."
docker run -d --name notploy-v149-registry --network host "$REGISTRY_IMAGE" >/dev/null
registry_ready=0
for _ in $(seq 1 30); do
  if docker run --rm --network host "$BASE_IMAGE" wget -qO- "http://127.0.0.1:5000/v2/" >/dev/null 2>&1; then
    registry_ready=1
    break
  fi
  sleep 1
done
if [ "$registry_ready" != "1" ]; then
  echo "Disposable local registry did not become ready." >&2
  docker logs --tail 40 notploy-v149-registry >&2 || true
  exit 1
fi

build_and_push() {
  local tag="$1" command="$2"
  local context="$TEMP_DIR/$tag"
  mkdir -p "$context"
  cat > "$context/Dockerfile" <<DOCKERFILE
FROM $BASE_IMAGE
LABEL org.opencontainers.image.version="$tag"
CMD $command
DOCKERFILE
  docker build -q -t "$TEST_IMAGE:$tag" "$context" >/dev/null
  docker push -q "$TEST_IMAGE:$tag" >/dev/null
  docker inspect --format '{{index .RepoDigests 0}}' "$TEST_IMAGE:$tag"
}

V1_REF="$(build_and_push v1 '["sleep","600"]')"
V2_REF="$(build_and_push v2 '["sleep","600"]')"
BAD_REF="$(build_and_push bad '["sh","-c","echo deliberate failure >&2; exit 1"]')"
V1_DIGEST="${V1_REF#*@}"
V2_DIGEST="${V2_REF#*@}"
BAD_DIGEST="${BAD_REF#*@}"

echo "Creating disposable test platform services and an unrelated workload..."
docker service create --name notploy \
  --replicas 1 --constraint 'node.role==manager' \
  --update-parallelism 1 --update-order stop-first \
  --update-failure-action rollback --update-monitor 5s \
  --env RELEASE_TAG=v1.4.8 \
  --with-registry-auth \
  "$V1_REF" >/dev/null
docker service create --name notploy-api \
  --replicas 1 --constraint 'node.role==manager' \
  --update-parallelism 1 --update-order stop-first \
  --update-failure-action rollback --update-monitor 5s \
  --env RELEASE_TAG=v1.4.8 \
  --with-registry-auth \
  "$V1_REF" >/dev/null
docker service create --name customer-unrelated \
  --replicas 1 --constraint 'node.role==manager' \
  --with-registry-auth \
  "$V1_REF" >/dev/null

wait_running() {
  local svc="$1"
  for _ in $(seq 1 60); do
    local running
    running="$(docker service ps "$svc" --filter desired-state=running --format '{{.CurrentState}}' 2>/dev/null | grep -c '^Running' || true)"
    if [ "$running" -ge 1 ]; then
      return 0
    fi
    sleep 1
  done
  echo "Service $svc did not converge." >&2
  docker service ps "$svc" >&2 || true
  return 1
}
wait_running notploy
wait_running notploy-api
wait_running customer-unrelated

run_verify() {
  (
    cd "$REPO_ROOT"
    pnpm exec tsx "$DIR/swarm-verify.mts"
  )
}

echo "Step 1/4: successful update of both platform services to the target digest..."
docker service update --force --with-registry-auth --image "$V2_REF" --env-add RELEASE_TAG=v1.5.0 notploy >/dev/null
docker service update --force --with-registry-auth --image "$V2_REF" --env-add RELEASE_TAG=v1.5.0 notploy-api >/dev/null
SWARM_VERIFY_MODE=completed \
SWARM_VERIFY_SERVICES=notploy,notploy-api \
SWARM_EXPECTED_REF="$V2_REF" \
SWARM_EXPECTED_DIGEST="$V2_DIGEST" \
SWARM_REPO="$TEST_IMAGE" \
SWARM_TAG=v1.5.0 SWARM_VERSION=1.5.0 \
SWARM_SOURCE_DIGEST="$V1_DIGEST" \
SWARM_SOURCE_REFS="{\"notploy\":\"$V1_REF\",\"notploy-api\":\"$V1_REF\"}" \
SWARM_TIMEOUT_MS=90000 \
SWARM_ASSERT_STATUS=completed \
run_verify

echo "Verifying unrelated customer workload was not modified..."
UNRELATED_IMAGE="$(docker service inspect --format '{{.Spec.TaskTemplate.ContainerSpec.Image}}' customer-unrelated)"
if [ "$UNRELATED_IMAGE" != "$V1_REF" ]; then
  echo "Unrelated service image changed: $UNRELATED_IMAGE" >&2
  exit 1
fi

echo "Step 2/4: deliberately unhealthy target image triggers Docker rollback..."
docker service update --force --with-registry-auth --image "$BAD_REF" --env-add RELEASE_TAG=v1.5.1 notploy >/dev/null || true
SWARM_VERIFY_MODE=rollback \
SWARM_VERIFY_SERVICES=notploy \
SWARM_EXPECTED_REF="$BAD_REF" \
SWARM_EXPECTED_DIGEST="$BAD_DIGEST" \
SWARM_REPO="$TEST_IMAGE" \
SWARM_TAG=v1.5.1 SWARM_VERSION=1.5.1 \
SWARM_SOURCE_DIGEST="$V2_DIGEST" \
SWARM_SOURCE_REFS="{\"notploy\":\"$V2_REF\"}" \
SWARM_TIMEOUT_MS=120000 \
SWARM_ASSERT_STATUS=rolled_back \
SWARM_ASSERT_DETAIL="rolled back" \
run_verify

echo "Step 3/4: API service remained on the previously verified target..."
SWARM_VERIFY_MODE=completed \
SWARM_VERIFY_SERVICES=notploy-api \
SWARM_EXPECTED_REF="$V2_REF" \
SWARM_EXPECTED_DIGEST="$V2_DIGEST" \
SWARM_REPO="$TEST_IMAGE" \
SWARM_TAG=v1.5.0 SWARM_VERSION=1.5.0 \
SWARM_SOURCE_DIGEST="$V1_DIGEST" \
SWARM_SOURCE_REFS="{\"notploy-api\":\"$V1_REF\"}" \
SWARM_TIMEOUT_MS=30000 \
SWARM_ASSERT_STATUS=completed \
run_verify

echo "Step 4/4: missing required platform service is detected..."
docker service rm notploy-api >/dev/null
SWARM_VERIFY_MODE=completed \
SWARM_VERIFY_SERVICES=notploy,notploy-api \
SWARM_EXPECTED_REF="$BAD_REF" \
SWARM_EXPECTED_DIGEST="$BAD_DIGEST" \
SWARM_REPO="$TEST_IMAGE" \
SWARM_TAG=v1.5.1 SWARM_VERSION=1.5.1 \
SWARM_SOURCE_DIGEST="$V2_DIGEST" \
SWARM_SOURCE_REFS="{\"notploy\":\"$V2_REF\"}" \
SWARM_TIMEOUT_MS=5000 \
SWARM_ASSERT_STATUS=manual_intervention_required \
SWARM_ASSERT_DETAIL="notploy-api" \
run_verify

echo "Isolated Docker Swarm upgrade/rollback harness passed."
