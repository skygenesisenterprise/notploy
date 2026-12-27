#!/usr/bin/env bash
set -euo pipefail

# Isolated PostgreSQL integration suite for v1.4.8 centralized ingress.
# Starts a throwaway PostgreSQL container when no isolated test database is
# provided, applies the real Notploy migrations through the project migrator,
# then runs migration, allocation, concurrency and cleanup lifecycle tests.
# Select the server image with NOTPLOY_TEST_POSTGRES_IMAGE (default 17-alpine).
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$DIR/../../../../.." && pwd)"
APP_DIR="$REPO_ROOT/apps/notploy"
CONTAINER="notploy-v148-pg-$$"
PORT="${NOTPLOY_V148_PG_PORT:-15448}"
PG_IMAGE="${NOTPLOY_TEST_POSTGRES_IMAGE:-postgres:17-alpine}"
RUNTIME_DIR="$(mktemp -d "${TMPDIR:-/tmp}/notploy-v148-db.XXXXXX")"

cleanup() {
  docker rm -f "$CONTAINER" >/dev/null 2>&1 || true
  rm -rf "$RUNTIME_DIR"
}
trap cleanup EXIT

mkdir -p "$RUNTIME_DIR/config/traefik/dynamic"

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
  	echo "Starting isolated PostgreSQL ($PG_IMAGE) on 127.0.0.1:$PORT..."
  docker run -d --name "$CONTAINER" \
    -e POSTGRES_USER=notploy \
    -e POSTGRES_PASSWORD=v148-test-password \
    -e POSTGRES_DB=notploy_v148 \
    -p "127.0.0.1:${PORT}:5432" \
    "$PG_IMAGE" >/dev/null
  for _ in $(seq 1 60); do
    if docker exec "$CONTAINER" pg_isready -U notploy -d notploy_v148 >/dev/null 2>&1; then
      break
    fi
    sleep 1
  done
  docker exec "$CONTAINER" pg_isready -U notploy -d notploy_v148 >/dev/null
  DB_URL="postgres://notploy:v148-test-password@127.0.0.1:${PORT}/notploy_v148"
fi

echo "Applying current Notploy migrations with the project migrator..."
(cd "$APP_DIR" && DATABASE_URL="$DB_URL" pnpm exec tsx "__test__/integration/v146/postgres-upgrade/migrate.mts" "$APP_DIR/drizzle")

echo "Running v1.4.8 PostgreSQL integration suite..."
(cd "$APP_DIR" && \
  DATABASE_URL="$DB_URL" \
  NOTPLOY_TEST_DATABASE_URL=1 \
  NOTPLOY_CONFIG_PATH="$RUNTIME_DIR/config" \
  BETTER_AUTH_SECRET="v148-api-test-secret-not-for-production" \
  ENCRYPTION_KEY="v148-api-test-encryption-key" \
  pnpm exec vitest run --no-file-parallelism --config __test__/vitest.config.ts ${NOTPLOY_V148_TEST_FILTER:+-t "$NOTPLOY_V148_TEST_FILTER"} __test__/v148/ingress-database.integration.test.ts)
