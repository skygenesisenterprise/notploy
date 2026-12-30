# syntax=docker/dockerfile:1

# Notploy website (web/apps/website) — prod (`runner`) and dev (`dev`) images.
# Build context: repository root.
#
# Stack: Next.js (App Router), standalone output.
#
#   docker build -f web/apps/website/Dockerfile --target runner -t notploy-website .
#   docker run --rm -p 3000:80 notploy-website
#   make docker-up website    # --profile prod, target runner
#   make docker-dev website   # --profile dev,  target dev (hot reload)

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
COPY web/apps/website/package.json ./web/apps/website/package.json
# @notploy/react is a workspace dependency of the website.
COPY packages/react/packages/react/package.json ./packages/react/packages/react/package.json

# --ignore-scripts: workspace packages are built from source in the builder
# stage, after source files are copied. Native binaries (sharp, swc) come from
# prebuilt optional dependencies and do not need lifecycle scripts.
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile --filter=@notploy/website... --ignore-scripts

# ---------------------------------------------------------------------------
# Build (Next.js standalone output)
# ---------------------------------------------------------------------------
FROM base AS builder
WORKDIR /app

# pnpm links workspace packages through their own node_modules directories.
COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/web/apps/website/node_modules ./web/apps/website/node_modules
COPY --from=deps /app/packages/react/packages/react/node_modules ./packages/react/packages/react/node_modules
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./
COPY packages/react/packages/react ./packages/react/packages/react
COPY web/apps/website ./web/apps/website

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
# Force the server/standalone target (the config also supports static export).
ENV NEXT_OUTPUT=standalone

# Public build-time envs (inlined by Next.js when present).
ARG NEXT_PUBLIC_SITE_URL
ARG NEXT_PUBLIC_OPENPANEL_CLIENT_ID
ARG NEXT_PUBLIC_NOTPLOY_TRAFFIC_ENDPOINT
ARG NEXT_PUBLIC_NOTPLOY_TRAFFIC_KEY
ENV NEXT_PUBLIC_SITE_URL=$NEXT_PUBLIC_SITE_URL
ENV NEXT_PUBLIC_OPENPANEL_CLIENT_ID=$NEXT_PUBLIC_OPENPANEL_CLIENT_ID
ENV NEXT_PUBLIC_NOTPLOY_TRAFFIC_ENDPOINT=$NEXT_PUBLIC_NOTPLOY_TRAFFIC_ENDPOINT
ENV NEXT_PUBLIC_NOTPLOY_TRAFFIC_KEY=$NEXT_PUBLIC_NOTPLOY_TRAFFIC_KEY

# The website imports @notploy/react, whose dist/ is gitignored and excluded from
# the build context. Build its CSS and JS from source first.
RUN pnpm --filter=@notploy/react exec sh -c "tsx scripts/css-build.ts && node scripts/run-pack.mjs"
# Next.js standalone build: emits web/apps/website/.next/standalone/
RUN pnpm --filter=@notploy/website run build

# ---------------------------------------------------------------------------
# Development (Next.js dev server, hot reload through Compose bind mounts)
# Workdir /usr/src/app keeps the prod image at /app untouched: Compose mounts
# host sources only over /usr/src/app, so the same service definition works
# for both profiles.
# ---------------------------------------------------------------------------
FROM base AS dev
WORKDIR /usr/src/app

COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/web/apps/website/node_modules ./web/apps/website/node_modules
COPY --from=deps /app/packages/react/packages/react/node_modules ./packages/react/packages/react/node_modules
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./
COPY packages/react/packages/react ./packages/react/packages/react
COPY web/apps/website ./web/apps/website

# Public build-time envs (inlined by Next.js when present).
ARG NEXT_PUBLIC_SITE_URL
ARG NEXT_PUBLIC_OPENPANEL_CLIENT_ID
ARG NEXT_PUBLIC_NOTPLOY_TRAFFIC_ENDPOINT
ARG NEXT_PUBLIC_NOTPLOY_TRAFFIC_KEY
ENV NEXT_PUBLIC_SITE_URL=$NEXT_PUBLIC_SITE_URL
ENV NEXT_PUBLIC_OPENPANEL_CLIENT_ID=$NEXT_PUBLIC_OPENPANEL_CLIENT_ID
ENV NEXT_PUBLIC_NOTPLOY_TRAFFIC_ENDPOINT=$NEXT_PUBLIC_NOTPLOY_TRAFFIC_ENDPOINT
ENV NEXT_PUBLIC_NOTPLOY_TRAFFIC_KEY=$NEXT_PUBLIC_NOTPLOY_TRAFFIC_KEY

# @notploy/react's dist/ is gitignored and excluded from the build context.
RUN pnpm --filter=@notploy/react exec sh -c "tsx scripts/css-build.ts && node scripts/run-pack.mjs"

WORKDIR /usr/src/app/web/apps/website
EXPOSE 3000
ENV NODE_ENV=development
ENV WEBSITE_MODE=development
ENV NEXT_TELEMETRY_DISABLED=1

CMD ["sh", "-c", "pnpm --filter=@notploy/website exec next dev --hostname 0.0.0.0 --port ${PORT:-3000}"]

# ---------------------------------------------------------------------------
# Runtime (Next.js standalone server + nginx + supervisor)
# ---------------------------------------------------------------------------
FROM node:24.4.0-slim AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1

RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates nginx supervisor \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd --system --gid 1001 nodejs \
    && useradd --system --uid 1001 --gid nodejs nextjs \
    && rm -f /etc/nginx/sites-enabled/default

# Preserve the standalone workspace layout so server.js resolves its traced
# node_modules from the workspace root. .next/static and public are not traced.
COPY --from=builder --chown=nextjs:nodejs /app/web/apps/website/.next/standalone/ ./
COPY --from=builder --chown=nextjs:nodejs /app/web/apps/website/.next/static ./web/apps/website/.next/static
COPY --from=builder --chown=nextjs:nodejs /app/web/apps/website/public ./web/apps/website/public

COPY web/apps/website/nginx.conf /etc/nginx/conf.d/default.conf
COPY --chmod=0755 web/apps/website/entrypoint.sh /usr/local/bin/entrypoint.sh

WORKDIR /app/web/apps/website
# Default 80 for `docker run -p 3000:80`; Compose overrides PORT to
# ${WEBSITE_PORT:-3000} so prod nginx and `next dev` publish the same port.
EXPOSE 80 3000
ENV PORT=80

# Check through nginx so this also verifies the Node.js upstream.
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||80)+'/').then(r=>process.exit(r.status<500?0:1)).catch(()=>process.exit(1))"

ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
