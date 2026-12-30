# syntax=docker/dockerfile:1

# Notploy docs (web/apps/docs) — prod (`runner`) and dev (`dev`) images.
# Build context: repository root.
#
# Stack: Vite + TanStack Start + Fumadocs, output by Nitro (node-server).
#
#   docker build -f web/apps/docs/Dockerfile --target runner -t notploy-docs .
#   docker run --rm -p 3001:80 notploy-docs
#   make docker-up docs    # --profile prod, target runner
#   make docker-dev docs   # --profile dev,  target dev (hot reload)

FROM node:24.4.0-slim AS base
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME/bin:$PNPM_HOME:$PATH"
# Match the monorepo packageManager (pnpm-lock.yaml).
ARG PNPM_VERSION=12.23.0
RUN npm install --global pnpm@${PNPM_VERSION}
WORKDIR /app

# ---------------------------------------------------------------------------
# Dependencies
# ---------------------------------------------------------------------------
FROM base AS deps
# Workspace manifests (needed for a frozen, workspace-aware install).
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./
COPY web/apps/docs/package.json ./web/apps/docs/package.json
# @notploy/react is a workspace dependency of the docs.
COPY packages/react/packages/react/package.json ./packages/react/packages/react/package.json

# --ignore-scripts: Fumadocs MDX and workspace packages are prepared in the
# builder stage, after source files are copied.
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile --filter=@notploy/docs... --ignore-scripts

# ---------------------------------------------------------------------------
# Build (Vite + Nitro node-server output)
# ---------------------------------------------------------------------------
FROM base AS builder
WORKDIR /app

# pnpm links workspace packages through their own node_modules directories.
COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/web/apps/docs/node_modules ./web/apps/docs/node_modules
COPY --from=deps /app/packages/react/packages/react/node_modules ./packages/react/packages/react/node_modules
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./
COPY packages/react/packages/react ./packages/react/packages/react
COPY web/apps/docs ./web/apps/docs

ENV NODE_ENV=production

# Public build-time envs (inlined by Vite when present).
ARG NEXT_PUBLIC_APP_URL
ARG NEXT_PUBLIC_NOTPLOY_TRAFFIC_ENDPOINT
ARG NEXT_PUBLIC_NOTPLOY_TRAFFIC_KEY
ENV NEXT_PUBLIC_APP_URL=$NEXT_PUBLIC_APP_URL
ENV NEXT_PUBLIC_NOTPLOY_TRAFFIC_ENDPOINT=$NEXT_PUBLIC_NOTPLOY_TRAFFIC_ENDPOINT
ENV NEXT_PUBLIC_NOTPLOY_TRAFFIC_KEY=$NEXT_PUBLIC_NOTPLOY_TRAFFIC_KEY

# The docs import @notploy/react, whose dist/ is gitignored and excluded from
# the build context. Build its CSS and JS from source first.
RUN pnpm --filter=@notploy/react exec sh -c "tsx scripts/css-build.ts && node scripts/run-pack.mjs"
# Vite build with Nitro node-server preset: emits web/apps/docs/.output/
RUN pnpm --filter=@notploy/docs run build

# ---------------------------------------------------------------------------
# Development (Vite dev server, hot reload through Compose bind mounts)
# Workdir /usr/src/app keeps the prod image at /app untouched: Compose mounts
# host sources only over /usr/src/app, so the same service definition works
# for both profiles.
# ---------------------------------------------------------------------------
FROM base AS dev
WORKDIR /usr/src/app

COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/web/apps/docs/node_modules ./web/apps/docs/node_modules
COPY --from=deps /app/packages/react/packages/react/node_modules ./packages/react/packages/react/node_modules
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./
COPY packages/react/packages/react ./packages/react/packages/react
COPY web/apps/docs ./web/apps/docs

# Public build-time envs (inlined by Vite when present).
ARG NEXT_PUBLIC_APP_URL
ARG NEXT_PUBLIC_NOTPLOY_TRAFFIC_ENDPOINT
ARG NEXT_PUBLIC_NOTPLOY_TRAFFIC_KEY
ENV NEXT_PUBLIC_APP_URL=$NEXT_PUBLIC_APP_URL
ENV NEXT_PUBLIC_NOTPLOY_TRAFFIC_ENDPOINT=$NEXT_PUBLIC_NOTPLOY_TRAFFIC_ENDPOINT
ENV NEXT_PUBLIC_NOTPLOY_TRAFFIC_KEY=$NEXT_PUBLIC_NOTPLOY_TRAFFIC_KEY

# @notploy/react's dist/ is gitignored and excluded from the build context.
RUN pnpm --filter=@notploy/react exec sh -c "tsx scripts/css-build.ts && node scripts/run-pack.mjs"

WORKDIR /usr/src/app/web/apps/docs
EXPOSE 3002
ENV NODE_ENV=development
ENV DOCS_MODE=development

CMD ["sh", "-c", "pnpm --filter=@notploy/docs exec vite dev --host 0.0.0.0 --port ${PORT:-3002}"]

# ---------------------------------------------------------------------------
# Runtime (Nitro node-server + nginx + supervisor)
# ---------------------------------------------------------------------------
FROM node:24.4.0-slim AS runner
WORKDIR /app
ENV NODE_ENV=production

RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates nginx supervisor \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd --system --gid 1001 nodejs \
    && useradd --system --uid 1001 --gid nodejs nextjs \
    && rm -f /etc/nginx/sites-enabled/default

# Nitro output is self-contained: .output/server/index.mjs + .output/public.
COPY --from=builder --chown=nextjs:nodejs /app/web/apps/docs/.output ./web/apps/docs/.output

COPY web/apps/docs/nginx.conf /etc/nginx/conf.d/default.conf
COPY --chmod=0755 web/apps/docs/entrypoint.sh /usr/local/bin/entrypoint.sh

WORKDIR /app/web/apps/docs
# Default 80 for `docker run -p 3001:80`; Compose overrides PORT to
# ${DOCS_PORT:-3002} so prod nginx and `vite dev` publish the same port.
EXPOSE 80 3002
ENV PORT=80

# Check through nginx so this also verifies the Node.js upstream.
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||80)+'/').then(r=>process.exit(r.status<500?0:1)).catch(()=>process.exit(1))"

ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
