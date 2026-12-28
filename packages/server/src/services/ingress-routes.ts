import { randomUUID } from "node:crypto";
import { db } from "@notploy/server/db";
import {
	compose as composeTable,
	ingressPendingCleanup,
	ingressRouteManifest,
	serverPortAllocation,
} from "@notploy/server/db/schema";
import {
	and,
	asc,
	eq,
	gt,
	inArray,
	isNull,
	lt,
	lte,
	or,
	sql,
} from "drizzle-orm";
import {
	type CentralizedIngressStatus,
	type CentralizedOwnershipManifest,
	captureCentralizedOwnership,
	centralizedComposeFileName,
	deactivateCentralizedManifests,
	latestComposeDeploymentRevision,
	loadActiveCentralizedManifest,
	publishCentralizedComposeRoutes,
	removeCentralizedComposeRoutes,
	removeCentralizedIngressOwnership,
} from "../utils/traefik/centralized";
import {
	IngressError,
	isCentralizedIngress,
	resolveIngressTarget,
} from "./ingress";
import {
	markComposeAllocationsPendingCleanup,
	releaseComposeAllocations,
} from "./port-allocation";

const loadComposeForIngress = async (composeId: string) => {
	const row = await db.query.compose.findFirst({
		where: (table: any, { eq: eqFn }: any) => eqFn(table.composeId, composeId),
		with: {
			domains: true,
			environment: {
				with: { project: { columns: { organizationId: true } } },
			},
		},
	});
	if (!row) return null;
	const organizationId = (row as any)?.environment?.project?.organizationId as
		| string
		| undefined;
	return { compose: row as any, organizationId: organizationId ?? null };
};

/**
 * Reject centralized ingress for unsupported workload types before any remote
 * deployment starts. Distributed Swarm remains available.
 */
export async function assertCentralizedComposeSupported(compose: {
	composeId: string;
	serverId?: string | null;
	composeType?: string | null;
	appName?: string;
}): Promise<void> {
	if (!compose.serverId) return;
	if (!compose.composeType || compose.composeType === "docker-compose") return;
	let organizationId: string | null = null;
	try {
		const loaded = await loadComposeForIngress(compose.composeId);
		organizationId = loaded?.organizationId ?? null;
	} catch {
		organizationId = null;
	}
	if (!organizationId) return;
	const target = await resolveIngressTarget({
		organizationId,
		workloadServerId: compose.serverId,
	});
	if (isCentralizedIngress(target)) {
		throw new IngressError(
			"CENTRALIZED_SWARM_UNSUPPORTED",
			`Centralized ingress is not supported for Docker Swarm workloads (${compose.appName ?? compose.composeId}). Use Docker Compose or distributed ingress.`,
			compose.serverId,
		);
	}
}

/**
 * v1.4.8 supports no automatic workload migration. Reject server changes
 * while centralized ingress resources or pending cleanup exist for a Compose.
 */
export async function assertComposeServerChangeAllowed(input: {
	composeId: string;
	currentServerId?: string | null;
	nextServerId?: string | null;
}): Promise<void> {
	if ((input.currentServerId ?? null) === (input.nextServerId ?? null)) return;
	const [allocations, manifest, pending] = await Promise.all([
		db
			.select({ id: serverPortAllocation.id })
			.from(serverPortAllocation)
			.where(eq(serverPortAllocation.composeId, input.composeId))
			.limit(1),
		loadActiveCentralizedManifest({ composeId: input.composeId }),
		db
			.select({ id: ingressPendingCleanup.id })
			.from(ingressPendingCleanup)
			.where(eq(ingressPendingCleanup.composeId, input.composeId))
			.limit(1),
	]);
	if (allocations.length || manifest || pending.length) {
		throw new IngressError(
			"INGRESS_MODE_UNSUPPORTED",
			"INGRESS_MIGRATION_REQUIRED: This Compose still has centralized route ownership or reserved private ports. Remove its domains and complete ingress cleanup (or delete and redeploy it) before changing the workload server.",
			input.nextServerId ?? null,
		);
	}
}

