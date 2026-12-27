import {
	boolean,
	index,
	integer,
	jsonb,
	pgTable,
	text,
	timestamp,
	uniqueIndex,
} from "drizzle-orm/pg-core";
import { nanoid } from "nanoid";

/**
 * Instance-wide update preferences.
 *
 * A single row (`id = "singleton"`) is shared by every organization and every
 * instance administrator of the installation. Platform releases are an
 * instance concern, never an organization-scoped preference.
 */
export const instanceUpdateSettings = pgTable("instance_update_settings", {
	id: text("id").primaryKey(),
	channel: text("channel").notNull().default("stable"),
	updatePolicy: text("updatePolicy").notNull().default("notify_only"),
	pinnedVersion: text("pinnedVersion"),
	automaticChecksEnabled: boolean("automaticChecksEnabled")
		.notNull()
		.default(true),
	notificationsEnabled: boolean("notificationsEnabled").notNull().default(true),
	automaticUpdatesEnabled: boolean("automaticUpdatesEnabled")
		.notNull()
		.default(false),
	maintenanceWindow: text("maintenanceWindow"),
	backupBeforeUpdate: boolean("backupBeforeUpdate").notNull().default(true),
	lastCheckedAt: timestamp("lastCheckedAt"),
	lastSuccessfulCheckAt: timestamp("lastSuccessfulCheckAt"),
	nextCheckAt: timestamp("nextCheckAt"),
	createdAt: timestamp("createdAt").notNull().defaultNow(),
	updatedAt: timestamp("updatedAt").notNull().defaultNow(),
});

/**
 * Persistent platform update operation.
 *
 * `activeKey` is `"active"` while the operation is running and `null` once it
 * reached a terminal state. Its unique index makes the "one active update per
 * instance" rule a database guarantee, not a process-local lock.
 */
export const instanceUpdateOperation = pgTable(
	"instance_update_operation",
	{
		id: text("id")
			.primaryKey()
			.$defaultFn(() => nanoid()),
		sourceVersion: text("sourceVersion"),
		targetVersion: text("targetVersion").notNull(),
		sourceImageDigest: text("sourceImageDigest"),
		targetImageDigest: text("targetImageDigest"),
		targetCommitSha: text("targetCommitSha"),
		channel: text("channel").notNull(),
		installationType: text("installationType").notNull().default("unknown"),
		status: text("status").notNull().default("queued"),
		currentStage: text("currentStage").notNull().default("queued"),
		progress: integer("progress"),
		requestedBy: text("requestedBy"),
		backupId: text("backupId"),
		idempotencyKey: text("idempotencyKey"),
		activeKey: text("activeKey"),
		executionOwner: text("executionOwner"),
		leaseUntil: timestamp("leaseUntil"),
		errorCode: text("errorCode"),
		errorMessage: text("errorMessage"),
		startedAt: timestamp("startedAt"),
		completedAt: timestamp("completedAt"),
		createdAt: timestamp("createdAt").notNull().defaultNow(),
		updatedAt: timestamp("updatedAt").notNull().defaultNow(),
	},
	(t) => ({
		activeUnique: uniqueIndex("instance_update_operation_active_unique").on(
			t.activeKey,
		),
		idempotencyUnique: uniqueIndex(
			"instance_update_operation_idempotency_unique",
		).on(t.idempotencyKey),
		createdAtIdx: index("instance_update_operation_createdAt_idx").on(
			t.createdAt,
		),
	}),
);

/** Append-only sanitized lifecycle events for update history and diagnostics. */
export const instanceUpdateEvent = pgTable(
	"instance_update_event",
	{
		id: text("id")
			.primaryKey()
			.$defaultFn(() => nanoid()),
		operationId: text("operationId").notNull(),
		stage: text("stage").notNull(),
		level: text("level").notNull().default("info"),
		message: text("message").notNull(),
		metadata: jsonb("metadata").$type<Record<string, unknown> | null>(),
		createdAt: timestamp("createdAt").notNull().defaultNow(),
	},
	(t) => ({
		operationIdx: index("instance_update_event_operationId_idx").on(
			t.operationId,
			t.createdAt,
		),
	}),
);

export type InstanceUpdateSettings = typeof instanceUpdateSettings.$inferSelect;
export type InstanceUpdateOperation = typeof instanceUpdateOperation.$inferSelect;
export type InstanceUpdateEvent = typeof instanceUpdateEvent.$inferSelect;
