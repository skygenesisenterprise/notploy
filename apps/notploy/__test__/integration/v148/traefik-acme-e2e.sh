#!/usr/bin/env bash
set -euo pipefail

# Controlled centralized ACME acceptance scenario.
# Topology: main Traefik + isolated Pebble ACME CA + private workload container
# on a dedicated Docker network. The workload has no Traefik, no ACME email,
# no ACME account and no certificate storage. Only the local Pebble CA is used;
# no production Let's Encrypt endpoint is ever contacted.
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$DIR/../../../../.." && pwd)"
RUN="np-v148-acme-$$"
NET="$RUN-net"
APP="$RUN-app"
TRAEFIK="$RUN-traefik"
PEBBLE="$RUN-pebble"
WORK="$(mktemp -d "${TMPDIR:-/tmp}/notploy-v148-acme.XXXXXX")"
HOST="acme.example.org"
MARKER="NP-V148-ACME-$(date +%s)-$$"
TLS_DIR="$WORK/certs"
DYN_DIR="$WORK/dynamic"
ACME_DIR="$WORK/acme"
mkdir -p "$TLS_DIR" "$DYN_DIR" "$ACME_DIR" "$WORK/www"
chmod 700 "$ACME_DIR"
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
  docker rm -f "$APP" "$TRAEFIK" "$PEBBLE" >/dev/null 2>&1 || true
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

cat > "$WORK/pebble-config.json" <<'JSON'
{
  "pebble": {
    "listenAddress": "0.0.0.0:14000",
    "managementListenAddress": "0.0.0.0:15000",
    "certificate": "/test/certs/server.crt",
    "privateKey": "/test/certs/server.key",
    "httpPort": 80,
    "tlsPort": 443,
    "ocspResponderURL": "",
    "externalAccountBindingRequired": false,
    "retryAfter": { "authz": 1, "order": 1 },
    "keyAlgorithm": "ecdsa"
  }
}
JSON

cat > "$WORK/traefik.yml" <<'YAML'
entryPoints:
  web:
    address: ":80"
  websecure:
    address: ":443"
api:
  insecure: true
providers:
  file:
    directory: /etc/notploy/dynamic
    watch: true
certificatesResolvers:
  letsencrypt:
    acme:
      caServer: https://pebble:14000/dir
      email: ops@example.org
      storage: /acme/acme.json
      httpChallenge:
        entryPoint: web
log:
  level: INFO
YAML

echo "1. Local Pebble HTTPS server certificate and isolated network"
openssl req -x509 -newkey rsa:2048 -nodes -days 2 \
  -keyout "$TLS_DIR/ca.key" -out "$TLS_DIR/pebble-ca.crt" \
  -subj "/CN=Notploy v1.4.8 ACME Test CA" >/dev/null 2>&1
openssl req -newkey rsa:2048 -nodes \
  -keyout "$TLS_DIR/server.key" -out "$TLS_DIR/server.csr" \
  -subj "/CN=pebble" >/dev/null 2>&1
printf 'subjectAltName=DNS:pebble,DNS:localhost,IP:127.0.0.1\n' > "$TLS_DIR/ext.cnf"
openssl x509 -req -in "$TLS_DIR/server.csr" \
  -CA "$TLS_DIR/pebble-ca.crt" -CAkey "$TLS_DIR/ca.key" -CAcreateserial \
  -days 2 -out "$TLS_DIR/server.crt" -extfile "$TLS_DIR/ext.cnf" >/dev/null 2>&1
: > "$ACME_DIR/acme.json"
chmod 600 "$ACME_DIR/acme.json"

docker network create --subnet 10.91.0.0/24 --gateway 10.91.0.1 "$NET" >/dev/null

echo "2. Private workload (no Traefik, no ACME configuration)"
docker run -d --name "$APP" --network "$NET" --ip 10.91.0.20 \
  -v "$WORK/www:/www:ro" "${NOTPLOY_TEST_BUSYBOX_IMAGE:-busybox:1.36.1}" \
  httpd -f -p 3000 -h /www >/dev/null

