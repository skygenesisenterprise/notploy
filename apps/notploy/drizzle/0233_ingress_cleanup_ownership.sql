-- Final v1.4.8 cleanup ownership hardening (additive and backward compatible).
-- Adds the immutable deployment revision used to separate workload lifetimes
-- sharing the same Compose ID and deterministic configuration hash, plus the
-- workload action (delete vs observe) for obsolete-route withdrawals.

ALTER TABLE "ingress_route_manifest"
	ADD COLUMN IF NOT EXISTS "deploymentRevision" text;
ALTER TABLE "ingress_pending_cleanup"
	ADD COLUMN IF NOT EXISTS "deploymentRevision" text;
ALTER TABLE "ingress_pending_cleanup"
	ADD COLUMN IF NOT EXISTS "workloadAction" text NOT NULL DEFAULT 'delete';

-- Repair historical rows on installations where 0232 executed before the
-- legacy generation backfill. Empty generations remain recoverable and unique.
UPDATE "ingress_pending_cleanup"
SET "generation" = 'legacy:' || "id"
WHERE "generation" = '' OR "generation" IS NULL;

-- The managed file path is relative to one ingress server (null = primary
-- instance). Identical names/configurations on two different ingress servers
-- must not conflict, while two deployments owning the same file on the same
-- ingress server must. NULLS NOT DISTINCT makes the null ingress server one
-- concrete scope instead of an unconstrained set of rows.
DROP INDEX IF EXISTS "ingress_route_manifest_file_generation_unique";
CREATE UNIQUE INDEX IF NOT EXISTS "ingress_route_manifest_file_generation_unique"
	ON "ingress_route_manifest" ("ingressServerId", "file", "generation")
	NULLS NOT DISTINCT;

DROP INDEX IF EXISTS "ingress_pending_cleanup_compose_generation_unique";
CREATE UNIQUE INDEX IF NOT EXISTS "ingress_pending_cleanup_compose_generation_unique"
	ON "ingress_pending_cleanup" ("composeId", "generation", "deploymentRevision")
	NULLS NOT DISTINCT;

CREATE INDEX IF NOT EXISTS "ingress_pending_cleanup_due_idx"
	ON "ingress_pending_cleanup" ("nextRetryAt", "attempts");
