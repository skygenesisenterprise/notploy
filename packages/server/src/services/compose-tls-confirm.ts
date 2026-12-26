import { createDomainLabels } from "../utils/docker/domain";
import { loadDockerCompose, loadDockerComposeRemote } from "../utils/docker/domain";
import { getRemoteDocker } from "../utils/servers/remote-docker";
import { db, deployments, domains } from "../db";
import { and, eq, sql } from "drizzle-orm";
import { getTraefikRuntimeOverview } from "./traefik-runtime";

const composeServiceLabels = (
	service: { labels?: unknown; deploy?: { labels?: unknown } } | undefined,
	composeType: string,
): string[] => {
	const raw =
		composeType === "docker-compose"
			? service?.labels
			: service?.deploy?.labels;
	if (Array.isArray(raw)) return raw.map((entry) => String(entry));
	if (raw && typeof raw === "object") {
		return Object.entries(raw as Record<string, unknown>).map(
			([key, value]) => `${key}=${String(value)}`,
		);
	}
	return [];
};

interface RuntimeService {
	labels: string[];
	networks: string[];
}

/**
 * Inspect the actual Docker runtime through the existing authorized Docker
 * client. Used when the Traefik API or the generated Compose file is not
 * readable. Never relies on a stale Compose file as proof of deployment.
 */
const inspectRuntimeService = async (
	serverId: string | null | undefined,
	appName: string,
	serviceName: string,
): Promise<RuntimeService | null> => {
	try {
		const docker = await getRemoteDocker(serverId ?? undefined);
		const containers = await docker.listContainers({
			all: false,
			filters: { label: [`com.docker.compose.project=${appName}`] },
		});
		for (const container of containers) {
			const labelsMap: Record<string, string> = container.Labels ?? {};
			const composeService = labelsMap["com.docker.compose.service"];
			if (composeService && composeService !== serviceName) continue;
			const networks = Object.keys(
				(container.NetworkSettings as { Networks?: Record<string, unknown> } | undefined)
					?.Networks ?? {},
			);
			return {
				labels: Object.entries(labelsMap).map(([key, value]) => `${key}=${value}`),
				networks,
			};
		}
		return null;
	} catch {
		return null;
	}
};

type DeploymentCheck =
	| { ok: true }
	| { ok: false; reason: string };

/**
 * A configuration generation is applied only when the latest deployment of
 * this Compose service completed successfully. An older deployment can never
 * clear a newer pending configuration: the caller may pass the expected
 * deployment id, and the newest deployment row must match it.
 */
const verifyDeploymentGeneration = async (
	composeId: string,
	composeStatus: string | null | undefined,
	expectedDeploymentId?: string,
): Promise<DeploymentCheck> => {
	if (composeStatus !== "done")
		return { ok: false, reason: `deployment status is ${composeStatus}` };
	const findFirst = (db.query as any)?.deployments?.findFirst;
	if (typeof findFirst !== "function")
		return { ok: false, reason: "deployment records are not available" };
	const latest = await findFirst({
		where: eq(deployments.composeId, composeId),
		orderBy: (row: any, helpers: any) => [helpers.desc(row.createdAt)],
		columns: { deploymentId: true, status: true },
	});
	if (!latest)
		return { ok: false, reason: "no deployment record exists" };
	if (latest.status !== "done")
		return { ok: false, reason: `latest deployment is ${latest.status}` };
	if (expectedDeploymentId && latest.deploymentId !== expectedDeploymentId)
		return { ok: false, reason: "newer deployment generation exists" };
	return { ok: true };
};

/**
 * Clear `redeployRequired` only after the latest completed deployment
 * generation is verified against effective service/router/network labels
 * (deployed file or Docker runtime) and, when available, the Traefik runtime
 * router. Certificate readiness is deliberately separate.
 */
