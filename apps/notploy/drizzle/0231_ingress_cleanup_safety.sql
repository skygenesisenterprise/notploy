-- Centralized ingress hardening: durable cleanup tombstones and safe allocation retention.
-- Additive and backward compatible.
ALTER TABLE "server_port_allocation"
	ADD COLUMN IF NOT EXISTS "pendingCleanup" boolean NOT NULL DEFAULT false;

ALTER TABLE "compose" ADD COLUMN IF NOT EXISTS "ingressStatus" text NOT NULL DEFAULT 'not_applicable';
ALTER TABLE "compose" ADD COLUMN IF NOT EXISTS "ingressError" text;

-- Preserve allocations when a Compose row is deleted before ingress cleanup can complete.
-- The allocation is retained (and its port stays reserved) until the pending cleanup succeeds.
DO $$
DECLARE
	constraint_name text;
BEGIN
	SELECT conname INTO constraint_name
	FROM pg_constraint
	WHERE conrelid = '"server_port_allocation"'::regclass
		AND contype = 'f'
		AND confrelid = '"compose"'::regclass
	LIMIT 1;
	IF constraint_name IS NOT NULL THEN
		EXECUTE format('ALTER TABLE "server_port_allocation" DROP CONSTRAINT %I', constraint_name);
	END IF;
	IF NOT EXISTS (
		SELECT 1 FROM pg_constraint
		WHERE conrelid = '"server_port_allocation"'::regclass
			AND contype = 'f'
			AND confrelid = '"compose"'::regclass
	) THEN
		ALTER TABLE "server_port_allocation"
			ADD CONSTRAINT "server_port_allocation_composeId_compose_fk"
			FOREIGN KEY ("composeId") REFERENCES "compose"("composeId")
			ON DELETE SET NULL ON UPDATE NO ACTION;
	END IF;
END $$;

CREATE TABLE IF NOT EXISTS "ingress_pending_cleanup" (
	"id" text PRIMARY KEY NOT NULL,
	"organizationId" text NOT NULL,
	"composeId" text NOT NULL,
	"appName" text NOT NULL,
	"ingressServerId" text,
	"workloadServerId" text,
	"allocationIds" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"lastError" text,
	"createdAt" text NOT NULL,
	"updatedAt" text NOT NULL
);
