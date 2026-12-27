import { db } from "@notploy/server/db";
import { eq } from "drizzle-orm";
import { ingressPendingCleanup } from "@notploy/server/db/schema";
import {
	IngressError,
	isCentralizedIngress,
	resolveIngressTarget,
} from "./ingress";
import {
	publishCentralizedComposeRoutes,
	removeCentralizedComposeRoutes,
	centralizedComposeFileName,
} from "../utils/traefik/centralized";
import { applyTraefikConfig } from "../utils/traefik/application";
import {
	markComposeAllocationsPendingCleanup,
	releaseComposeAllocations,
	releasePendingCleanupAllocations,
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
 * Resolve the ingress target for a Compose and publish its centralized routes
 * when the effective ingress is a different server. No-op in distributed mode.
 */
export async function syncComposeIngressRoutes(
	composeId: string,
): Promise<{ synced: boolean; ingressServerId?: string | null }> {
	const loaded = await loadComposeForIngress(composeId);
	if (!loaded) return { synced: false };
	const { compose, organizationId } = loaded;
	if (!organizationId || !compose.serverId) return { synced: false };
	const target = await resolveIngressTarget({
		organizationId,
		workloadServerId: compose.serverId,
	});
	if (!isCentralizedIngress(target)) return { synced: false };
	const result = await publishCentralizedComposeRoutes({
		compose,
		domains: compose.domains ?? [],
		organizationId,
	});
	return { synced: result.published, ingressServerId: result.ingressServerId };
}

/**
 * Domain-level hook used by domain create/update/toggle/delete. It only
 * touches centralized ingress; distributed routes stay Docker labels updated on
 * the next deployment.
 */
export async function syncDomainIngressRoute(domain: {
	composeId?: string | null;
}): Promise<void> {
	if (!domain.composeId) return;
	try {
		await syncComposeIngressRoutes(domain.composeId);
	} catch (error) {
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

const recordPendingCleanup = async (input: {
	organizationId: string;
	composeId: string;
	appName: string;
	ingressServerId: string | null;
	workloadServerId: string | null;
	allocationIds: string[];
	error: unknown;
}) => {
	const now = new Date().toISOString();
	try {
		await db.insert(ingressPendingCleanup).values({
			organizationId: input.organizationId,
			composeId: input.composeId,
			appName: input.appName,
			ingressServerId: input.ingressServerId,
			workloadServerId: input.workloadServerId,
			allocationIds: input.allocationIds,
			attempts: 0,
			lastError:
				input.error instanceof Error
					? input.error.message
					: String(input.error ?? "unknown error"),
			createdAt: now,
			updatedAt: now,
		});
	} catch (error) {
		console.error(
			"Could not persist pending ingress cleanup",
			error instanceof Error ? error.message : "unknown error",
		);
	}
};

export interface CleanupResult {
	cleaned: boolean;
	pending: boolean;
}

/**
 * Withdraw centralized routes before a Compose workload is deleted. When the
 * ingress server is unreachable, the route ownership and port allocations are
 * persisted as a durable tombstone so the port is not reused until cleanup
 * succeeds.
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
		await releaseComposeAllocations(composeId).catch(() => undefined);
		return { cleaned: true, pending: false };
	}

	let centralized = false;
	let ingressServerId: string | null = null;
	try {
		const target = await resolveIngressTarget({
			organizationId,
			workloadServerId: compose.serverId,
		});
		centralized = isCentralizedIngress(target);
		ingressServerId = target.ingressServerId;
	} catch (error) {
		if (!(error instanceof IngressError)) throw error;
		// Explicit centralized configuration that cannot be resolved still
		// needs a durable cleanup tombstone: never silently drop route ownership.
		centralized = true;
		ingressServerId = await rawIngressServerId(compose.serverId);
	}

	if (!centralized) {
		await releaseComposeAllocations(composeId).catch(() => undefined);
		return { cleaned: true, pending: false };
	}

	try {
		await removeCentralizedComposeRoutes({
			compose,
			organizationId,
		});
		await releaseComposeAllocations(composeId);
		return { cleaned: true, pending: false };
	} catch (error) {
		const allocationIds = await markComposeAllocationsPendingCleanup(
			composeId,
		).catch(() => [] as string[]);
		await recordPendingCleanup({
			organizationId,
			composeId,
			appName: compose.appName,
			ingressServerId,
			workloadServerId: compose.serverId,
			allocationIds,
			error,
		});
		console.warn(
			`Centralized ingress cleanup for ${compose.appName} is pending; port allocations stay reserved.`,
			error instanceof Error ? error.message : "unknown error",
		);
		return { cleaned: false, pending: true };
	}
}

/**
 * Retry durable ingress cleanup tombstones. Idempotent and safe after restart.
 */
export async function reconcilePendingIngressCleanups(): Promise<{
	processed: number;
	recovered: number;
	failed: number;
}> {
	const result = { processed: 0, recovered: 0, failed: 0 };
	let rows: any[] = [];
	try {
		rows = await db.query.ingressPendingCleanup.findMany({
			limit: 100,
		});
	} catch {
		return result;
	}
	for (const row of rows) {
		result.processed++;
		try {
			await applyTraefikConfig(
				{ http: {} },
				centralizedComposeFileName(row.appName),
				{ serverId: row.ingressServerId ?? null },
			);
			await releasePendingCleanupAllocations(row.allocationIds ?? []);
			await db
				.delete(ingressPendingCleanup)
				.where(eq(ingressPendingCleanup.id, row.id));
			result.recovered++;
		} catch (error) {
			result.failed++;
			await db
				.update(ingressPendingCleanup)
				.set({
					attempts: (row.attempts ?? 0) + 1,
					lastError:
						error instanceof Error ? error.message : String(error ?? "unknown"),
					updatedAt: new Date().toISOString(),
				})
				.where(eq(ingressPendingCleanup.id, row.id))
				.catch(() => undefined);
		}
	}
	return result;
}

export const findComposeOrganizationId = async (composeId: string) => {
	const loaded = await loadComposeForIngress(composeId);
	return loaded?.organizationId ?? null;
};