export interface SyncComposeIngressResult {
	synced: boolean;
	status: CentralizedIngressStatus;
	runtimeVerified: boolean;
	ingressServerId?: string | null;
	error?: string | null;
	redeployRequiredServices: string[];
}

export async function persistComposeIngressStatus(
	composeId: string,
	status: CentralizedIngressStatus | "pending_cleanup" | "deleting",
	error?: string | null,
): Promise<void> {
	await db
		.update(composeTable)
		.set({ ingressStatus: status, ingressError: error ?? null })
		.where(eq(composeTable.composeId, composeId));
}

const describeDiagnostics = (
	diagnostics: Array<{ code: string; detail?: string }>,
): string | null =>
	diagnostics.length
		? diagnostics
				.map((item) =>
					item.detail ? `${item.code}: ${item.detail}` : item.code,
				)
				.join("; ")
		: null;

/**
 * Resolve the ingress target for a Compose and publish its centralized routes
 * when the effective ingress is a different server. Published state is only
 * "active" when runtime verification succeeded; otherwise it stays "pending"
 * or "degraded". Errors are persisted as degraded before being rethrown.
 */
export async function syncComposeIngressRoutes(
	composeId: string,
): Promise<SyncComposeIngressResult> {
	const loaded = await loadComposeForIngress(composeId);
	const notApplicable: SyncComposeIngressResult = {
		synced: false,
		status: "not_applicable",
		runtimeVerified: false,
		error: null,
		redeployRequiredServices: [],
	};
	if (!loaded) return notApplicable;
	const { compose, organizationId } = loaded;
	if (!organizationId || !compose.serverId) return notApplicable;
	if (!compose.domains?.length && compose.ingressStatus === "not_applicable" &&
		!(await loadActiveCentralizedManifest({ composeId }))) return notApplicable;
	let target: Awaited<ReturnType<typeof resolveIngressTarget>>;
	try {
		target = await resolveIngressTarget({
			organizationId,
			composeType: compose.composeType,
			workloadServerId: compose.serverId,
		});
	} catch (error) {
		const message = error instanceof Error ? error.message : "unknown error";
		await persistComposeIngressStatus(composeId, "degraded", message).catch(
			() => undefined,
		);
		throw error;
	}
	if (!isCentralizedIngress(target)) {
		return {
			...notApplicable,
			ingressServerId: target.ingressServerId,
		};
	}
	try {
		const result = await publishCentralizedComposeRoutes({
			compose,
			domains: compose.domains ?? [],
			organizationId,
		});
		const error = describeDiagnostics(result.diagnostics);
		await persistComposeIngressStatus(composeId, result.status, error);
		return {
			synced: result.status !== "not_applicable",
			status: result.status,
			runtimeVerified: result.runtimeVerified,
			ingressServerId: result.ingressServerId,
			error,
			redeployRequiredServices: result.redeployRequiredServices,
		};
	} catch (error) {
		const message = error instanceof Error ? error.message : "unknown error";
		await persistComposeIngressStatus(composeId, "degraded", message).catch(
			() => undefined,
		);
		throw error;
	}
}

/**
 * Domain-level hook used by domain create/update/toggle/delete. It only
 * touches centralized ingress; distributed routes stay Docker labels updated on
 * the next deployment. Failures are persisted as degraded ingress state.
 */
export async function syncDomainIngressRoute(domain: {
	composeId?: string | null;
}): Promise<void> {
	if (!domain.composeId) return;
	try {
		await syncComposeIngressRoutes(domain.composeId);
	} catch (error) {
		await persistComposeIngressStatus(
			domain.composeId,
			"degraded",
			error instanceof Error ? error.message : "unknown error",
		).catch(() => undefined);
		console.warn(
			"Centralized ingress route sync failed",
			error instanceof Error ? error.message : "unknown error",
		);
	}
}

const rawIngressServerId = async (
	workloadServerId: string,
): Promise<string | null> => {
	try {
		const row = await db.query.server.findFirst({
			where: (table: any, { eq: eqFn }: any) =>
				eqFn(table.serverId, workloadServerId),
			columns: { ingressServerId: true },
		});
		return (row as any)?.ingressServerId ?? null;
	} catch {
		return null;
	}
};

