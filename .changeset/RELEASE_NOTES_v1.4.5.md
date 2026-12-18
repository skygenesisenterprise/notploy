# Notploy v1.4.5 (hotfix)

## Scope
Targeted stability hotfix for v1.4.4 (no new features, no destructive migrations).

## Fixes
- **Installer/Swarm convergence (install.sh + web installer synced)**
  - Captures service task snapshots before mutating updates.
  - Ignores historical failed tasks; detects current deployment failures, restart loops, paused/rollback states.
  - Preserves explicit convergence exit codes (timeout/current failure/rollback-paused/image mismatch).
  - Verifies expected image reference/digest across running replicas before declaring success.
  - Checks `/api/health` on each local API task. When no local task exists, checks the published API endpoint. Startup logs alone cannot satisfy readiness.
  - Cleans temporary snapshot files on success/failure paths.
- **ACME/TLS configuration safety**
  - Central ACME email resolution/normalization (`configured/missing/invalid/conflicting`) with legacy placeholder handling.
  - `settings.updateAcmeEmail` locks the target, atomically replaces the static file if needed, restarts Traefik, checks the mounted file digest and saves the local database contact last. Remote contacts stay on the selected server. Failed changes trigger rollback.
  - Web Server settings expose effective ACME status and an explicit admin "Reconcile ACME email" action.
  - Traefik ACME validation is read-only (no mutation during validation).
- **Domain TLS replanning guardrails**
  - Replans only when TLS-relevant fields or target ownership change, or when a legacy HTTPS letsencrypt plan is missing.
  - Prevents stale TLS plan reuse across mismatched target/owner/host.
  - Ignores externally supplied `tlsPlan` in domain updates.
- **tRPC error classification**
  - Known ACME/domain/Traefik validation/conflict/precondition errors mapped to structured TRPC codes.
  - Unknown/unexpected errors return `INTERNAL_SERVER_ERROR` (no masking as `BAD_REQUEST`).
- **Compose stop path**
  - `docker compose stop` uses the project directory and Compose file selected at startup. If the checkout has disappeared, it targets the running project by name.

## Upgrade from v1.4.3 or v1.4.4

1. Back up PostgreSQL, the instance identity and encryption keys, the Notploy configuration directory, Traefik configuration and ACME storage. Record both running image digests. Keep the backups private.
2. After publication, use the verified installer asset on the Swarm manager: `sudo bash install.sh update --version v1.4.5`. Avoid `--reinstall`, which deletes resources. `latest` follows the registry; `NOTPLOY_IMAGE=repository@sha256:…` pins a manifest.
3. Check `docker service ps notploy-api --no-trunc`, `docker service ps notploy --no-trunc`, `/api/health`, the dashboard and existing HTTPS routes. Update failures distinguish task failure (2), paused/rollback (3), image mismatch (4) and timeout or other failures (1).
4. Open **Web Server** or the remote server's **Traefik → ACME contact email**. Review the displayed contact and use **Reconcile ACME email** before saving a different contact. A static configuration change restarts Traefik. Do not remove `acme.json`. A matching file digest verifies the container mount; certificate issuance and CA account contacts must be checked separately.

There is no new SQL migration relative to v1.4.4. Upgrades from v1.4.3 apply migration `0227_native_acme` (nullable TLS plans and the native ACME store). Keep the existing instance key for the DNS provider encryption backfill. If rollback is needed, use the recorded previous image references for both roles and verify database compatibility. Service rollback alone cannot restore the database.

The standalone `apps/status` and `apps/voyager` sources were removed before this hotfix review. The shared `@notploy/status` engine remains. Keep any separately hosted status instance and its data when upgrading.

## Reproducible checks

Run on an isolated single-node Swarm manager with the source and candidate images loaded locally, plus `postgres:16-alpine` and `redis:7-alpine`. The script creates temporary services with no published ports. It checks the two health probes, convergence, a database marker, a secret and a volume, then rolls both services back and checks the previous image and data. It does not invoke the installer against an existing installation.

```bash
bash scripts/check-installers-sync.sh
bash apps/notploy/__test__/installer/install-convergence.regression.sh
pnpm --filter @notploy/server build
pnpm --filter @notploy/app exec vitest run --config __test__/vitest.config.ts __test__/v145
NOTPLOY_DOCKER_TEST=1 pnpm --filter @notploy/app exec vitest run --config __test__/vitest.config.ts __test__/traefik/dashboard.integration.test.ts
docker build --target platform -t local/notploy:v145 .
bash .github/scripts/docker-smoke.sh notploy local/notploy:v145 linux/amd64
for v in v1.4.3 v1.4.4; do
  bash scripts/test-swarm-upgrade.sh "ghcr.io/skygenesisenterprise/notploy:$v" local/notploy:v145
done
```

The reported `compose.stop` HTTP 500 did not recur in a local CLI lifecycle test or a direct tRPC router test with Docker. The router test supplies a session and mocks database access, authorization and audit logging. It does not exercise the HTTP batch transport. If the error recurs, correlate the request timestamp and compose ID with the API role's logs. Check the target Docker context, socket access, project `code` directory, configured Compose file and `docker compose -p PROJECT -f FILE ps` from that directory. Redact credentials and project environment variables before sharing logs.
