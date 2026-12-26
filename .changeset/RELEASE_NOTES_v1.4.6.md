# Notploy v1.4.6 — HTTPS, ACME, Domains & Email Reliability

## Root cause corrections

- **ACME email resolution**: a `null`, empty or placeholder email from the
  frontend no longer suppresses a valid stored instance ACME contact email.
  Explicit authorized values keep the highest precedence. Remote servers stay
  isolated from the instance database and use their own Traefik static
  configuration. ACME configuration resolution is independent from SMTP
  availability.
- **Dashboard certificate ownership**: legacy dashboard routes without a
  persisted TLS plan are only recovered automatically in a
  single-organization installation. In a multi-organization installation an
  owner membership is not accepted as proof; the route reports
  `TLS_PLAN_OWNERSHIP_UNRESOLVED` until a verified persisted owner exists.
- **DNS diagnostics**: when `NOTPLOY_PUBLIC_DNS` is unset, the public view uses
  the system resolver but is marked `SYSTEM / unverified`, never a verified
  `PUBLIC` view. Validation errors describe each view and give remediation
  hints. Private and public views are evaluated separately for split-horizon
  DNS.
- **Challenge selection**: HTTP-01 is never selected when no address resolved.
  Challenge diagnosis separates private-only domains, missing public records,
  temporary failures, DNS server failures, authoritative delegation failures
  and unverified public views.
- **DNS-01 discovery/propagation**: uses the configured public resolver when
  present, otherwise the delegated authoritative nameservers or system
  discovery. DNS-01 no longer requires `NOTPLOY_PUBLIC_DNS`, while explicit
  resolvers are still honored for split-horizon diagnostics and propagation.
- **Direct-origin TLS verification**: runtime probes can target the authorized
  origin address even when public DNS points at a CDN/proxy, so an external
  certificate cannot mask an invalid managed origin certificate.

## Legacy certificate recovery and ownership transitions

- **Assessment separated from recovery**: `assessTraefikCertificate()` reports
  ownership, presence, validity, installation, runtime presentation, renewal
  capability and recovery requirements separately. Every applicable
  requirement (`RENEW_CERTIFICATE`, `WAIT_FOR_VALIDITY`,
  `REINSTALL_OR_RENEW_CERTIFICATE`, `VERIFY_CERTIFICATE`, `VERIFY_RUNTIME`,
  `AUTHORIZE_RENEWAL_METHOD`) maps to an operational action or an explicit
  blocked code. Diagnostic classification alone is not treated as recovery.
- **Recovery lifecycle**: a new pure planner and recovery service evaluate
  persisted Traefik/legacy-owned certificates every reconciliation tick,
  independently of TLS plan configuration reconciliation. Valid stored but
  unserved certificates are reinstalled/reloaded first and verified through
  the trusted runtime probe without unnecessary reissuance. Existing
  dashboard/application/Compose/Swarm/remote and eligible ForwardAuth routes
  are resolved from persisted configuration, including legacy domains with no
  TLS plan. Durable checkpoints bound repeated repair attempts.
- **Unreadable ACME storage safety**: unreadable Traefik ACME storage is never
  interpreted as proof that no owner exists. A competing native order is
  blocked with `TRAEFIK_STORAGE_UNREADABLE`; valid certificates, custom
  certificates, ACME accounts and `acme.json` are preserved. `acme.json` is
  never deleted or reset as recovery.
- **Safe ownership transition**: legacy Traefik HTTP-01 ownership can move to
  DNS-01 only through an explicit policy gate based on persisted evidence:
  the certificate must not be safely valid, HTTP-01 must be explicitly
  unavailable or persistently failed, an authorized DNS provider must exist,
  and `NOTPLOY_OWNERSHIP_TRANSITION` must not be `disabled`. Temporary DNS
  failures or a single timeout never trigger migration, a private-only DNS
  answer alone is not proof that HTTP-01 is permanently unusable, and
  transitions preserve rollback metadata and avoid repeated oscillation.
  Unsupported/unsafe cases stay on the existing certificate with an explicit
  actionable blocked state instead of claiming automatic recovery.
