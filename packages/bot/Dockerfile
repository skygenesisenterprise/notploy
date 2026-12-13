# Console bot — standalone image. Build from the repository root:
#
#   docker build -f bot/Dockerfile -t ghcr.io/skygenesisenterprise/discord-enterprise:local .
FROM node:24-alpine

ARG DISCORD_ENTERPRISE_VERSION=2.0.0
ENV NODE_ENV=production \
    APP_VERSION=${DISCORD_ENTERPRISE_VERSION} \
    DISCORD_ENTERPRISE_DATA_DIR=/app/bot/data \
    DISCORD_ENTERPRISE_HEALTH_PORT=3030 \
    NPM_CONFIG_UPDATE_NOTIFIER=false

RUN apk add --no-cache ca-certificates tzdata

WORKDIR /app/bot

# Copy manifests first so source edits do not invalidate the dependency layer.
COPY packages/discord-framework/package.json /app/packages/discord-framework/package.json
COPY bot/package.json ./
RUN npm install --omit=dev --no-audit --no-fund

COPY packages/discord-framework/ /app/packages/discord-framework/
COPY bot/ ./

RUN mkdir -p /app/bot/data /app/packages \
    && ln -sfn /app/bot/node_modules /app/packages/node_modules

COPY bot/entrypoint.sh /usr/local/bin/entrypoint.sh
RUN chmod +x /usr/local/bin/entrypoint.sh

VOLUME ["/app/bot/data"]
EXPOSE 3030
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.DISCORD_ENTERPRISE_HEALTH_PORT||3030)+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]