echo "3. Start controlled Pebble ACME CA"
docker run -d --name "$PEBBLE" --network "$NET" \
  --network-alias pebble \
  -p 127.0.0.1::15000 \
  -v "$WORK/pebble-config.json:/test/config/pebble-config.json:ro" \
  -v "$TLS_DIR:/test/certs:ro" \
  -e PEBBLE_VA_NOSLEEP=1 \
  -e PEBBLE_WFE_NONCEREJECT=0 \
  ghcr.io/letsencrypt/pebble:latest@sha256:0c81f05db371f436c97fb894bd6d2ab8fc9c8e2ce40f8bef8a8e15941bcd75ef \
  -config /test/config/pebble-config.json -strict >/dev/null
PEBBLE_MGMT_PORT="$(docker port "$PEBBLE" 15000/tcp | head -n1 | awk -F: '{print $NF}')"
PEBBLE_ROOT="$WORK/pebble-root.pem"
for _ in $(seq 1 60); do
  if curl -fsS --max-time 2 --cacert "$TLS_DIR/pebble-ca.crt" \
    "https://127.0.0.1:${PEBBLE_MGMT_PORT}/roots/0" -o "$PEBBLE_ROOT" 2>/dev/null; then
    break
  fi
  sleep 0.5
done
grep -q 'BEGIN CERTIFICATE' "$PEBBLE_ROOT"

echo "4. Start main Traefik with centralized ACME resolver"
docker run -d --name "$TRAEFIK" --network "$NET" \
  --network-alias "$HOST" \
  -p 127.0.0.1::80 -p 127.0.0.1::443 -p 127.0.0.1::8080 \
  -e SSL_CERT_FILE=/certs/pebble-ca.crt \
  -v "$WORK/traefik.yml:/etc/traefik/traefik.yml:ro" \
  -v "$DYN_DIR:/etc/notploy/dynamic:ro" \
  -v "$ACME_DIR:/acme" \
  -v "$TLS_DIR/pebble-ca.crt:/certs/pebble-ca.crt:ro" \
  traefik:v3.6.25 --configFile=/etc/traefik/traefik.yml >/dev/null
WEB_PORT="$(docker port "$TRAEFIK" 80/tcp | head -n1 | awk -F: '{print $NF}')"
SECURE_PORT="$(docker port "$TRAEFIK" 443/tcp | head -n1 | awk -F: '{print $NF}')"
API_PORT="$(docker port "$TRAEFIK" 8080/tcp | head -n1 | awk -F: '{print $NF}')"
refresh_ports() {
  WEB_PORT="$(docker port "$TRAEFIK" 80/tcp | head -n1 | awk -F: '{print $NF}')"
  SECURE_PORT="$(docker port "$TRAEFIK" 443/tcp | head -n1 | awk -F: '{print $NF}')"
  API_PORT="$(docker port "$TRAEFIK" 8080/tcp | head -n1 | awk -F: '{print $NF}')"
}

echo "5. Publish centralized route requesting Let's Encrypt-style resolver"
node "$DIR/emit-config.mjs" acme 10.91.0.20 "$HOST" true "" "" letsencrypt > "$WORK/config.json"
node -e 'const fs=require("fs");const c=JSON.parse(fs.readFileSync(process.argv[1],"utf8"));if(!c.yaml.includes("certResolver: letsencrypt"))process.exit(1);fs.writeFileSync(process.argv[2],c.yaml);' \
  "$WORK/config.json" "$DYN_DIR/compose-acme.yml"

https_body() {
  curl -fsS --max-time 3 --cacert "$PEBBLE_ROOT" \
    --resolve "$HOST:${SECURE_PORT}:127.0.0.1" "https://${HOST}:${SECURE_PORT}/"
}
https_serves() { [ "$(https_body 2>/dev/null || true)" = "$MARKER" ]; }
api_router_active() {
  curl -fsS --max-time 3 "http://127.0.0.1:${API_PORT}/api/http/routers" \
    | grep -q "acme-7-websecure@file"
}
for _ in $(seq 1 90); do
  if https_serves && api_router_active; then break; fi
  sleep 1
