# Notploy v1.4.7 — Control Plane, HTTPS & Deployment Reliability Hotfix

## Confirmed root causes

- **ACME HTTP 412 (`ACME_EMAIL_NOT_CONFIGURED`)**: ACME resolution read only a
  single Web Server row via `findFirst`, so a legacy/empty first record (or an
  empty/null frontend payload) could hide a valid persisted address. The
  resolver also had no explicit local/remote target model, no provenance and
  no structured diagnostics.
- **Traefik convergence timeout**: the Gateway Errors HTTPS router has
  `PathPrefix(\`/\`)` and no hostname. It inherited the entrypoint resolver,
  while convergence compared it with the generated router that had no resolver,
  producing `TLS_RESOLVER_MISMATCH:notploy-gateway-errors-websecure`.
- **Gateway Errors unhealthy**: the sidecar inherited the API image Dockerfile
  `HEALTHCHECK` on port 4000, while the gateway sidecar listens on 8080
  (`/healthz`).
- **Control Plane startup**: the startup sequence was sequential without
  per-component readiness state. A Gateway Errors or Traefik convergence error
  could stop later components (worker, cron, schedules, TLS reconciliation,
  monitoring, traffic) and the HTTP port alone was used as availability proof.
- **Compose HTTPS state**: newly created Compose TLS plans did not explicitly
  require redeployment, and `composeStatus === "done"` could be mistaken for
  operational HTTPS.
- **DNS-01 without provider**: planning threw instead of persisting an explicit
  waiting state, and blocked native plans were skipped by reconciliation,
  preventing automatic recovery after configuring a provider.
- **Origin TLS validation**: the runtime probe could be satisfied by a valid
  certificate at a CDN address instead of the authorized origin address.
- **Certificates**: no dedicated check treated the Traefik default
  certificate (`CN=TRAEFIK DEFAULT CERT`) as a non-operational served
  certificate for managed Let's Encrypt domains.

## Implemented corrections

### ACME configuration (P0)

- `packages/server/src/services/acme-config.ts` now reads all Web Server
  settings rows (`findMany`, with `findFirst` compatibility fallback), ignores
  empty/null/placeholder values, selects a valid record, reports conflicting
  distinct records for diagnostics, preserves explicit invalid values, and
  keeps provenance (`instance-settings`, `local-traefik`, `remote-traefik`,
  `explicit`, `inherited-instance`, `none`), `targetServerId`, `scope` and
  inspected `sources`.
- A managed server row whose IP is a local interface or the Web Server
  `serverIp` is classified as the local target. Other remote targets are
  isolated by default and read their own remote Traefik static configuration.
- Remote inheritance of the instance email requires explicit
  `NOTPLOY_REMOTE_ACME_INHERITANCE=instance`, only when the remote email is
  absent; an invalid remote email is never overridden, and no
  cross-organization inheritance exists.
- `AcmeConfigError` carries `code`, `targetServerId`, `scope`, `sources`,
  `state` and `detail`, with no email/secret material. Messages keep the
  existing code prefix for API compatibility.
- `validateTraefikRoutingConfig` returns ACME diagnostic details and
  `planTls` appends target/scope/state/checked provenance to ACME validation
  errors. `mapDomainError` and settings error matching preserve these codes.

### Traefik convergence and Gateway Errors (P0)

- Resolver comparison now applies only to routers with `Host(`/`HostRegexp(`
  rules or an explicitly expected resolver. Hostname-less Gateway Errors
  routers no longer produce a false mismatch; mismatches on hostname routers
  are still reported.
- The Gateway Errors HTTPS router keeps explicit `tls: {}` support (no
  `certResolver`, no ACME request).
- Gateway Errors setup generates and compares a real healthcheck on
  `127.0.0.1:8080/healthz`, and recreates the sidecar container/service when
  the healthcheck differs. The Docker healthcheck is not disabled.

### Control Plane startup and health (P0)

- New `packages/server/src/services/control-plane-runtime.ts` tracks each
  startup component independently (`api`, worker, cron, schedules, dashboard,
  certificates, DNS, network, gateway errors, Traefik config, monitoring,
  traffic, recovery). Non-critical errors are logged and recorded but do not
  stop later components; critical failures affect readiness.
- `apps/notploy/server/server.ts` uses isolated startup steps through
  `runStartupComponent`. The deployment worker is only marked ready after its
  initialization succeeds.
- `/api/health` returns liveness/readiness/degraded state; `?ready=1` returns
  HTTP 503 when a critical component is not ready. Liveness remains HTTP 200.

