#!/usr/bin/env sh
set -eu

# Entrypoint for the Notploy marketing website (Next.js).
# Listens on HOST:PORT (defaults: 0.0.0.0:3000).

HOST="${HOST:-0.0.0.0}"
PORT="${PORT:-3000}"
APP_DIR="${APP_DIR:-/app/web/apps/website}"

export HOST PORT HOSTNAME="$HOST"
export NODE_ENV="${NODE_ENV:-production}"
export NEXT_TELEMETRY_DISABLED="${NEXT_TELEMETRY_DISABLED:-1}"

echo "[website] starting on ${HOST}:${PORT} (dir: ${APP_DIR})"
cd "$APP_DIR"

# Standalone output (if the image was built with NEXT_OUTPUT=standalone).
if [ -f "./server.js" ]; then
  exec node server.js
fi

# Default Next.js server output.
if [ -x "./node_modules/.bin/next" ]; then
  exec ./node_modules/.bin/next start -p "$PORT" -H "$HOST"
fi

exec npx next start -p "$PORT" -H "$HOST"
