<div align="center">

<h1>Notploy</h1>

<p><strong>The open-source platform for deploying and operating applications.</strong></p>

<p>Applications, databases, Docker Compose projects, servers and clusters. One control plane, a desktop client and the shared foundation that holds them together.</p>

<p>
  <a href="https://notploy.com">Website</a> ·
  <a href="https://docs.notploy.com">Documentation</a> ·
  <a href="https://templates.notploy.com">Templates</a> ·
  <a href="https://status.notploy.com">Status</a> ·
  <a href="https://discord.gg/GUkDugVh34">Discord</a> ·
  <a href="https://github.com/skygenesisenterprise/notploy/issues">Issues</a>
</p>

<p>
  <a href="LICENSE"><img alt="License: Apache 2.0" src="https://img.shields.io/badge/license-Apache--2.0-4c9aff"></a>
  <a href="https://nodejs.org"><img alt="Node.js 24" src="https://img.shields.io/badge/Node.js-24-339933?logo=nodedotjs&logoColor=white"></a>
  <a href="https://pnpm.io"><img alt="pnpm 12" src="https://img.shields.io/badge/pnpm-12-F69220?logo=pnpm&logoColor=white"></a>
  <a href="https://www.typescriptlang.org"><img alt="TypeScript 7" src="https://img.shields.io/badge/TypeScript-7-3178C6?logo=typescript&logoColor=white"></a>
  <a href="https://nextjs.org"><img alt="Next.js 16" src="https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs&logoColor=white"></a>
  <a href="https://expo.dev"><img alt="Expo 58" src="https://img.shields.io/badge/Expo-58-000000?logo=expo&logoColor=white"></a>
  <a href="https://discord.gg/GUkDugVh34"><img alt="Discord" src="https://img.shields.io/badge/Discord-join-5865F2?logo=discord&logoColor=white"></a>
</p>

  <a href="https://notploy.com">
    <img src=".github/sponsors/logo.png" alt="Notploy - Deploy and operate applications on infrastructure you control" width="100%"  />
  </a>
  </br>
  </br>

</div>

---

Notploy is an open-source, self-hostable platform for deploying and operating
applications. It is built for platform and DevOps teams, self-hosting enthusiasts
and agencies that want a modern deploy experience without giving up control of
their servers.

