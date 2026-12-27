#!/usr/bin/env bash
set -euo pipefail

# Isolated PostgreSQL integration suite for Update Manager 2.0.
# Starts a throwaway PostgreSQL container when no isolated test database is
# provided, applies the real Notploy migrations (including 0234), then runs the
# update settings, operation, lease, reconciliation and executor tests.
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$DIR/../../../../.." && pwd)"
APP_DIR="$REPO_ROOT/apps/notploy"
CONTAINER="notploy-v149-pg-$$"
PORT="${NOTPLOY_V149_PG_PORT:-auto}"
PG_IMAGE="${NOTPLOY_TEST_POSTGRES_IMAGE:-postgres:17-alpine}"
# shellcheck source=../lib/postgres.sh
source "$REPO_ROOT/apps/notploy/__test__/integration/lib/postgres.sh"
RUNTIME_DIR="$(mktemp -d "${TMPDIR:-/tmp}/notploy-v149-db.XXXXXX")"

cleanup() {
  docker rm -f "$CONTAINER" >/dev/null 2>&1 || true
  rm -rf "$RUNTIME_DIR"
}
trap cleanup EXIT

mkdir -p "$RUNTIME_DIR/config"

if [ -n "${NOTPLOY_TEST_DATABASE_URL:-}" ] && [ "${NOTPLOY_TEST_DATABASE_URL}" != "1" ]; then
  DB_URL="$NOTPLOY_TEST_DATABASE_URL"
  case "$DB_URL" in
    *127.0.0.1*|*localhost*|*@postgres:*) ;;
    *)
      echo "Refusing to run integration tests against a non-local database URL." >&2
      exit 1
      ;;
  esac
  echo "Using provided isolated test database (local host)."
else
  notploy_start_isolated_postgres "$CONTAINER" "$PG_IMAGE" notploy_v149 notploy v149-test-password "$PORT"
  DB_URL="$NOTPLOY_DB_URL"
fi

echo "Applying current Notploy migrations with the project migrator..."
(cd "$APP_DIR" && DATABASE_URL="$DB_URL" pnpm exec tsx "__test__/integration/v146/postgres-upgrade/migrate.mts" "$APP_DIR/drizzle")

echo "Running Update Manager 2.0 PostgreSQL integration suite..."
(cd "$APP_DIR" && \
  DATABASE_URL="$DB_URL" \
  NOTPLOY_TEST_DATABASE_URL=1 \
  NOTPLOY_CONFIG_PATH="$RUNTIME_DIR/config" \
  BETTER_AUTH_SECRET="v149-api-test-secret-not-for-production" \
  ENCRYPTION_KEY="v149-api-test-encryption-key" \
  pnpm exec vitest run --no-file-parallelism --config __test__/vitest.config.ts __test__/v149/update-manager.integration.test.ts)
