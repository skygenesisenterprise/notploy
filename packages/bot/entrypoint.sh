#!/bin/sh
set -eu

# One bot process per container. Every path is under the non-root data volume.
BOT_NAME="notploy"
BOT_DIR="${BOT_DIR:-/app/bot}"
DATA_DIR="${DISCORD_NOTPLOY_DATA_DIR:-/app/data}"
HEALTH_PORT="${DISCORD_NOTPLOY_HEALTH_PORT:-3040}"
DATABASE_PATH="${DISCORD_NOTPLOY_DATABASE_PATH:-$DATA_DIR/notploy.sqlite3}"

mkdir -p "$DATA_DIR"
export DISCORD_NOTPLOY_DATA_DIR="$DATA_DIR"
export DISCORD_NOTPLOY_DATABASE_PATH="$DATABASE_PATH"

if [ ! -f "$BOT_DIR/index.js" ]; then
  echo "[$BOT_NAME] missing entrypoint at $BOT_DIR/index.js" >&2
  exit 1
fi

# Command synchronisation is explicit: it replaces this application's catalogue
# only, never another application's commands.
if [ "${DISCORD_NOTPLOY_DEPLOY_COMMANDS:-false}" = "true" ]; then
  echo "[$BOT_NAME] deploying slash commands"
  cd "$BOT_DIR"
  node --disable-warning=ExperimentalWarning deploy-commands.js
fi

cd "$BOT_DIR"

if [ "${NODE_ENV:-production}" = "development" ]; then
  echo "[$BOT_NAME] development mode (node --watch)"
  exec node --disable-warning=ExperimentalWarning --watch index.js "$@"
fi

echo "[$BOT_NAME] starting (health port $HEALTH_PORT, database: $DATABASE_PATH)"
exec node --disable-warning=ExperimentalWarning index.js "$@"