done
https_serves || {
  echo "Centralized ACME certificate/route did not become operational" >&2
  docker logs --tail 60 "$TRAEFIK" >&2 || true
  docker logs --tail 30 "$PEBBLE" >&2 || true
  exit 1
}
api_router_active

echo "6. Verify HTTP redirect, unknown-host rejection and certificate hostname"
HTTP_STATUS="$(curl -sS --max-time 3 -o /dev/null -w '%{http_code}' -H "Host: $HOST" "http://127.0.0.1:${WEB_PORT}/")"
[ "$HTTP_STATUS" = "301" ]
UNKNOWN_STATUS="$(curl -sS --max-time 3 -o /dev/null -w '%{http_code}' -H "Host: unknown.example.org" "http://127.0.0.1:${WEB_PORT}/" || true)"
[ "$UNKNOWN_STATUS" = "404" ]
echo | openssl s_client -connect "127.0.0.1:${SECURE_PORT}" -servername "$HOST" \
  -CAfile "$PEBBLE_ROOT" -verify_return_error -verify_hostname "$HOST" >/dev/null 2>&1

echo "7. Verify centralized storage coverage and no remote ACME side effects"
STORED_BEFORE="$WORK/stored-before.txt"
node - "$ACME_DIR/acme.json" "$HOST" > "$STORED_BEFORE" <<'NODE'
const crypto = require("node:crypto");
const fs = require("node:fs");
const host = process.argv[3];
const json = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const found = [];
const visit = (node) => {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node.Certificates)) {
    for (const cert of node.Certificates) {
      const pem = Buffer.from(cert.certificate || "", "base64").toString("utf8");
      const block = pem.match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/);
      if (!block) continue;
      const x509 = new crypto.X509Certificate(block[0]);
      found.push({ host, serial: x509.serialNumber, san: x509.subjectAltName || "" });
    }
  }
  for (const value of Object.values(node)) visit(value);
};
visit(json);
const match = found.find((item) => item.san.split(",").some((s) => s.trim() === `DNS:${host}`));
if (!match) process.exit(1);
process.stdout.write(`${match.serial}\n`);
NODE
node -e 'const fs=require("fs");const j=JSON.parse(fs.readFileSync(process.argv[1]));if(!j.letsencrypt)process.exit(1);' "$ACME_DIR/acme.json"
APP_JSON="$(docker inspect "$APP")"
if printf '%s' "$APP_JSON" | grep -qiE 'acme\.json|pebble|certificatesresolvers|traefik\.http\.'; then
  echo "Remote workload unexpectedly carries ACME/Traefik configuration" >&2
  exit 1
fi

echo "8. Restart main Traefik and verify persisted certificate reuse"
docker restart "$TRAEFIK" >/dev/null
refresh_ports
for _ in $(seq 1 40); do
  if https_serves; then break; fi
  sleep 0.5
done
https_serves
STORED_AFTER="$WORK/stored-after.txt"
node - "$ACME_DIR/acme.json" "$HOST" > "$STORED_AFTER" <<'NODE'
const crypto = require("node:crypto");
const fs = require("node:fs");
const host = process.argv[3];
const json = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const found = [];
const visit = (node) => {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node.Certificates)) {
    for (const cert of node.Certificates) {
      const pem = Buffer.from(cert.certificate || "", "base64").toString("utf8");
      const block = pem.match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/);
      if (!block) continue;
      const x509 = new crypto.X509Certificate(block[0]);
      found.push({ host, serial: x509.serialNumber, san: x509.subjectAltName || "" });
    }
  }
  for (const value of Object.values(node)) visit(value);
};
visit(json);
const match = found.find((item) => item.san.split(",").some((s) => s.trim() === `DNS:${host}`));
if (!match) process.exit(1);
process.stdout.write(`${match.serial}\n`);
NODE
[ "$(cat "$STORED_BEFORE")" = "$(cat "$STORED_AFTER")" ] || {
  echo "Certificate changed after main Traefik restart" >&2
  exit 1
}

echo "PASS: centralized ACME issuance on main ingress, trusted hostname, unique application response, no remote ACME side effects, persisted certificate reuse"
