import { and, desc, eq, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import { db } from "../../db";
import {
	instanceUpdateEvent,
	instanceUpdateOperation,
	instanceUpdateSettings,
	type InstanceUpdateOperation,
} from "../../db/schema";
import { UpdateManagerError } from "./errors";
import { isPinnedBlocking } from "./policy";
import type {
	InstalledVersion,
	ReleaseChannel,
	UpdateOperationStatus,
	UpdatePreferences,
} from "./types";
import { parseReleaseTag } from "./version";

export const UPDATE_SETTINGS_SINGLETON_ID = "singleton";

export const DEFAULT_UPDATE_PREFERENCES: UpdatePreferences = {
	channel: "stable",
	updatePolicy: "notify_only",
	pinnedVersion: null,
	automaticChecksEnabled: true,
	notificationsEnabled: true,
	automaticUpdatesEnabled: false,
	maintenanceWindow: null,
	backupBeforeUpdate: true,
	lastCheckedAt: null,
	lastSuccessfulCheckAt: null,
	nextCheckAt: null,
};

export const ACTIVE_OPERATION_STATUSES: UpdateOperationStatus[] = [
	"queued",
	"checking",
	"preflight",
	"downloading",
	"verifying",
	"backing_up",
	"migrating",
	"installing",
	"restarting",
	"health_checking",
	"rollback_pending",
	"rolling_back",
];

export const TERMINAL_OPERATION_STATUSES: UpdateOperationStatus[] = [
	"completed",
	"failed",
	"rolled_back",
	"manual_intervention_required",
];

export const isValidTransition = (
	from: UpdateOperationStatus,
	to: UpdateOperationStatus,
): boolean => {
	if (from === to) return true;
	if (TERMINAL_OPERATION_STATUSES.includes(from)) return false;
	const transitions: Partial<Record<UpdateOperationStatus, UpdateOperationStatus[]>> = {
		queued: ["checking", "preflight", "failed", "manual_intervention_required"],
		checking: ["preflight", "failed", "manual_intervention_required"],
		preflight: ["downloading", "failed", "manual_intervention_required"],
		downloading: ["verifying", "failed", "manual_intervention_required"],
		verifying: [
			"backing_up",
			"migrating",
			"installing",
			"failed",
			"manual_intervention_required",
		],
		backing_up: [
			"migrating",
			"installing",
			"failed",
			"manual_intervention_required",
		],
		migrating: ["installing", "failed", "manual_intervention_required"],
		installing: [
			"restarting",
			"health_checking",
			"failed",
			"manual_intervention_required",
		],
		restarting: [
			"health_checking",
			"failed",
			"manual_intervention_required",
		],
		health_checking: [
			"completed",
			"failed",
			"rollback_pending",
			"rolling_back",
			"rolled_back",
			"manual_intervention_required",
		],
		rollback_pending: [
			"rolling_back",
			"failed",
			"manual_intervention_required",
		],
		rolling_back: ["rolled_back", "failed", "manual_intervention_required"],
	};
	return transitions[from]?.includes(to) ?? false;
};

const SECRET_PATTERNS: RegExp[] = [
	/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
	/\b(?:postgres(?:ql)?|mysql|mariadb|mongodb|redis|amqp):\/\/[^\s"'`]+/gi,
	/\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{10,}\b/g,
	/\bgithub_pat_[A-Za-z0-9_]{10,}\b/g,
	/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,
	/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi,
	/\b(?:password|passwd|secret|token|api[_-]?key|private[_-]?key|authorization)\s*[=:]\s*\S+/gi,
	/\bssh-(?:rsa|ed25519|dss)\s+[A-Za-z0-9+/=]{20,}/gi,
];

/** Remove credentials and secrets before storing/displaying diagnostics. */
export const sanitizeUpdateText = (value: string): string => {
	let output = String(value);
	for (const pattern of SECRET_PATTERNS) {
		output = output.replace(pattern, "[redacted]");
	}
	return output.length > 4000 ? `${output.slice(0, 4000)}…` : output;
};

const SECRET_KEY_PATTERN =
	/pass(?:word)?|secret|token|api[_-]?key|private[_-]?key|authorization|credential|database[_-]?url|dsn|cookie/i;

export const sanitizeUpdateMetadata = (
	value: unknown,
	depth = 0,
): Record<string, unknown> | null => {
	if (value === null || value === undefined) return null;
	if (typeof value !== "object" || Array.isArray(value)) return null;
	if (depth > 3) return null;
	const output: Record<string, unknown> = {};
	for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
		if (SECRET_KEY_PATTERN.test(key)) continue;
		if (typeof entry === "string") output[key] = sanitizeUpdateText(entry);
		else if (typeof entry === "number" || typeof entry === "boolean")
			output[key] = entry;
		else if (entry && typeof entry === "object" && !Array.isArray(entry)) {
			const nested = sanitizeUpdateMetadata(entry, depth + 1);
			if (nested) output[key] = nested;
		}
	}
	return Object.keys(output).length > 0 ? output : null;
};

const toIso = (value: Date | string | null | undefined): string | null => {
	if (!value) return null;
	const date = value instanceof Date ? value : new Date(value);
	return Number.isNaN(date.getTime()) ? null : date.toISOString();
};

export const mapUpdatePreferences = (
	row: typeof instanceUpdateSettings.$inferSelect,
): UpdatePreferences => ({
	channel: (row.channel as ReleaseChannel) ?? "stable",
	updatePolicy:
		row.updatePolicy === "manual" ? "manual" : "notify_only",
	pinnedVersion: row.pinnedVersion ?? null,
	automaticChecksEnabled: row.automaticChecksEnabled,
	notificationsEnabled: row.notificationsEnabled,
	automaticUpdatesEnabled: row.automaticUpdatesEnabled,
	maintenanceWindow: row.maintenanceWindow ?? null,
	backupBeforeUpdate: row.backupBeforeUpdate,
	lastCheckedAt: toIso(row.lastCheckedAt),
	lastSuccessfulCheckAt: toIso(row.lastSuccessfulCheckAt),
	nextCheckAt: toIso(row.nextCheckAt),
});

export const getUpdatePreferences = async (): Promise<UpdatePreferences> => {
	await db
		.insert(instanceUpdateSettings)
		.values({ id: UPDATE_SETTINGS_SINGLETON_ID })
		.onConflictDoNothing();
	const row = await db.query.instanceUpdateSettings.findFirst({
		where: eq(instanceUpdateSettings.id, UPDATE_SETTINGS_SINGLETON_ID),
	});
	if (!row) return { ...DEFAULT_UPDATE_PREFERENCES };
	return mapUpdatePreferences(row);
};

export interface UpdatePreferencesPatch {
	channel?: ReleaseChannel;
	updatePolicy?: "manual" | "notify_only";
	pinnedVersion?: string | null;
	automaticChecksEnabled?: boolean;
	notificationsEnabled?: boolean;
	automaticUpdatesEnabled?: boolean;
	maintenanceWindow?: string | null;
	backupBeforeUpdate?: boolean;
}

export const updateUpdatePreferences = async (
	patch: UpdatePreferencesPatch,
): Promise<UpdatePreferences> => {
	await getUpdatePreferences();
	const set: Partial<typeof instanceUpdateSettings.$inferInsert> = {
		updatedAt: new Date(),
	};
	if (patch.channel !== undefined) set.channel = patch.channel;
	if (patch.updatePolicy !== undefined) set.updatePolicy = patch.updatePolicy;
	if (patch.pinnedVersion !== undefined) {
		if (patch.pinnedVersion === null || patch.pinnedVersion === "") {
			set.pinnedVersion = null;
		} else {
			const parsed = parseReleaseTag(patch.pinnedVersion);
			if (!parsed) {
				throw new UpdateManagerError(
					"UPDATE_UNSAFE_INPUT",
					"Cannot pin an invalid version.",
				);
			}
			set.pinnedVersion = parsed.tag;
		}
	}
	if (patch.automaticChecksEnabled !== undefined)
		set.automaticChecksEnabled = patch.automaticChecksEnabled;
	if (patch.notificationsEnabled !== undefined)
		set.notificationsEnabled = patch.notificationsEnabled;
	if (patch.automaticUpdatesEnabled !== undefined)
		set.automaticUpdatesEnabled = patch.automaticUpdatesEnabled;
	if (patch.maintenanceWindow !== undefined)
		set.maintenanceWindow = patch.maintenanceWindow;
	if (patch.backupBeforeUpdate !== undefined)
		set.backupBeforeUpdate = patch.backupBeforeUpdate;
	await db
		.update(instanceUpdateSettings)
		.set(set)
		.where(eq(instanceUpdateSettings.id, UPDATE_SETTINGS_SINGLETON_ID));
	return getUpdatePreferences();
};

export const recordUpdateCheck = async (
	success: boolean,
): Promise<void> => {
	await getUpdatePreferences();
	const now = new Date();
	await db
		.update(instanceUpdateSettings)
		.set({
			lastCheckedAt: now,
			...(success ? { lastSuccessfulCheckAt: now } : {}),
			updatedAt: now,
		})
		.where(eq(instanceUpdateSettings.id, UPDATE_SETTINGS_SINGLETON_ID));
};

export const appendUpdateEvent = async (input: {
	operationId: string;
	stage: string;
	level?: "info" | "warning" | "error" | "success";
	message: string;
	metadata?: Record<string, unknown> | null;
}) => {
	const [event] = await db
		.insert(instanceUpdateEvent)
		.values({
			operationId: input.operationId,
			stage: input.stage,
			level: input.level ?? "info",
			message: sanitizeUpdateText(input.message),
			metadata: sanitizeUpdateMetadata(input.metadata),
		})
		.returning();
	return event;
};

export interface CreateOperationInput {
	targetVersion: string;
	targetTag: string;
	targetImageDigest?: string | null;
	targetCommitSha?: string | null;
	channel: ReleaseChannel;
	installationType: string;
	sourceVersion?: string | null;
	sourceImageDigest?: string | null;
	requestedBy?: string | null;
	idempotencyKey?: string | null;
	/** Explicit administrator acknowledgment after a manual-recovery operation. */
	manualRecoveryAcknowledged?: boolean;
}

const isUniqueViolation = (error: unknown): boolean => {
	const candidate = error as { code?: string; cause?: { code?: string } };
	return candidate?.code === "23505" || candidate?.cause?.code === "23505";
};

export const getActiveUpdateOperation =
	async (): Promise<InstanceUpdateOperation | null> => {
		const [row] = await db
			.select()
			.from(instanceUpdateOperation)
			.where(eq(instanceUpdateOperation.activeKey, "active"))
			.orderBy(desc(instanceUpdateOperation.createdAt))
			.limit(1);
		return row ?? null;
	};

export const getUpdateOperationById = async (
	id: string,
): Promise<InstanceUpdateOperation | null> => {
	const [row] = await db
		.select()
		.from(instanceUpdateOperation)
		.where(eq(instanceUpdateOperation.id, id))
		.limit(1);
	return row ?? null;
};

export const createUpdateOperation = async (
	input: CreateOperationInput,
): Promise<InstanceUpdateOperation> => {
	if (input.idempotencyKey) {
		const existing = await db
			.select()
			.from(instanceUpdateOperation)
			.where(eq(instanceUpdateOperation.idempotencyKey, input.idempotencyKey))
			.limit(1);
		if (existing[0]) return existing[0];
	}
	const active = await getActiveUpdateOperation();
	if (active) {
		throw new UpdateManagerError(
			"UPDATE_ALREADY_RUNNING",
			"Another platform update operation is already running.",
			{ operationId: active.id },
		);
	}
	if (!input.manualRecoveryAcknowledged) {
		const [latest] = await db
			.select()
			.from(instanceUpdateOperation)
			.orderBy(desc(instanceUpdateOperation.createdAt))
			.limit(1);
		if (latest?.status === "manual_intervention_required") {
			throw new UpdateManagerError(
				"UPDATE_RECOVERY_REQUIRED",
				"The previous update requires manual verification before another installation can start.",
				{ operationId: latest.id },
			);
		}
	}
	try {
		const rows = await db
			.insert(instanceUpdateOperation)
			.values({
				targetVersion: input.targetVersion,
				targetImageDigest: input.targetImageDigest ?? null,
				targetCommitSha: input.targetCommitSha ?? null,
				channel: input.channel,
				installationType: input.installationType,
				sourceVersion: input.sourceVersion ?? null,
				sourceImageDigest: input.sourceImageDigest ?? null,
				requestedBy: input.requestedBy ?? null,
				idempotencyKey: input.idempotencyKey ?? null,
				activeKey: "active",
				status: "queued",
				currentStage: "queued",
				startedAt: new Date(),
			})
			.returning();
		const created = rows[0];
		if (!created) {
			throw new Error("Could not persist the update operation.");
		}
		await appendUpdateEvent({
			operationId: created.id,
			stage: "queued",
			message: `Update ${input.sourceVersion ?? "unknown"} → ${input.targetVersion} requested.`,
			metadata: {
				channel: input.channel,
				installationType: input.installationType,
				targetTag: input.targetTag,
			},
		});
		return created;
	} catch (error) {
		if (isUniqueViolation(error)) {
			if (input.idempotencyKey) {
				const existing = await db
					.select()
					.from(instanceUpdateOperation)
					.where(eq(instanceUpdateOperation.idempotencyKey, input.idempotencyKey))
					.limit(1);
				if (existing[0]) return existing[0];
			}
			const running = await getActiveUpdateOperation();
			throw new UpdateManagerError(
				"UPDATE_ALREADY_RUNNING",
				"Another platform update operation is already running.",
				running ? { operationId: running.id } : undefined,
			);
		}
		throw error;
	}
};

export interface TransitionInput {
	id: string;
	owner?: string | null;
	expectedStatuses?: UpdateOperationStatus[];
	next: UpdateOperationStatus;
	stage?: string;
	message?: string;
	level?: "info" | "warning" | "error" | "success";
	metadata?: Record<string, unknown> | null;
	patch?: Partial<typeof instanceUpdateOperation.$inferInsert>;
}

export const transitionUpdateOperation = async (
	input: TransitionInput,
): Promise<InstanceUpdateOperation> => {
	const current = await getUpdateOperationById(input.id);
	if (!current) {
		throw new UpdateManagerError(
			"UPDATE_RELEASE_NOT_FOUND",
			"Update operation not found.",
		);
	}
	if (input.owner && current.executionOwner && current.executionOwner !== input.owner) {
		throw new UpdateManagerError(
			"UPDATE_ALREADY_RUNNING",
			"Another executor owns this update operation.",
		);
	}
	if (
		input.expectedStatuses &&
		!input.expectedStatuses.includes(current.status as UpdateOperationStatus)
	) {
		throw new UpdateManagerError(
			"UPDATE_RECOVERY_REQUIRED",
			`Unexpected operation state '${current.status}' while moving to '${input.next}'.`,
		);
	}
	if (
		!isValidTransition(
			current.status as UpdateOperationStatus,
			input.next,
		)
	) {
		throw new UpdateManagerError(
			"UPDATE_RECOVERY_REQUIRED",
			`Invalid update state transition: ${current.status} → ${input.next}.`,
		);
	}
	const now = new Date();
	const terminal = TERMINAL_OPERATION_STATUSES.includes(input.next);
	const set: Partial<typeof instanceUpdateOperation.$inferInsert> = {
		status: input.next,
		currentStage: input.stage ?? input.next,
		updatedAt: now,
		...(terminal ? { activeKey: null, completedAt: now } : {}),
		...(input.next === "failed" || input.next === "manual_intervention_required"
			? {}
			: { errorCode: null, errorMessage: null }),
		...input.patch,
	};
	if (set.errorMessage) {
		set.errorMessage = sanitizeUpdateText(set.errorMessage);
	}
	// Optimistic concurrency: only move if the status (and owner, when set) is
	// still what we read. A stale worker or duplicate executor cannot advance it.
	const conditions = [
		eq(instanceUpdateOperation.id, input.id),
		eq(
			instanceUpdateOperation.status,
			current.status,
		),
	];
	if (input.owner) {
		conditions.push(
			or(
				isNull(instanceUpdateOperation.executionOwner),
				eq(instanceUpdateOperation.executionOwner, input.owner),
			)!,
		);
	}
	const [updated] = await db
		.update(instanceUpdateOperation)
		.set(set)
		.where(and(...conditions))
		.returning();
	if (!updated) {
		throw new UpdateManagerError(
			"UPDATE_ALREADY_RUNNING",
			"The update operation was modified by another executor.",
		);
	}
	if (input.message) {
		await appendUpdateEvent({
			operationId: input.id,
			stage: input.stage ?? input.next,
			level: input.level ?? (input.next === "failed" ? "error" : "info"),
			message: input.message,
			metadata: input.metadata,
		});
	}
	if (!updated) {
		throw new UpdateManagerError(
			"UPDATE_ALREADY_RUNNING",
			"The update operation was modified by another executor.",
		);
	}
	return updated;
};

export const claimUpdateOperationLease = async (
	id: string,
	owner: string,
	leaseMs: number,
): Promise<InstanceUpdateOperation | null> => {
	const now = new Date();
	const leaseUntil = new Date(now.getTime() + leaseMs);
	const [claimed] = await db
		.update(instanceUpdateOperation)
		.set({ executionOwner: owner, leaseUntil, updatedAt: now })
		.where(
			and(
				eq(instanceUpdateOperation.id, id),
				eq(instanceUpdateOperation.activeKey, "active"),
				or(
					isNull(instanceUpdateOperation.executionOwner),
					eq(instanceUpdateOperation.executionOwner, owner),
					isNull(instanceUpdateOperation.leaseUntil),
					lt(instanceUpdateOperation.leaseUntil, now),
				)!,
			),
		)
		.returning();
	return claimed ?? null;
};

export const renewUpdateOperationLease = async (
	id: string,
	owner: string,
	leaseMs: number,
): Promise<boolean> => {
	const now = new Date();
	const [updated] = await db
		.update(instanceUpdateOperation)
		.set({ leaseUntil: new Date(now.getTime() + leaseMs), updatedAt: now })
		.where(
			and(
				eq(instanceUpdateOperation.id, id),
				eq(instanceUpdateOperation.executionOwner, owner),
				eq(instanceUpdateOperation.activeKey, "active"),
			),
		)
		.returning({ id: instanceUpdateOperation.id });
	return Boolean(updated);
};

/**
 * Reconciles operations left behind by a crashed or restarted process: once the
 * lease is expired the operation is moved to `manual_intervention_required` so
 * it stays visible in history and recovery guidance is shown. It is never
 * silently reported as successful.
 */
/**
 * Reconciles operations whose executor lease expired while no executor was
 * renewing it. Before deciding, the actual platform services are inspected:
 * a verified target or unchanged source can be closed safely; an ambiguous or
 * partial infrastructure state is preserved as `manual_intervention_required`.
 * An operation with a valid lease is never touched, even if the API restarted.
 */
export const reconcileStaleUpdateOperations = async (
	now: Date = new Date(),
	options: {
		inspect?: (
			operation: InstanceUpdateOperation,
			services: string[],
		) => Promise<{
			status:
				| "completed"
				| "rolled_back"
				| "failed"
				| "manual_intervention_required";
			detail: string;
			metadata?: Record<string, unknown> | null;
		}>;
	} = {},
): Promise<InstanceUpdateOperation[]> => {
	const stale = await db
		.select()
		.from(instanceUpdateOperation)
		.where(
			and(
				eq(instanceUpdateOperation.activeKey, "active"),
				isNotNull(instanceUpdateOperation.leaseUntil),
				lt(instanceUpdateOperation.leaseUntil, now),
			),
		);
	const reconciled: InstanceUpdateOperation[] = [];
	for (const operation of stale) {
		const events = await db
			.select()
			.from(instanceUpdateEvent)
			.where(eq(instanceUpdateEvent.operationId, operation.id));
		const installingEvent = [...events]
			.reverse()
			.find(
				(event) =>
					event.stage === "installing" &&
					Array.isArray((event.metadata as { services?: unknown } | null)?.services),
			);
		const recordedServices = (
			installingEvent?.metadata as { services?: unknown } | null | undefined
		)?.services;
		const services = Array.isArray(recordedServices)
			? recordedServices.filter(
					(item): item is string =>
						typeof item === "string" &&
						(item === "notploy" || item === "notploy-api"),
				)
			: ["notploy", "notploy-api"];
		let assessment: {
			status:
				| "completed"
				| "rolled_back"
				| "failed"
				| "manual_intervention_required";
			detail: string;
			metadata?: Record<string, unknown> | null;
		};
		if (options.inspect) {
			assessment = await options.inspect(operation, services);
		} else {
			try {
				const { assessStaleUpdateOperation } = await import(
					"./recovery-inspect"
				);
				assessment = await assessStaleUpdateOperation(operation, services);
			} catch (error) {
				assessment = {
					status: "manual_intervention_required",
					detail: `Could not inspect the platform state after the executor lease expired: ${
						error instanceof Error ? error.message : String(error)
					}`,
				};
			}
		}
		const nextStatus = assessment.status;
		const errorCode =
			nextStatus === "completed" ? null : "UPDATE_RECOVERY_REQUIRED";
		const [updated] = await db
			.update(instanceUpdateOperation)
			.set({
				status: nextStatus,
				currentStage: operation.currentStage,
				activeKey: null,
				executionOwner: null,
				leaseUntil: null,
				completedAt: now,
				updatedAt: now,
				errorCode,
				errorMessage: sanitizeUpdateText(assessment.detail),
			})
			.where(
				and(
					eq(instanceUpdateOperation.id, operation.id),
					eq(instanceUpdateOperation.activeKey, "active"),
					eq(instanceUpdateOperation.status, operation.status),
				),
			)
			.returning();
		if (updated) {
			await appendUpdateEvent({
				operationId: operation.id,
				stage: operation.currentStage,
				level:
					nextStatus === "completed" || nextStatus === "rolled_back"
						? "warning"
						: "error",
				message:
					nextStatus === "completed"
						? `Executor lease expired, but all platform services were verified on the target release: ${assessment.detail}`
						: nextStatus === "rolled_back"
							? `Executor lease expired after Docker rolled back the platform: ${assessment.detail}`
							: nextStatus === "failed"
								? `Executor lease expired before completion; the platform remains on the source release: ${assessment.detail}`
								: `The update executor lease expired and the platform state requires manual verification: ${assessment.detail}`,
				metadata: {
					previousStatus: operation.status,
					...assessment.metadata,
				},
			});
			reconciled.push(updated);
		}
	}
	return reconciled;
};

export const listUpdateHistory = async (
	limit = 20,
): Promise<InstanceUpdateOperation[]> => {
	const bounded = Math.min(Math.max(limit, 1), 100);
	return db
		.select()
		.from(instanceUpdateOperation)
		.orderBy(desc(instanceUpdateOperation.createdAt))
		.limit(bounded);
};

export const listUpdateOperationEvents = async (
	operationId: string,
	limit = 200,
) => {
	const bounded = Math.min(Math.max(limit, 1), 500);
	return db
		.select()
		.from(instanceUpdateEvent)
		.where(eq(instanceUpdateEvent.operationId, operationId))
		.orderBy(instanceUpdateEvent.createdAt)
		.limit(bounded);
};

export const isVersionPinnedFor = (
	preferences: Pick<UpdatePreferences, "pinnedVersion">,
	targetVersion: string,
	currentVersion: string | null,
) => isPinnedBlocking(preferences, targetVersion, currentVersion);

export const countActiveOperations = async (): Promise<number> => {
	const [row] = await db
		.select({ count: sql<number>`count(*)::int` })
		.from(instanceUpdateOperation)
		.where(eq(instanceUpdateOperation.activeKey, "active"));
	return Number(row?.count ?? 0);
};