- **Traefik-owned renewal behavior**: Traefik-owned plans keep their resolver
  so Traefik can renew/reload certificates; native ownership is acquired only
  through the transition gate. Locking uses existing distributed leases.

## Compose, Swarm and deployment-generation confirmation

- **Runtime-first confirmation**: when the Traefik API is unavailable, the
  authorized Docker client inspects actual running Compose containers or
  actual Swarm service specifications (service labels, network attachments,
  tasks, update/convergence state). A generated Compose file is never accepted
  as proof of a running deployment. The intended project/service identity,
  network, port, router, entrypoint and resolver are checked; unrelated,
  obsolete or rolling containers are not accepted.
- **Structured inconclusive states**: missing or ambiguous runtime evidence
  keeps `redeployRequired`, returns structured diagnostics and retries on
  later reconciliation. Certificate readiness stays independent from
  deployment readiness.
- **Deployment generation guard**: the conditional database update verifies
  the confirmed deployment is still the latest eligible `done` generation and
  re-checks the latest deployment id/generation and domain fields before
  clearing `redeployRequired`. Equal timestamps from distinct generations do
  not bypass the check; a zero-row update preserves pending state. Newer
  deployments, domain/strategy/certificate/port/network changes, rollbacks
  and failed/cancelled deployments cannot be overwritten by an older snapshot.
- **Lease SQL correction**: the PostgreSQL-backed test exposed an ambiguous
  `payload` reference in `acquireLease`'s `ON CONFLICT ... WHERE` predicate.
  It is now table-qualified, so lease takeover works on PostgreSQL.

## Runtime verification, integration and tests

- **Runtime verification**: certificates with wildcards or multiple SANs are
  probed on each authorized concrete managed hostname (never invented
  subdomains). Aggregated results are `VERIFIED`, `PARTIALLY_VERIFIED`,
  `FAILED` or `UNVERIFIED`; any failing known route prevents `ACTIVE`. Cache
  keys include certificate fingerprint, hostnames, origin/policy context;
  observations are invalidated on certificate/route/Traefik/trust changes,
  concurrent probes are deduped, and bounded caches/concurrency are used.
- **HTTP-01 integration**: real Traefik + Pebble + Compose with explicit
  isolated root trust, default-cert detection, issuance, trusted handshake,
  `acme.json` persistence, restart reuse without reissuance, and HTTP 200
  marker matching. The verifier rejects redirects, 403/404/502, empty/foreign
  bodies, default/expired/mismatched/chainless certificates.
- **DNS-01 private integration**: separate reproducible environment with
  real Pebble (`-dnsserver coredns:53`), controlled public/private CoreDNS
  authoritative views for `example.test`, Traefik file-provider TLS and a
  private backend network. Executed scenarios cover private application
  issuance without public A records, split-horizon diagnosis, wildcard
  multi-SNI with partial-failure detection, concurrent TXT values, failed
  validation cleanup, unrelated TXT preservation and restart persistence.
  This harness uses an isolated test adapter and Notploy's native
  `completeOrder`/DNS diagnostics; it does not boot the full backend worker
  with a persisted DNS provider row.
- **PostgreSQL-backed upgrade**: actual v1.4.5 migration history extracted
  from commit `492b2ce2` is applied to an isolated `postgres:17-alpine`
  database, then real v1.4.6 TLS planning, recovery/blocking outcomes and
  lease contention run against seeded legacy fixtures. Existing records,
  ACME email and custom certificates are preserved; valid certificates are
  reused; expired certificates enter recovery; missing DNS prerequisites
  block and then resume automatically; repeated startup is idempotent and
  concurrent workers cannot acquire the same lease.
