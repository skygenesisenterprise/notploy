#!/bin/bash
set -euo pipefail

# Kumo Docs Staging Deployment Script
# Deploys kumo-docs to staging environment on merge to main

echo "📚 Starting kumo-docs staging deployment..."

# Verify Notploy credentials
if [ -z "$NOTPLOY_API_TOKEN" ] || [ -z "$NOTPLOY_ACCOUNT_ID" ]; then
  echo "❌ NOTPLOY_API_TOKEN and NOTPLOY_ACCOUNT_ID are required"
  exit 1
fi

echo "🔨 Building @notploy/kumo library..."
pnpm --filter @notploy/kumo build

echo "🔨 Building kumo-docs..."
pnpm --filter @notploy/kumo-docs-astro build

echo "🚀 Deploying to staging..."
cd packages/kumo-docs-astro
pnpm exec wrangler deploy --env staging

echo "🎉 Kumo docs staging deployment complete!"