const retryAt = (attempts: number): string => {
	const delaySeconds = Math.min(300, 15 * 2 ** Math.max(0, attempts - 1));
	return new Date(Date.now() + delaySeconds * 1000).toISOString();
};

const errorMessage = (error: unknown): string =>
	error instanceof Error ? error.message : String(error ?? "unknown error");

/**
 * Persist durable cleanup intent before any external operation. A persistence
 * failure is thrown so the caller never finalizes a destructive database
 * deletion that it cannot recover from.
 */
const recordPendingCleanup = async (input: {
	organizationId: string;
	composeId: string;
	appName: string;
	ingressServerId: string | null;
	workloadServerId: string | null;
	ownership: CentralizedOwnershipManifest;
	allocationIds: string[];
	error?: unknown;
}): Promise<void> => {
	const now = new Date().toISOString();
	const { ownership } = input;
	const deploymentRevision = ownership.deploymentRevision ?? null;
	await db
		.insert(ingressPendingCleanup)
		.values({
			organizationId: input.organizationId,
			composeId: input.composeId,
			appName: input.appName,
			ingressServerId: input.ingressServerId,
			workloadServerId: input.workloadServerId,
			generation: ownership.generation,
			deploymentRevision,
			workloadAction: "delete",
			file: ownership.file,
			routers: ownership.routers,
			services: ownership.services,
			middlewares: ownership.middlewares,
			allocationIds: input.allocationIds,
			bindingRemoved: false,
			attempts: 0,
			lastError: input.error ? errorMessage(input.error) : null,
			nextRetryAt: null,
			leaseOwner: null,
			leaseUntil: null,
			createdAt: now,
			updatedAt: now,
		})
		.onConflictDoUpdate({
			target: [
				ingressPendingCleanup.composeId,
				ingressPendingCleanup.generation,
				ingressPendingCleanup.deploymentRevision,
			],
			set: {
				organizationId: input.organizationId,
				appName: input.appName,
				ingressServerId: input.ingressServerId,
				workloadServerId: input.workloadServerId,
				workloadAction: "delete",
				file: ownership.file,
				routers: ownership.routers,
				services: ownership.services,
				middlewares: ownership.middlewares,
				allocationIds: input.allocationIds,
				lastError: input.error ? errorMessage(input.error) : null,
				bindingRemoved: false,
				leaseOwner: null,
				leaseUntil: null,
				updatedAt: now,
			},
		});
};

export interface CleanupFinalizationGuard {
	organizationId?: string | null;
	composeId: string;
	generation: string;
	deploymentRevision?: string | null;
	ingressServerId?: string | null;
	workloadServerId?: string | null;
	file?: string | null;
	workloadAction?: "delete" | "observe";
	allocationIds: string[];
	ownershipVerified: boolean;
	generationVerified: boolean;
	routeRemovalVerified: boolean;
	workloadBindingRemovalVerified: boolean;
	allocationOwnershipVerified: boolean;
	activeReferences?: boolean;
	lease?: { id: string; owner: string } | null;
}

/**
 * Single finalization invariant shared by the immediate cleanup path and the
 * durable reconciliation retry path. All values must come from authoritative
 * persisted state or runtime observations, never from untrusted callers.
 */
export const canFinalizePendingCleanup = (
	guard: CleanupFinalizationGuard,
): boolean => {
	const workloadBindingOk =
		guard.workloadAction === "observe" ||
		guard.workloadBindingRemovalVerified;
	return Boolean(
		guard.ownershipVerified &&
			guard.generationVerified &&
			guard.routeRemovalVerified &&
			workloadBindingOk &&
			guard.allocationOwnershipVerified &&
			!guard.activeReferences,
	);
};

const conditionalColumn = (column: any, value: string | null) =>
	value === null ? isNull(column) : eq(column, value);

