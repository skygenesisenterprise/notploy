# Notploy v1.4.6 integration environment

All commands are run from the repository root. Each environment is isolated,
uses only loopback ports and an isolated Docker network, and never contacts a
production ACME endpoint, public DNS or real customer data.

## 1. HTTP-01 runtime integration

```bash
bash apps/notploy/__test__/integration/v146/run.sh
```

What it runs:

- Real `traefik:v3.3` with the Docker provider and an ACME HTTP-01 resolver.
- Real Pebble ACME server pinned to
  `ghcr.io/letsencrypt/pebble:latest@sha256:0c81f05db371f436c97fb894bd6d2ab8fc9c8e2ce40f8bef8a8e15941bcd75ef`.
- A `busybox:1.36.1` backend that starts after Traefik with the deterministic
  response `NOTPLOY_V146_INTEGRATION_OK`. This simulates an existing v1.4.5
  domain initially presenting `TRAEFIK DEFAULT CERT`.
- Real HTTP-01 validation inside the Compose network via the `traefik.test`
  alias. No production ACME endpoint or host DNS record is used.
- Explicit trust of the isolated Pebble root for the final TLS handshake.
  Certificate verification is never disabled for the target handshake.
- Traefik Docker discovery is restricted to the isolated Compose project with
  `exposedByDefault: false` and a `com.docker.compose.project` constraint.

What it verifies:

1. Before the domain and router are added, Traefik serves its default cert
   (diagnostic inspection only, kept separate from trusted verification).
2. After the router labels appear, Traefik obtains a certificate from Pebble
   through HTTP-01.
3. The served leaf is not `TRAEFIK DEFAULT CERT`, covers `traefik.test`, is
   within its validity period, has a chain, and verifies against the Pebble
   root with hostname checking enabled.
4. The issued certificate is parsed from `acme.json` and matches the served
   leaf fingerprint.
5. Traefik is restarted and still serves the persisted certificate; the stored
   certificate fingerprint and serial are unchanged (no reissuance).
6. An HTTPS request with hostname/SNI checks returns HTTP 200 with the exact
   backend marker. Redirects, 4xx, 5xx, empty or foreign responses fail.

## 2. DNS-01 private network integration

```bash
bash apps/notploy/__test__/integration/v146/dns01/run.sh
```

What it runs:

- Real Pebble ACME server (`ghcr.io/letsencrypt/pebble:latest` pinned to the
  same verified digest) started with `-dnsserver coredns:53`. Pebble resolves
  all DNS-01 challenges only through the controlled authoritative view.
- Two real `coredns/coredns:1.11.3` instances serving the isolated
  `example.test` zone from generated zone files:
  - public authoritative challenge view (SOA/NS/TXT only, no application A
    records) on `127.0.0.1:15353`;
  - private application view resolving `private.example.test` to
    `10.0.0.7` and `application.example.test` to `10.0.0.8` on
    `127.0.0.1:15354`.
- Real `traefik:v3.3` using the file provider and a mounted certificate, on an
  isolated application network with a `busybox:1.36.1` backend. The backend is
  attached only to the private application network.
- An isolated in-process DNS challenge test adapter writes temporary TXT
  records into the public CoreDNS zone file (preserving unrelated records) and
  waits for propagation. It is not a commercial provider and needs no external
  credentials.
- Notploy's native ACME order implementation (`completeOrder` from
  `packages/server/src/utils/tls/order.ts`) performs the real ACME order,
  DNS-01 authorization, finalize and certificate download against Pebble, and
  Notploy's DNS diagnostics (`diagnoseDomainResolution`) evaluate both views.
- Explicit trust of the isolated Pebble root for the final TLS handshake and
  HTTPS requests. Verification is never disabled.

Scenarios executed:

- **A — Private application without public A records**: DNS-01 succeeds from
  the controlled TXT view, the certificate is installed in Traefik, a trusted
  SNI handshake and HTTP 200 marker response are verified, temporary TXT is
  cleaned and unrelated TXT is preserved. The public view has no application
  A/AAAA record before or after issuance.
