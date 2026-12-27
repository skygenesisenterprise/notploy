# v1.4.8 centralized ingress integration harnesses

These scripts run isolated checks for centralized Remote Compose ingress. They never contact production infrastructure, DNS, Cloudflare or production ACME servers.

## Real PostgreSQL suite (PostgreSQL 16 and 17)

```bash
NOTPLOY_TEST_POSTGRES_IMAGE=postgres:16-alpine NOTPLOY_V148_PG_PORT=15449 \
  bash apps/notploy/__test__/integration/v148/run-ingress-database.sh

NOTPLOY_TEST_POSTGRES_IMAGE=postgres:17-alpine NOTPLOY_V148_PG_PORT=15448 \
  bash apps/notploy/__test__/integration/v148/run-ingress-database.sh
```

- Starts a throwaway PostgreSQL container (`NOTPLOY_TEST_POSTGRES_IMAGE`, default `postgres:17-alpine`) on `127.0.0.1:${NOTPLOY_V148_PG_PORT:-15448}` unless `NOTPLOY_TEST_DATABASE_URL` points to a local database; non-local URLs are rejected. Temporary runtime directories are unique per invocation.
- Applies the real Notploy migration runner (`0230`–`0233` included).
- Covers migration schema/index checks, idempotent re-run, v1.4.7 schema upgrade with realistic fixtures, multiple historical 0231 pending-cleanup rows upgraded through 0232/0233, concurrent/exhausted port allocation, workload-server transition rejection, manifest uniqueness per ingress server, atomic ownership persistence and cross-organization conflict rejection, CAS deactivation generation isolation, protected allocation release, durable cleanup persistence, and retry under an unavailable Docker runtime.
- Runs with `--no-file-parallelism` because the suite shares one migrated database schema and configuration path.
- `NOTPLOY_V148_TEST_FILTER` limits tests for focused recovery runs (`pnpm test:ingress:recovery`).

## Traefik E2E (simulated remote workload, local CA)

```bash
pnpm --filter @notploy/server build
bash apps/notploy/__test__/integration/v148/traefik-e2e.sh
```

- Generates the route file with the production `buildCentralizedComposeConfig` helper and serves it through a real `traefik:v3.6.25` file provider.
- Runs a pinned `busybox:1.36.1` HTTP workload on a dedicated Docker network (`10.90.0.0/24`) with a unique response marker, plus a throwaway local CA and serving certificate.
- Verifies HTTP → HTTPS redirect, HTTPS with CA/hostname validation, exact runtime router/service identities, unknown-host 404, route withdrawal with Traefik stopped, restart recovery of Traefik and workload, and HTTP-only update removing the TLS router.

**Limitation:** this is a single Docker daemon with a separate Docker network. It does not establish genuine two-host readiness.

## Controlled centralized ACME (isolated Pebble only)

```bash
pnpm --filter @notploy/server build
bash apps/notploy/__test__/integration/v148/traefik-acme-e2e.sh
```

- Topology: main Traefik with the centralized `letsencrypt` certificate resolver + isolated Pebble CA + private `busybox:1.36.1` workload on its own Docker network.
- The remote workload has no Traefik, no ACME email, no ACME account, no certificate storage and no Traefik labels.
- Verifies real HTTP-01 issuance from the controlled Pebble CA, certificate storage on the main ingress (`acme.json`), covered hostname, trusted HTTPS response with the unique application marker, HTTP redirect, unknown-host rejection, absence of remote ACME/Traefik side effects, and persisted certificate reuse after main Traefik restart.
- Never contacts production Let's Encrypt. Uses the Pebble image pinned by digest.

## Genuine two-host acceptance procedure (required before production)

The multi-host procedure uses two isolated disposable hosts:

- **Host A**: main Notploy instance, main Traefik, PostgreSQL, Redis, private network connection to Host B.
- **Host B**: Docker Engine, Docker Compose, SSH management, private workload endpoint. **No Traefik and no remote ACME configuration.**

