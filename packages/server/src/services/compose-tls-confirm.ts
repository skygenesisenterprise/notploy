import { createDomainLabels } from "../utils/docker/domain";
import { loadDockerCompose, loadDockerComposeRemote } from "../utils/docker/domain";
import { db, domains } from "../db";
import { eq } from "drizzle-orm";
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

/**
 * Clear `redeployRequired` only after the deployed Compose file contains the
 * expected router labels, points at the intended service and network, the
 * deployment generation completed, and Traefik runtime (when available)
 * reports the router. Certificate readiness is deliberately separate.
 */
export async function confirmComposeDomainTlsDeployment(
	composeId: string,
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
	if (composeRow.composeStatus !== "done") {
		console.info(
			`[TLS] Compose ${composeId}: keeping redeployRequired, deployment is ${composeRow.composeStatus}`,
		);
		return { confirmed: [], pending: pendingIds };
	}
	const deployed = composeRow.serverId
		? await loadDockerComposeRemote(composeRow)
		: await loadDockerCompose(composeRow);
	if (!deployed) {
		console.info(
			`[TLS] Compose ${composeId}: keeping redeployRequired, deployed compose file was not readable`,
		);
		return { confirmed: [], pending: pendingIds };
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
		const service = (deployed.services as any)?.[domain.serviceName ?? ""];
		const labels = composeServiceLabels(service, composeRow.composeType);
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
		const labelsOk = expected.every((label) => labels.includes(label));
		const networkName = composeRow.isolatedDeployment
			? composeRow.suffix || composeRow.appName
			: "notploy-network";
		const networkLabel =
			composeRow.composeType === "docker-compose"
				? "traefik.docker.network"
				: "traefik.swarm.network";
		const serviceNetworks = service?.networks;
		const hasNetwork = Array.isArray(serviceNetworks)
			? serviceNetworks.includes(networkName)
			: Boolean(
					serviceNetworks &&
						typeof serviceNetworks === "object" &&
						networkName in serviceNetworks,
				);
		const networkOk =
			labels.includes(`${networkLabel}=${networkName}`) &&
			(composeRow.isolatedDeployment || hasNetwork);
		const serviceOk = Boolean(service);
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
			confirmed.push(domain.domainId);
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
			},
		);
	}
	for (const domainId of confirmed) {
		const domain = pendingDomains.find((row) => row.domainId === domainId)!;
		await db
			.update(domains)
			.set({
				tlsPlan: domain.tlsPlan
					? { ...domain.tlsPlan, redeployRequired: false }
					: null,
			})
			.where(eq(domains.domainId, domainId));
		console.info(
			`[TLS] Compose ${composeId} domain ${domain.host}: deployment confirmed, redeployRequired cleared`,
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
