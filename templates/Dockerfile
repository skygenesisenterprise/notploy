# syntax=docker/dockerfile:1

# Notploy templates gallery (templates/app) — production image.
# Static Vite build served by nginx. Build context: repository root.
#
#   docker build -f templates/Dockerfile -t notploy-templates .
#   docker run --rm -p 3002:80 notploy-templates

FROM node:24.4.0-slim AS base
ENV PNPM_HOME="/pnpm"
# pnpm 12 puts globally installed binaries in $PNPM_HOME/bin (not $PNPM_HOME).
ENV PATH="$PNPM_HOME/bin:$PNPM_HOME:$PATH"
# Compile native addons against the headers already shipped in the Node image.
ENV npm_config_nodedir=/usr/local
# Matches the `packageManager` field of the root package.json.
ARG PNPM_VERSION=12.23.0
RUN npm install -g pnpm@${PNPM_VERSION}
WORKDIR /app

# ---------------------------------------------------------------------------
# Dependencies
# ---------------------------------------------------------------------------
FROM base AS deps
# Workspace manifests (needed for a frozen, workspace-aware install).
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./
COPY templates/app/package.json ./templates/app/package.json
# build-scripts is referenced by ../build-scripts from the app; include its
# manifest so the workspace graph resolves cleanly.
COPY templates/build-scripts/package.json ./templates/build-scripts/package.json

RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile --filter=@notploy/templates-app...

# ---------------------------------------------------------------------------
# Build
# ---------------------------------------------------------------------------
FROM base AS builder
WORKDIR /app

COPY --from=deps /app/node_modules ./node_modules
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./
COPY templates/app ./templates/app
COPY templates/build-scripts ./templates/build-scripts
COPY templates/blueprints ./templates/blueprints

ENV NODE_ENV=production

# Generates meta.json, type-checks, builds Vite dist, and verifies dist.
RUN pnpm --filter=@notploy/templates-app build

# ---------------------------------------------------------------------------
# Runtime (static nginx)
# ---------------------------------------------------------------------------
FROM nginx:1.27-alpine AS runner

# SPA routing (BrowserRouter): serve index.html for unknown paths.
COPY templates/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/templates/app/dist /usr/share/nginx/html
COPY --chmod=0755 templates/entrypoint.sh /usr/local/bin/entrypoint.sh

EXPOSE 80
ENV PORT=80

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:${PORT}/ || exit 1

ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
