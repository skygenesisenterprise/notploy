# Notploy v1.4.7 — Control Plane, HTTPS & Deployment Reliability Hotfix

## Highlights

- **Control Plane stabilization**: startup components are declared before the HTTP listener opens and each critical dependency must actually finish initialization before the instance reports readiness.
- **ACME configuration fixes**: the ACME contact email is resolved deterministically from a single canonical **instance-wide** Web Server configuration, including legacy multi-row installations and empty frontend payloads. Every eligible organization, project, application and Compose service on the local ingress shares that configured contact email while tenant resources remain isolated.
- **Reliable HTTPS domains**: Traefik convergence no longer blocks on Gateway Errors, Compose domains carry explicit redeploy state, and DNS-01 waiting plans recover automatically when a provider becomes available.
- **Recovery of legacy configurations**: existing Web Server settings, dashboard routes, certificates, custom certificates and ACME storage are preserved in place without reinstall or destructive migration.
- **RBAC hardening**: profile changes are strictly whitelisted, the self-hosted instance administrator bootstrap is one-shot and never undoes a deliberate revocation, local/host-wide Docker and terminal operations require instance administrator privileges, container access is verified against real application ownership, API keys never inherit their creator's global privileges, and global monitoring secrets are never returned to organization callers.

## Bug Fixes

### ACME configuration resolution
- Added a shared canonical Web Server resolver (`web-server-canonical.ts`) used by settings reads/writes, ACME resolution, dashboard settings, TLS planning, certificate verification/recovery and authenticated diagnostics.
- Legacy empty rows and placeholder emails are ignored. Identical valid rows use the oldest record; contradictory valid rows use the documented **most recently updated valid record** priority and produce an explicit conflict diagnostic instead of silently selecting the first row.
- Empty, null or placeholder frontend email payloads no longer hide a valid email stored in PostgreSQL. A valid database email resolves correctly even when Traefik has no configured email, while a valid but different Traefik email remains an explicit configuration conflict.
- First-start Web Server settings creation uses a deterministic singleton id with `ON CONFLICT DO NOTHING` to avoid duplicate rows under concurrent startup. No historical row is deleted or auto-merged.
- Remote server resolution fails closed: unavailable/missing server rows, unreadable remote Traefik configuration or cross-organization server rows never inherit the Control Plane instance email. The target server is classified as local only when its row belongs to the requesting organization and its address matches the local instance.
- With `NOTPLOY_REMOTE_ACME_INHERITANCE=instance`, the inherited email is resolved for the remote target **and** the remote Traefik resolver must actually contain it before routing validation succeeds. Synchronization failure is reported explicitly as `ACME_REMOTE_ACME_CONFIG_UNSYNCED`.
- Fixed an unbound Drizzle relational query call in target classification that could make real PostgreSQL server lookup fail and fall back to an unavailable target.

### Web Server consistency
- Canonical settings resolution is now used everywhere instead of `findFirst`, including certificate resolver usage lookup and dashboard recovery route loading.
- Authenticated Control Plane diagnostics expose the canonical Web Server resolution state, policy and conflict details.
- Web Server settings remain a single instance-wide infrastructure configuration. Organizations do not need their own ACME email; newly created organizations inherit the existing global configuration immediately, and existing domains pick up settings changes without recreation or unnecessary certificate reissuance.
- Domain creation, domain updates, certificate issuance, renewal and reconciliation all resolve the same effective instance-wide configuration regardless of the active organization.
- Only authorized administrators can modify instance-wide Web Server settings; non-admin organization members are rejected.

### Traefik convergence
- Gateway Errors sidecar healthcheck targets the actual sidecar port (`8080/healthz`), and the sidecar is recreated when its healthcheck differs.
- Hostname-less Gateway Errors routers no longer trigger false TLS resolver mismatch errors during convergence, while hostname routers remain validated.

### Readiness and worker startup
- Added expected startup component declarations adapted to Notploy Self, Cloud/Console, development and worker modes.
- Liveness remains HTTP 200 while the process serves HTTP. Readiness (`/api/health?ready=1`) returns HTTP 503 during startup, while any critical component is pending/initializing, or when a critical component failed.
- Optional component failures report a degraded state with HTTP 200 readiness. Deliberately disabled components (for example internal DNS with `NOTPLOY_DNS_SERVER=false` or the worker in production Cloud mode) are reported as `disabled`, not as failed.
- Component errors are isolated and sanitized; a bounded per-component timeout prevents a blocked dependency from delaying independent initializations indefinitely.

