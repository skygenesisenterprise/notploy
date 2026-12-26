# Notploy v1.4.6 — HTTPS, ACME, Domains & Email Reliability

## Root cause corrections (Phase 1)

- **ACME email resolution**: a `null`, empty or placeholder email from the frontend no
  longer suppresses a valid stored instance ACME contact email. Explicit authorized
  values keep the highest precedence. Remote servers stay isolated from the instance
  database and use their own Traefik static configuration.
- **Dashboard certificate ownership**: legacy dashboard routes without a persisted TLS
  plan are only recovered automatically in a single-organization installation. In a
  multi-organization installation an owner membership is not accepted as proof; the
  route reports `TLS_PLAN_OWNERSHIP_UNRESOLVED` until a verified persisted owner exists.
- **DNS diagnostics**: when `NOTPLOY_PUBLIC_DNS` is unset, the public view uses the
  system resolver but is marked `SYSTEM / unverified`, never a verified `PUBLIC` view.
  Validation errors describe each view and give remediation hints.
- **Challenge selection**: HTTP-01 is never selected when no address resolved. Challenge
  diagnosis now separates private-only domains, missing public records, temporary
  failures, DNS server failures, authoritative delegation failures and unverified
  public views.
- **DNS-01 discovery/propagation**: uses the configured public resolver when present,
  otherwise the delegated authoritative nameservers or system discovery. DNS-01 no
  longer requires `NOTPLOY_PUBLIC_DNS`.
- **Direct-origin TLS verification**: runtime probes can target the authorized origin
  address even when public DNS points at a CDN/proxy, so an external certificate cannot
  mask an invalid managed origin certificate.

## Final TLS recovery and hardening (v1.4.6 corrective pass)

- **Integration configuration**: the Traefik v3 integration configuration is now
  version-controlled (anchored `.gitignore` rule). It uses explicit `web`/`websecure`
  entrypoints, the isolated Pebble directory, HTTP-01, persistent `/acme/acme.json`,
  `exposedByDefault: false`, the isolated network and a `com.docker.compose.project`
  constraint so unrelated Docker workloads are never discovered.
- **Integration false positives removed**: the backend serves the deterministic marker
  `NOTPLOY_V146_INTEGRATION_OK`. The verifier rejects redirects, 4xx, 5xx, empty bodies
  and foreign responses, and requires HTTP 200 with the exact marker. It checks the
  intended SNI/hostname, SAN coverage, validity window, chain presence, explicit trust
  of the isolated Pebble root, and absence of `TRAEFIK DEFAULT CERT`. `acme.json` is
  parsed and checked for the expected certificate; after a Traefik restart the same
  certificate serial/fingerprint must be served and stored (no reissuance).
- **Ownership separated from validity**: `assessTraefikCertificate()` reports ownership,
  presence, validity, installation, runtime presentation, renewal capability and
  recovery requirements separately. Expired, unparsable or unloaded Traefik entries keep
  their owner and never create competing native ACME orders. Traefik-owned plans keep
  their `letsencrypt` resolver so Traefik can renew and reload the certificate.
- **Adaptive HTTP-01 restored**: public hostnames with unknown or compatible HTTP-01
  capability get a controlled HTTP-01 attempt and do not require a DNS provider.
  Private-only, wildcard, explicitly disabled HTTP-01 and explicit DNS-01 still use
  DNS-01. Fallback after repeated HTTP-01 authorization failure only occurs when an
  authorized DNS provider exists.
- **Runtime verification**: certificates with wildcards or multiple SANs are probed on
  each authorized concrete managed hostname (never invented subdomains). Aggregated
  results are `VERIFIED`, `PARTIALLY_VERIFIED`, `FAILED` or `UNVERIFIED`; any failing
  known route prevents `ACTIVE`. The cache key includes the certificate fingerprint,
  hostnames, origin/policy context; observations are invalidated on certificate
  creation/replacement/deletion, route reassignment and Traefik/trust changes, dedupe
  concurrent probes, evict bounded entries and run probes with bounded concurrency.
