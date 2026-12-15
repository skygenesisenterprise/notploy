# syntax=docker/dockerfile:1
# Build from the repository root (the root pnpm-workspace.yaml is the single
# workspace for the whole monorepo):
#   docker build -f packages/mcp/Dockerfile .

# ----- Build Stage -----
FROM node:24.4.0-alpine AS base
WORKDIR /usr/src/app
ARG TARGETARCH
ENV PNPM_HOME=/pnpm
RUN npm install -g pnpm@12.23.0

# Copy the workspace definition + lockfile and the package sources
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY packages/mcp/package.json ./packages/mcp/

# Install dependencies and build
FROM base AS builder
RUN --mount=type=cache,id=notploy-mcp-${TARGETARCH},target=/pnpm/store \
    pnpm install --filter=@notploy/mcp... --frozen-lockfile
COPY packages/mcp ./packages/mcp
RUN pnpm --filter=@notploy/mcp run build

# ----- Production Stage -----
FROM base AS runtime

# Install only production dependencies
RUN --mount=type=cache,id=notploy-mcp-${TARGETARCH},target=/pnpm/store \
    pnpm install --filter=@notploy/mcp --prod --frozen-lockfile --ignore-scripts

# Copy built artifacts
COPY --from=builder /usr/src/app/packages/mcp/build ./packages/mcp/build

WORKDIR /usr/src/app/packages/mcp

# Expose port 3000 (internal container port)
EXPOSE 3000

# Add health check for HTTP mode
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD if [ "$MCP_TRANSPORT" = "http" ] || [ "$MCP_TRANSPORT" = "sse" ]; then \
        wget --no-verbose --tries=1 --spider http://localhost:3000/health || exit 1; \
      else \
        exit 0; \
      fi

# Default command supports both stdio and HTTP modes
CMD ["node", "build/index.js"]