const finalizePendingCleanup = async (
	input: CleanupFinalizationGuard,
): Promise<{ finalized: boolean; reason?: string; affectedAllocations: number }> => {
	if (!canFinalizePendingCleanup(input)) {
		return {
			finalized: false,
			reason: !input.routeRemovalVerified
				? "ROUTE_REMOVAL_NOT_VERIFIED"
				: input.workloadAction !== "observe" &&
					  !input.workloadBindingRemovalVerified
					? "WORKLOAD_BINDING_REMOVAL_NOT_VERIFIED"
					: input.activeReferences
						? "ACTIVE_ALLOCATION_REFERENCE"
						: "OWNERSHIP_NOT_VERIFIED",
			affectedAllocations: 0,
		};
	};
	const now = new Date().toISOString();
	return await db.transaction(async (tx) => {
		const rowConditions = [
			eq(ingressPendingCleanup.composeId, input.composeId),
			eq(ingressPendingCleanup.generation, input.generation),
			conditionalColumn(
				ingressPendingCleanup.deploymentRevision,
				input.deploymentRevision ?? null,
			),
		];
		if (input.lease) {
			rowConditions.push(
				eq(ingressPendingCleanup.id, input.lease.id),
				eq(ingressPendingCleanup.leaseOwner, input.lease.owner),
				gt(ingressPendingCleanup.leaseUntil, now),
			);
		}
		let affectedAllocations = 0;
		if (input.allocationIds.length) {
			const deleted = await tx
				.delete(serverPortAllocation)
				.where(
					and(
						inArray(serverPortAllocation.id, input.allocationIds),
						eq(serverPortAllocation.pendingCleanup, true),
						input.workloadServerId
							? eq(
									serverPortAllocation.serverId,
									input.workloadServerId,
								)
							: sql`true`,
					),
				)
				.returning({ id: serverPortAllocation.id });
			affectedAllocations = deleted.length;
		}
		const manifestConditions = [
			eq(ingressRouteManifest.active, true),
			eq(ingressRouteManifest.composeId, input.composeId),
			eq(ingressRouteManifest.generation, input.generation),
			conditionalColumn(
				ingressRouteManifest.deploymentRevision,
				input.deploymentRevision ?? null,
			),
		];
		if (input.organizationId !== undefined) {
			manifestConditions.push(
				conditionalColumn(
					ingressRouteManifest.organizationId,
					input.organizationId ?? null,
				),
			);
		}
		if (input.ingressServerId !== undefined) {
			manifestConditions.push(
				conditionalColumn(
					ingressRouteManifest.ingressServerId,
					input.ingressServerId ?? null,
				),
			);
		}
		if (input.file) {
			manifestConditions.push(eq(ingressRouteManifest.file, input.file));
		}
		await tx
			.update(ingressRouteManifest)
			.set({ active: false, updatedAt: now })
			.where(and(...manifestConditions));
		const removed = await tx
			.delete(ingressPendingCleanup)
			.where(and(...rowConditions))
			.returning({ id: ingressPendingCleanup.id });
		if (!removed.length) throw new Error("CLEANUP_LEASE_LOST");
		return { finalized: true, affectedAllocations };
	});
};

const assertCleanupLease = async (
	id: string,
	owner: string,
): Promise<void> => {
	const now = new Date().toISOString();
	const rows = await db
		.select({ id: ingressPendingCleanup.id })
		.from(ingressPendingCleanup)
		.where(
			and(
				eq(ingressPendingCleanup.id, id),
				eq(ingressPendingCleanup.leaseOwner, owner),
				gt(ingressPendingCleanup.leaseUntil, now),
			),
		)
		.limit(1);
	if (!rows.length) throw new Error("CLEANUP_LEASE_LOST");
};

const renewCleanupLease = async (id: string, owner: string) => {
	const renewed = await db
		.update(ingressPendingCleanup)
		.set({
			leaseUntil: new Date(Date.now() + 120_000).toISOString(),
			updatedAt: new Date().toISOString(),
		})
		.where(
			and(
				eq(ingressPendingCleanup.id, id),
				eq(ingressPendingCleanup.leaseOwner, owner),
			),
		)
		.returning({ id: ingressPendingCleanup.id });
	if (!renewed.length) throw new Error("CLEANUP_LEASE_LOST");
};

export interface CleanupResult {
	cleaned: boolean;
	pending: boolean;
	generation?: string;
	error?: string;
}

