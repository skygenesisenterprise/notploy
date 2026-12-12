#!/bin/sh
set -eu

# One bot process per container.
BOT_NAME="console"
BOT_DIR="${BOT_DIR:-/app/bot}"
DATA_DIR="${DISCORD_ENTERPRISE_DATA_DIR:-$BOT_DIR/data}"
HEALTH_PORT="${DISCORD_ENTERPRISE_HEALTH_PORT:-3030}"
DATABASE_PATH="${DISCORD_ENTERPRISE_DATABASE_PATH:-$DATA_DIR/discord-enterprise.sqlite3}"

mkdir -p "$DATA_DIR"
export DISCORD_ENTERPRISE_DATA_DIR="$DATA_DIR"
export DISCORD_ENTERPRISE_DATABASE_PATH="$DATABASE_PATH"

if [ ! -f "$BOT_DIR/index.js" ]; then
  echo "[$BOT_NAME] missing entrypoint at $BOT_DIR/index.js" >&2
  exit 1
fi

if [ "${DISCORD_ENTERPRISE_DEPLOY_COMMANDS:-false}" = "true" ]; then
  if [ ! -f "$BOT_DIR/deploy-commands.js" ]; then
    echo "[$BOT_NAME] missing command deployer at $BOT_DIR/deploy-commands.js" >&2
    exit 1
  fi
  echo "[$BOT_NAME] deploying slash commands"
  cd "$BOT_DIR"
  node --disable-warning=ExperimentalWarning deploy-commands.js
fi

cd "$BOT_DIR"

if [ "${NODE_ENV:-production}" = "development" ]; then
  echo "[$BOT_NAME] development mode (node --watch)"
  exec node --disable-warning=ExperimentalWarning --watch index.js "$@"
fi

echo "[$BOT_NAME] starting (health port $HEALTH_PORT, data: $DATA_DIR)"
exec node --disable-warning=ExperimentalWarning index.js "$@"