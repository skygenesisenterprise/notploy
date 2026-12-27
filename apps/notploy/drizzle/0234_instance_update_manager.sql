-- Update Manager 2.0: instance-wide update settings, persistent operations and
-- sanitized lifecycle events. Additive and backward compatible.
CREATE TABLE IF NOT EXISTS "instance_update_settings" (
	"id" text PRIMARY KEY NOT NULL,
	"channel" text DEFAULT 'stable' NOT NULL,
	"updatePolicy" text DEFAULT 'notify_only' NOT NULL,
	"pinnedVersion" text,
	"automaticChecksEnabled" boolean DEFAULT true NOT NULL,
	"notificationsEnabled" boolean DEFAULT true NOT NULL,
	"automaticUpdatesEnabled" boolean DEFAULT false NOT NULL,
	"maintenanceWindow" text,
	"backupBeforeUpdate" boolean DEFAULT true NOT NULL,
	"lastCheckedAt" timestamp,
	"lastSuccessfulCheckAt" timestamp,
	"nextCheckAt" timestamp,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "instance_update_operation" (
	"id" text PRIMARY KEY NOT NULL,
	"sourceVersion" text,
	"targetVersion" text NOT NULL,
	"sourceImageDigest" text,
	"targetImageDigest" text,
	"targetCommitSha" text,
	"channel" text NOT NULL,
	"installationType" text DEFAULT 'unknown' NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"currentStage" text DEFAULT 'queued' NOT NULL,
	"progress" integer,
	"requestedBy" text,
	"backupId" text,
	"idempotencyKey" text,
	"activeKey" text,
	"executionOwner" text,
	"leaseUntil" timestamp,
	"errorCode" text,
	"errorMessage" text,
	"startedAt" timestamp,
	"completedAt" timestamp,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp DEFAULT now() NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "instance_update_operation_active_unique"
	ON "instance_update_operation" ("activeKey");
CREATE UNIQUE INDEX IF NOT EXISTS "instance_update_operation_idempotency_unique"
	ON "instance_update_operation" ("idempotencyKey");
CREATE INDEX IF NOT EXISTS "instance_update_operation_createdAt_idx"
	ON "instance_update_operation" ("createdAt");

CREATE TABLE IF NOT EXISTS "instance_update_event" (
	"id" text PRIMARY KEY NOT NULL,
	"operationId" text NOT NULL,
	"stage" text NOT NULL,
	"level" text DEFAULT 'info' NOT NULL,
	"message" text NOT NULL,
	"metadata" jsonb,
	"createdAt" timestamp DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "instance_update_event_operationId_idx"
	ON "instance_update_event" ("operationId", "createdAt");

-- Stable defaults for existing installations: never auto-enroll into a
-- prerelease channel and never enable unattended platform upgrades.
INSERT INTO "instance_update_settings" ("id", "channel", "updatePolicy", "automaticUpdatesEnabled")
VALUES ('singleton', 'stable', 'notify_only', false)
ON CONFLICT ("id") DO NOTHING;