/**
 * Withdraw centralized routes before a Compose workload is deleted.
 *
 * Order: capture ownership → reserve allocations as pending cleanup → persist
 * durable cleanup intent → remove routes and verify → finalize. Persistence
 * failures propagate so destructive DB deletion cannot finalize without a
 * recoverable tombstone. When the runtime is unavailable the tombstone stays
 * and allocations remain reserved until verified cleanup completes.
 */
export async function cleanupComposeIngress(
	composeId: string,
	options: {
		compose?: any;
		organizationId?: string | null;
	} = {},
): Promise<CleanupResult> {
	let compose = options.compose ?? null;
	let organizationId = options.organizationId ?? null;
	if (!compose || !organizationId) {
		const loaded = await loadComposeForIngress(composeId);
		if (loaded) {
			compose = compose ?? loaded.compose;
			organizationId = organizationId ?? loaded.organizationId;
		}
	}
	if (!compose || !organizationId || !compose.serverId) {
		await releaseComposeAllocations(composeId);
		return { cleaned: true, pending: false };
	}

	let centralized = false;
	let ingressServerId: string | null = null;
	let privateAddress = "";
	try {
		const target = await resolveIngressTarget({
			organizationId,
			composeType: compose.composeType,
			workloadServerId: compose.serverId,
		});
		centralized = isCentralizedIngress(target);
		ingressServerId = target.ingressServerId;
		privateAddress = target.privateRoutingAddress ?? "";
	} catch (error) {
		if (!(error instanceof IngressError)) throw error;
		// Explicit centralized configuration that cannot be resolved still
		// needs a durable cleanup tombstone: never silently drop route ownership.
		centralized = true;
		ingressServerId = compose.composeType === "docker-compose"
			? null
			: await rawIngressServerId(compose.serverId);
	}

	if (!centralized) {
		await releaseComposeAllocations(composeId);
		return { cleaned: true, pending: false };
	}

	const activeManifest = await loadActiveCentralizedManifest({ composeId });
	const ownership: CentralizedOwnershipManifest = activeManifest
		? {
				...activeManifest,
				deploymentRevision:
					activeManifest.deploymentRevision ??
					(await latestComposeDeploymentRevision(composeId)),
			}
		: await captureCentralizedOwnership({
				compose,
				domains: compose.domains ?? [],
				privateAddress,
				organizationId,
				ingressServerId,
			});

	// Reserve allocations and persist the tombstone first. Both operations
	// throw on infrastructure failure so the caller aborts deletion.
	const allocationIds = await markComposeAllocationsPendingCleanup(composeId);
	const mergedOwnership: CentralizedOwnershipManifest = {
		...ownership,
		allocationIds,
	};
	await recordPendingCleanup({
		organizationId,
		composeId,
		appName: compose.appName,
		ingressServerId,
		workloadServerId: compose.serverId,
		ownership: mergedOwnership,
		allocationIds,
	});

	try {
		const result = await removeCentralizedComposeRoutes({
			compose,
			domains: compose.domains ?? [],
			organizationId,
			ownership: mergedOwnership,
		});
		// Immediate route withdrawal does not prove that old workload containers
		// (and therefore private bindings) are removed. Persist the tombstone so
		// reconciliation deletes only containers owned by this exact deployment
		// revision, then finalizes through the shared guard.
		const reason = result.verified
			? "WORKLOAD_BINDING_REMOVAL_PENDING"
			: result.issues.join("; ") || "ROUTE_REMOVAL_VERIFICATION_PENDING";
		const attempts = 1;
		await db
			.update(ingressPendingCleanup)
			.set({
				attempts: sql`${ingressPendingCleanup.attempts} + 1`,
				lastError: reason,
				nextRetryAt: retryAt(attempts),
				leaseOwner: null,
				leaseUntil: null,
				updatedAt: new Date().toISOString(),
			})
			.where(
				and(
					eq(ingressPendingCleanup.composeId, composeId),
					eq(ingressPendingCleanup.generation, mergedOwnership.generation),
				),
			);
		console.warn(
			`Centralized ingress cleanup for ${compose.appName} is pending; port allocations stay reserved.`,
			reason,
		);
		return {
			cleaned: false,
			pending: true,
			generation: mergedOwnership.generation,
			error: reason,
		};
	} catch (error) {
		const reason = errorMessage(error);
		await db
			.update(ingressPendingCleanup)
			.set({
				attempts: sql`${ingressPendingCleanup.attempts} + 1`,
				lastError: reason,
				nextRetryAt: retryAt(1),
				leaseOwner: null,
				leaseUntil: null,
				updatedAt: new Date().toISOString(),
			})
			.where(
				and(
					eq(ingressPendingCleanup.composeId, composeId),
					eq(ingressPendingCleanup.generation, mergedOwnership.generation),
				),
			);
		console.warn(
			`Centralized ingress cleanup for ${compose.appName} is pending; port allocations stay reserved.`,
			reason,
		);
		return {
			cleaned: false,
			pending: true,
			generation: mergedOwnership.generation,
			error: reason,
		};
	}
}