### Compose domains and real states (P0)

- Compose domain creation now persists `tlsPlan.redeployRequired: true`; domain
  updates that replan a Compose route and enable/disable toggles preserve/set
  `redeployRequired`. Existing v1.4.6 deployment-generation and conditional
  confirmation guards remain intact.
- Domain listings expose TLS summary (`strategy`, `renewalOwner`,
  `recoveryBlockedCode`, `redeployRequired`, `hostname`) from persisted plans.

### HTTPS/ACME lifecycle, DNS-01 waiting and recovery (P0)

- Let's Encrypt remains the default managed resolver. HTTP-01 works without a
  DNS provider for eligible public domains.
- When DNS-01 is required but unavailable, `planTls` returns a persisted
  `native-dns-01` waiting plan with `recoveryBlockedCode` (for example
  `DNS_CHALLENGE_PROVIDER_REQUIRED`) instead of failing domain creation.
- `reconcileTlsPlans` replans native plans that carry `recoveryBlockedCode`;
  once an authorized provider becomes available the plan resumes automatically.
  `native-acme` retry policy keeps backoff for repeated DNS/provider failures
  and bypasses waiting backoff only when the missing provider is configured.
- Existing valid certificates, custom certificates, ACME accounts and
  `acme.json` are never deleted or reset. Valid certificates remain reused
  without creating new orders.

### Direct-origin TLS validation (P0)

- Runtime probing examines the certificate presented at the authorized origin
  separately from public DNS/CDN results, including hostname/SAN, validity,
  chain, fingerprint and default-certificate detection. Traefik default
  certificates are never considered operational for managed Let's Encrypt
  domains. Existing unit coverage verifies SAN mismatch, expired certificate,
  Traefik default cert and CDN-masked invalid origin behavior.

### UI information (P1)

- Domain tables/dialogs show ACME strategy, HTTPS pending/blocked code and
  redeploy requirement using backend values. Existing DNS resolver diagnostics
  remain adaptive; no Cloudflare/DNS provider is imposed.

## Versioning and release notes

- Version metadata updated to `1.4.7` in `apps/notploy/package.json` and
  `packages/server/package.json`.
- No database schema migration is introduced in v1.4.7. Existing JSONB TLS
  plan fields are additive; existing deployments/domains/settings remain
  compatible and no reinstall is required.

## Test evidence

### Executed and passed

- Unit/regression suites:
  - `apps/notploy/__test__/v147/acme-resolution-v147.test.ts` (10 tests):
    multi-row settings, empty/null payload, conflicts, main-server local
    target, remote own config, isolation, authorized inheritance, invalid
    remote, structured errors.
  - `apps/notploy/__test__/v147/traefik-convergence-v147.test.ts` (6 tests):
    Gateway Errors inherited resolver convergence, hostname resolver mismatch,
    explicit TLS support, sidecar healthcheck, bad-healthcheck recreation.
  - `apps/notploy/__test__/v147/startup-v147.test.ts` (4 tests): isolated
    component startup, worker readiness, liveness/readiness endpoints.
  - `apps/notploy/__test__/v147/compose-routing-v147.test.ts` (3 tests):
    Compose create/update/toggle `redeployRequired` and remote target.
  - `apps/notploy/__test__/v147/recovery-dns-v147.test.ts` (4 tests):
    blocked DNS-01 plan, automatic provider recovery, valid certificate reuse,
    provider-aware backoff.
  - `apps/notploy/__test__/v147/tls-origin-v147.test.ts` (4 tests): SAN
    mismatch, expired cert, Traefik default cert, origin probe despite CDN DNS.
  - `apps/notploy/__test__/v147/upgrade-v146.test.ts`: v1.4.6 → v1.4.7
    reconciliation preserves valid/custom data and recovers a blocked waiting
    plan without deletion.
  - Existing v1.4.5/v1.4.6 suites (including updated DNS waiting expectations
    in upgrade tests): 76 tests passed, 2 PostgreSQL tests skipped in the
    default run.
- Real PostgreSQL API integration:
  - `bash apps/notploy/__test__/integration/v147/run-postgres-api.sh` passed.
    Uses isolated PostgreSQL 17 with current migrations and real tRPC
    `domain.create`/`domain.update`, real persisted Web Server rows (empty and
    valid), real local/remote Traefik static config reads, Compose local and
    remote targets, and verifies persisted `tlsPlan`/`redeployRequired` and no
    412.
