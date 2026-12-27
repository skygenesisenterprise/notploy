import { randomUUID } from "node:crypto";
import { db } from "@notploy/server/db";
import {
	compose as composeTable,
	ingressPendingCleanup,
	ingressRouteManifest,
	serverPortAllocation,
} from "@notploy/server/db/schema";
import { and, asc, eq, inArray, isNull, lt, lte, or, sql } from "drizzle-orm";
import {
	type CentralizedIngressStatus,
	type CentralizedOwnershipManifest,
	captureCentralizedOwnership,
	centralizedComposeFileName,
	deactivateCentralizedManifests,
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
	let target: Awaited<ReturnType<typeof resolveIngressTarget>>;
	try {
		target = await resolveIngressTarget({
			organizationId,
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
	await db
		.insert(ingressPendingCleanup)
		.values({
			organizationId: input.organizationId,
			composeId: input.composeId,
			appName: input.appName,
			ingressServerId: input.ingressServerId,
			workloadServerId: input.workloadServerId,
			generation: ownership.generation,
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
			],
			set: {
				organizationId: input.organizationId,
				appName: input.appName,
				ingressServerId: input.ingressServerId,
				workloadServerId: input.workloadServerId,
				file: ownership.file,
				routers: ownership.routers,
				services: ownership.services,
				middlewares: ownership.middlewares,
				allocationIds: input.allocationIds,
				lastError: input.error ? errorMessage(input.error) : null,
				leaseOwner: null,
				leaseUntil: null,
				updatedAt: now,
			},
		});
};

const finalizePendingCleanup = async (input: {
	composeId: string;
	generation: string;
	allocationIds: string[];
}): Promise<void> => {
	const now = new Date().toISOString();
	await db.transaction(async (tx) => {
		if (input.allocationIds.length) {
			await tx
				.delete(serverPortAllocation)
				.where(
					and(
						inArray(serverPortAllocation.id, input.allocationIds),
						eq(serverPortAllocation.pendingCleanup, true),
					),
				);
		}
		await tx
			.delete(ingressPendingCleanup)
			.where(
				and(
					eq(ingressPendingCleanup.composeId, input.composeId),
					eq(ingressPendingCleanup.generation, input.generation),
				),
			);
		await tx
			.update(ingressRouteManifest)
			.set({ active: false, updatedAt: now })
			.where(
				and(
					eq(ingressRouteManifest.composeId, input.composeId),
					eq(ingressRouteManifest.active, true),
				),
			);
	});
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
		ingressServerId = await rawIngressServerId(compose.serverId);
	}

	if (!centralized) {
		await releaseComposeAllocations(composeId);
		return { cleaned: true, pending: false };
	}

	const activeManifest = await loadActiveCentralizedManifest({ composeId });
	const ownership =
		activeManifest ??
		(await captureCentralizedOwnership({
			compose,
			domains: compose.domains ?? [],
			privateAddress,
			organizationId,
			ingressServerId,
		}));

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
		if (result.verified) {
			await finalizePendingCleanup({
				composeId,
				generation: mergedOwnership.generation,
				allocationIds,
			});
			return { cleaned: true, pending: false };
		}
		const reason =
			result.issues.join("; ") || "ROUTE_REMOVAL_VERIFICATION_PENDING";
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
	const removal = await removeCentralizedIngressOwnership({
		ingressServerId: manifest.ingressServerId ?? null,
		ownership: manifest,
	});
	if (!removal.verified) return { withdrawn: false, pending: true };
	await finalizePendingCleanup({
		composeId,
		generation: manifest.generation,
		allocationIds: manifest.allocationIds ?? [],
	});
	await releaseComposeAllocations(composeId);
	return { withdrawn: true, pending: false };
}

/**
 * Remove old workload containers (and therefore their private port bindings)
 * for a deleted Compose project. Returns true only when no container of the
 * project remains on the workload server.
 */
const removeWorkloadBindings = async (
	workloadServerId: string,
	appName: string,
): Promise<boolean> => {
	const { getRemoteDocker } = await import("../utils/servers/remote-docker");
	const docker = await getRemoteDocker(workloadServerId);
	const list = async () =>
		(await docker.listContainers({
			all: true,
			filters: { label: [`com.docker.compose.project=${appName}`] },
		})) as Array<{ Id?: string; Labels?: Record<string, string> | null }>;
	let containers = await list();
	for (const container of containers) {
		if (container.Labels?.["com.docker.compose.project"] !== appName) continue;
		if (!container.Id) continue;
		await docker.getContainer(container.Id).remove({ force: true });
	}
	containers = await list();
	return !containers.some(
		(container) => container.Labels?.["com.docker.compose.project"] === appName,
	);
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
		result.processed++;
		try {
			const file = row.file ?? centralizedComposeFileName(row.appName);
			const active = await loadActiveCentralizedManifest({ file });
			if (
				active &&
				active.generation !== row.generation &&
				active.composeId !== row.composeId
			) {
				// A newer deployment owns this managed file. Do not touch its
				// routes; release only this tombstone's reserved allocations.
				await finalizePendingCleanup({
					composeId: row.composeId,
					generation: row.generation,
					allocationIds: row.allocationIds ?? [],
				});
				result.recovered++;
				continue;
			}
			const ownership: CentralizedOwnershipManifest = {
				organizationId: row.organizationId,
				composeId: row.composeId,
				appName: row.appName,
				workloadServerId: row.workloadServerId,
				ingressServerId: row.ingressServerId,
				generation: row.generation,
				file,
				routers: row.routers ?? [],
				services: row.services ?? [],
				middlewares: row.middlewares ?? [],
				allocationIds: row.allocationIds ?? [],
			};
			if (!row.bindingRemoved) {
				if (!row.workloadServerId) {
					throw new Error("WORKLOAD_SERVER_UNKNOWN");
				}
				const bound = await removeWorkloadBindings(
					row.workloadServerId,
					row.appName,
				);
				if (!bound) throw new Error("WORKLOAD_BINDING_REMOVAL_PENDING");
				await db
					.update(ingressPendingCleanup)
					.set({ bindingRemoved: true, updatedAt: new Date().toISOString() })
					.where(eq(ingressPendingCleanup.id, row.id));
			}
			const removal = await removeCentralizedIngressOwnership({
				ingressServerId: row.ingressServerId ?? null,
				ownership,
			});
			if (!removal.verified) {
				throw new Error(
					removal.issues.join("; ") || "ROUTE_REMOVAL_VERIFICATION_PENDING",
				);
			}
			await finalizePendingCleanup({
				composeId: row.composeId,
				generation: row.generation,
				allocationIds: row.allocationIds ?? [],
			});
			result.recovered++;
		} catch (error) {
			result.failed++;
			const attempts = (row.attempts ?? 0) + 1;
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
				.where(eq(ingressPendingCleanup.id, row.id))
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
