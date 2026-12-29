#!/usr/bin/env sh
set -eu

PORT="${PORT:-80}"
NGINX_CONF="${NGINX_CONF:-/etc/nginx/conf.d/default.conf}"

case "$PORT" in
  ""|*[!0-9]*)
    echo "[website] invalid PORT: ${PORT}" >&2
    exit 1
    ;;
esac

if [ "$PORT" -lt 1 ] || [ "$PORT" -gt 65535 ] || [ "$PORT" -eq 3000 ]; then
  echo "[website] PORT must be between 1 and 65535 (excluding 3000, used by the Next.js server): ${PORT}" >&2
  exit 1
fi

if [ "$PORT" != "80" ]; then
  sed -i "s/listen 80;/listen ${PORT};/g" "$NGINX_CONF"
fi

# Fail fast with a readable message instead of letting supervisord restart a broken nginx.
nginx -t

echo "[website] starting nginx on :${PORT}"

SUPERVISOR_CONF="${SUPERVISOR_CONF:-/tmp/website-supervisord.conf}"
cat > "$SUPERVISOR_CONF" <<'EOF'
[supervisord]
nodaemon=true
user=root
logfile=/dev/null
logfile_maxbytes=0
pidfile=/tmp/supervisord.pid

[program:website-app]
directory=/app/web/apps/website
command=node server.js
user=nextjs
environment=NODE_ENV="production",NEXT_TELEMETRY_DISABLED="1",HOSTNAME="0.0.0.0",HOST="0.0.0.0",PORT="3000",HOME="/tmp"
priority=10
autorestart=true
startsecs=5
startretries=3
stopasgroup=true
killasgroup=true
stdout_logfile=/dev/fd/1
stdout_logfile_maxbytes=0
stderr_logfile=/dev/fd/2
stderr_logfile_maxbytes=0

[program:nginx]
command=/usr/sbin/nginx -g "daemon off;"
priority=20
autorestart=true
startsecs=5
startretries=3
stopasgroup=true
killasgroup=true
stdout_logfile=/dev/fd/1
stdout_logfile_maxbytes=0
stderr_logfile=/dev/fd/2
stderr_logfile_maxbytes=0
EOF

exec /usr/bin/supervisord -n -c "$SUPERVISOR_CONF"
