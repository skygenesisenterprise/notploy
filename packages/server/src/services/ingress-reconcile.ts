import { db } from "@notploy/server/db";
import { server } from "@notploy/server/db/schema";
import { eq } from "drizzle-orm";
import {
	isCentralizedIngress,
	resolveIngressTarget,
} from "./ingress";
import {
	publishCentralizedComposeRoutes,
} from "../utils/traefik/centralized";
import { reconcilePendingIngressCleanups } from "./ingress-routes";

const CONCURRENCY = 4;

/**
 * Compare desired centralized ingress configuration with the infrastructure
 * and republish it. This is idempotent: route generation uses deterministic
 * identities and stable port allocations, so unaffected workloads keep their
 * existing configuration. Pending cleanup tombstones are retried first.
 */
export async function reconcileCentralizedIngress(): Promise<{
	checked: number;
	republished: number;
	failed: number;
	pendingCleanup: { processed: number; recovered: number; failed: number };
}> {
	const out = {
		checked: 0,
		republished: 0,
		failed: 0,
		pendingCleanup: { processed: 0, recovered: 0, failed: 0 },
	};
	try {
		out.pendingCleanup = await reconcilePendingIngressCleanups();
	} catch (error) {
		console.warn(
			"Ingress pending cleanup reconciliation failed",
			error instanceof Error ? error.message : "unknown",
		);
	}

	// Cheap guard: nothing to do when no server uses centralized ingress.
	let centralizedServers: Array<{ serverId: string }> = [];
	try {
		centralizedServers = await db.query.server.findMany({
			where: eq(server.ingressMode, "centralized"),
			columns: { serverId: true },
		});
	} catch {
		return out;
	}
	if (!centralizedServers.length) return out;

	let composes: any[] = [];
	try {
		composes = await db.query.compose.findMany({
			with: {
				domains: true,
				environment: {
					with: { project: { columns: { organizationId: true } } },
				},
			},
		});
	} catch {
		return out;
	}

	const targets: Array<{
		compose: any;
		organizationId: string;
	}> = [];
	for (const compose of composes ?? []) {
		const organizationId =
			compose?.environment?.project?.organizationId ?? null;
		if (!compose?.serverId || !organizationId) continue;
		if (!compose.domains?.some((domain: any) => domain.enabled)) continue;
		targets.push({ compose, organizationId });
	}

	let cursor = 0;
	const workers = Array.from(
		{ length: Math.min(CONCURRENCY, Math.max(1, targets.length)) },
		async () => {
			while (cursor < targets.length) {
				const item = targets[cursor++];
				if (!item) break;
				out.checked++;
				try {
					const target = await resolveIngressTarget({
						organizationId: item.organizationId,
						workloadServerId: item.compose.serverId,
					});
					if (!isCentralizedIngress(target)) continue;
					await publishCentralizedComposeRoutes({
						compose: item.compose,
						domains: item.compose.domains ?? [],
						organizationId: item.organizationId,
					});
					out.republished++;
				} catch (error) {
					out.failed++;
					console.warn(
						"Ingress reconciliation failed",
						item.compose.appName,
						error instanceof Error ? error.message : "unknown",
					);
				}
			}
		},
	);
	await Promise.all(workers);
	return out;
}