Run the control plane on your own infrastructure with Docker Compose or Docker
Swarm, manage it from the web dashboard or the Electron desktop client, or use [Notploy Cloud](https://app.notploy.com) for a managed
experience. Every client consumes the same backend through `@notploy/sdk`.

[v1.4.5 upgrade and validation notes](RELEASE_NOTES_v1.4.5.md)

## ✨ Highlights

- **One control plane, two clients.** The web dashboard and the Electron desktop
  client share API contracts through
  `@notploy/sdk`, so behaviour stays consistent across platforms.
- **Your infrastructure, your data.** Notploy runs on your servers, your
  PostgreSQL and Redis, and through your Docker Engine. Nothing is sent to a
  third party unless you configure it.
- **Deploy anything, the way you want.** Ship from Git providers or container
  images using Docker, Nixpacks, Railpack or buildpacks, and target the local
  server, remote servers over SSH, or a Docker Swarm cluster.
- **Databases are first-class.** Provision and operate PostgreSQL, MySQL,
  MariaDB, MongoDB and Redis with scheduled backups, without wiring up separate
  tooling.
- **Secure by default.** Traefik handles routing, domains and certificates;
  secrets stay in environment variables and vaults; organizations and
  permissions restrict access.
- **One image, role-based topology.** The `client` and `api` roles share the
  same image. Only `api` holds database and Redis credentials, applies
  migrations and uses the host Docker socket. `self` and `cloud` are runtime
  editions of that image, not separate products.
- **Automate everything.** Drive deployments from the API, CLI, TypeScript SDK
  or MCP server, so Notploy fits into existing pipelines.
- **Open source and extensible.** Apache-2.0, a single pnpm workspace, reusable
  provider adapters and one-click application blueprints.

## 📦 What's inside

| Product | What it does | Where |
| --- | --- | --- |
| **Control plane** | Dashboard, tRPC/OpenAPI API, auth, WebSockets, workers, migrations | [`apps/notploy`](apps/notploy) |
| **Background services** | Inngest async work, scheduled jobs, Go monitoring service | [`apps/api`](apps/api), [`apps/schedules`](apps/schedules), [`apps/monitoring`](apps/monitoring) |
| **Clients** | Electron desktop shell | [`apps/notploy/electron`](apps/notploy/electron) |
| **Status product** | Public status page, state computation and notification outbox | [`packages/status`](packages/status) |
| **Automation interfaces** | CLI, TypeScript SDK, MCP server, GitHub and VS Code integrations | [`packages/`](packages) |
| **Templates** | Blueprint gallery and one-click Docker Compose applications | [`templates/`](templates) |
| **Web properties** | Marketing website and documentation site with their own workspace | [`web/`](web) |

## 🧱 Project support structure

Notploy is organized as **support layers**. Each layer has one job and depends
only on the layer beneath it. This keeps the control plane, two clients, the
status product and two web properties releasable without turning the repository
into one coupled application.

```mermaid
flowchart TB
  subgraph Interfaces["Interfaces"]
    WEB["Website & docs"]
    DASH["Dashboard & API"]
    DESKTOP["Electron desktop"]
    TOOLS["CLI · SDK · MCP"]
  end

  subgraph Platform["Platform domain"]
    SERVER["packages/server"]
    STATUSPKG["packages/status"]
    TRPC["packages/trpc-openapi"]
    SERVICES["apps/api · apps/schedules · apps/monitoring"]
  end

  subgraph Runtime["Runtime support"]
    POSTGRES[("PostgreSQL")]
    REDIS[("Redis")]
    DOCKER["Docker Engine"]
    TRAEFIK["Traefik edge"]
    SOURCES["Git providers · container images"]
  end

  WEB --> DASH
  DESKTOP --> TOOLS
  TOOLS --> DASH
  DASH --> SERVER
  DASH --> STATUSPKG
  DASH --> TRPC
  SERVICES --> SERVER
  SERVICES --> REDIS
  SERVER --> POSTGRES
  DASH --> DOCKER
  DASH --> SOURCES
  SERVICES --> DOCKER
  TRAEFIK --> DOCKER
```

| Layer | Location | Owns | Depends on |
| --- | --- | --- | --- |
| **Interfaces** | `apps/notploy`, `packages/mcp` | Screens, HTTP surfaces, docs, AI tools | `@notploy/sdk`, platform domain |
| **Platform services** | `apps/api`, `apps/schedules`, `apps/monitoring` | Background jobs, schedules, metrics collection | Domain packages, PostgreSQL, Redis |
| **Platform domain** | `packages/server`, `packages/status`, `packages/trpc-openapi` | Persistence, auth support, status state, API contracts | Runtime libraries only |
| **Contract layer** | `packages/sdk`, `packages/github` | Generated API client, repositories, deployments, webhooks | tRPC/OpenAPI contracts |
| **Templates** | `templates/app`, `templates/blueprints` | Blueprint gallery, metadata and validation | Independent Vite toolchain |
| **Web foundation** | `web/` | Website, documentation site, Dockerfiles, Makefile | React / Next.js ecosystem |
| **Support tooling** | `scripts/`, `docker/`, `install.sh`, `Makefile`, `.github/` | Install, worktrees, docs checks, CI, publishing | Repository tools |

### Repository map

```text
notploy/
├── apps/                         # Platform products and clients
│   ├── notploy/                  # @notploy/app — dashboard, API, runtime, Electron shell
│   ├── api/                      # @notploy/api — Inngest background work, port 4000
│   ├── schedules/                # @notploy/schedules — scheduled jobs, port 4001
│   └── monitoring/               # Go metrics service (outside the pnpm workspace)
├── packages/
│   ├── server/                   # Platform domain, persistence, auth utilities
│   ├── sdk/                      # Generated TypeScript API client
│   ├── cli/                      # Command-line interface
│   ├── mcp/                      # Model Context Protocol server
│   ├── github/                   # GitHub App, repositories, checks, webhooks
│   ├── trpc-openapi/             # tRPC ↔ OpenAPI bridge
│   ├── status/                   # Status engine, APIs, notification outbox
│   ├── browser/                  # Browser integration helpers
│   ├── vscode/                   # VS Code extension
│   └── discord/                  # Community Discord bot
├── web/                          # Separate workspace: website, docs, Dockerfiles, Makefile
├── templates/
│   ├── app/                      # @notploy/templates-app — gallery frontend
│   ├── blueprints/               # One-click Docker Compose applications
│   └── build-scripts/            # Validation and metadata generation
├── examples/                     # Standalone examples (outside the pnpm workspace)
├── docker/                       # Deployment-tooling install helper
├── scripts/                      # Install, worktree, ports and docs tooling
├── .github/                      # CI workflows, templates and support files
├── Dockerfile                    # dev / platform targets
├── entrypoint.sh                 # Runtime role selection: api | client | migrate
├── docker-compose.yml            # Stack: postgres, redis, traefik, client, api
├── Makefile                      # Thin wrapper over pnpm, Docker and scripts
├── .env.example                  # Platform environment template
├── install.sh                    # Guided installation script
├── pnpm-workspace.yaml           # Workspace and dependency catalog
└── pnpm-lock.yaml                # Single root lockfile
```

### Dependency rules

1. Applications consume domain packages; domain packages never import
   applications.
2. Applications do not import each other. Shared behaviour belongs in a
   package.
3. Every client talks to the backend through `@notploy/sdk` and never opens a
   database connection of its own.
4. Only the `api` role holds database and Redis credentials, applies migrations
   and mounts the host Docker socket. The `client` role has none of them.
5. `web/` and `templates/` are independent build targets and can be built
   without the platform.
6. The Go monitoring service and `examples/` intentionally stay outside the
   pnpm workspace.
7. Secrets stay at the edge; they are never committed, and structured logs
   redact token and secret-shaped values.
8. Deployed workloads share the long-lived `notploy-network` with Traefik, but
   they are not part of the control-plane image.

### Data ownership

| Store | Owner | Contents |
| --- | --- | --- |
| PostgreSQL | `apps/notploy` / `packages/server` | Users, organizations, servers, deployments, managed databases, audit and platform settings |
| Redis | `apps/api`, `apps/schedules`, `apps/notploy` | Cache, BullMQ queues, coordination |
| `notploy-config` volume | `api` role and Traefik | Generated dynamic routes and edge configuration |
| Application volumes | Notploy-managed workloads | Data belonging to deployed applications and databases |
| Status persistence | `packages/status` | Status components, incidents, maintenance windows and notification outbox |

### Client applications

| Path | Role |
| --- | --- |
| `apps/notploy` (Electron shell) | Desktop client packaged with `electron-builder` from `apps/notploy/electron` via the `desktop:*` scripts |

## 🖥️ Platform

| Path | Package | Role |
| --- | --- | --- |
| `apps/notploy` | `@notploy/app` | Next.js dashboard, Node API server (tRPC/OpenAPI, better-auth, WebSockets, workers), migrations, optional desktop shell |
| `apps/api` | `@notploy/api` | Inngest background work and HTTP triggers, port 4000 |
| `apps/schedules` | `@notploy/schedules` | BullMQ scheduled and recurring jobs, port 4001 |
| `apps/monitoring` | Go module | Host/container metrics, thresholds and callback notifications, port 3001 |

`apps/notploy` is the control-plane composition root: it consumes
`@notploy/server`, `@notploy/status` and `@notploy/trpc-openapi`, and it is the
only application that applies platform migrations.

| Package | Role |
| --- | --- |
| `@notploy/server` | Domain logic, Drizzle schema and migrations, auth support, integrations |
| `@notploy/sdk` | Generated TypeScript API client shared by every client |
| `@notploy/cli` | Command-line interface |
| `@notploy/mcp` | Model Context Protocol server over stdio, HTTP or SSE |
| `@notploy/github` | GitHub App authentication, repositories, deployments, checks and webhooks |
| `@notploy/trpc-openapi` | tRPC ↔ OpenAPI adapter |
| `@notploy/status` | Status domain, state computation, persistence, APIs, notification outbox |
| `@notploy/discord` | Read-only, community-facing Discord bot built on the SDK |
| `notploy` | VS Code extension for Notploy management |

The root Compose stack runs exactly five service groups: `postgres`, `redis`,
`traefik`, `client` and `api`. The client and API build the same image; only the
API holds credentials, applies migrations and needs the host Docker socket.
PostgreSQL, Redis and the internal API endpoint are never published.

### Web properties and templates

`web/` is a separate pnpm workspace with its own Makefile, Compose file and
Dockerfiles:

| Path | Package | Role | Dev port |
| --- | --- | --- | --- |
| `web/apps/website` | `@notploy/website` | Marketing site | 3000 |
| `web/apps/docs` | `@notploy/docs` | Product documentation and generated API references | 3001 |

`templates/` holds the Vite blueprint gallery, the Docker Compose blueprints and
their validation scripts. The gallery deploys independently to Cloudflare Pages
at `templates.notploy.com`; see [`templates/README.md`](templates/README.md).

## 🧰 Technology

| Area | Stack |
| --- | --- |
| Control plane | TypeScript 7, Next.js 16, tRPC 11, OpenAPI, better-auth, Drizzle ORM, Zod |
| Runtime | Node.js 24, PostgreSQL 16, Redis 7, BullMQ, Inngest |
| Clients | Electron / `electron-builder`, Expo 58, React 19, Tailwind CSS 4 |
| Deployment | Docker, Docker Compose, Docker Swarm, Traefik, Nixpacks, Railpack, buildpacks, SSH |
| Monitoring | Go service with thresholds and callback notifications |
| Web | Next.js 16, Tailwind CSS, dedicated pnpm workspace |
| Quality | Biome, Vitest, TypeScript, CodeQL, dependency review |

## ⚡ Quick start

### Prerequisites

- **Node.js 24.4+** (`.nvmrc` pins `24.4.0`) and **pnpm 12**
  (`packageManager` pins `12.23.0`)
- **Docker Engine** with the Compose plugin for containers
- **PostgreSQL** and **Redis** only for local development without Compose
  (Compose provides both)
- **Go 1.21+** only for `apps/monitoring`

The fastest way to install Notploy:

```bash
curl -sSL https://notploy.com/install.sh | sh
```

After installation, open [http://localhost:3000](http://localhost:3000) to
complete the setup.

### Run the platform from source

```bash
git clone https://github.com/skygenesisenterprise/notploy.git
cd notploy
cp .env.example .env
```

Set `POSTGRES_PASSWORD`, `REDIS_PASSWORD` and `BETTER_AUTH_SECRET` in `.env`.
Generate each secret with `openssl rand -hex 32`. Then:

```bash
make docker-up self
make docker-logs
```

`make docker-up self` builds the image and starts the `prod` profile. The direct
Compose equivalent is `docker compose --profile prod up -d --build`. The
Compose services need a profile, so a plain `docker compose up` starts nothing.
The host Docker socket is mounted into the `api` role only; treat that
permission as highly privileged.

| Service | URL |
| --- | --- |
| Dashboard | [http://localhost:3000](http://localhost:3000) |
| API and WebSockets | [http://localhost:4000](http://localhost:4000) |
| Traefik HTTP / HTTPS | [http://localhost:80](http://localhost:80) / `https://localhost:443` |
| Traefik dashboard | [http://localhost:8080](http://localhost:8080) |
| DNS server (dev host port) | `5300/udp` and `5300/tcp` (`53` in production) |

PostgreSQL and Redis stay internal. Keep `.env` private, and do not expose the
dashboard publicly before authentication and HTTPS are configured. For
production installation, updates, networking and TLS, follow the
[installation documentation](https://docs.notploy.com/docs/core/installation).

Useful operations:

```bash
make docker-ps
make logs SERVICE=api
make docker-down
```

`make docker-down` preserves the named data volumes and the external
`notploy-network`. Do not remove them if deployed workloads or your Notploy
database must survive a restart.

## 🛠️ Development

```bash
pnpm install --frozen-lockfile
```

| Command | What it runs |
| --- | --- |
| `pnpm dev` | Dashboard/API server in development |
| `pnpm build` / `pnpm build:app` | Recursive workspace build / main application build |
| `pnpm test` | Application test suite |
| `pnpm typecheck` | Recursive TypeScript type-check |
| `pnpm lint` | Recursive Biome checks |
| `pnpm setup` | Platform database setup and migrations |
| `pnpm generate:openapi` | Regenerate the OpenAPI specification |
| `pnpm docs:check` | Validate documentation specs, regions and links |
| `pnpm docs:dev` / `pnpm docs:build` | Documentation site |
| `pnpm web:dev` / `pnpm web:build` | Marketing website |
| `pnpm templates:dev` / `pnpm templates:build` | Template gallery |
| `pnpm server:dev` / `pnpm server:build` | `@notploy/server` package |
| `pnpm desktop:dev` / `pnpm desktop:package` | Electron desktop client |
| `pnpm changeset` | Add a changeset for a user-facing change |

### Platform services

```bash
pnpm --filter=@notploy/api run dev
pnpm --filter=@notploy/api run dev:inngest
pnpm --filter=@notploy/schedules run dev
```

### Client applications

```bash
cd apps/notploy && pnpm dev          # web dashboard

pnpm desktop:dev                     # Electron client, from the repository root
pnpm desktop:package                 # build the distributable
```

The application needs PostgreSQL and a filled-in `.env`. Use the Compose stack
above for a ready-to-run local database; see `.env.example`, the
[installation guide](https://docs.notploy.com/docs/core/installation) and each
package's scripts for service-specific commands.

### Web properties

```bash
make -C web dev web
make -C web dev docs
make -C web build
```

### Discord community bot

The community bot in `packages/discord` exposes read-only slash commands and
talks to Notploy through `@notploy/sdk`; it never touches the control plane
directly.

```bash
pnpm --filter=@notploy/discord run dev
pnpm --filter=@notploy/discord run commands:register
pnpm --filter=@notploy/discord run test
```

See [`packages/discord/README.md`](packages/discord/README.md) for
configuration and deployment.

### Checks

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm docs:check
```

## 🚀 Deployment

### Images

| Product | Image |
| --- | --- |
| Platform (`self` / `cloud`) | `ghcr.io/skygenesisenterprise/notploy` |
| MCP | `ghcr.io/skygenesisenterprise/notploy-mcp` |
| GitHub integration | `ghcr.io/skygenesisenterprise/notploy-github` |
| Website / docs | Separate images under `web/` |
| Template gallery | `ghcr.io/skygenesisenterprise/notploy-templates` |

The root Dockerfile supports `dev` and `platform` targets; `platform`
is the default. One image serves every runtime role, selected with
`NOTPLOY_ROLE=client`, `api` or `migrate`. The `self` and `cloud`
editions share that image and differ only by environment, build args and a
signed entitlement for cloud — never by service topology.

**Docker Validate** builds and smoke-tests AMD64 on relevant pull requests
and `master`. Run it manually to check both native architectures for every
[catalog product](.github/docker-products.json) without publishing.
Run `node --test .github/scripts/docker-catalog.test.mjs` locally to check tag selection.

**Docker Publish** accepts `vX.Y.Z` for the platform and `-mcp`, `-github`
or `-templates` suffixes for the other images. Each runner pushes by digest.
After both smoke tests pass, the workflow checks the candidate OCI index,
signs and verifies its digest, then promotes version, minor, SHA and
platform-only `latest` aliases. The GitHub Release follows tag verification.
If promotion stops partway through, rerun failed jobs to finish from the
same signed digest. Registry tag updates are separate writes.

In **Actions → Docker Publish → Run workflow**, select `master` and enter
the full Git tag. The suffix alone selects the product, independently of
the other products' versions.

| Example Git tag | Only image published | Platform installers and `latest` eligible |
| --- | --- | --- |
| `v1.3.2` | `notploy` (Self and Cloud) | Yes |
| `v1.3.5-mcp` | `notploy-mcp` | No |
| `v1.3.0-github` | `notploy-github` | No |
| `v1.3.1-templates` | `notploy-templates` | No |

| Operation | Source and effect |
| --- | --- |
| `preview` | Show the commit, product, proposed Docker tags and installers without building or publishing. |
| `create` | Create a new Git tag after the signed build passes, then publish the images and release. Defaults to the commit on `master` when dispatched. Optionally supply a full commit SHA from its history. |
| `rebuild` (default) | Rebuild the existing Git tag at its original commit and create or update its release. Leave `commit` empty. |

`create` rejects existing tags. If a run fails after creating the tag, use
`rebuild`. Pushing a supported Git tag directly still publishes automatically.

### Configuration

| Scope | Template | Required values |
| --- | --- | --- |
| Platform | `.env.example` | `POSTGRES_PASSWORD`, `REDIS_PASSWORD`, `BETTER_AUTH_SECRET`; optional OAuth providers |
| Compose | `docker-compose.yml` | `NOTPLOY_APP_HOST` for public routing; optional port overrides |

Typical variables:

| Variable | Purpose |
| --- | --- |
| `NOTPLOY_PORT` / `NOTPLOY_API_PORT` | Published dashboard / API ports (3000 / 4000) |
| `NOTPLOY_BUILD_TARGET` | `platform` in production, `dev` for hot reload |
| `NEXT_PUBLIC_API_URL` | Browser-facing API origin used for WebSockets |
| `BETTER_AUTH_URL` / `BETTER_AUTH_TRUSTED_ORIGINS` | Authentication origin and allowed origins |
| `NOTPLOY_DNS_SERVER` / `NOTPLOY_DNS_UPSTREAM` | Built-in DNS server and its upstream resolvers |
| `NOTPLOY_PUBLIC_DNS` / `NOTPLOY_PRIVATE_DNS` | Resolvers for the public (eligibility / DNS-01) and private DNS views. `NOTPLOY_PUBLIC_DNS` is required for native DNS-01 issuance. |
| `NOTPLOY_ACME_STAGING` / `NOTPLOY_HTTP01` / `NOTPLOY_DNS01_HOSTS` | Native ACME directory, HTTP-01 reachability and hosts forced to DNS-01. Existing admin values are preserved across upgrades. |
| `NOTPLOY_INGRESS_ADDRESSES` / `NOTPLOY_LOCAL_INGRESS_ADDRESSES` | Explicit authorized ingress IPs for managed servers and the local Traefik instance. DNS answers alone never authorize an address. |
| `NOTPLOY_CUSTOM_CA_PEM` | Optional CA PEM for private custom trust. Public Let's Encrypt certificates still use public CA validation. |
| `NOTPLOY_TLS_VERIFY_INTERVAL_MS` / `NOTPLOY_TLS_DEGRADED_RETRY_MS` / `NOTPLOY_TRAEFIK_CONVERGE_MS` | Optional TLS verification, degraded retry and Traefik convergence timing in milliseconds. |
| `OAUTH_GITHUB_*`, `OAUTH_GOOGLE_*`, `OAUTH_DISCORD_*` | Optional sign-in providers |
| `IS_CLOUD` / `NOTPLOY_FLAVOR` / `NOTPLOY_PRODUCT` | Edition flags; set them with `make docker-up self|cloud`, not by hand |

Secrets belong only in `.env` files or the deployment secret store. They are
never committed, and logs redact token and secret-shaped values.

### TLS and ingress notes

- Traefik's internal administration API is bound to loopback inside the
  Traefik container. Do not publish port 8080 on a public interface.
- Public, private and hybrid DNS views stay independent. Set `NOTPLOY_PUBLIC_DNS`
  for public eligibility and DNS-01 discovery, and `NOTPLOY_PRIVATE_DNS` for
  the private view. Remote servers use their own resolver over SSH.
- HTTP-01 and DNS-01 are selected adaptively. DNS-01 stays provider-agnostic;
  Cloudflare is optional and an authorized DNS provider is still required.
- Existing public certificates are reused. Native renewal ownership is kept
  per route; a public certificate is never replaced by a staging certificate.
- Certificate recovery redeploys valid stored material first. A failed private
  probe or DNS outage does not trigger endless new ACME orders.
- Dynamic Traefik config uses resource locks, candidate snapshots and a
  last-known-good snapshot. Last-known-good changes only after runtime
  verification; if the Traefik API is unavailable, the candidate remains
  unverified and the old snapshot is kept.
- Compose TLS plan changes set `redeployRequired`; Notploy does not restart a
  production stack silently.
- Remote servers need OpenSSH SFTP support. If atomic replacement or exclusive
  creation cannot be verified, the operation fails explicitly.

### Upgrading from v1.4.3 and rollback

Back up PostgreSQL, the `notploy-config` volume and existing certificates
before upgrading. Start the v1.4.4 image and let the `api` role run migrations.
Existing applications, projects, domains, previews, certificates, ACME
notploys, DNS providers, middleware, redirects, ForwardAuth, remote servers
and administrator environment values are preserved. Existing domains are
migrated incrementally; no domain needs to be recreated.

If the upgrade must be rolled back, restore the database backup and config
volume together. Rolling back only the image does not undo database schema or
state changes made by the new release.

## 🌐 Ingress and Remote Compose

Notploy separates three roles:

- **Control plane** — the primary instance manages organizations, servers,
  domains, TLS policy, routing and deployments.
- **Ingress plane** — the effective ingress server terminates public HTTP/HTTPS,
  owns Traefik routers and certificate renewal.
- **Execution plane** — a workload server runs containers, Compose projects,
  volumes and private networks.

The workload server and the ingress server are resolved independently. The
resolver lives in `packages/server/src/services/ingress.ts`.

### Ingress modes

- **distributed** (default) — the workload server owns its Traefik, Docker
  routing labels and ACME email. Existing installations keep this behaviour.
- **centralized** — the primary Notploy instance (or a configured ingress
  server) owns routing and TLS. Remote servers need no public IP, no Traefik,
  no ACME email and no public certificate. Routes are written to the ingress
  Traefik file provider as `compose-<appName>.yml`.
- **dedicated** — reserved for a dedicated ingress server. It is not available
  until the full lifecycle is implemented and tested.

Set the mode per server in **Servers → Edit server → Networking & Ingress**
or through the API with `ingressMode`, `ingressServerId`,
`privateRoutingAddress`, `networkTransport` and the port range fields
(`portAllocationRangeStart` / `portAllocationRangeEnd`, default
`32000-32999`). The schema changes are additive
(`0230_ingress_routing.sql`, `0231_ingress_cleanup_safety.sql`,
`0232_ingress_manifest_cleanup.sql`).

Dedicated mode is hidden from the UI and rejected by the API
(`INGRESS_MODE_UNSUPPORTED`). Only `private-network` transport is supported
for centralized ingress. Docker Swarm/Stack workloads reject centralized
ingress explicitly (`CENTRALIZED_SWARM_UNSUPPORTED`); distributed Swarm is
unchanged.

### Supported workload matrix

| Workload | Distributed ingress | Centralized ingress |
| --- | --- | --- |
| Local application | Supported | Not applicable |
| Remote Compose (`docker-compose`) | Supported | Supported |
| Remote Docker Swarm / Stack | Supported | Rejected explicitly |
| Non-Compose Applications | Supported | Not implemented (keeps existing behaviour) |

### Private networking and ports

Remote workloads are reached through a private address (`privateRoutingAddress`
or the server IP when usable). Loopback, unspecified and link-local addresses
are rejected. Each Compose service/container port gets a stable private host
port from `server_port_allocation`, reused on redeployment and released when
unused. Mappings bind the private address only (`IP:allocated:container`), never
`0.0.0.0`. A private bind alone is not firewall authorization; restrict the
ingress-to-workload path to the ingress server (for example, allow only the
ingress private IP to the allocated port range and deny other sources).

When an allocation cannot be cleaned up because the ingress server is
unreachable, the route and port reservation are kept in
`ingress_pending_cleanup` and the port is marked `pendingCleanup`. The port is
not reused until cleanup succeeds during reconciliation.

### DNS and ACME

DNS validation uses the effective ingress server, not the remote workload.
CNAME, wildcard and Cloudflare proxied records keep their existing behaviour;
a wildcard DNS record does not require a wildcard certificate.

In centralized mode certificate planning reads the ingress server's Traefik
configuration and the primary instance's Web Server email. A remote server's
missing ACME email does not block deployment. In distributed mode remote ACME
isolation and `NOTPLOY_REMOTE_ACME_INHERITANCE=instance` are unchanged.

### Reconciliation

The certificate reconciliation scheduler also runs centralized ingress
reconciliation every minute and at startup. It retries pending cleanups and
republishes route files from the desired database configuration with stable
identities and port allocations. Deployment confirmation checks the exact
router and service names, entrypoint, Host rule, upstream URL, TLS settings
and private container binding; missing runtime information keeps
`redeployRequired` set instead of reporting success. The server dialog also has
a **Test connectivity** action that checks the ingress configuration, Docker,
Traefik, ACME readiness, port allocation capacity and private route reachability.

### Migrating an existing server

Existing remote servers stay in `distributed` mode. To switch explicitly,
update the server with `ingressMode: "centralized"`, an optional
`ingressServerId` and a validated `privateRoutingAddress`, then redeploy the
Compose so the effective configuration switches from Traefik labels to private
port bindings and the centralized route file. Domains, DNS records and
certificates are not rewritten automatically.

Switching a centralized server back to `distributed` is blocked while
centralized port allocations remain (`INGRESS_MIGRATION_REQUIRED`). Remove its
centralized domains and reconcile first. There is no automatic bulk migration
of existing servers; a preview workflow is not included in this release.

### Rollback

Take a PostgreSQL backup before upgrading. Rollback depends on where the
instance is in its lifecycle:

1. **Before centralized activation** (servers still `distributed`): restore the
   previous image, keep the additive schema (`0230`–`0232`), and verify Traefik
   labels and distributed routing are unchanged. No data rollback is needed.
2. **After centralized activation**: set each server to `distributed` only after
   its centralized domains are disabled/reconciled and pending cleanups
   (`ingress_pending_cleanup`) are completed. Redeploy each Compose so Traefik
   labels and `notploy-network` are applied on the workload server, then update
   DNS if the public destination changes. The managed file
   `compose-<appName>.yml` is removed by verified cleanup; never delete
   `acme.json` or existing certificates. Re-run the v1.4.7 image only after
   routes and private bindings are withdrawn because the old image does not
   manage centralized manifests or pending cleanup tables.
3. **Failed migration**: stop Notploy, restore the pre-upgrade PostgreSQL backup
   and the previous image. The additive migrations can also be left in place
   for the old image, but a restored backup is the deterministic path.
4. **Pending cleanup during rollback**: do not reuse allocated ports or drop the
   allocation tables. Restore ingress/Traefik connectivity and let
   reconciliation (or the newer image) verify route and Docker binding removal,
   then release allocations. If the old image must run immediately, keep those
   allocations reserved and document that cleanup is incomplete.
5. Roll back the application image with the existing deployment mechanism; do
   not publish a tag or release automatically. Notploy does not deploy to
   production as part of validation.

### Troubleshooting

- Verify the ingress server has Traefik running, the resolver and its ACME
  email, and the expected `compose-<appName>.yml` file.
- Check that the workload private address is reachable from the ingress and
  that the allocated port is bound on that address.
- A missing route, an unreachable backend and a pending certificate are separate
  states in domain diagnostics (`ingress`, `backendHealth`, `tlsDetails`).
- A Compose with `ingressStatus: degraded` keeps the running workload and stores
  `ingressError`; reconciliation retries publication. Pending cleanups appear in
  `ingress_pending_cleanup` and reserve their ports until withdrawn.
- Firewall isolation is an external requirement: Notploy does not modify host
  firewall rules automatically and reports isolation as unverified. The
  **Test connectivity** action reports private binding and ingress connectivity
  separately from `firewall_isolation`, which stays `unknown` unless verified
  outside Notploy.
- Wildcard DNS, wildcard TLS certificates, Traefik domain routing, application
  authentication and private backend networking are separate controls; a
  wildcard DNS record does not expose unregistered applications or bypass
  application authentication.

#### Ingress status meanings

| Status | Meaning |
| --- | --- |
| `not_applicable` | The workload/domain does not use centralized ingress. |
| `pending` | Configuration was requested or written, but runtime or backend readiness is not verified yet (for example Traefik API unavailable). Reconciliation retries with backoff. |
| `active` | File, runtime routers/services, private binding and ownership generation were verified for the current deployment. |
| `degraded` | Runtime, backend binding, TLS or cleanup verification returned a concrete failure or pending cleanup; the workload is preserved and diagnostics explain the cause. |
| `failed` | A definitive configuration or cleanup failure occurred; check diagnostics and fix before retrying. |

Configuration generation, file persistence, Traefik loading, router enablement,
backend reachability, certificate readiness and public routing are distinct
checks. A written file never marks ingress `active` while runtime verification
is unavailable.

#### Firewall policy and isolation validation

Generated bindings publish allocated ports only on the workload private address
(`privateAddress:port:containerPort`); public bindings such as `0.0.0.0` are
rejected. Notploy does not change host firewall rules. Recommended policy:
allow the allocated port range only from the effective ingress private address
and deny other sources. Validate isolation with an isolated two-host lab (or a
network namespace with firewall rules): a connection from the ingress host to
the allocated port must succeed, while a connection from any other host must
fail. The **Test connectivity** check reports `firewall_isolation: unknown`
unless an external verification records a result; never treat a private bind
alone as proof of firewall isolation.

#### Validation commands

```bash
pnpm test:ingress             # v1.4.8 unit regression tests (DB file skips without a test database)
pnpm test:ingress:database    # isolated PostgreSQL 17 migrations, upgrade and lifecycle
pnpm test:ingress:e2e         # isolated Traefik E2E on a separate Docker workload network
pnpm test:ingress:integration # v1.4.7 API integration + v1.4.8 Traefik E2E
pnpm validate:release         # typecheck, builds, unit, database, integration and E2E gates
```

Database tests refuse non-local URLs and fail explicitly when Docker or the
test database dependency is missing in CI.

#### Named troubleshooting cases

- `ACME_EMAIL_CONFIGURATION_MISSING`: the effective ingress owner has no ACME
  email. Configure the ingress server/Web Server email; a centralized remote
  server does not need an ACME email.
- `INGRESS_MODE_UNSUPPORTED`: `dedicated` mode is not available in v1.4.8.
- `REMOTE_PRIVATE_ADDRESS_MISSING` / `REMOTE_PRIVATE_ADDRESS_INVALID`: set a
  usable private routing address (not loopback/link-local/unspecified).
- `REMOTE_PRIVATE_ADDRESS_UNREACHABLE` or missing private backend: check the
  workload's Docker binding, private interface and route from the ingress.
- `PORT_ALLOCATION_RANGE_EXHAUSTED`: widen `portAllocationRangeStart/End` or
  remove unused domains; pending cleanup keeps ports reserved until withdrawn.
- `ROUTER_NOT_FOUND` / missing Traefik router: verify Traefik runs on the
  ingress, the managed file `compose-<appName>.yml` exists and the file provider
  watches the dynamic directory; use **Retry routing synchronization** or wait
  for reconciliation.
- Runtime verification unavailable: Traefik API is unreachable; status stays
  `pending`. Restore Traefik API access and reconcile; do not force `active`.
- Certificate issuance failure: check DNS reaches the ingress, HTTP-01 path is
  reachable or DNS-01 credentials/challenge are correct, then use **Verify TLS**
  in the domain panel. Do not disable TLS verification as a permanent fix.
- Pending cleanup (`ingress_pending_cleanup`, `pendingCleanup` port): the route
  or Docker binding could not be confirmed removed. Restore ingress/Traefik or
  workload connectivity; reconciliation retries fairly and releases the port
  only after withdrawal and binding removal are verified. Do not delete
  `acme.json` or edit allocations manually.
- Incorrect DNS destination: point the hostname at the effective ingress public
  address. Proxied Cloudflare and wildcard DNS records may not return the origin
  address and are evaluated as such; a wildcard DNS record does not require a
  wildcard certificate.
- Gateway errors from the application: inspect the domain **Routing & TLS**
  panel for route status, runtime router, backend connectivity and certificate
  status; check the workload container is running and its private binding
  matches the allocation.
- Cloudflare 525 (SSL handshake failed at origin) or 526 (invalid origin
  certificate): confirm the ingress serves a valid certificate covering the
  hostname and that Cloudflare SSL mode matches the ingress; keep Full
  (strict) verification enabled rather than disabling verification.

### Known limitations (v1.4.8)

- Dedicated ingress, centralized Docker Swarm publishing and centralized
  non-Compose applications remain unsupported and are rejected explicitly.
- Changing a Compose workload server while centralized allocations exist is
  rejected (`INGRESS_MIGRATION_REQUIRED`); there is no automated migration.
- Automatic WireGuard/VPN provisioning, multi-ingress load balancing, HA control
  plane and multi-region orchestration are out of scope.
- Firewall isolation is not automatically verified by Notploy.
- The E2E harness simulates a remote workload with a separate Docker network on
  one daemon; genuine multi-host, controlled-ACME/TLS and firewall acceptance
  must be run on isolated hosts before production.

## 📈 Operations

- **Health checks** — role-aware probes through `entrypoint.sh healthcheck` on
  both application containers.
- **Structured logs** — `make docker-logs` or `make logs SERVICE=api`.
- **Migrations** — applied once by the `api` role at startup; disable with
  `NOTPLOY_RUN_MIGRATIONS=0` when another process owns them.
- **Edge routing** — Traefik reads its dynamic configuration from the shared
  `notploy-config` volume; deployed applications join `notploy-network`.
- **Backups** — `make backup` prints the commands to archive the PostgreSQL data
  volume; back up deployed application volumes separately.
- **Updates** — `make update` pulls the revision, refreshes images and restarts
  the stack. Use `make doctor` to check the installation.
- **Editions** — `make docker-up self` (default) or `make docker-up cloud`
  (requires a signed entitlement). Both use the same image.
- **Development stack** — `make docker-dev [self|cloud]` runs the containerized
  dev servers with hot reload.

```bash
make help
make doctor
make status
make restart
```

## 📚 Documentation and support

| Resource | Link |
| --- | --- |
| Product documentation | [docs.notploy.com](https://docs.notploy.com) |
| Website | [notploy.com](https://notploy.com) |
| Template gallery | [templates.notploy.com](https://templates.notploy.com) |
| Hosted platform | [app.notploy.com](https://app.notploy.com) |
| Desktop client | [`apps/notploy/electron`](apps/notploy/electron) |
| MCP server | [`packages/mcp`](packages/mcp) |
| Monitoring | [`apps/monitoring`](apps/monitoring) |
| Status engine | [`packages/status`](packages/status) |
| Community | [Discord](https://discord.gg/GUkDugVh34) |
| Bugs and requests | [GitHub Issues](https://github.com/skygenesisenterprise/notploy/issues) |
| Commercial support | [Sky Genesis Enterprise](https://skygenesisenterprise.com) |

### Common questions

| Question | Answer |
| --- | --- |
| Is Notploy free? | Yes. The core platform is Apache-2.0 and the self-hosted edition is free to run. Some separately published components may carry their own license. |
| Do I have to host it myself? | No. Use `make install` or Docker Compose, or choose [Notploy Cloud](https://app.notploy.com). |
| What do I need? | Docker Engine with the Compose plugin for the stack; Node.js 24.4+ and pnpm 12 for development, plus PostgreSQL for host-side development. |
| Where is the documentation? | [docs.notploy.com](https://docs.notploy.com); deployment and feature guides are linked throughout this README. |
| How do I get help? | Ask on [Discord](https://discord.gg/GUkDugVh34) or open a [GitHub issue](https://github.com/skygenesisenterprise/notploy/issues). Never report a vulnerability in a public issue. |

### Common checks

| Symptom | First place to look |
| --- | --- |
| `docker compose up` starts nothing | Services require a profile; use `make docker-up self` or `--profile prod`. |
| The stack fails on a bind error | A host port is busy — check `NOTPLOY_PORT`, `NOTPLOY_API_PORT`, `NOTPLOY_DNS_HOST_PORT`, 80, 443 and 8080. |
| The API refuses to start | Missing `POSTGRES_PASSWORD`, `REDIS_PASSWORD` or a weak `BETTER_AUTH_SECRET` in `.env`. |
| The dashboard loads but WebSockets fail | `NEXT_PUBLIC_API_URL` is baked into the browser bundle; rebuild after changing it. |
| Deployed applications lose routing | The external `notploy-network` or the `notploy-config` volume was removed. |
| A client drifts from the backend | Regenerate `@notploy/sdk` after changing the API contract. |

## 🤝 Contributing

Contributions are welcome. Read the [Code of Conduct](CODE_OF_CONDUCT.md) and the
[contribution guide](.github/CONTRIBUTING.md), keep pull request titles in
Conventional Commits format, and add a changeset for user-facing changes.

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm docs:check
```

Please never paste credentials, tokens or customer data into an issue or pull
request.

## 🔒 Security

Do not report vulnerabilities in public issues. Follow the private reporting
instructions in [`SECURITY.md`](SECURITY.md).

## 📄 License

The repository is licensed under the [Apache License 2.0](LICENSE). Some
packages or included components may carry their own license; check the relevant
package's license before redistributing it.

---

<div align="center">

Maintained by [Sky Genesis Enterprise](https://skygenesisenterprise.com).

</div>
