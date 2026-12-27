# v1.4.8 centralized ingress integration harnesses

These scripts run isolated checks for centralized Remote Compose ingress. They never contact production infrastructure, DNS, Cloudflare or ACME servers.

## Real PostgreSQL suite

```bash
bash apps/notploy/__test__/integration/v148/run-ingress-database.sh
```

- Starts a throwaway `postgres:17-alpine` container on `127.0.0.1:15448` unless `NOTPLOY_TEST_DATABASE_URL` points to a local database; non-local URLs are rejected.
- Applies the real Notploy migration runner (`0230`–`0232` included).
- Runs migration checks, v1.4.7 upgrade fixture, concurrent/exhausted port allocation, workload-server transition rejection, durable cleanup persistence and ownership manifest generation.
- Runs with `--no-file-parallelism` because the suite shares one migrated database schema and configuration path.

## Traefik E2E (simulated remote workload)

```bash
pnpm --filter @notploy/server build
bash apps/notploy/__test__/integration/v148/traefik-e2e.sh
```

- Generates the route file with the production `buildCentralizedComposeConfig` helper and serves it through a real `traefik:v3.6.25` file provider.
- Runs a `busybox` HTTP workload on a dedicated Docker network (`10.90.0.0/24`) with a unique response marker, plus a throwaway local CA and serving certificate.
- Verifies HTTP → HTTPS redirect, HTTPS with CA/hostname validation, exact runtime router/service identities, unknown-host 404, route withdrawal with Traefik stopped, restart recovery of Traefik and workload, and HTTP-only update removing the TLS router.

**Limitation:** this is a single Docker daemon with a separate Docker network, not a genuine second Docker host or real remote SSH environment. It does not exercise physical network reachability, host firewall policy, or real ACME issuance. Genuine multi-host acceptance must be repeated on two isolated hosts with a controlled ACME/CA before production use.

## Deliverables and cleanup

Both scripts remove their containers, networks and temporary directories on exit. Failures return a non-zero exit code.
