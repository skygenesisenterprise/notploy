#!/usr/bin/env bash
set -euo pipefail

# Simulated two-tier centralized ingress E2E with real Traefik v3 and a real
# Docker "remote" workload network. Single Docker daemon only: the remote
# workload is isolated on a dedicated Docker network (10.90.0.0/24), not a
# separate physical host. See README.md in this directory.
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$DIR/../../../../.." && pwd)"
RUN="np-v148-e2e-$$"
NET="$RUN-net"
APP="$RUN-app"
TRAEFIK="$RUN-traefik"
WORK="$(mktemp -d)"
MARKER="NP-V148-E2E-$(date +%s)-$$"
TLS_DIR="$WORK/certs"
DYN_DIR="$WORK/dynamic"
mkdir -p "$TLS_DIR" "$DYN_DIR" "$WORK/www"
printf '%s\n' "$MARKER" > "$WORK/www/index.html"
cat > "$DYN_DIR/middlewares.yml" <<'YAML'
http:
  middlewares:
    redirect-to-https:
      redirectScheme:
        scheme: https
        permanent: true
    notploy-gateway-errors:
      errors:
        status:
          - "500-599"
        service: noop@internal
        query: "/"
YAML

cleanup() {
  docker rm -f "$APP" "$TRAEFIK" >/dev/null 2>&1 || true
  docker network rm "$NET" >/dev/null 2>&1 || true
  rm -rf "$WORK"
}
trap cleanup EXIT

for tool in docker openssl curl node; do
  command -v "$tool" >/dev/null || { echo "Missing required tool: $tool" >&2; exit 1; }
done
[ -f "$REPO_ROOT/packages/server/dist/utils/traefik/centralized.js" ] || {
  echo "Build @notploy/server first (pnpm --filter @notploy/server build)." >&2
  exit 1
}

echo "1. Isolated network, private workload and certificates"
docker network create --subnet 10.90.0.0/24 --gateway 10.90.0.1 "$NET" >/dev/null
docker run -d --name "$APP" --network "$NET" --ip 10.90.0.20 \
  -v "$WORK/www:/www:ro" "${NOTPLOY_TEST_BUSYBOX_IMAGE:-busybox:1.36.1}" \
  httpd -f -p 3000 -h /www >/dev/null

openssl req -x509 -newkey rsa:2048 -nodes -days 2 \
  -keyout "$TLS_DIR/ca.key" -out "$TLS_DIR/ca.crt" \
  -subj "/CN=Notploy v1.4.8 E2E Test CA" >/dev/null 2>&1
openssl req -newkey rsa:2048 -nodes \
  -keyout "$TLS_DIR/e2e.key" -out "$TLS_DIR/e2e.csr" \
  -subj "/CN=e2e.notploy.test" >/dev/null 2>&1
printf 'subjectAltName=DNS:e2e.notploy.test\nextendedKeyUsage=serverAuth\n' > "$TLS_DIR/ext.cnf"
openssl x509 -req -in "$TLS_DIR/e2e.csr" -CA "$TLS_DIR/ca.crt" -CAkey "$TLS_DIR/ca.key" \
  -CAcreateserial -days 2 -out "$TLS_DIR/e2e.crt" -extfile "$TLS_DIR/ext.cnf" >/dev/null 2>&1

echo "2. Start Traefik with API and file provider"
docker run -d --name "$TRAEFIK" --network "$NET" \
  -p 127.0.0.1::8000 -p 127.0.0.1::8443 -p 127.0.0.1::8080 \
  -v "$DYN_DIR:/etc/notploy/dynamic:ro" -v "$TLS_DIR:/certs:ro" \
  traefik:v3.6.25 \
  --entrypoints.web.address=:8000 \
  --entrypoints.websecure.address=:8443 \
  --api.insecure=true \
  --providers.file.directory=/etc/notploy/dynamic \
  --providers.file.watch=true >/dev/null
refresh_ports() {
  WEB_PORT="$(docker port "$TRAEFIK" 8000/tcp | head -n1 | awk -F: '{print $NF}')"
  SECURE_PORT="$(docker port "$TRAEFIK" 8443/tcp | head -n1 | awk -F: '{print $NF}')"
  API_PORT="$(docker port "$TRAEFIK" 8080/tcp | head -n1 | awk -F: '{print $NF}')"
}
refresh_ports

generate_config() {
  node "$DIR/emit-config.mjs" e2e "10.90.0.20" "e2e.notploy.test" "$1" "/certs/e2e.crt" "/certs/e2e.key" \
    > "$WORK/config.json"
  node -e 'const fs=require("fs");const c=JSON.parse(fs.readFileSync(process.argv[1],"utf8"));fs.writeFileSync(process.argv[2],c.yaml);' \
    "$WORK/config.json" "$DYN_DIR/compose-e2e.yml"
}

