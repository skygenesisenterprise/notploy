#!/usr/bin/env bash
set -euo pipefail

# Isolated PostgreSQL-backed v1.4.5 -> v1.4.6 upgrade test.
# Starts a throwaway PostgreSQL container on a loopback port, initializes it
# from the actual v1.4.5 migration history (git commit 492b2ce2), then runs
# the real v1.4.6 reconciliation code against seeded legacy fixtures.
# Never uses a production database or real customer data.
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$DIR/../../../../../.." && pwd)"
APP_DIR="$REPO_ROOT/apps/notploy"
CONTAINER="notploy-v146-pg-upgrade-$$"
PORT="${NOTPLOY_PG_TEST_PORT:-15432}"
PG_IMAGE="postgres:17-alpine@sha256:84962f84a57fd2e6333de040999ad81cb6497e10bbf428579955fec06c5db325"

rm -rf "$DIR/.runtime"
mkdir -p "$DIR/.runtime/config/traefik"

cleanup() {
  docker rm -f "$CONTAINER" >/dev/null 2>&1 || true
  rm -rf "$DIR/.runtime"
}
trap cleanup EXIT

cat > "$DIR/.runtime/config/traefik/traefik.yml" <<'YAML'
certificatesResolvers:
  letsencrypt:
    acme:
      email: ops@example.org
      storage: /acme/acme.json
      httpChallenge:
        entryPoint: web
YAML

echo "Starting isolated PostgreSQL on 127.0.0.1:$PORT..."
docker run -d --name "$CONTAINER" \
  -e POSTGRES_USER=notploy \
  -e POSTGRES_PASSWORD=upgrade-test-password \
  -e POSTGRES_DB=notploy_upgrade \
  -p "127.0.0.1:${PORT}:5432" \
  "$PG_IMAGE" >/dev/null

for _ in $(seq 1 60); do
  if docker exec "$CONTAINER" pg_isready -U notploy -d notploy_upgrade >/dev/null 2>&1; then
    break
  fi
  sleep 1
done
docker exec "$CONTAINER" pg_isready -U notploy -d notploy_upgrade >/dev/null

echo "Extracting actual v1.4.5 migration history..."
mkdir -p "$DIR/.runtime/v145"
git -C "$REPO_ROOT" archive 492b2ce2 apps/notploy/drizzle | tar -x -C "$DIR/.runtime/v145"
MIGRATIONS="$DIR/.runtime/v145/apps/notploy/drizzle"
test -f "$MIGRATIONS/meta/_journal.json"

DATABASE_URL="postgres://notploy:upgrade-test-password@127.0.0.1:${PORT}/notploy_upgrade"
echo "Applying v1.4.5 schema migrations to isolated database..."
(cd "$APP_DIR" && DATABASE_URL="$DATABASE_URL" pnpm exec tsx "$DIR/migrate.mts" "$MIGRATIONS")

echo "Running PostgreSQL-backed upgrade test..."
(cd "$APP_DIR" && \
  DATABASE_URL="$DATABASE_URL" \
  NOTPLOY_TEST_DATABASE_URL=1 \
  NOTPLOY_CONFIG_PATH="$DIR/.runtime/config" \
  BETTER_AUTH_SECRET="v146-upgrade-test-secret-not-for-production" \
  ENCRYPTION_KEY="v146-upgrade-test-encryption-key" \
  pnpm vitest run --config __test__/vitest.config.ts __test__/v146/upgrade-v145-postgres.test.ts)
