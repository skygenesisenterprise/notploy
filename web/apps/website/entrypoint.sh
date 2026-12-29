#!/usr/bin/env sh
set -eu

PORT="${PORT:-80}"
NGINX_CONF="${NGINX_CONF:-/etc/nginx/conf.d/default.conf}"

if [ "$PORT" != "80" ]; then
  sed -i "s/listen 80;/listen ${PORT};/g" "$NGINX_CONF"
fi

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
environment=NODE_ENV="production",NEXT_TELEMETRY_DISABLED="1",HOSTNAME="0.0.0.0",PORT="3000"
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
autorestart=true
stopasgroup=true
killasgroup=true
stdout_logfile=/dev/fd/1
stdout_logfile_maxbytes=0
stderr_logfile=/dev/fd/2
stderr_logfile_maxbytes=0
EOF

exec /usr/bin/supervisord -n -c "$SUPERVISOR_CONF"