- **Regression suites**: `apps/notploy/__test__/v146/` covers assessment and
  strategy, recovery lifecycle and transition gates, runtime verification and
  inventory, Compose/Swarm confirmation generation races, v1.4.5 mocked
  upgrade fixtures, domain creation/ACME email, certificate lifecycle,
  scheduler reliability and verification helpers. Existing v1.4.5, adaptive
  TLS, certificate and DNS suites remain in place.

## Environment variables

- `NOTPLOY_OWNERSHIP_TRANSITION`: optional. Set to `disabled` to prevent
  automatic legacy HTTP-01 → DNS-01 ownership transitions; blocked cases then
  expose an explicit manual requirement.
- `NOTPLOY_PUBLIC_DNS`: optional, comma-separated IPs (optionally with port).
  Unset = system resolver reported as unverified, never as a verified public
  view.
- `NOTPLOY_PRIVATE_DNS`: optional, comma-separated IPs (optionally with port).
  Unset = system/container resolver.
- `NOTPLOY_CERTIFICATE_VERIFY_TTL_MS`: optional runtime inventory probe cache
  TTL in milliseconds (default 60000 ms, minimum 1000 ms).
- `NOTPLOY_TLS_RECOVERY_RETRY_MS`: optional minimum interval in milliseconds
  between bounded route recovery repair attempts (default 60000 ms).
- `NOTPLOY_ACME_STAGING`, `NOTPLOY_DNS01_HOSTS`, `NOTPLOY_HTTP01`,
  `NOTPLOY_INGRESS_ADDRESSES`, `NOTPLOY_LOCAL_INGRESS_ADDRESSES`: unchanged,
  optional.

## Administrator prerequisites

- DNS-01 requires an authorized DNS provider for the organization that can
  write the challenge zone. Public ACME still requires the challenge TXT
  record to be resolvable by the CA; the application's own A/AAAA records can
  remain private.
- For split-horizon networks, configure `NOTPLOY_PUBLIC_DNS` and
  `NOTPLOY_PRIVATE_DNS` (or rely on the system/container resolver for the
  private view). Existing domains, custom certificates, ACME accounts and
  `acme.json` are not deleted or recreated; no reinstall is required.
- For Compose/Swarm routes, the authorized Docker/Traefik runtime must be
  reachable for evidence; otherwise the route remains marked `redeployRequired`
  with diagnostics until verified.

## Upgrade from v1.4.5

1. Back up the PostgreSQL database and the Traefik ACME storage
   (`acme.json`) plus any custom certificate files/keys before upgrading.
2. Deploy v1.4.6. No new schema migration is required for this pass; v1.4.5
   migrations remain the current schema (v1.4.6 adds JSONB fields only inside
   existing `tlsPlan` documents and `native_acme` checkpoints).
3. On startup, reconciliation evaluates every enabled HTTPS route, including
   the dashboard. Existing valid certificates are reused/reinstalled before
   any new order; Compose routes only mark `redeployRequired` instead of
   restarting workloads.
4. If a DNS challenge provider is missing, storage is unreadable or ownership
   cannot be resolved, the UI exposes the exact code/blocked state. No domain
   recreation or reinstall is required. Transitions follow the explicit
   policy gate; set `NOTPLOY_OWNERSHIP_TRANSITION=disabled` to require manual
   approval.
5. Recovery repair attempts are bounded and durable; missing prerequisites
   resume automatically when they become available.

## Rollback to v1.4.5

1. Stop v1.4.6 workers and redeploy the previous v1.4.5 image with the same
   database, `acme.json` and certificate files.
2. No destructive schema changes or ACME storage rewrites were introduced;
   existing custom certificates, domains, ACME accounts and valid stored
   certificates are preserved.