- **Compose confirmation**: `redeployRequired` is cleared only when the latest
  deployment generation is `done` (and matches the caller's deployment id), labels,
  service, network and (when available) Traefik runtime router match. When the Compose
  file is unreadable, authorized Docker runtime labels are inspected. The update is
  conditional so a concurrent plan modification or newer deployment stays pending.
- **Certificate diagnostics/UI**: runtime fields, remediation, unverified state and
  parsed X.509 metadata stay in the existing console components. Missing fields are
  shown as not available.
- **HTTPS defaults**: enabling managed HTTPS on eligible public domains in application,
  Compose and instance URL forms defaults to Let's Encrypt for new configurations while
  preserving explicit `none`, `custom`, resolver and HTTPS-disabled settings.
- **ACME/SMTP independence**: ACME contact resolution reads only web server/ACME
  configuration and Traefik. SMTP/notification success or failure never blocks ACME
  operations and ACME configuration never overwrites SMTP credentials. Aether Mailer
  and Aether Identity remain deferred.

## Environment variables

- `NOTPLOY_PUBLIC_DNS`: optional, comma-separated IPs. Unset = system resolver
  (reported as unverified, never as a verified public view).
- `NOTPLOY_PRIVATE_DNS`: optional. Unset = system/container resolver.
- `NOTPLOY_CERTIFICATE_VERIFY_TTL_MS`: optional runtime inventory probe cache TTL
  in milliseconds (default 60000 ms, minimum 1000 ms).
- `NOTPLOY_ACME_STAGING`, `NOTPLOY_DNS01_HOSTS`, `NOTPLOY_HTTP01`,
  `NOTPLOY_INGRESS_ADDRESSES`, `NOTPLOY_LOCAL_INGRESS_ADDRESSES`: unchanged, optional.

## Upgrade from v1.4.5

1. Deploy the v1.4.6 image; database migrations run automatically at API startup.
2. On startup, reconciliation evaluates every enabled HTTPS route, including the
   dashboard. Existing valid certificates are reused/reinstalled before any new order;
   Compose routes only mark `redeployRequired` instead of restarting workloads.
3. If a DNS challenge provider is missing or ownership cannot be resolved, the UI reports
   the exact code. No domain recreation or reinstall is required.
4. DNS-01 still requires authorized public DNS validation for the challenge record even
   when the application's own DNS records stay private. No firewall port is opened.

## Rollback

Redeploy the previous v1.4.5 image. No destructive schema or ACME storage change is made;
`acme.json` and stored certificates are preserved. Runtime verification observations are
in-process cache only and are discarded on rollback. Custom certificates and existing
ACME accounts are never rewritten by rollback.

## Automated test coverage

- `apps/notploy/__test__/v146/assessment-strategy.test.ts`: ownership vs validity,
  expired/invalid/unloaded certificates, resolver retention, adaptive HTTP-01 matrix,
  integration file tracking/safety.
- `apps/notploy/__test__/v146/runtime-verification.test.ts`: wildcard-only, multi-SAN,
  partial verification, fingerprint/origin/policy cache keys, invalidation, dedupe.
- `apps/notploy/__test__/v146/runtime-inventory.test.ts`: metadata-only and partial
  certificates never report `ACTIVE`.
- `apps/notploy/__test__/v146/compose-confirmation.test.ts`: generation checks, stale
  and failed deployments, concurrent plan changes, Docker runtime fallback, runtime
  router gating.
- `apps/notploy/__test__/v146/upgrade-v145.test.ts`: representative v1.4.5 fixture
  (legacy dashboard, existing app/Compose/remote/custom domains, missing DNS provider
  then recovery, repeated startup, multi-org dashboard ownership).
- `apps/notploy/__test__/v146/verify-helpers.test.ts`: verifier rejects HTTP 404/403/502,
  redirects, empty/foreign bodies, default/expired/mismatched/chainless certificates,
  and detects reissuance after restart.
- `apps/notploy/__test__/v146/domain-create-compose.test.ts`,
  `certificate-lifecycle.test.ts`, `phase2-reliability.test.ts`, `email-independence.test.ts`
  and the existing v1.4.5, TLS and DNS suites.

## Executed integration evidence

`bash apps/notploy/__test__/integration/v146/run.sh` uses real `traefik:v3.3`, real
Pebble, Docker Compose and HTTP-01 with explicit isolated root trust. It verifies
default-cert presentation, issuance, trusted TLS handshake, ACME persistence parsing,
restart reuse without reissuance, and HTTP 200 marker matching.

## Remaining limitations

- Full-stack integration that boots the complete Notploy backend with an isolated
  PostgreSQL database and native DNS-01 (controlled authoritative DNS + provider
  credentials) was not executed. Unit and mocked-database tests cover those paths, and
  the integration directory documents the scope.
- Real production Let's Encrypt issuance was not executed here; only isolated Pebble
  issuance was run.
- Traefik (`v3.3`) and busybox (`1.36.1`) integration images are pinned; the Pebble
  image tag remains `latest` in this environment.
- The UI runtime certificate panel and HTTPS-default form changes were typechecked and
  built, but not visually reviewed in a browser in this environment.
- Transactional email provider abstraction (Aether Mailer) and Aether Identity SSO
  integration remain future Cloud work. Notploy Self does not require either.
