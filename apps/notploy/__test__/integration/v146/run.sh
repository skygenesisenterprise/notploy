#!/usr/bin/env bash
set -euo pipefail

# Isolated v1.4.6 integration environment: real Traefik + real Pebble ACME CA +
# Docker Compose + HTTP-01 validation. Uses only loopback ports and an isolated
# Docker network. Never contacts a production ACME endpoint.
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$DIR"
COMPOSE=(docker compose -f docker-compose.yml -p notploy-v146-integration)

if [ ! -f traefik.yml ]; then
  echo "FAIL integration-config: traefik.yml is missing" >&2
  exit 1
fi

cleanup() {
  "${COMPOSE[@]}" down -v --remove-orphans >/dev/null 2>&1 || true
  rm -rf .runtime
}
trap cleanup EXIT

rm -rf .runtime
mkdir -p .runtime/certs .runtime/acme .runtime/www
chmod 700 .runtime/acme
printf '%s\n' "NOTPLOY_V146_INTEGRATION_OK" > .runtime/www/index.html

# Pebble HTTPS server certificate (only protects the local ACME API between
# Pebble and Traefik; not the issued certificate under test).
openssl req -x509 -newkey rsa:2048 -nodes -days 2 \
  -keyout .runtime/certs/ca.key -out .runtime/pebble-ca.crt \
  -subj "/CN=Notploy v1.4.6 Integration CA" >/dev/null 2>&1
openssl req -newkey rsa:2048 -nodes \
  -keyout .runtime/certs/server.key -out .runtime/certs/server.csr \
  -subj "/CN=pebble" >/dev/null 2>&1
printf "subjectAltName=DNS:pebble,DNS:localhost,IP:127.0.0.1\n" > .runtime/certs/ext.cnf
openssl x509 -req -in .runtime/certs/server.csr \
  -CA .runtime/pebble-ca.crt -CAkey .runtime/certs/ca.key -CAcreateserial \
  -days 2 -extfile .runtime/certs/ext.cnf \
  -out .runtime/certs/server.crt >/dev/null 2>&1
: > .runtime/acme/acme.json
chmod 600 .runtime/acme/acme.json

echo "Starting isolated Pebble + Traefik (no domain yet)..."
"${COMPOSE[@]}" up -d pebble traefik

echo "Waiting for Traefik to serve the default certificate..."
for _ in $(seq 1 30); do
  if node verify.mjs default >/dev/null 2>&1; then break; fi
  sleep 1
done
node verify.mjs default

echo "Simulating an existing v1.4.5 domain being reconciled (labels now present)..."
"${COMPOSE[@]}" up -d web

echo "Waiting for real ACME HTTP-01 issuance from Pebble and runtime TLS verification..."
node verify.mjs verify
node verify.mjs stored
cp .runtime/stored.json .runtime/stored-before.json

echo "Restarting Traefik and verifying persisted certificate reuse..."
"${COMPOSE[@]}" restart traefik
node verify.mjs verify
node verify.mjs stored
node verify.mjs compare .runtime/stored-before.json .runtime/stored.json
node verify.mjs request
