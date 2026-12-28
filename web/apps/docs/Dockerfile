# syntax=docker/dockerfile:1

# Notploy docs (web/apps/docs) — production image.
# Build context: repository root.
#
#   docker build -f web/apps/docs/Dockerfile -t notploy-docs .
#   docker run --rm -p 3001:80 notploy-docs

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

# --ignore-scripts: fumadocs-mdx postinstall needs source files copied later.
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile --filter=@notploy/docs... --ignore-scripts

# ---------------------------------------------------------------------------
# Build (Next.js standalone output)
# ---------------------------------------------------------------------------
FROM base AS builder
WORKDIR /app

COPY --from=deps /app/node_modules ./node_modules
COPY web/apps/docs ./web/apps/docs
# next.config.mjs computes the standalone trace root from the repo root.
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
# Force the server/standalone target (the config also supports static export).
ENV NEXT_OUTPUT=standalone

# Re-run the fumadocs-mdx codegen that postinstall would have done.
RUN pnpm --filter=@notploy/docs exec fumadocs-mdx
RUN pnpm --filter=@notploy/docs build

# ---------------------------------------------------------------------------
# Runtime (standalone)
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
# node_modules from the workspace root.
COPY --from=builder --chown=nextjs:nodejs /app/web/apps/docs/.next/standalone/ ./
COPY --from=builder --chown=nextjs:nodejs /app/web/apps/docs/.next/static ./web/apps/docs/.next/static
COPY --from=builder --chown=nextjs:nodejs /app/web/apps/docs/public ./web/apps/docs/public

COPY web/apps/docs/nginx.conf /etc/nginx/conf.d/default.conf
COPY --chmod=0755 web/apps/docs/entrypoint.sh /usr/local/bin/entrypoint.sh

WORKDIR /app/web/apps/docs
EXPOSE 80
ENV PORT=80

# Check through nginx so this also verifies the Node.js upstream.
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||80)+'/').then(r=>process.exit(r.status<500?0:1)).catch(()=>process.exit(1))"

ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
