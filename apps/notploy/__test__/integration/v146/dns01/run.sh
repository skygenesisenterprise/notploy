#!/usr/bin/env bash
set -euo pipefail

# Isolated DNS-01 integration environment: real Pebble ACME server, controlled
# CoreDNS public/private authoritative views, real Traefik serving the issued
# certificate from an isolated private backend network. Never contacts a public
# resolver, production Let's Encrypt endpoint or real DNS records.
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$DIR/../../../../../.." && pwd)"
APP_DIR="$REPO_ROOT/apps/notploy"
cd "$DIR"
COMPOSE=(docker compose -f docker-compose.yml -p notploy-v146-dns01)

cleanup() {
  "${COMPOSE[@]}" down -v --remove-orphans >/dev/null 2>&1 || true
  rm -rf .runtime
}
trap cleanup EXIT

rm -rf .runtime
mkdir -p .runtime/certs .runtime/dns/public .runtime/dns/private .runtime/dynamic .runtime/www
printf '%s\n' "NOTPLOY_V146_DNS01_PRIVATE_OK" > .runtime/www/index.html

# Isolated Pebble HTTPS API certificate (protects only the test ACME API).
openssl req -x509 -newkey rsa:2048 -nodes -days 2 \
  -keyout .runtime/certs/ca.key -out .runtime/pebble-ca.crt \
  -subj "/CN=Notploy v1.4.6 DNS-01 Integration CA" >/dev/null 2>&1
openssl req -newkey rsa:2048 -nodes \
  -keyout .runtime/certs/server.key -out .runtime/certs/server.csr \
  -subj "/CN=pebble" >/dev/null 2>&1
printf "subjectAltName=DNS:pebble,DNS:localhost,IP:127.0.0.1\n" > .runtime/certs/ext.cnf
openssl x509 -req -in .runtime/certs/server.csr \
  -CA .runtime/pebble-ca.crt -CAkey .runtime/certs/ca.key -CAcreateserial \
  -days 2 -extfile .runtime/certs/ext.cnf \
  -out .runtime/certs/server.crt >/dev/null 2>&1

cat > .runtime/dns/Corefile.public <<'EOF'
example.test:53 {
  file /dns/public/example.test.db example.test {
    reload 1s
  }
  errors
}
EOF
cat > .runtime/dns/Corefile.private <<'EOF'
example.test:53 {
  file /dns/private/example.test.db example.test {
    reload 1s
  }
  errors
}
EOF

# Public challenge view: authoritative SOA/NS and TXT only. No A/AAAA records
# for the private applications, so public DNS cannot route to them.
cat > .runtime/dns/public/example.test.db <<'EOF'
$ORIGIN example.test.
$TTL 30
@ IN SOA ns.example.test. hostmaster.example.test. 1 60 60 60 30
@ IN NS ns.example.test.
ns IN A 127.0.0.1
unrelated IN TXT "keep-me"
EOF

# Private application view: resolves applications to private addresses only.
cat > .runtime/dns/private/example.test.db <<'EOF'
$ORIGIN example.test.
$TTL 30
@ IN SOA ns.example.test. hostmaster.example.test. 1 60 60 60 30
@ IN NS ns.example.test.
ns IN A 10.0.0.2
private IN A 10.0.0.7
application IN A 10.0.0.8
panel IN A 10.0.0.9
EOF

# Empty file-provider dynamic config starts Traefik with its default cert.
cat > .runtime/dynamic/tls.yml <<'EOF'
http:
  routers: {}
  services: {}
EOF

echo "Starting isolated Pebble + CoreDNS (public/private views) + Traefik + backend..."
"${COMPOSE[@]}" up -d

echo "Waiting for Pebble management API and CoreDNS views..."
for _ in $(seq 1 60); do
  if curl -fsS --cacert .runtime/pebble-ca.crt https://127.0.0.1:15001/roots/0 >/dev/null 2>&1 \
    && dig +short +time=1 +tries=1 @127.0.0.1 -p 15353 SOA example.test >/dev/null 2>&1 \
    && dig +short +time=1 +tries=1 @127.0.0.1 -p 15354 private.example.test >/dev/null 2>&1; then
    break
  fi
  sleep 1
done
dig +short +time=2 +tries=2 @127.0.0.1 -p 15354 private.example.test | grep -qx "10.0.0.7"

echo "Running DNS-01 integration scenarios..."
(cd "$APP_DIR" && \
  NODE_EXTRA_CA_CERTS="$DIR/.runtime/pebble-ca.crt" \
  NOTPLOY_PUBLIC_DNS="127.0.0.1:15353" \
  NOTPLOY_PRIVATE_DNS="127.0.0.1:15354" \
  DNS01_CA_DIR="$DIR/.runtime" \
  DNS01_REPO_ROOT="$REPO_ROOT" \
  DNS01_DIR="$DIR" \
  pnpm exec tsx "$DIR/run-dns01.mts")