wait_until() {
  local desc="$1"; shift
  for _ in $(seq 1 40); do
    if "$@" >/dev/null 2>&1; then return 0; fi
    sleep 0.25
  done
  echo "Timed out waiting for: $desc" >&2
  curl -sS -D - -o /dev/null --max-time 3 -H 'Host: e2e.notploy.test' "http://127.0.0.1:${WEB_PORT}/" >&2 || true
  docker ps -a --filter "name=$TRAEFIK" >&2 || true
  docker logs --tail 30 "$TRAEFIK" 2>&1 | tail -30 >&2 || true
  return 1
}

http_body() {
  curl -fsS --max-time 3 -H 'Host: e2e.notploy.test' "http://127.0.0.1:${WEB_PORT}/"
}

http_status_for() {
  curl -sS --max-time 3 -o /dev/null -w '%{http_code}' \
    -H "Host: $1" "http://127.0.0.1:${WEB_PORT}/"
}

https_ok() {
  curl -fsS --max-time 3 --cacert "$TLS_DIR/ca.crt" \
    --resolve "e2e.notploy.test:${SECURE_PORT}:127.0.0.1" \
    "https://e2e.notploy.test:${SECURE_PORT}/"
}

api_has_router() {
  curl -fsS --max-time 3 "http://127.0.0.1:${API_PORT}/api/http/routers" | grep -q "e2e-7-websecure@file"
}
http_is_redirect() { [ "$(http_status_for e2e.notploy.test)" = "301" ]; }
http_is_404() { [ "$(http_status_for e2e.notploy.test)" = "404" ]; }
http_serves() { [ "$(http_body)" = "$MARKER" ]; }
https_serves() { [ "$(https_ok)" = "$MARKER" ]; }
tls_router_gone() {
  ! curl -fsS --max-time 3 "http://127.0.0.1:${API_PORT}/api/http/routers" | grep -q "e2e-7-websecure@file"
}

echo "3. Publish centralized config and verify HTTP, HTTPS, identity, content"
generate_config true
wait_until "HTTP redirects to HTTPS" http_is_redirect
wait_until "HTTPS route serving unique content" https_serves
wait_until "Traefik runtime router active" api_has_router
curl -fsS --max-time 3 "http://127.0.0.1:${API_PORT}/api/http/routers" \
  | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const r=JSON.parse(s).find(x=>x.name==="e2e-7-websecure@file");if(!r||r.status!=="enabled")process.exit(1);if(r.rule!=="Host(`e2e.notploy.test`)")process.exit(1);})'
curl -fsS --max-time 3 "http://127.0.0.1:${API_PORT}/api/http/services" \
  | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const r=JSON.parse(s).find(x=>x.name==="e2e-service-7@file");if(!r||r.status!=="enabled")process.exit(1);})'
echo | openssl s_client -connect "127.0.0.1:${SECURE_PORT}" -servername e2e.notploy.test \
  -CAfile "$TLS_DIR/ca.crt" -verify_return_error -verify_hostname e2e.notploy.test >/dev/null 2>&1
[ "$(http_status_for e2e.notploy.test)" = "301" ]
[ "$(http_status_for unknown.notploy.test)" = "404" ]

echo "4. Traefik stop, route withdraw while down, restart, recover"
docker stop "$TRAEFIK" >/dev/null
rm -f "$DYN_DIR/compose-e2e.yml"
docker start "$TRAEFIK" >/dev/null
refresh_ports
wait_until "withdrawn route returns controlled 404" http_is_404
wait_until "owned runtime router withdrawn" tls_router_gone
if api_has_router; then echo "Owned router still active after withdrawal" >&2; exit 1; fi
[ "$(http_status_for unknown.notploy.test)" = "404" ]

echo "5. Republish while Traefik is down, then restart Traefik and workload"
docker stop "$TRAEFIK" >/dev/null
generate_config true
docker start "$TRAEFIK" >/dev/null
refresh_ports
wait_until "route recovers after Traefik restart" https_serves
docker restart "$APP" >/dev/null
wait_until "workload restart keeps route working" https_serves
docker restart "$TRAEFIK" >/dev/null
refresh_ports
wait_until "Traefik restart keeps route working" https_serves
wait_until "runtime router restored after restart" api_has_router

echo "6. HTTP-only change removes TLS router"
generate_config false
wait_until "TLS router withdrawn" tls_router_gone
wait_until "HTTP route still serving" http_serves

echo "PASS: isolated centralized ingress E2E (unique content, custom CA TLS, runtime identity, unknown-host 404, restart recovery)"