### Compose domains
- Compose domain creation and TLS replanning persist `redeployRequired: true`; domain listings expose the persisted TLS strategy, renewal owner, blocked code, hostname and redeploy state.
- Existing Compose deployment confirmation and runtime label verification remain in place.

### DNS-01 challenge recovery
- Missing authorized DNS providers produce a persisted `native-dns-01` waiting plan with an explicit `recoveryBlockedCode` instead of deleting the domain or creating unnecessary ACME orders.
- Reconciliation retries waiting plans and resumes automatically when the required provider is configured; valid existing native certificates are reused without a new order.

### Origin TLS verification
- Runtime probing prefers the authorized managed origin address over CDN/intermediary addresses even when several authorized addresses exist, so an external certificate cannot mask an invalid origin certificate.
- Blocked metadata/link-local destinations and unauthorized addresses remain rejected.
- Traefik's default certificate is detected as non-operational for managed Let's Encrypt domains.

### HTTPS information in the dashboard
- Domain HTTPS details are loaded on demand from backend diagnostics, showing configured vs observed certificate authority, operational state, presented Subject/SAN, actual issuer, validity dates, SHA-256 fingerprint, ACME method, target server, verification state, blocking reason and redeploy requirement.
- Certificate inspection distinguishes the stored certificate from the certificate actually presented at the origin. `TRAEFIK DEFAULT CERT` is never labelled as a Let's Encrypt issuer, and missing X.509 values are shown as “Not available” rather than invented.

## Security

- **Protected public diagnostics**: `/api/health` and `/api/health?ready=1` now expose only `ok`, `liveness`, `readiness` and global `status`. Component names, internal hosts, diagnostics and error messages are no longer returned publicly.
- Component error messages stored for authenticated diagnostics and logs are redacted for URLs containing credentials, database/stream/HTTP URLs, bearer tokens, DNS/ACME/SSH secrets, private keys and long token-like values.
- **Local and remote isolation**: remote ACME configurations remain isolated by default; organization boundaries are enforced when classifying targets and authorizing ACME settings; IP equality alone never authorizes cross-organization inheritance.
- **Tenant boundary enforcement**: service, project and environment access checks now always verify that the resource belongs to the active organization, even for organization owners/admins. Domains, servers, certificates and DNS provider credentials from another organization can no longer be read, modified, deleted or used as domain targets. Domain error handling preserves authorization errors across bundled tRPC copies.
- **Presented certificate validation**: origin probes inspect the real served certificate (hostname/SAN, validity, chain, fingerprint, default certificate) instead of trusting CDN or DNS responses.

### Instance & Organization RBAC Security

- Separated instance-level and organization-level authorization. `instanceAdminProcedure` requires the persisted `user.isInstanceAdmin` flag (or an explicit operator environment grant), verified server-side from the database; it never depends on `ctx.user.role`, which is the role of the active organization. Organization owners and administrators keep their existing organization-scoped administration through `organizationAdminProcedure`.
- Global operations now require instance authorization: Web Server settings, control-plane domain assignment, global ACME contact email, Traefik configuration files, global SSH key, maintenance and system operations, SSO, whitelabeling, status publishing, monitoring setup and patch repository cleanup.
- Remote-server operations keep organization-scoped authorization and verify that the target server belongs to the active organization **before** any database write, SSH command or Docker effect. `updateDockerCleanup` no longer updates a server before checking its organization.
- Organization-level ACME use is preserved: any eligible organization can create and update its own HTTPS domains using the shared instance-wide ACME configuration, but only an instance administrator can modify that global configuration.
- `settings.getWebServerSettings` and mutation responses now return an explicit allow-list DTO. `sshPrivateKey` and the monitoring token are never returned; clients receive `sshKeyConfigured` and `monitoringTokenConfigured` booleans instead. Existing monitoring tokens are preserved when the field is left empty.
- Custom roles and organization roles never grant instance-level privileges. Switching the active organization does not change instance privileges.
- **Profile mass-assignment protection**: `apiUpdateUser` is an explicit strict allow-list (`email`, `password`, `currentPassword`, `firstName`, `lastName`, `image`, `allowImpersonation`), and `updateUser` enforces a server-side allow-list of mutable columns. Privileged fields such as `isInstanceAdmin`, `role`, `enablePaidFeatures`, `emailVerified`, `banned`, `twoFactorEnabled` and `stripe*` can no longer be set through profile updates or constructed service calls.
- **Identity / operator allow-list protection**: a non-instance-admin cannot change their account email to an address listed in `NOTPLOY_INSTANCE_ADMIN_EMAILS`. Instance authorization reads the persisted database email (never a context-carried or user-supplied email), so changing an email cannot indirectly acquire global privileges.
- **One-shot, deterministic bootstrap**: on self-hosted upgrades, the one-shot bootstrap atomically claims the `instance_admin_bootstrap` singleton marker and promotes at most one user — the owner of the oldest organization — when no instance administrator exists. The bootstrap runs once at startup and is never re-run lazily on requests or restarts. A voluntary revocation of `user.isInstanceAdmin` is therefore durable and is never silently undone; recovery requires an explicit operator action (environment grant or SQL). Notploy Cloud never auto-promotes customer organization owners; Notploy Console operators use the environment allow-list (`NOTPLOY_INSTANCE_ADMIN_EMAILS` or `NOTPLOY_INSTANCE_ADMIN_IDS`, which always check immutable user ids).
- **API-key isolation**: API keys (including CI/CD tokens) are organization-scoped credentials and never inherit the creator's instance privileges, even when the creator is an instance administrator. `isInstanceAdmin` explicitly denies API-key contexts.
- **Local and remote Docker authorization**: host-wide/local Docker operations (engine info, full container/image/volume listings, events, fleet local engine, server health and Docker WebSocket logs/stats/terminal) require instance administrator privileges; the local host terminal is likewise restricted to instance administrators. Explicit remote server targets continue to require organization ownership and per-member server accessibility. Container reads, mutations and app-name queries verify real application ownership using database-backed `appName` values and `docker inspect` names/labels before any organizational read or mutation.
- **Monitoring secret protection**: `user.getMetricsToken` now returns a sanitized DTO with `monitoringTokenConfigured` and an empty token instead of the global monitoring secret, `user.getServerMetrics` projects only safe profile columns, and the local instance target in `server.getWorkspaceMetrics` is only available to instance administrators.
- Existing organizations, members, custom roles, domains, certificates and secrets are preserved. No user, role, domain or certificate is deleted.