- **B — Split-horizon DNS**: Notploy diagnostics report the private view
  resolving the private address while the public view has no application A
  record; the private context is selected; issuance still succeeds through the
  public challenge view. (For the reserved `.test` namespace, public
  certificate eligibility is reported as `NOT_CONFIGURED`; TXT propagation is
  verified directly against the public CoreDNS view on `127.0.0.1:15353`.)
- **C — Wildcard certificate**: `*.services.example.test` is issued through
  DNS-01; two hostnames are verified through SNI/trusted handshake and HTTP
  200. A covered but untouted third hostname is detected as a partial failure
  rather than reported globally healthy.
- **D — Missing DNS provider**: the challenge preflight is blocked with
  `DNS_CHALLENGE_PROVIDER_REQUIRED` before any ACME order is created; the
  provider is enabled without recreating configuration and issuance proceeds.
  (This scenario uses the isolated adapter preflight, not a full backend
  database provider row.)
- **E — Temporary DNS failure**: a simulated DNS lookup failure is injected;
  the pending order is persisted, the failure is surfaced, retrying the same
  pending order recovers successfully and no duplicate ACME order is created.
- **F — Certificate persistence**: after a real Traefik restart the same
  certificate serial and SHA-256 fingerprint are served and no new ACME order
  is created.
- **G — DNS challenge cleanup**: temporary TXT records are removed after
  successful issuance, after failed validation, and after concurrently
  published values are cleaned independently; unrelated TXT records remain.

Scope limitation: this harness exercises the real native ACME order/DNS
challenge path and real Traefik TLS serving, but it does not boot the complete
Notploy API/worker with PostgreSQL and a persisted DNS provider row. Those
integration points (worker lease, checkpoint persistence, DB provider
selection, Compose/Swarm reconciliation) are covered by the PostgreSQL-backed
upgrade test and the regression suites under `apps/notploy/__test__/v146/`.

## 3. PostgreSQL-backed v1.4.5 upgrade test

```bash
bash apps/notploy/__test__/integration/v146/postgres-upgrade/run.sh
```

- Starts an isolated `postgres:17-alpine` container pinned to a digest on
  `127.0.0.1:15432` with a throwaway password/database.
- Extracts the actual v1.4.5 migration history from Git commit `492b2ce2`
  (`apps/notploy/drizzle`) and applies it with the real Drizzle migrator.
- Runs `apps/notploy/__test__/v146/upgrade-v145-postgres.test.ts` against the
  real database using the real v1.4.6 `reconcileTlsPlans()` and
  `acme-state` lease code. External services (Docker/Traefik runtime reads,
  DNS resolution, domain apply callbacks) are mocked; the database, SQL
  queries, TLS planning, certificate assessment and distributed lease are
  real.
- Verifies preservation of organizations, members, applications, Compose
  projects, certificates (including custom material), legacy dashboard
  ownership recovery, ambiguous multi-organization dashboard blocking, valid
  certificate reuse, expired certificate non-reuse, missing DNS prerequisite
  blocking then automatic recovery, repeated startup idempotency, and
  concurrent worker lease exclusion.
- It also caught and now regression-tests a real SQL bug in `acquireLease`
  (ambiguous `payload` reference in `ON CONFLICT ... WHERE` on PostgreSQL).

## Scope and limitations

- The HTTP-01 and DNS-01 integrations validate against isolated Pebble, not
  production Let's Encrypt. Pebble success is not a production-certification
  claim.
- Public DNS validation is still required by any public ACME CA, including for
  private applications. Private application A records can stay private while
  the challenge TXT record remains publicly resolvable.
- Do not point this environment at production ACME endpoints or real DNS.
- Generated certificates, keys, ACME storage, databases and runtime files are
  ignored under `.runtime/` and are never committed.