export async function confirmComposeDomainTlsDeployment(
	composeId: string,
	options: { deploymentId?: string } = {},
): Promise<{ confirmed: string[]; pending: string[] }> {
	const composeRow = await db.query.compose.findFirst({
		where: (c, { eq }) => eq(c.composeId, composeId),
		with: { domains: true },
	});
	if (!composeRow) return { confirmed: [], pending: [] };
	const pendingDomains = (composeRow.domains ?? []).filter(
		(domain) => domain.enabled && domain.tlsPlan?.redeployRequired,
	);
	if (!pendingDomains.length) return { confirmed: [], pending: [] };
	const pendingIds = pendingDomains.map((domain) => domain.domainId);
	const deployment = await verifyDeploymentGeneration(
		composeId,
		composeRow.composeStatus,
		options.deploymentId,
	);
	if (!deployment.ok) {
		console.info(
			`[TLS] Compose ${composeId}: keeping redeployRequired, ${deployment.reason}`,
		);
		return { confirmed: [], pending: pendingIds };
	}
	let deployed:
		| (Awaited<ReturnType<typeof loadDockerCompose>> & { services?: Record<string, any> })
		| null = null;
	try {
		deployed = composeRow.serverId
			? await loadDockerComposeRemote(composeRow)
			: await loadDockerCompose(composeRow);
	} catch {
		deployed = null;
	}
	let runtimeAvailable = false;
	let routers: Array<{ name: string; status?: string; service?: string | null }> = [];
	try {
		const overview = await getTraefikRuntimeOverview(
			composeRow.serverId ?? null,
			true,
		);
		runtimeAvailable = overview.runtimeAvailable;
		routers = overview.routers;
	} catch {
		runtimeAvailable = false;
	}
	const confirmed: string[] = [];
	const pending: string[] = [];
	for (const domain of pendingDomains) {
		const serviceName = domain.serviceName ?? "";
		const expected = createDomainLabels(
			composeRow.appName,
			{ ...domain, tlsPlan: domain.tlsPlan } as any,
			domain.customEntrypoint || "web",
		);
		if (!domain.customEntrypoint && domain.https) {
			expected.push(
				...createDomainLabels(
					composeRow.appName,
					{ ...domain, tlsPlan: domain.tlsPlan } as any,
					"websecure",
				),
			);
		}
		const declaredService = (deployed?.services as any)?.[serviceName];
		const runtimeService = declaredService
			? null
			: await inspectRuntimeService(
					composeRow.serverId,
					composeRow.appName,
					serviceName,
				);
		const labels = declaredService
			? composeServiceLabels(declaredService, composeRow.composeType)
			: (runtimeService?.labels ?? []);
		const labelsOk =
			labels.length > 0 && expected.every((label) => labels.includes(label));
		const networkName = composeRow.isolatedDeployment
			? composeRow.suffix || composeRow.appName
			: "notploy-network";
		const networkLabel =
			composeRow.composeType === "docker-compose"
				? "traefik.docker.network"
				: "traefik.swarm.network";
		const serviceNetworks =
			declaredService?.networks ?? runtimeService?.networks;
		const hasNetwork = Array.isArray(serviceNetworks)
			? serviceNetworks.includes(networkName)
			: Boolean(
					serviceNetworks &&
						typeof serviceNetworks === "object" &&
						networkName in (serviceNetworks as Record<string, unknown>),
				);
		const networkOk =
			labels.includes(`${networkLabel}=${networkName}`) &&
			(composeRow.isolatedDeployment || hasNetwork);
		const serviceOk = Boolean(declaredService || runtimeService);
		const routerSuffix = `${composeRow.appName}-${domain.uniqueConfigKey}-${
			domain.customEntrypoint || (domain.https ? "websecure" : "web")
		}`;
		const runtimeRouter = routers.find((router) =>
			router.name.startsWith(routerSuffix),
		);
		const routerOk =
			!runtimeAvailable ||
			(Boolean(runtimeRouter) &&
				runtimeRouter?.status !== "disabled" &&
				(!runtimeRouter?.service ||
					runtimeRouter.service.startsWith(routerSuffix)));
		if (labelsOk && networkOk && serviceOk && routerOk) {
			const snapshot = domain.tlsPlan!;
			// Conditional, concurrency-safe update: clear only the exact plan
			// generation we verified, never a concurrently modified plan.
			const updated = await db
				.update(domains)
				.set({
					tlsPlan: { ...snapshot, redeployRequired: false },
				})
				.where(
					and(
						eq(domains.domainId, domain.domainId),
						sql`${domains.tlsPlan}->>'redeployRequired' = 'true'`,
						sql`${domains.tlsPlan}->>'hostname' = ${snapshot.hostname}`,
						sql`${domains.tlsPlan}->>'strategy' = ${snapshot.strategy}`,
						sql`coalesce(${domains.tlsPlan}->>'certificateId','') = ${snapshot.certificateId ?? ""}`,
						sql`coalesce(${domains.tlsPlan}->>'certificatePath','') = ${snapshot.certificatePath ?? ""}`,
						sql`coalesce(${domains.tlsPlan}->>'renewalOwner','') = ${snapshot.renewalOwner ?? ""}`,
					),
				)
				.returning({ domainId: domains.domainId });
			if (Array.isArray(updated) && updated.length === 0) {
				pending.push(domain.domainId);
				console.info(
					`[TLS] Compose ${composeId} domain ${domain.host}: plan changed concurrently, keeping redeployRequired`,
				);
				continue;
			}
			confirmed.push(domain.domainId);
			console.info(
				`[TLS] Compose ${composeId} domain ${domain.host}: deployment confirmed, redeployRequired cleared`,
			);
			continue;
		}
		pending.push(domain.domainId);
		console.info(
			`[TLS] Compose ${composeId} domain ${domain.host}: keeping redeployRequired`,
			{
				serviceOk,
				labelsOk,
				networkOk,
				runtimeAvailable,
				routerOk,
				source: declaredService ? "compose-file" : runtimeService ? "docker-runtime" : "unavailable",
			},
		);
	}
	return { confirmed, pending };
}

export async function confirmPendingComposeTlsDeployments(): Promise<void> {
	const rows = await db.query.domains.findMany({
		where: eq(domains.enabled, true),
		columns: { domainId: true, composeId: true, tlsPlan: true, domainType: true },
	});
	const composeIds = [
		...new Set(
			rows
				.filter(
					(row) =>
						row.domainType === "compose" &&
						row.composeId &&
						row.tlsPlan?.redeployRequired,
				)
				.map((row) => row.composeId!),
		),
	];
	for (const composeId of composeIds) {
		await confirmComposeDomainTlsDeployment(composeId).catch((error) => {
			console.warn(
				`[TLS] Compose ${composeId}: deployment confirmation failed`,
				error instanceof Error ? error.message : "unknown error",
			);
		});
	}
}