## Compatibility

- Notploy Self, Notploy Cloud and Console startup modes retain their role-specific behavior.
- Local servers, remote managed servers and servers registered as managed rows pointing to the local host are supported.
- Public DNS, private DNS, split-horizon DNS, hybrid networks and delegated DNS-01 remain supported without imposing a DNS, certificate or cloud provider.
- Docker Compose and Swarm deployment confirmation paths are preserved.
- HTTP-01 continues to work without any DNS provider where publicly reachable; DNS-01 remains independent of any specific DNS provider.
- Existing valid certificates, custom certificates/resolvers, ACME accounts, `acme.json`, Web Server settings, domains, servers, organizations, projects and Compose applications are preserved.
- All schema changes are additive and backward-compatible: migration `0228_instance_admin.sql` adds `user."isInstanceAdmin" boolean NOT NULL DEFAULT false`, and migration `0229_instance_admin_bootstrap.sql` adds the one-shot `instance_admin_bootstrap` marker table. Existing JSONB TLS fields remain additive.

## Upgrade Notes

1. **Back up first**: take a PostgreSQL backup and copy Traefik's ACME storage (`acme.json`) plus any custom certificate files before upgrading.
2. **Automatic recovery**: startup reconciliation recovers legacy Web Server settings, dashboard routes with missing or invalid TLS plans, and blocked DNS-01 plans. No reinstall or domain recreation is required.
3. **Certificates are preserved**: existing valid certificates are reused without creating new orders; custom certificates are never overwritten or deleted.
4. **Compose redeploy**: Compose domains marked `redeployRequired` need a stack redeploy so their updated router/TLS labels are applied. File-provider (application) routes are reconciled automatically.
5. **Remote servers**: configure a valid ACME email in each remote Traefik static configuration, or explicitly authorize instance inheritance with `NOTPLOY_REMOTE_ACME_INHERITANCE=instance`. The remote Traefik configuration must be reachable and writable for inheritance to be applied.
6. **DNS-01**: configure an organization-authorized DNS provider when required; waiting domains resume automatically. HTTP-01 remains available without a DNS provider where reachable.
7. **One-shot instance administrator after upgrade**: on self-hosted installations the startup bootstrap runs **exactly once** and promotes at most one existing user — the owner of the oldest organization — to `isInstanceAdmin` when no instance administrator exists. The `instance_admin_bootstrap` marker records completion so automatic promotion never runs again, even after visits, restarts, or a deliberate revocation of `isInstanceAdmin`. It never promotes every organization owner/admin. Existing organization roles and permissions are unchanged.
8. **Administrative recovery after revocation or lockout**: because the bootstrap is one-shot, revoking `isInstanceAdmin` is permanent until an explicit operator action is taken. To recover, set `NOTPLOY_INSTANCE_ADMIN_IDS` (comma-separated immutable user ids; recommended) or `NOTPLOY_INSTANCE_ADMIN_EMAILS` (comma-separated persisted account emails) in the server environment and restart, or run `UPDATE "user" SET "isInstanceAdmin" = true WHERE email = '<admin-email>';` against PostgreSQL and restart. Removing the flag again after recovery will **not** re-trigger automatic promotion. Review and remove temporary environment grants after recovery. Note that `NOTPLOY_INSTANCE_ADMIN_EMAILS` is only a recovery/grant allow-list for existing persisted emails; users cannot self-service change their email to a listed address.
9. **Legacy deployments**: version metadata is `1.4.7`; the release notes and changelog entry are additive.

