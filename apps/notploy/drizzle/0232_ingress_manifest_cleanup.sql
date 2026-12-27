-- Centralized ingress ownership manifest and durable cleanup lifecycle hardening.
-- Additive and backward compatible. No existing row is deleted or rewritten.

-- Ownership manifest: exact resources owned by one centralized route generation.
CREATE TABLE IF NOT EXISTS "ingress_route_manifest" (
	"id" text PRIMARY KEY NOT NULL,
	"organizationId" text NOT NULL,
	"composeId" text NOT NULL,
	"appName" text NOT NULL,
	"workloadServerId" text,
	"ingressServerId" text,
	"generation" text NOT NULL,
	"file" text NOT NULL,
	"routers" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"services" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"middlewares" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"allocationIds" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"createdAt" text NOT NULL,
	"updatedAt" text NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "ingress_route_manifest_file_generation_unique"
	ON "ingress_route_manifest" ("file", "generation");
CREATE INDEX IF NOT EXISTS "ingress_route_manifest_compose_idx"
	ON "ingress_route_manifest" ("composeId");
CREATE INDEX IF NOT EXISTS "ingress_route_manifest_file_active_idx"
	ON "ingress_route_manifest" ("file", "active");

-- Durable cleanup intent now captures the complete ownership snapshot,
-- a per-generation uniqueness key, lease and fairness timestamps.
ALTER TABLE "ingress_pending_cleanup" ADD COLUMN IF NOT EXISTS "generation" text NOT NULL DEFAULT '';
ALTER TABLE "ingress_pending_cleanup" ADD COLUMN IF NOT EXISTS "file" text;
ALTER TABLE "ingress_pending_cleanup" ADD COLUMN IF NOT EXISTS "routers" jsonb DEFAULT '[]'::jsonb NOT NULL;
ALTER TABLE "ingress_pending_cleanup" ADD COLUMN IF NOT EXISTS "services" jsonb DEFAULT '[]'::jsonb NOT NULL;
ALTER TABLE "ingress_pending_cleanup" ADD COLUMN IF NOT EXISTS "middlewares" jsonb DEFAULT '[]'::jsonb NOT NULL;
ALTER TABLE "ingress_pending_cleanup" ADD COLUMN IF NOT EXISTS "bindingRemoved" boolean DEFAULT false NOT NULL;
ALTER TABLE "ingress_pending_cleanup" ADD COLUMN IF NOT EXISTS "nextRetryAt" text;
ALTER TABLE "ingress_pending_cleanup" ADD COLUMN IF NOT EXISTS "leaseOwner" text;
ALTER TABLE "ingress_pending_cleanup" ADD COLUMN IF NOT EXISTS "leaseUntil" text;
ALTER TABLE "ingress_pending_cleanup" ADD COLUMN IF NOT EXISTS "completedAt" text;

-- Historical pending-cleanup rows created by 0231 receive the empty default.
-- Multiple rows for the same Compose ID would collide on the generation unique
-- index below. Assign a deterministic unique legacy generation instead of
-- deleting or rewriting any cleanup obligation.
UPDATE "ingress_pending_cleanup"
SET "generation" = 'legacy:' || "id"
WHERE "generation" = '' OR "generation" IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS "ingress_pending_cleanup_compose_generation_unique"
	ON "ingress_pending_cleanup" ("composeId", "generation");

-- A workload server cannot be deleted while it still owns reserved private
-- ingress ports (active or pending cleanup). RESTRICT makes the safety rule a
-- database invariant; the API deletes allocations only after verified cleanup.
DO $$
DECLARE
	constraint_name text;
BEGIN
	SELECT conname INTO constraint_name
	FROM pg_constraint
	WHERE conrelid = '"server_port_allocation"'::regclass
		AND contype = 'f'
		AND confrelid = '"server"'::regclass
	LIMIT 1;
	IF constraint_name IS NOT NULL THEN
		EXECUTE format('ALTER TABLE "server_port_allocation" DROP CONSTRAINT %I', constraint_name);
	END IF;
	IF NOT EXISTS (
		SELECT 1 FROM pg_constraint
		WHERE conrelid = '"server_port_allocation"'::regclass
			AND contype = 'f'
			AND confrelid = '"server"'::regclass
			AND confdeltype = 'r'
	) THEN
		ALTER TABLE "server_port_allocation"
			ADD CONSTRAINT "server_port_allocation_serverId_server_fk"
			FOREIGN KEY ("serverId") REFERENCES "server"("serverId")
			ON DELETE RESTRICT ON UPDATE NO ACTION;
	END IF;
END $$;