3. Limitations: v1.4.6 may persist optional JSONB fields inside `tlsPlan`
   (`ownershipTransition`, `recoveryBlockedCode`) and `recovery:*` /
   `status:*` checkpoints in `native_acme`. v1.4.5 ignores unknown JSONB
   fields and checkpoint prefixes, but it may rewrite a plan without the new
   transition metadata; recovery-specific guarantees and new runtime
   verification/recovery behavior are not available after rollback. Restore
   the database/ACME backup if a clean pre-upgrade state is required.
4. Runtime verification observations are in-process cache only and are
   discarded on rollback.

## Automated test evidence (executed)

- `apps/notploy/__test__/v146/recovery-lifecycle.test.ts` (11 tests): recovery
  requirement mapping, blocked states, transition policy, bounded repairs.
- `apps/notploy/__test__/v146/compose-confirmation.test.ts` (15 tests):
  Compose/Swarm runtime evidence, stale labels/generations, rolling/failed/
  cancelled deployments, concurrency guard, retry.
- `apps/notploy/__test__/v146/upgrade-v145.test.ts`: legacy fixture,
  dashboard recovery, custom certificates, transition allowed/denied/
  valid-cert/unreadable-storage cases.
- `apps/notploy/__test__/v146/upgrade-v145-postgres.test.ts` (2 tests, run via
  `bash apps/notploy/__test__/integration/v146/postgres-upgrade/run.sh`):
  real PostgreSQL migration/reconciliation and worker lease contention.
- `bash apps/notploy/__test__/integration/v146/run.sh`: real HTTP-01
  Traefik/Pebble issuance, persistence, restart reuse and verifier rejections.
- `bash apps/notploy/__test__/integration/v146/dns01/run.sh`: isolated
  DNS-01 CoreDNS/Pebble/Traefik scenarios A–G described above.
- Existing `assessment-strategy`, `runtime-verification`, `runtime-inventory`,
  `verify-helpers`, `certificate-lifecycle`, `phase2-reliability`,
  `domain-create-compose`, `email-independence`, adaptive TLS, certificate and
  DNS suites.

## Classification of claims and limitations

- **Implemented and executed end-to-end (isolated infrastructure)**: HTTP-01
  issuance/persistence/restart on real Traefik+Pebble; DNS-01 private issuance,
  split-horizon diagnosis, wildcard multi-SNI, concurrent/failed/cleanup and
  restart persistence on real Pebble+CoreDNS+Traefik with native `completeOrder`;
  actual v1.4.5 migrations → v1.4.6 reconciliation and PostgreSQL lease
  contention; production typechecks/builds/lint.
- **Implemented and tested with mocks/unit fixtures**: full backend tRPC
  domain creation and ACME email path, Compose/Swarm confirmation callbacks
  and deployment-generation races, full worker recovery/tick orchestration and
  provider selection, legacy ownership transition persistence/rollback in the
  service layer.
- **Not executed / unverified here**: full Notploy backend worker boot against
  PostgreSQL + a real persisted DNS provider during DNS-01 issuance;
  production Let's Encrypt issuance (never contacted; no public DNS or real
  credentials were used); browser/visual UI review (no browser available in
  this environment); remote Docker daemon integration for Compose/Swarm
  (mocked remote execution only); real Aether Mailer/Aether Identity integration
  (deferred future Cloud work; Notploy Self does not require either).
- **Known limitations**: public ACME CAs always require domain ownership
  validation and cannot issue public certificates without the challenge TXT
  being resolvable; private applications must not expose A records publicly;
  some legacy ownership cases require explicit administrator migration rather
  than automatic transfer; Pebble success does not certify production CA
  behavior or rate-limit conditions; `.test` namespaces are treated as
  non-public-eligible by hostname analysis, so diagnostics report
  `NOT_CONFIGURED` for public views there while DNS-01 challenge TXT
  propagation is verified directly.
- Traefik (`v3.3`), busybox (`1.36.1`), CoreDNS (`1.11.3`) and PostgreSQL
  (`17-alpine` digest) are pinned; Pebble is pinned to the verified digest.
