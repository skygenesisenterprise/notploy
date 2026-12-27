#!/usr/bin/env bash
set -euo pipefail

# Isolated PostgreSQL-backed v1.4.7 API integration test.
# Starts a throwaway PostgreSQL container, applies the real current Notploy
# migrations, then calls the real tRPC domain.create/domain.update procedures
# against real persisted data. Only external network/Docker reads are mocked.
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$DIR/../../../../.." && pwd)"
APP_DIR="$REPO_ROOT/apps/notploy"
CONTAINER="notploy-v147-pg-api-$$"
PORT="${NOTPLOY_PG_API_TEST_PORT:-15437}"
PG_IMAGE="${NOTPLOY_TEST_POSTGRES_IMAGE:-postgres:17-alpine@sha256:84962f84a57fd2e6333de040999ad81cb6497e10bbf428579955fec06c5db325}"
RUNTIME_DIR="$(mktemp -d "${TMPDIR:-/tmp}/notploy-v147-db.XXXXXX")"
mkdir -p "$RUNTIME_DIR/config/traefik/dynamic"

cleanup() {
  docker rm -f "$CONTAINER" >/dev/null 2>&1 || true
  rm -rf "$RUNTIME_DIR"
}
trap cleanup EXIT

cat > "$RUNTIME_DIR/config/traefik/traefik.yml" <<'YAML'
entryPoints:
  web:
    address: ":80"
  websecure:
    address: ":443"
# Scenario A: Traefik has no ACME email configured. The effective email must
# come from PostgreSQL (first row empty, second row valid).
certificatesResolvers:
  letsencrypt:
    acme:
      storage: /acme/acme.json
      httpChallenge:
        entryPoint: web
YAML

echo "Starting isolated PostgreSQL ($PG_IMAGE) on 127.0.0.1:$PORT..."
docker run -d --name "$CONTAINER" \
  -e POSTGRES_USER=notploy \
  -e POSTGRES_PASSWORD=v147-api-test-password \
  -e POSTGRES_DB=notploy_v147_api \
  -p "127.0.0.1:${PORT}:5432" \
  "$PG_IMAGE" >/dev/null

for _ in $(seq 1 60); do
  if docker exec "$CONTAINER" pg_isready -U notploy -d notploy_v147_api >/dev/null 2>&1; then
    break
  fi
  sleep 1
done
docker exec "$CONTAINER" pg_isready -U notploy -d notploy_v147_api >/dev/null

DATABASE_URL="postgres://notploy:v147-api-test-password@127.0.0.1:${PORT}/notploy_v147_api"
echo "Applying current Notploy migrations..."
(cd "$APP_DIR" && DATABASE_URL="$DATABASE_URL" pnpm exec tsx "__test__/integration/v146/postgres-upgrade/migrate.mts" "$APP_DIR/drizzle")

echo "Running PostgreSQL-backed v1.4.7 domain API integration tests..."
# Both suites use the same isolated database and Traefik config directory, so
# they must run sequentially (file-parallel execution would reset each other's
# fixtures and config files).
for test_file in \
  __test__/v147/domain-acme-postgres.test.ts \
  __test__/v147/instance-web-server-multiorg.test.ts \
  __test__/v147/instance-rbac.test.ts \
  __test__/v147/instance-rbac-auth.test.ts \
  __test__/v147/instance-privilege-hardening.test.ts; do
  (cd "$APP_DIR" && \
    DATABASE_URL="$DATABASE_URL" \
    NOTPLOY_TEST_DATABASE_URL=1 \
    NOTPLOY_CONFIG_PATH="$RUNTIME_DIR/config" \
    BETTER_AUTH_SECRET="v147-api-test-secret-not-for-production" \
    ENCRYPTION_KEY="v147-api-test-encryption-key" \
    pnpm exec vitest run --config __test__/vitest.config.ts "$test_file")
done