/**
 * Withdraw obsolete centralized routes after ingress ownership changed away
 * from centralized. Only proven ownership is removed; allocations are released
 * after verified withdrawal.
 */
export async function withdrawObsoleteCentralizedRoutes(
	composeId: string,
): Promise<{ withdrawn: boolean; pending: boolean }> {
	const manifest = await loadActiveCentralizedManifest({ composeId });
	if (!manifest) return { withdrawn: false, pending: false };
	const ownership: CentralizedOwnershipManifest = {
		...manifest,
		allocationIds: manifest.allocationIds ?? [],
	};
	const removal = await removeCentralizedIngressOwnership({
		ingressServerId: manifest.ingressServerId ?? null,
		ownership,
	});
	if (!removal.verified) return { withdrawn: false, pending: true };
	// Withdrawing obsolete centralized routes after an ingress mode change does
	// not delete the workload; the remaining distributed binding is desired.
	// CAS deactivation still requires exact manifest ownership generation.
	await deactivateCentralizedManifests({
		composeId: manifest.composeId ?? composeId,
		file: manifest.file,
		generation: manifest.generation,
		deploymentRevision: manifest.deploymentRevision ?? null,
		organizationId: manifest.organizationId ?? null,
		ingressServerId: manifest.ingressServerId ?? null,
	});
	await releaseComposeAllocations(composeId);
	return { withdrawn: true, pending: false };
}

interface WorkloadBindingRemoval {
	removed: boolean;
	preservedLegacy: number;
	issues: string[];
}

/**
 * Remove only containers that carry the trusted Notploy ownership identity of
 * the cleanup operation (organization, Compose ID, workload server and
 * deployment revision). A reused Compose project name, a newer deployment or
 * an unattributed legacy workload is preserved and reported.
 */
const removeWorkloadBindings = async (input: {
	workloadServerId: string;
	appName: string;
	organizationId: string;
	composeId: string;
	deploymentRevision: string | null;
	workloadAction: "delete" | "observe";
}): Promise<WorkloadBindingRemoval> => {
	if (input.workloadAction === "observe") {
		return { removed: true, preservedLegacy: 0, issues: [] };
	}
	const { getRemoteDocker } = await import("../utils/servers/remote-docker");
	const docker = await getRemoteDocker(input.workloadServerId);
	const list = async () =>
		(await docker.listContainers({
			all: true,
			filters: { label: [`com.docker.compose.project=${input.appName}`] },
		})) as Array<{
			Id?: string;
			Labels?: Record<string, string> | null;
			State?: string;
		}>;
	const listMatching = async () => {
		const containers = await list();
		const owned: typeof containers = [];
		let preservedLegacy = 0;
		for (const container of containers) {
			const labels = container.Labels ?? {};
			if (labels["com.docker.compose.project"] !== input.appName) continue;
			const managed = labels["notploy.ingress.managed"] === "true";
			const exactOwner =
				managed &&
				labels["notploy.ingress.organizationId"] === input.organizationId &&
				labels["notploy.ingress.composeId"] === input.composeId &&
				labels["notploy.ingress.workloadServerId"] ===
					input.workloadServerId &&
				input.deploymentRevision !== null &&
				labels["notploy.ingress.deploymentRevision"] ===
					input.deploymentRevision;
			if (exactOwner) {
				owned.push(container);
				continue;
			}
			// A container from another deployment revision (including a reused
			// application name) is never touched. Legacy containers without the
			// trusted labels are also preserved and reported for manual action.
			if (!managed || labels["notploy.ingress.composeId"] === input.composeId) {
				preservedLegacy++;
			}
		}
		return { owned, preservedLegacy };
	};
	let { owned, preservedLegacy } = await listMatching();
	for (const container of owned) {
		if (!container.Id) continue;
		const handle = docker.getContainer(container.Id);
		try {
			await handle.stop({ t: 10 });
		} catch {
			// Container may already be stopped.
		}
		try {
			await handle.remove({ force: false });
		} catch {
			await handle.remove({ force: true });
		}
	}
	const remaining = await listMatching();
	const issues: string[] = [];
	if (remaining.owned.length) {
		issues.push("WORKLOAD_BINDING_REMOVAL_PENDING");
	}
	if (remaining.preservedLegacy > 0) {
		issues.push("LEGACY_WORKLOAD_OWNERSHIP_UNVERIFIED:manual_intervention_required");
	}
	return {
		removed: remaining.owned.length === 0 && remaining.preservedLegacy === 0,
		preservedLegacy: remaining.preservedLegacy,
		issues,
	};
};