Prerequisite/connectivity/verification script:

```bash
NOTPLOY_MULTIHOST_CONFIRM=DISPOSABLE_HOSTS_ONLY \
NOTPLOY_HOST_A_SSH=user@host-a \
NOTPLOY_HOST_B_SSH=user@host-b \
NOTPLOY_HOST_B_PRIVATE_IP=10.x.x.x \
bash apps/notploy/__test__/integration/v148/multihost-acceptance.sh
```

The script refuses production-looking targets and localhost, verifies distinct machine identities, checks Host B has no Traefik, opens a temporary private endpoint on Host B and verifies Host A retrieves its unique marker. After the lifecycle below, rerun with `NOTPLOY_MULTIHOST_VERIFY_DEPLOYMENT=1 NOTPLOY_TEST_HOSTNAME=... NOTPLOY_TEST_APP_MARKER=... NOTPLOY_TEST_B_APP_NAME=...` to verify trusted HTTPS, redirect, unknown-host rejection and absence of remote Traefik/ACME artifacts.

### Full 35-step acceptance checklist

1. Register Host B in the isolated Notploy instance (SSH key, no production credentials).
2. Select **centralized** ingress for Host B and save a private routing address reachable from Host A.
3. Leave remote ACME email/account empty.
4. Confirm Host B has no Traefik container or binary.
5. Deploy a Docker Compose acceptance workload with a uniquely identifiable response body (never the Notploy dashboard response).
6. Add the application domain on the Compose workload.
7. Confirm the private port allocation in the database/UI.
8. Confirm the real Docker port binding on Host B (`notploy.ingress.*` ownership labels, private IP only, no `0.0.0.0` binding).
9. Confirm the main Traefik router exists on Host A (API/file provider).
10. Confirm the main Traefik service upstream points to the private `HostB-private-IP:allocated-port`.
11. Confirm the TLS certificate is stored on main ingress with hostname coverage (central ACME, never `curl -k` only).
12. Confirm HTTPS application response equals the unique marker.
13. Confirm an unknown hostname is rejected (404/421).
14. Redeploy the application; confirm the same port allocation is reused.
15. Attach a second domain; confirm both responses share the allocation.
16. Remove one domain; confirm the remaining domain still serves the marker.
17. Disable the final domain; confirm the old route disappears (404) and the workload still runs.
18. Re-enable the domain; confirm routing recovers.
19. Restart the remote Docker environment (Host B); confirm recovery.
20. Restart main Traefik; confirm recovery and certificate reuse.
21. Restart Notploy; confirm recovery.
22. Stop Traefik (ingress outage), delete the application, and confirm `pending_cleanup` tombstone and preserved allocation remain.
23. Restore ingress; confirm route withdrawal, old container binding removal (exact ownership labels only) and allocation release.
24. Recreate an application with the previous name; confirm the old cleanup cannot affect the new application or its new deployment revision.
25. Verify no production DNS, Cloudflare, firewall, database or ACME endpoint was modified during the procedure.

### Sanitized evidence

Store only sanitized outputs: marker body, HTTP status codes, router/service names, private binding, certificate SAN/fingerprint (never private keys or ACME account data), allocation IDs, tombstone status, and exit code.

**Current environment status:** no second isolated host is available in this validation environment, so the genuine two-host acceptance is **BLOCKED / pending**.

## Upgrade and rollback

See [`UPGRADE-ROLLBACK.md`](./UPGRADE-ROLLBACK.md) for the v1.4.7 → v1.4.8 upgrade checklist, rollback scenarios A–D, behavior limits and maintenance-window requirements.

## Deliverables and cleanup

All scripts remove their containers, networks, temporary directories and temporary files on exit. Failures return a non-zero exit code. No script publishes images, pushes commits, creates tags/releases or modifies live production resources.
