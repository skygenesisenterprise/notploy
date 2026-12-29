# Notploy Discord application — standalone image.
# Build from the repository root:
#
#   docker build -f packages/bot/Dockerfile -t ghcr.io/skygenesisenterprise/notploy-bot:local .
FROM node:24-alpine

ARG NOTPLOY_BOT_VERSION=3.0.0
ENV NODE_ENV=production \
    APP_VERSION=${NOTPLOY_BOT_VERSION} \
    DISCORD_NOTPLOY_DATA_DIR=/app/data \
    DISCORD_NOTPLOY_DATABASE_PATH=/app/data/notploy.sqlite3 \
    DISCORD_NOTPLOY_HEALTH_PORT=3040 \
    NPM_CONFIG_UPDATE_NOTIFIER=false

RUN apk add --no-cache ca-certificates tzdata

WORKDIR /app/bot

# Manifests first: a source edit must not invalidate the dependency layer.
COPY packages/discord-framework/package.json /app/packages/discord-framework/package.json
COPY packages/bot/package.json ./
RUN npm install --omit=dev --no-audit --no-fund

COPY packages/discord-framework/ /app/packages/discord-framework/
COPY packages/bot/ ./

RUN rm -rf /app/bot/data \
    && mkdir -p /app/data /app/packages \
    && ln -sfn /app/bot/node_modules /app/packages/react_modules \
    && chown -R node:node /app/data /app/bot

COPY packages/bot/entrypoint.sh /usr/local/bin/entrypoint.sh
RUN chmod +x /usr/local/bin/entrypoint.sh

# The runtime user owns its data volume and nothing else in the image.
USER node

VOLUME ["/app/data"]
EXPOSE 3040
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.DISCORD_NOTPLOY_HEALTH_PORT||3040)+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