## Known Limitations

- **Production validation not performed in this environment**: real Let's Encrypt production issuance, real public/private DNS providers, real Cloudflare/other provider credentials, and production Proxmox/OPNsense/Unbound/WireGuard infrastructure were not tested. Automated validation used isolated Pebble, CoreDNS, Traefik and PostgreSQL environments only.
- **DNS-01 challenge reachability**: a public ACME CA still requires an authorized, externally resolvable (or properly delegated) DNS-01 TXT record even when the application/dashboard itself stays on a private network. Notploy does not expose the dashboard publicly to complete DNS-01.
- **Remote inheritance depends on remote access**: when SSH/Docker access to a remote server fails or its Traefik configuration cannot be read or updated, inheritance fails closed with an explicit diagnostic and no certificate order is created.
- **Deployment real tests require local tooling**: `apps/notploy/__test__/deploy/application.real.test.ts` could not run its nixpacks-based cases in the validation environment because the `nixpacks` binary is not installed. The same failure was reproduced on the clean reference commit before this work, and the test/deploy code is unchanged from the parent commit. These tests were not disabled or weakened.
- **Browser visual QA not performed**: no Chrome binary is available in the validation environment, so the small UI additions (domain HTTPS details dialog and presented-certificate fields) were verified by typecheck/build and backend data flow only, not by manual visual inspection.
- **Traefik runtime reads in the PostgreSQL API test are mocked**: PostgreSQL, migrations, tRPC procedures (including a real HTTP tRPC request), ACME resolution and static configuration parsing/validation are real; SSH/Docker remote execution and Traefik runtime API reads are simulated in that test.
- **CI environment**: GitHub Actions workflows were reviewed and updated, but the workflows themselves were not executed on GitHub in this environment.

## Testing and Validation

Executed in this stabilization pass:

- **Targeted unit suites** (v1.4.5, v1.4.6, v1.4.7, permissions, ACME, DNS, TLS, Traefik): 49 files passed, 6 environment-gated files skipped (450 tests passed, 18 skipped).
- **PostgreSQL API integration** (`bash apps/notploy/__test__/integration/v147/run-postgres-api.sh`): 21 tests passed against isolated PostgreSQL 17 with real migrations (including `0229_instance_admin_bootstrap.sql`), real tRPC procedures and a real HTTP tRPC request:
  - Scenario A: first Web Server row empty, second valid, Traefik without email, null/empty frontend payload → creation and update succeed using the database email.
  - Scenario B: contradictory rows use the documented canonical priority with an explicit conflict diagnostic; pointing Traefik at the older row returns an explicit conflict.
  - Scenario C: no email anywhere returns `PRECONDITION_FAILED` with target/state/checked diagnostic; the real HTTP transport returns **HTTP 412**.
  - Scenario D: remote isolation by default, explicit inheritance resolution, unsynchronized remote config diagnostic, unavailable-server fail-closed behavior and cross-organization isolation.
  - Scenario E: legacy dashboard Host/email/settings recovered in place without deleting rows or inventing a TLS plan.
  - **Instance & organization RBAC scenarios** (`instance-rbac.test.ts`, `instance-rbac-auth.test.ts`, `instance-privilege-hardening.test.ts`): fixture with a persisted instance administrator (member of organization A), two independent organizations with owner/admin/member, a custom role, and distinct servers. Verified: the instance administrator can modify global ACME/Web Server settings even while its active organization role is `member`; organization owners, administrators, members and custom roles are rejected with no mutation; switching the active organization does not change instance privileges; `getWebServerSettings`, `updateServerIp` and control-plane diagnostics never return the SSH private key or monitoring token and expose `sshKeyConfigured`/`monitoringTokenConfigured`; a remote-server operation against another organization's server is rejected before any write, while the owning organization administrator succeeds; the real context builders used by `validateRequest` (session and API-key paths) take the organization role from `member.role` and the instance flag from `user.isInstanceAdmin`, with API keys explicitly denied instance privileges; profile updates reject privileged fields in both the strict schema and `updateUser`, and identity changes cannot claim allow-listed operator emails; the bootstrap promotes exactly once and a revoked flag is never restored by a later bootstrap or request, while explicit environment recovery works; local/host-wide Docker, image, volume, events and fleet operations are denied to standard users, organization admins and API keys and allowed to instance admins, cross-organization servers are denied, and container reads/mutations/app queries verify real DB-backed application ownership via `docker inspect`; `user.getMetricsToken`, `user.getServerMetrics` and `server.getWorkspaceMetrics` never expose the global monitoring token to organization callers.
  - **Instance-wide multi-organization scenarios**: two independent organizations configure the ACME email once at the instance level; both create and update eligible managed HTTPS domains (Compose and application planning) without `ACME_EMAIL_NOT_CONFIGURED`; switching active organizations does not change resolution; a newly created organization inherits the existing global configuration immediately; changing the global email and running reconciliation preserves existing domains and certificates without reissuance; non-admin members cannot modify instance settings; and organization B cannot target, read, update or delete organization A's domains, servers, certificates or DNS credentials.
