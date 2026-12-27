import { db } from "@notploy/server/db";
import {
	isCentralizedIngress,
	resolveIngressTarget,
} from "./ingress";
import {
	publishCentralizedComposeRoutes,
	removeCentralizedComposeRoutes,
} from "../utils/traefik/centralized";
import { releaseComposeAllocations } from "./port-allocation";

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

export async function cleanupComposeIngress(composeId: string): Promise<void> {
	const loaded = await loadComposeForIngress(composeId);
	if (loaded) {
		const { compose, organizationId } = loaded;
		if (organizationId && compose.serverId) {
			const target = await resolveIngressTarget({
				organizationId,
				workloadServerId: compose.serverId,
			});
			if (isCentralizedIngress(target)) {
				await removeCentralizedComposeRoutes({
					compose,
					organizationId,
				}).catch(() => false);
			}
		}
	}
	await releaseComposeAllocations(composeId).catch(() => undefined);
}

export const findComposeOrganizationId = async (composeId: string) => {
	const loaded = await loadComposeForIngress(composeId);
	return loaded?.organizationId ?? null;
};
