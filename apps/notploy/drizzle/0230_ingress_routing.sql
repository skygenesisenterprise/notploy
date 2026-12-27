-- Centralized ingress & remote compose routing (additive, backward compatible).
ALTER TABLE "server" ADD COLUMN IF NOT EXISTS "ingressMode" text NOT NULL DEFAULT 'distributed';
ALTER TABLE "server" ADD COLUMN IF NOT EXISTS "ingressServerId" text;
ALTER TABLE "server" ADD COLUMN IF NOT EXISTS "privateRoutingAddress" text;
ALTER TABLE "server" ADD COLUMN IF NOT EXISTS "networkTransport" text NOT NULL DEFAULT 'private-network';
ALTER TABLE "server" ADD COLUMN IF NOT EXISTS "portAllocationRangeStart" integer NOT NULL DEFAULT 32000;
ALTER TABLE "server" ADD COLUMN IF NOT EXISTS "portAllocationRangeEnd" integer NOT NULL DEFAULT 32999;

ALTER TABLE "domain" ADD COLUMN IF NOT EXISTS "ingressServerId" text;
ALTER TABLE "domain" ADD COLUMN IF NOT EXISTS "upstreamUrl" text;

CREATE TABLE IF NOT EXISTS "server_port_allocation" (
	"id" text PRIMARY KEY NOT NULL,
	"organizationId" text NOT NULL,
	"serverId" text NOT NULL REFERENCES "server"("serverId") ON DELETE CASCADE,
	"composeId" text REFERENCES "compose"("composeId") ON DELETE CASCADE,
	"serviceName" text NOT NULL,
	"containerPort" integer NOT NULL,
	"allocatedPort" integer NOT NULL,
	"protocol" text NOT NULL DEFAULT 'tcp',
	"createdAt" text NOT NULL,
	"updatedAt" text NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "server_port_allocation_port_unique"
	ON "server_port_allocation" ("serverId", "allocatedPort", "protocol");
CREATE UNIQUE INDEX IF NOT EXISTS "server_port_allocation_service_unique"
	ON "server_port_allocation" ("composeId", "serviceName", "containerPort", "protocol");
