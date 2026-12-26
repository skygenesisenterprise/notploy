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

## Runtime reliability (Phase 2)

- **Runtime certificate inventory**: a certificate is reported `ACTIVE` only when a
  fresh runtime TLS probe verifies the intended SNI, hostname, trust, validity window,
  managed/replacement certificate match and that `TRAEFIK DEFAULT CERT` is not served.
  Metadata alone now yields `unverified`. Observations are cached for a bounded TTL
  (`NOTPLOY_CERTIFICATE_VERIFY_TTL_MS`, default 60s), expose `lastVerification`, and
  stale results are never reported as active. The same gate applies to native ACME,
  Traefik, custom and remote server inventory rows.
- **Certificate details**: inventory rows expose parsed subject, issuer, SANs, serial
  number, SHA-256 fingerprint, signature algorithm, chain length, runtime trust,
  origin endpoint, last verification, last error and remediation. Missing X.509 fields
  are shown as not available, never fabricated.
- **DNS source isolation**: results carry distinct `SYSTEM`, `PRIVATE`, `PUBLIC` and
  `AUTHORITATIVE` sources with confidence. Transport `ECONNREFUSED`/`ECONNRESET` is
  `NETWORK_ERROR`, while a DNS protocol `REFUSED` is `REFUSED`; `NXDOMAIN`, `TIMEOUT`,
  `NOT_CONFIGURED` and `UNKNOWN` stay distinct.
- **Worker startup**: certificate reconciliation is scheduled independently from
  unrelated cron/network initialization, with duplicate-schedule prevention, a bounded
  startup run, retry through the scheduled job and explicit logs when skipped or
  failing. Cross-replica leases remain in place.
- **Compose lifecycle**: `redeployRequired` is cleared only after a successful
  deployment generation, matching service/router/network labels, and (when available)
  Traefik runtime router discovery. Certificate readiness stays separate.
- **ACME/SMTP separation**: ACME contact resolution reads only web server/ACME
  configuration and Traefik; notification SMTP/Resend settings remain independent.
  Aether Mailer and Aether Identity integrations remain deferred.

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

## Rollback

Redeploy the previous v1.4.5 image. No destructive schema or ACME storage change is made;
`acme.json` and stored certificates are preserved. Runtime verification observations are
in-process cache only and are discarded on rollback.

## Tests and integration evidence

- Regression suites: `apps/notploy/__test__/v146/*`, `v145/*`, DNS and TLS suites.
- Real integration script: `apps/notploy/__test__/integration/v146/run.sh` uses a real
  `traefik:v3.3`, real Pebble ACME server, Docker Compose, HTTP-01 validation and an
  explicit isolated CA root. It verifies default-cert presentation, recovery to a
  Pebble-issued certificate, runtime TLS verification without disabling verification,
  `acme.json` persistence and routing to the backend.

## Remaining limitations

- Full-stack integration that boots the complete Notploy backend with an isolated
  PostgreSQL database and native DNS-01 (controlled authoritative DNS + provider
  credentials) was not executed. Unit/mocked-database tests cover those paths, and the
  integration directory documents the scope.
- The UI runtime certificate panel and certificate inventory backend fields were
  typechecked, but not visually reviewed in a browser in this environment.
- Transactional email provider abstraction (Aether Mailer) and Aether Identity SSO
  integration remain future Cloud work. Notploy Self does not require either.
- v1.4.6 must not be declared production-ready while a managed certificate can be
  presented without runtime verification; that gate is now implemented, but real
  production Let's Encrypt issuance was not executed here.
