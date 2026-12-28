import { db } from "@notploy/server/db";
import { server } from "@notploy/server/db/schema";
import { eq } from "drizzle-orm";
import { publishCentralizedComposeRoutes } from "../utils/traefik/centralized";
import { isCentralizedIngress, resolveIngressTarget } from "./ingress";
import {
	persistComposeIngressStatus,
	reconcilePendingIngressCleanups,
	withdrawObsoleteCentralizedRoutes,
} from "./ingress-routes";

const CONCURRENCY = 4;

export interface CentralizedReconcileReport {
	checked: number;
	republished: number;
	unchanged: number;
	failed: number;
	pendingCleanup: { processed: number; recovered: number; failed: number };
	failures: Array<{ composeId: string; code: string }>;
}

/**
 * Reconcile centralized ingress desired state against observed infrastructure.
 *
 * Desired state is derived from the database (domains, enabled flags, ingress
 * mode/server, allocations). The publication path compares the generated file
 * hash and observed Traefik runtime before writing, so unchanged workloads
 * cause no filesystem write and no SSH write. Applications whose final domain
 * was disabled or deleted are included: their desired state is an empty
 * configuration, so obsolete routes are withdrawn with ownership verification.
 * Pending cleanup tombstones are retried first, independently of the
 * centralized-server guard and of certificate reconciliation.
 */
export async function reconcileCentralizedIngress(): Promise<CentralizedReconcileReport> {
	const out: CentralizedReconcileReport = {
		checked: 0,
		republished: 0,
		unchanged: 0,
		failed: 0,
		pendingCleanup: { processed: 0, recovered: 0, failed: 0 },
		failures: [],
	};
	try {
		out.pendingCleanup = await reconcilePendingIngressCleanups();
	} catch (error) {
		console.warn(
			"Ingress pending cleanup reconciliation failed",
			error instanceof Error ? error.message : "unknown",
		);
	}

	// Cheap guard: when no server uses centralized ingress, only pending
	// cleanup (above) can be due.
	let hasCentralizedServer = false;
	try {
		const rows = await db.query.server.findMany({
			where: eq(server.ingressMode, "centralized"),
			columns: { serverId: true },
			limit: 1,
		});
		hasCentralizedServer = rows.length > 0;
	} catch {
		return out;
	}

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

	const targets: Array<{ compose: any; organizationId: string }> = [];
	for (const compose of composes ?? []) {
		const organizationId =
			compose?.environment?.project?.organizationId ?? null;
		if (!compose?.serverId || !organizationId) continue;
		targets.push({ compose, organizationId });
	}

	let cursor = 0;
	const workers = Array.from(
		{ length: Math.max(1, Math.min(CONCURRENCY, targets.length)) },
		async () => {
			while (cursor < targets.length) {
				const item = targets[cursor++];
				if (!item) continue;
				if (
					(!hasCentralizedServer && item.compose.composeType !== "docker-compose") ||
					(!item.compose.domains?.length && item.compose.ingressStatus === "not_applicable")
				) {
					// No centralized server is configured; still withdraw any
					// obsolete centralized route manifest left behind.
					const obsolete = await withdrawObsoleteCentralizedRoutes(
						item.compose.composeId,
					).catch(() => ({ withdrawn: false, pending: false }));
					if (obsolete.pending) out.failed++;
					continue;
				}
				out.checked++;
				try {
					const target = await resolveIngressTarget({
						organizationId: item.organizationId,
						composeType: item.compose.composeType,
						workloadServerId: item.compose.serverId,
					});
					if (!isCentralizedIngress(target)) {
						const obsolete = await withdrawObsoleteCentralizedRoutes(
							item.compose.composeId,
						);
						if (obsolete.pending) {
							out.failed++;
							out.failures.push({
								composeId: item.compose.composeId,
								code: "OBSOLETE_ROUTE_WITHDRAWAL_PENDING",
							});
						} else if (obsolete.withdrawn) {
							await persistComposeIngressStatus(
								item.compose.composeId,
								"not_applicable",
								null,
							).catch(() => undefined);
							out.republished++;
						} else {
							out.unchanged++;
						}
						continue;
					}
					const result = await publishCentralizedComposeRoutes({
						compose: item.compose,
						domains: item.compose.domains ?? [],
						organizationId: item.organizationId,
					});
					const error = result.diagnostics.length
						? result.diagnostics
								.map((diagnostic) =>
									diagnostic.detail
										? `${diagnostic.code}: ${diagnostic.detail}`
										: diagnostic.code,
								)
								.join("; ")
						: null;
					await persistComposeIngressStatus(
						item.compose.composeId,
						result.status,
						error,
					);
					if (result.status === "degraded") {
						out.failed++;
						out.failures.push({
							composeId: item.compose.composeId,
							code: result.diagnostics[0]?.code ?? "INGRESS_DEGRADED",
						});
					} else if (result.changed) {
						// Only count actual corrective writes as republished.
						out.republished++;
					} else {
						out.unchanged++;
					}
				} catch (error) {
					out.failed++;
					const message = error instanceof Error ? error.message : "unknown";
					out.failures.push({
						composeId: item.compose.composeId,
						code: (message.split(":")[0] ?? "INGRESS_RECONCILIATION_FAILED")
							.trim()
							.slice(0, 80),
					});
					await persistComposeIngressStatus(
						item.compose.composeId,
						"degraded",
						message,
					).catch(() => undefined);
					console.warn(
						"Ingress reconciliation failed",
						item.compose.appName,
						message,
					);
				}
			}
		},
	);
	await Promise.all(workers);
	return out;
}
