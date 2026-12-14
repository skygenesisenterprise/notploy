#!/usr/bin/env sh
set -eu

# Entrypoint for the Notploy templates gallery (static Vite build served by nginx).
# Listens on PORT (default: 80).

PORT="${PORT:-80}"
NGINX_CONF="${NGINX_CONF:-/etc/nginx/conf.d/default.conf}"

# Allow runtime port override while keeping the repo's nginx.conf as the base.
if [ "$PORT" != "80" ]; then
  sed -i "s/listen 80;/listen ${PORT};/g" "$NGINX_CONF"
fi

echo "[templates] starting nginx on :${PORT}"
exec nginx -g 'daemon off;'
