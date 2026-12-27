# v1.4.7 -> v1.4.8 upgrade and rollback checklist

## Migration compatibility

- Migrations `0230`, `0231`, `0232` and `0233` are additive and idempotent through the project migration runner.
- `0232` normalizes historical `ingress_pending_cleanup.generation = ''` rows to `legacy:<id>` before creating the unique index, preserving every cleanup obligation and allocation reservation.
- `0233` additionally repairs any installation where `0232` executed before that backfill, adds `deploymentRevision` and `workloadAction`, scopes manifest uniqueness by `(ingressServerId, file, generation) NULLS NOT DISTINCT`, and scopes pending-cleanup uniqueness by `(composeId, generation, deploymentRevision) NULLS NOT DISTINCT`.
- Both PostgreSQL 16 and PostgreSQL 17 are exercised by the real migrator and integration suite (`pnpm test:ingress:database` with `NOTPLOY_TEST_POSTGRES_IMAGE`).
- Existing distributed remote deployments remain distributed; no automatic conversion to centralized ingress occurs.

## Scenario A — Upgrade v1.4.7 -> v1.4.8 without centralized activation

1. Take a database backup and record the running v1.4.7 image digest.
2. Stop application workers/schedulers cleanly or schedule a maintenance window.
3. Start the v1.4.8 migration role (`NOTPLOY_ROLE=migrate`) against the existing PostgreSQL database; require exit code 0.
4. Start v1.4.8 API and client roles with existing environment/secrets.
5. Verify: administrator authentication, organization visibility, server registrations, existing Compose applications, existing domains, deployment history, permissions and certificates.
6. Verify existing distributed routes remain active on their remote Traefik instances; confirm no centralized manifest/tombstone was created for them.
7. Verify workers and schedulers start.
8. Only explicitly enable centralized ingress on a test server after validation.

## Scenario B — Upgrade followed by centralized activation

1. Complete Scenario A checks.
2. For one disposable server, select centralized ingress, private routing address and port range; leave remote ACME empty.
3. Redeploy its Compose workload to create private bindings with `notploy.ingress.*` ownership labels.
4. Verify main Traefik routes, central TLS certificate, application response identity, and remote absence of Traefik/ACME.
5. Confirm existing distributed servers remain unchanged.

## Scenario C — Rollback while cleanup remains pending

1. Do NOT downgrade while `ingress_pending_cleanup` rows exist or centralized manifests are active: older versions do not understand centralized ownership labels/tombstones.
2. Restore ingress availability; run reconciliation until pending cleanup is recovered or explicitly resolve preserved legacy workloads that require manual intervention.
3. Confirm active centralized manifests are withdrawn (distributed routing restored or centralized disabled explicitly).
4. Confirm allocations are released only after route withdrawal and container binding removal are verified.
5. Then follow Scenario A rollback steps.

## Scenario D — Failed migration or failed application startup

1. Stop v1.4.8 roles. Keep the failed database for diagnosis.
2. Restore the pre-upgrade PostgreSQL backup into a new/restored database (do not assume additive migrations guarantee old-application behavioral compatibility).
3. Restore the recorded v1.4.7 image digest and start it with the restored database.
4. Verify existing dynamic Traefik configuration files were preserved/restored on each ingress host; ensure no unmanaged centralized route file or exposed private binding remains.
5. Verify administrator login, servers, domains, applications, certificates and distributed routing.
6. If any centralized resource was written before failure, remove it using the v1.4.8 cleanup path or restore the pre-upgrade Traefik dynamic directory snapshot before starting v1.4.7.

## Rollback compatibility notes

- Rollback to v1.4.7 after centralized activation requires explicit withdrawal of centralized manifests, route files, private container labels/bindings and ACME ownership before downgrade. Do not leave centralized routes unmanaged.
- Preserve `acme.json` and certificate stores on the main ingress unless intentionally rotating them; never copy ACME account storage to workload servers.
- Maintain a maintenance window for migration/rollback because workers and route reconciliation must not run concurrently with a downgrade.
- Legacy pending-cleanup workloads without trusted `notploy.ingress.*` labels are preserved and require manual confirmation before container removal; do not force-remove by Compose project name.

## Current evidence status

- Real schema upgrade from reconstructed v1.4.7 migrations with fixtures: PASSED (PostgreSQL 16 and 17).
- Real v1.4.7 release artifact startup/upgrade and live rollback against a production-like installation: **NOT EXECUTED / BLOCKED** (no v1.4.7 artifact fixture or disposable production-like stack available in this environment).
