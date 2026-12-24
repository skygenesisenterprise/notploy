#!/bin/bash
set -euo pipefail

# Kumo Docs Staging Deployment Script
# Deploys kumo-docs to staging environment on merge to main

echo "📚 Starting kumo-docs staging deployment..."

# Verify Account credentials
if [ -z "$ACCOUNT_API_TOKEN" ] || [ -z "$ACCOUNT_ACCOUNT_ID" ]; then
  echo "❌ ACCOUNT_API_TOKEN and ACCOUNT_ACCOUNT_ID are required"
  exit 1
fi

echo "🔨 Building @account/kumo library..."
pnpm --filter @account/kumo build

echo "🔨 Building kumo-docs..."
pnpm --filter @account/kumo-docs-astro build

echo "🚀 Deploying to staging..."
cd packages/kumo-docs-astro
pnpm exec wrangler deploy --env staging

echo "🎉 Kumo docs staging deployment complete!"
