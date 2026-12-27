# Update Manager 2.0 PostgreSQL integration harness

Runs the Update Manager integration suite against a disposable PostgreSQL
container (default `postgres:17-alpine`), applying the real project migrations
with the project migrator before the tests.

```bash
bash apps/notploy/__test__/integration/v149/run-update-database.sh
```

Optional environment variables:

- `NOTPLOY_TEST_POSTGRES_IMAGE` — PostgreSQL image (default `postgres:17-alpine`).
- `NOTPLOY_V149_PG_PORT` — host port for the disposable container (default `15449`).
- `NOTPLOY_TEST_DATABASE_URL` — reuse an existing local isolated database URL.

External GitHub, GHCR and Docker calls are mocked inside the test; only the
database is real. The script refuses non-local database URLs. It covers
migration `0234`, defaults, shared instance preferences, authorization,
one-active-operation concurrency, idempotency, leases, stale reconciliation,
sanitized events, artifact digest revalidation and simulated Swarm
success/failure execution. It does not replace the browser acceptance or
Docker image update integration tests, which are tracked separately.
