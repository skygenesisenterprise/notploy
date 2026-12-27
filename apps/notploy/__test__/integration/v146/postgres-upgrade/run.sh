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
PORT="${NOTPLOY_PG_TEST_PORT:-auto}"
PG_IMAGE="${NOTPLOY_TEST_POSTGRES_IMAGE:-postgres:17-alpine@sha256:84962f84a57fd2e6333de040999ad81cb6497e10bbf428579955fec06c5db325}"
# shellcheck source=../../lib/postgres.sh
source "$REPO_ROOT/apps/notploy/__test__/integration/lib/postgres.sh"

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

notploy_start_isolated_postgres "$CONTAINER" "$PG_IMAGE" notploy_upgrade notploy upgrade-test-password "$PORT"
DATABASE_URL="$NOTPLOY_DB_URL"

echo "Extracting actual v1.4.5 migration history..."
if ! git -C "$REPO_ROOT" cat-file -e 492b2ce2^{commit} 2>/dev/null; then
  echo "Git commit 492b2ce2 is not available in this checkout." >&2
  echo "Fetch full history before running the v1.4.6 upgrade test (git fetch --unshallow or actions/checkout fetch-depth: 0)." >&2
  exit 1
fi
mkdir -p "$DIR/.runtime/v145"
git -C "$REPO_ROOT" archive 492b2ce2 apps/notploy/drizzle | tar -x -C "$DIR/.runtime/v145"
MIGRATIONS="$DIR/.runtime/v145/apps/notploy/drizzle"
test -f "$MIGRATIONS/meta/_journal.json"
echo "Applying v1.4.5 schema migrations to isolated database..."
(cd "$APP_DIR" && DATABASE_URL="$DATABASE_URL" pnpm exec tsx "$DIR/migrate.mts" "$MIGRATIONS")

echo "Applying current Notploy migrations over the v1.4.5 schema (real upgrade path)..."
(cd "$APP_DIR" && DATABASE_URL="$DATABASE_URL" pnpm exec tsx "$DIR/migrate.mts" "$APP_DIR/drizzle")

echo "Running PostgreSQL-backed upgrade test..."
(cd "$APP_DIR" && \
  DATABASE_URL="$DATABASE_URL" \
  NOTPLOY_TEST_DATABASE_URL=1 \
  NOTPLOY_CONFIG_PATH="$DIR/.runtime/config" \
  BETTER_AUTH_SECRET="v146-upgrade-test-secret-not-for-production" \
  ENCRYPTION_KEY="v146-upgrade-test-encryption-key" \
  pnpm vitest run --config __test__/vitest.config.ts __test__/v146/upgrade-v145-postgres.test.ts)