/**
 * Retry durable ingress cleanup tombstones.
 *
 * Rows are claimed with a short lease (safe with duplicate workers), ordered
 * fairly by due time and attempts, and retried with bounded backoff. A newer
 * generation owning the same managed file is never withdrawn by an old job.
 * Routes are verified removed, old workload bindings are confirmed gone, and
 * only then are port allocations released.
 */
export async function reconcilePendingIngressCleanups(): Promise<{
	processed: number;
	recovered: number;
	failed: number;
}> {
	const result = { processed: 0, recovered: 0, failed: 0 };
	const now = new Date().toISOString();
	let rows: Array<typeof ingressPendingCleanup.$inferSelect> = [];
	try {
		rows = await db
			.select()
			.from(ingressPendingCleanup)
			.where(
				and(
					or(
						isNull(ingressPendingCleanup.leaseUntil),
						lt(ingressPendingCleanup.leaseUntil, now),
					),
					or(
						isNull(ingressPendingCleanup.nextRetryAt),
						lte(ingressPendingCleanup.nextRetryAt, now),
					),
				),
			)
			.orderBy(
				sql`coalesce(${ingressPendingCleanup.nextRetryAt}, '') asc`,
				asc(ingressPendingCleanup.attempts),
			)
			.limit(50);
	} catch {
		return result;
	}
	const owner = `reconcile-${randomUUID()}`;
	for (const row of rows) {
		const claimed = await db
			.update(ingressPendingCleanup)
			.set({
				leaseOwner: owner,
				leaseUntil: new Date(Date.now() + 120_000).toISOString(),
				updatedAt: now,
			})
			.where(
				and(
					eq(ingressPendingCleanup.id, row.id),
					or(
						isNull(ingressPendingCleanup.leaseUntil),
						lt(ingressPendingCleanup.leaseUntil, now),
					),
				),
			)
			.returning()
			.catch(() => []);
		if (!claimed.length) continue;
		const current = claimed[0] as typeof ingressPendingCleanup.$inferSelect;
		result.processed++;
		const lease = { id: current.id, owner };
		try {
			const file = current.file ?? centralizedComposeFileName(current.appName);
			const active = await loadActiveCentralizedManifest({
				file,
				ingressServerId: current.ingressServerId ?? null,
			});
			const deploymentRevision = current.deploymentRevision ?? null;
			const workflowAction: "delete" | "observe" =
				current.workloadAction === "observe" ? "observe" : "delete";
			const supersededByNewer = Boolean(
				active &&
					(active.composeId !== current.composeId ||
						active.organizationId !== current.organizationId ||
						active.generation !== current.generation ||
						(active.deploymentRevision ?? null) !== deploymentRevision),
			);
			const activeReferences = Boolean(
				supersededByNewer &&
					active &&
					(active.allocationIds ?? []).some((id) =>
						(current.allocationIds ?? []).includes(id),
					),
			);
			const ownership: CentralizedOwnershipManifest = {
				organizationId: current.organizationId,
				composeId: current.composeId,
				appName: current.appName,
				workloadServerId: current.workloadServerId,
				ingressServerId: current.ingressServerId,
				deploymentRevision,
				generation: current.generation,
				file,
				routers: current.routers ?? [],
				services: current.services ?? [],
				middlewares: current.middlewares ?? [],
				allocationIds: current.allocationIds ?? [],
			};

			let workloadBindingRemovalVerified = current.bindingRemoved;
			if (!workloadBindingRemovalVerified) {
				if (!current.workloadServerId) {
					throw new Error("WORKLOAD_SERVER_UNKNOWN");
				}
				await assertCleanupLease(current.id, owner);
				const binding = await removeWorkloadBindings({
					workloadServerId: current.workloadServerId,
					appName: current.appName,
					organizationId: current.organizationId,
					composeId: current.composeId,
					deploymentRevision,
					workloadAction: workflowAction,
				});
				await renewCleanupLease(current.id, owner);
				if (!binding.removed) {
					throw new Error(
						binding.issues.join("; ") || "WORKLOAD_BINDING_REMOVAL_PENDING",
					);
				}
				const marked = await db
					.update(ingressPendingCleanup)
					.set({ bindingRemoved: true, updatedAt: new Date().toISOString() })
					.where(
						and(
							eq(ingressPendingCleanup.id, current.id),
							eq(ingressPendingCleanup.leaseOwner, owner),
							gt(
								ingressPendingCleanup.leaseUntil,
								new Date().toISOString(),
							),
						),
					)
					.returning({ id: ingressPendingCleanup.id });
				if (!marked.length) throw new Error("CLEANUP_LEASE_LOST");
				workloadBindingRemovalVerified = true;
			}

			let routeRemovalVerified = false;
			if (supersededByNewer) {
				// The managed file is now owned by an authoritative newer
				// generation. Never remove or overwrite it from this old job.
				routeRemovalVerified = true;
			} else {
				await assertCleanupLease(current.id, owner);
				const removal = await removeCentralizedIngressOwnership({
					ingressServerId: current.ingressServerId ?? null,
					ownership,
				});
				await renewCleanupLease(current.id, owner);
				if (!removal.verified) {
					throw new Error(
						removal.issues.join("; ") ||
							"ROUTE_REMOVAL_VERIFICATION_PENDING",
					);
				}
				routeRemovalVerified = true;
			}

			await assertCleanupLease(current.id, owner);
			const finalized = await finalizePendingCleanup({
				organizationId: current.organizationId,
				composeId: current.composeId,
				generation: current.generation,
				deploymentRevision,
				ingressServerId: current.ingressServerId ?? null,
				workloadServerId: current.workloadServerId ?? null,
				file,
				workloadAction: workflowAction,
				allocationIds: current.allocationIds ?? [],
				ownershipVerified: Boolean(
					current.organizationId &&
						current.composeId &&
						current.generation,
				),
				generationVerified: Boolean(current.generation && file),
				routeRemovalVerified,
				workloadBindingRemovalVerified,
				allocationOwnershipVerified: true,
				activeReferences,
				lease,
			});
			if (!finalized.finalized) {
				throw new Error(
					finalized.reason ?? "CLEANUP_FINALIZATION_GUARD_REJECTED",
				);
			}
			result.recovered++;
		} catch (error) {
			result.failed++;
			const attempts = (current.attempts ?? 0) + 1;
			await db
				.update(ingressPendingCleanup)
				.set({
					attempts,
					lastError: errorMessage(error),
					nextRetryAt: retryAt(attempts),
					leaseOwner: null,
					leaseUntil: null,
					updatedAt: new Date().toISOString(),
				})
				.where(
					and(
						eq(ingressPendingCleanup.id, current.id),
						eq(ingressPendingCleanup.leaseOwner, owner),
					),
				)
				.catch((updateError) => {
					console.error(
						"Pending ingress cleanup failure could not be recorded",
						errorMessage(updateError),
					);
				});
		}
	}
	return result;
}

export const findComposeOrganizationId = async (composeId: string) => {
	const loaded = await loadComposeForIngress(composeId);
	return loaded?.organizationId ?? null;
};