- Real Traefik/Pebble/DNS/PostgreSQL integration regressions re-run and passed:
  - `bash apps/notploy/__test__/integration/v146/run.sh` — HTTP-01 real
    Traefik/Pebble issuance, trusted handshake, `acme.json` persistence,
    restart reuse without reissuance, HTTP 200 backend marker.
  - `bash apps/notploy/__test__/integration/v146/dns01/run.sh` — private
    DNS-01, split-horizon diagnostics, wildcard multi-SNI partial failure,
    TXT cleanup, failed-validation cleanup and restart persistence.
  - `bash apps/notploy/__test__/integration/v146/postgres-upgrade/run.sh` —
    actual v1.4.5 migrations → current reconciliation, data preservation,
    certificate reuse/recovery, provider blocking/recovery, lease contention
    (2 tests passed).
- Typecheck: `pnpm --filter=@notploy/app typecheck` passed;
  `pnpm --filter=@notploy/server typecheck` passed.
- Lint: `pnpm --filter=@notploy/app lint` passed (12 existing Biome warnings,
  0 errors).
- Builds: `pnpm --filter=@notploy/server build` passed;
  `pnpm --filter=@notploy/app build` passed (esbuild server bundle + Next.js
  production build).

### Simulated or limited

- External DNS, remote Docker/SSH execution and Traefik runtime reads in the
  PostgreSQL API test are mocked; PostgreSQL, migrations, tRPC procedures, ACME
  resolution and static config parsing/validation are real.
- The full test run had 3 pre-existing environment-dependent failures in
  `apps/notploy/__test__/deploy/application.real.test.ts` (nixpacks/git fixture
  not available in this environment); all other executed files passed.
- Not executed here: production Let's Encrypt endpoints, real Cloudflare/DNS
  provider credentials, real Proxmox/OPNsense/Unbound/WireGuard production
  infrastructure, browser visual QA (no Chrome found), and publishing/tagging
  a remote release.

## Residual constraints

- Public ACME CAs require an authorized challenge. A private application can
  keep private A/AAAA records, but its DNS-01 TXT record must be publicly
  resolvable (or delegated) for Let's Encrypt. No DNS provider is imposed and
  no firewall/public exposure is performed automatically.
- DNS-01 requires an organization-authorized DNS provider before issuance; the
  waiting plan persists until an administrator configures one.
- Remote server ACME/Traefik checks depend on reachable SSH/Docker remote
  execution in production; unavailable runtime evidence keeps deployment
  confirmation pending with `redeployRequired`.
- TLS verification must target the actual origin; CDN TLS success alone is not
  proof of origin validity, and Cloudflare 525/526 require separate diagnosis
  of origin reachability, SNI/certificate and CDN SSL mode.

## Administrator actions

1. Back up PostgreSQL and the Traefik ACME storage (`acme.json`) plus custom
   certificate files before upgrading.
2. Deploy v1.4.7; no reinstall, domain recreation or `acme.json` reset is
   required. Existing valid certificates and custom routes are preserved.
3. Verify Web Server settings contain a valid Let's Encrypt email. For remote
   servers, either configure an email in their own Traefik static config or
   explicitly set `NOTPLOY_REMOTE_ACME_INHERITANCE=instance` if instance
   inheritance is authorized.
4. For DNS-01 domains, configure an authorized DNS provider for the
   organization; waiting plans resume automatically. For split-horizon
   networks, set optional `NOTPLOY_PUBLIC_DNS`/`NOTPLOY_PRIVATE_DNS` and verify
   the origin certificate directly (`curl`/TLS probe using the target origin
   address and SNI), not only via the CDN.
5. For Compose domains marked `redeployRequired`, redeploy the Compose stack to
   install updated router/TLS labels, then verify runtime labels/network and
   HTTPS at the origin.

## Upgrade and rollback

- **Upgrade**: additive JSONB `tlsPlan` fields only; no new SQL migration.
  Startup reconciliation preserves existing rows and marks blocked/redeploy
  states explicitly. Runs v1.4.5→v1.4.6→v1.4.7 and v1.4.6→v1.4.7 without
  deleting organizations, projects, applications, Compose projects, domains,
  servers, Web Server settings, certificates or ACME accounts.
- **Rollback**: stop v1.4.7 workers and start the previous image against the
  same database, `acme.json` and certificate files. No destructive schema or
  ACME storage changes were made. Older versions ignore the new optional
  `tlsPlan` fields (`recoveryBlockedCode`, `redeployRequired`), though
  v1.4.7-specific waiting/health diagnostics and readiness behavior will not
  be active after rollback. Restore the pre-upgrade backup if a clean state is
  required.
