#!/usr/bin/env sh
set -eu

# Entrypoint for the Notploy documentation site (Next.js / Fumadocs).
# Listens on HOST:PORT (defaults: 0.0.0.0:3001).

HOST="${HOST:-0.0.0.0}"
PORT="${PORT:-3001}"
APP_DIR="${APP_DIR:-/app}"

export HOST PORT HOSTNAME="$HOST"
export NODE_ENV="${NODE_ENV:-production}"
export NEXT_TELEMETRY_DISABLED="${NEXT_TELEMETRY_DISABLED:-1}"

echo "[docs] starting on ${HOST}:${PORT} (dir: ${APP_DIR})"
cd "$APP_DIR"

# Standalone output (default for the docs Docker build).
if [ -f "./server.js" ]; then
  exec node server.js
fi

# Fallback for a non-standalone build.
if [ -x "./node_modules/.bin/next" ]; then
  exec ./node_modules/.bin/next start -p "$PORT" -H "$HOST"
fi

exec npx next start -p "$PORT" -H "$HOST"
