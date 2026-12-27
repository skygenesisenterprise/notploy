# Update Manager 2.0 PostgreSQL integration harness

Runs the Update Manager integration suite against a disposable PostgreSQL
container (default `postgres:17-alpine`), applying the real project migrations
with the project migrator before the tests.

```bash
bash apps/notploy/__test__/integration/v149/run-update-database.sh
```

Optional environment variables:

- `NOTPLOY_TEST_POSTGRES_IMAGE` — PostgreSQL image (default `postgres:17-alpine`; CI also runs `postgres:16-alpine`).
- `NOTPLOY_V149_PG_PORT` — explicit host port for the disposable container (default `auto`: Docker assigns a free loopback port).
- `NOTPLOY_TEST_DATABASE_URL` — reuse an existing local isolated database URL.

The shared helper `apps/notploy/__test__/integration/lib/postgres.sh` polls
readiness with bounded retries and prints sanitized container diagnostics when
startup fails. External GitHub, GHCR and Docker calls are mocked inside the
database test; only the database is real. The script refuses non-local database
URLs. It covers migration `0234`, defaults, shared instance preferences,
authorization, one-active-operation concurrency, idempotency, leases, stale
reconciliation inspected against service state, sanitized events, artifact
digest revalidation, simulated Swarm success/failure, Docker rollback
(`rolled_back`), manual intervention states and explicit recovery acknowledgment.

## Isolated Docker Swarm harness

```bash
bash apps/notploy/__test__/integration/v149/docker-swarm-upgrade.sh
```

This starts a disposable Docker-in-Docker daemon (DOCKER_HOST points at it), a
single-node Swarm, a local disposable registry and locally built test images.
It never touches the host Docker daemon's existing Swarm or workloads. It
verifies a real service update to a new digest through
`verifyPlatformServices()`, Docker automatic rollback to the previous digest
(`rolled_back`), preservation of an unrelated workload, and missing platform
service detection. It does not push images externally and does not replace the
maintainer's manual production and browser acceptance.
