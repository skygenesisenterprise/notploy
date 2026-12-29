# Notploy Website

The official marketing website for Notploy.

## Development

Run development server:

```bash
npm run dev
# or
pnpm dev
# or
yarn dev
```

Open http://localhost:3000 with your browser to see the result.

## Docker

The Docker build uses the repository root as its context and builds a Next.js
standalone server behind nginx (port `80` inside the container, reverse-proxied
to the Node.js server on `127.0.0.1:3000` via supervisord). The reverse-proxy
configuration lives in `nginx.conf` and is copied to
`/etc/nginx/conf.d/default.conf` in the image (`PORT` changes are applied to its
`listen` directive at container startup). `@notploy/react` is built from source
during the image build.

With Docker Compose (from the repository root):

```bash
docker compose -f web/apps/website/docker-compose.yml up --build
# then open http://localhost:3000 (override with WEBSITE_PORT)
```

Or with plain Docker:

```bash
docker build -f web/apps/website/Dockerfile -t notploy-website .
docker run --rm -p 3000:80 notploy-website
```

`NEXT_PUBLIC_*` variables are inlined at build time (`args` under `build` in
Compose). Runtime secrets (`RESEND_API_KEY`, `RESEND_FROM`, `SALES_RECIPIENTS`,
`GHOST_URL`, `GHOST_KEY`, …) are passed through the container environment.

## Environment Variables

### Required for Contact Form

```
RESEND_API_KEY=your_resend_api_key_here
```

### Required for HubSpot Integration (Sales Forms)

```
HUBSPOT_PORTAL_ID=147033433
HUBSPOT_FORM_GUID=0d788925-ef54-4fda-9b76-741fb5877056
```

### Required for Careers Page (Ghost CMS)

```
GHOST_URL=""
GHOST_KEY=""
```
