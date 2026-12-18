#!/usr/bin/env bash
# Single-node disposable test resources. Images must already be loaded.
set -eo pipefail
cd "$(dirname "$0")/.."
NOTPLOY_SOURCE_ONLY=1 source ./install.sh
SUDO_CMD=""
base=${1:?pass the source image}
candidate=${2:?pass the candidate image}
prefix="np-check-$(openssl rand -hex 6)"
net=$prefix-net
vol=$prefix-config
secret=$prefix-secret
api=$prefix-api
client=$prefix-client
pg=$prefix-db
cache=$prefix-cache
cleanup() {
    docker service rm "$api" "$client" >/dev/null 2>&1 || true
    docker rm -f "$pg" "$cache" >/dev/null 2>&1 || true
    for i in {1..30}; do
        docker volume rm "$vol" >/dev/null 2>&1 || true
        docker network rm "$net" >/dev/null 2>&1 || true
        if ! docker volume inspect "$vol" >/dev/null 2>&1 && ! docker network inspect "$net" >/dev/null 2>&1; then break; fi
        sleep 1
    done
    docker secret rm "$secret" >/dev/null 2>&1 || true
    docker image rm "localhost:1/$prefix:source" "localhost:1/$prefix:candidate" >/dev/null 2>&1 || true
    rm -rf "$tmp"
}
[[ $(docker info --format '{{.Swarm.Nodes}} {{.Swarm.ControlAvailable}}') == '1 true' ]]
for image in "$base" "$candidate" postgres:16-alpine redis:7-alpine; do
    docker image inspect "$image" >/dev/null
done
tmp=$(mktemp -d)
trap cleanup EXIT
# Avoid pulling a newer mutable tag when Swarm schedules a task.
docker tag "$base" "localhost:1/$prefix:source"
docker tag "$candidate" "localhost:1/$prefix:candidate"
echo "Testing $base -> $candidate"
base="localhost:1/$prefix:source"
candidate="localhost:1/$prefix:candidate"
docker network create --driver overlay --internal --attachable "$net"
docker volume create "$vol"
openssl rand -hex 24 | docker secret create "$secret" -
docker run --rm -d --name "$pg" --network "$net" -e POSTGRES_PASSWORD=fixture postgres:16-alpine
docker run --rm -d --name "$cache" --network "$net" redis:7-alpine
common=(--detach --no-resolve-image --network "$net" -e HOST=0.0.0.0 --health-interval 3s --stop-grace-period 3s
    --secret "$secret" -e "BETTER_AUTH_SECRET_FILE=/run/secrets/$secret"
    -e "DATABASE_URL=postgres://postgres:fixture@$pg:5432/postgres" -e "REDIS_URL=redis://$cache:6379")
docker service create "${common[@]}" --name "$api" \
    --mount "type=volume,source=$vol,target=/etc/notploy" \
    -e NOTPLOY_ROLE=api -e PORT=4000 -e NOTPLOY_RUN_MIGRATIONS=1 "$base"
docker service create "${common[@]}" --name "$client" -e NOTPLOY_ROLE=client \
    -e PORT=3000 -e "API_INTERNAL_URL=http://$api:4000" "$base"
probe() {
    local svc=$1 id
    for i in {1..60}; do
        id=$(docker ps -q --filter "label=com.docker.swarm.service.name=$svc")
        if [[ -n "$id" ]] && docker exec "$id" /usr/local/bin/entrypoint.sh healthcheck >/dev/null 2>&1; then return 0; fi
        sleep 2
    done
    docker service ps "$svc" --no-trunc
    return 1
}
probe "$api"
probe "$client"
sql(){ docker exec "$pg" psql -U postgres -At -v ON_ERROR_STOP=1 -c "$1"; }
sql "insert into \"webServerSettings\" (id, \"letsEncryptEmail\", created_at, updated_at) values ('check','ops@example.org',now(),now())"
container(){ docker ps -q --filter "label=com.docker.swarm.service.name=$api"; }
docker exec "$(container)" sh -ec "sha256sum /run/secrets/$secret > /etc/notploy/test-marker"
service_task_snapshot_dir "$tmp" "$api" "$client"
for svc in "$api" "$client"; do
    docker service update --detach --no-resolve-image --image "$candidate" "$svc"
done
wait_for_services_convergence 180 "$api $client" "$tmp" "$candidate"
probe "$api"
probe "$client"
docker exec "$(container)" sha256sum -c /etc/notploy/test-marker
[[ $(sql "select \"letsEncryptEmail\" from \"webServerSettings\" where id='check'") == ops@example.org ]]
echo "Upgrade $base -> $candidate: OK"

# Roll back only the two disposable services. Keep the upgraded database.
for svc in "$api" "$client"; do
    docker service rollback --detach=false "$svc"
    [[ $(docker service inspect "$svc" --format '{{.UpdateStatus.State}}') == rollback_completed ]]
    verify_service_image "$svc" "$base"
    probe "$svc"
done
rc=0
wait_for_services_convergence 3 "$api $client" "$tmp" "$candidate" 2>"$tmp/rollback.log" || rc=$?
[[ $rc == 3 ]] || { cat "$tmp/rollback.log" >&2; exit 1; }
docker exec "$(container)" sha256sum -c /etc/notploy/test-marker
[[ $(sql "select \"letsEncryptEmail\" from \"webServerSettings\" where id='check'") == ops@example.org ]]
echo "Rollback to $base detected and verified: OK"