- **HTTP-01 Traefik/Pebble integration** (`bash apps/notploy/__test__/integration/v146/run.sh`): passed default certificate before recovery, real Pebble HTTP-01 issuance, trusted TLS handshake, ACME storage persistence, Traefik restart reuse and backend HTTP 200.
- **DNS-01 Traefik/Pebble/CoreDNS integration** (`bash apps/notploy/__test__/integration/v146/dns01/run.sh`): passed split-horizon diagnostics, missing-provider blocking, real DNS-01 issuance, wildcard multi-SNI partial failure, concurrent TXT cleanup, failed-validation cleanup, restart persistence and the new **Notploy Self private-network dashboard scenario** (private-only A record, public view without A record, Traefik default certificate before recovery, blocked without provider, one ACME order after provider recovery, trusted client handshake and HTTP 200).
- **PostgreSQL upgrade integration** (`bash apps/notploy/__test__/integration/v146/postgres-upgrade/run.sh`): 2 tests passed for v1.4.5 → current schema/reconciliation, preserving existing data, certificates and recovery state without deletion/duplication.
- **Deploy real tests** (`application.real.test.ts`): 2 passed, 1 skipped, 3 failed because `nixpacks` is not installed. See Known Limitations.
- **Targeted RBAC / ACME / HTTPS / Traefik / WebSocket unit suites**: `wss/authorize.test.ts`, `startup-v147.test.ts`, `acme-resolution-v147.test.ts`, `tls-origin-v147.test.ts`, `traefik-convergence-v147.test.ts` passed (50 tests).
- **Typecheck**: `@notploy/server` and `@notploy/app` both passed.
- **Lint**: `@notploy/app` passed with 0 errors and 12 existing Biome warnings.
- **Production builds**: `@notploy/server` build passed; `@notploy/app` build passed (server esbuild bundle + Next.js production build).
- **GitHub Actions**: `.github/workflows/docker-validate.yml` now runs the v1.4.6/v1.4.7 targeted suites, the v1.4.7 PostgreSQL API integration and the v1.4.6 HTTPS/DNS-01/upgrade integrations using isolated Pebble only (no production Let's Encrypt requests).

Not executed / limited: production Let's Encrypt endpoints, real provider credentials, production network infrastructure, browser visual QA, GitHub Actions cloud execution, and a full monolithic test run beyond the targeted suites above.

## Rollback

- **No destructive migration**: `0228_instance_admin.sql` adds a nullable-default boolean column with `ADD COLUMN IF NOT EXISTS`, and `0229_instance_admin_bootstrap.sql` adds a standalone marker table. Older versions simply ignore `user."isInstanceAdmin"` and the marker table. No settings, users, roles, domains, certificates or `acme.json` are deleted or reset.
- **Procedure**:
  1. Stop the v1.4.7 application/worker services.
  2. Start the previous tagged Notploy image against the same PostgreSQL database, Traefik configuration directory, `acme.json` and certificate files.
  3. Keep the pre-upgrade PostgreSQL/ACME backup until the rollback is confirmed healthy.
- **Expected behavior after rollback**: older versions ignore additive optional TLS plan fields (`recoveryBlockedCode`, `redeployRequired`, `native-dns-01` ownership metadata). Existing certificates and custom routes continue to be served by Traefik. v1.4.7-specific readiness/health behavior, canonical conflict diagnostics, instance-level RBAC enforcement and automatic waiting-plan recovery are no longer active after rollback (older versions again rely only on organization roles).
- If a clean state is required, restore the pre-upgrade backup instead of deleting data manually.
