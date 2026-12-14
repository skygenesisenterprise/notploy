# syntax=docker/dockerfile:1

# Notploy website (web/apps/website) — production image.
# Build context: repository root.
#
#   docker build -f web/apps/website/Dockerfile -t notploy-website .
#   docker run --rm -p 3000:3000 notploy-website

FROM node:24.4.0-slim AS base
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME/bin:$PNPM_HOME:$PATH"
# Match the monorepo packageManager (pnpm-lock.yaml).
ARG PNPM_VERSION=12.23.0
RUN corepack enable && corepack prepare pnpm@${PNPM_VERSION} --activate
WORKDIR /app

# ---------------------------------------------------------------------------
# Dependencies
# ---------------------------------------------------------------------------
FROM base AS deps
# Workspace manifests (needed for a frozen, workspace-aware install).
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./
COPY web/apps/website/package.json ./web/apps/website/package.json

RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile --filter=@notploy/website...

# ---------------------------------------------------------------------------
# Build
# ---------------------------------------------------------------------------
FROM base AS builder
WORKDIR /app

COPY --from=deps /app/node_modules ./node_modules
COPY web/apps/website ./web/apps/website
# Workspace manifests kept for package resolution context.
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1

# Public build-time envs (inlined by Next.js when present).
ARG NEXT_PUBLIC_SITE_URL
ARG NEXT_PUBLIC_OPENPANEL_CLIENT_ID
ENV NEXT_PUBLIC_SITE_URL=$NEXT_PUBLIC_SITE_URL
ENV NEXT_PUBLIC_OPENPANEL_CLIENT_ID=$NEXT_PUBLIC_OPENPANEL_CLIENT_ID

RUN pnpm --filter=@notploy/website build

# ---------------------------------------------------------------------------
# Runtime
# ---------------------------------------------------------------------------
FROM node:24.4.0-slim AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1

RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd --system --gid 1001 nodejs \
    && useradd --system --uid 1001 --gid nodejs nextjs

# Runtime files required by `next start`.
COPY --from=builder --chown=nextjs:nodejs /app/package.json ./package.json
COPY --from=builder --chown=nextjs:nodejs /app/node_modules ./node_modules
COPY --from=builder --chown=nextjs:nodejs /app/web/apps/website/package.json ./web/apps/website/package.json
COPY --from=builder --chown=nextjs:nodejs /app/web/apps/website/next.config.js ./web/apps/website/next.config.js
COPY --from=builder --chown=nextjs:nodejs /app/web/apps/website/public ./web/apps/website/public
COPY --from=builder --chown=nextjs:nodejs /app/web/apps/website/.next ./web/apps/website/.next

COPY --chown=nextjs:nodejs web/apps/website/entrypoint.sh /usr/local/bin/entrypoint.sh
RUN chmod +x /usr/local/bin/entrypoint.sh

USER nextjs
EXPOSE 3000
ENV PORT=3000
ENV HOST=0.0.0.0

HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/').then(r=>process.exit(r.status<500?0:1)).catch(()=>process.exit(1))"

ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
