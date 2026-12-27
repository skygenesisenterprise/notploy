import { db } from "@notploy/server/db";
import { domains as domainsTable } from "@notploy/server/db/schema";
import { eq } from "drizzle-orm";
import { hostRule, routerTls, type TlsPlan } from "../tls/strategy";
import {
	applyTraefikConfig,
	hasMeaningfulTraefikResources,
} from "./application";
import type { FileConfig } from "./file-types";
import { GATEWAY_ERRORS_MIDDLEWARE_NAME } from "./gateway-errors";
import {
	IngressError,
	isCentralizedIngress,
	resolveIngressTarget,
} from "../../services/ingress";
import { allocatePrivatePort } from "../../services/port-allocation";

export interface CentralizedDomainLike {
	domainId?: string;
	uniqueConfigKey: number | string;
	host: string;
	port?: number | null;
	serviceName?: string | null;
	path?: string | null;
	https?: boolean | null;
	customEntrypoint?: string | null;
	stripPath?: boolean | null;
	internalPath?: string | null;
	middlewares?: string[] | null;
	enabled?: boolean | null;
	certificateType?: string | null;
	customCertResolver?: string | null;
	domainType?: string | null;
	tlsPlan?: TlsPlan | null;
}

export interface CentralizedComposeLike {
	composeId: string;
	appName: string;
	composeType?: string | null;
}

/**
 * Deterministic, collision-resistant Traefik file name for a Compose workload.
 * Characters that could escape the managed file directory are replaced.
 */
export const centralizedComposeFileName = (appName: string) => {
	const safe = String(appName ?? "")
		.normalize("NFKD")
		.replace(/[^a-zA-Z0-9_-]/g, "_")
		.replace(/_+/g, "_")
		.replace(/^_+|_+$/g, "")
		.slice(0, 120);
	return `compose-${safe || "workload"}`;
};

/** Normalize a Traefik resource name by removing provider suffixes like @file. */
export const normalizeTraefikIdentity = (name: string | null | undefined) =>
	String(name ?? "")
		.trim()
		.replace(/@[A-Za-z0-9_-]+$/, "")
		.toLowerCase();

/** Shared deterministic identity generator used by route generation, confirmation, diagnostics and cleanup. */
export const centralizedRouterName = (
	appName: string,
	uniqueConfigKey: number | string,
	entrypoint: string,
) => `${appName}-${uniqueConfigKey}-${entrypoint}`;

export const centralizedServiceName = (
	appName: string,
	uniqueConfigKey: number | string,
) => `${appName}-service-${uniqueConfigKey}`;

export const centralizedMiddlewareNames = (
	appName: string,
	uniqueConfigKey: number | string,
) => ({
	stripPrefix: `stripprefix-${appName}-${uniqueConfigKey}`,
	addPrefix: `addprefix-${appName}-${uniqueConfigKey}`,
});

export interface CentralizedComposeIdentity {
	serviceName: string;
	routerName: string;
	entrypoint: string;
}

/** Resolve the exact router/service names that must exist for one domain. */
export const centralizedComposeIdentity = (params: {
	appName: string;
	uniqueConfigKey: number | string;
	customEntrypoint?: string | null;
	https?: boolean | null;
}): CentralizedComposeIdentity => {
	const entrypoint =
		params.customEntrypoint || (params.https ? "websecure" : "web");
	return {
		serviceName: centralizedServiceName(
			params.appName,
			params.uniqueConfigKey,
		),
		routerName: centralizedRouterName(
			params.appName,
			params.uniqueConfigKey,
			entrypoint,
		),
		entrypoint,
	};
};

const toPunycode = (host: string): string => {
	try {
		return new URL(`http://${host}`).hostname;
	} catch {
		return host;
	}
};

const assertSafeHost = (host: string): string => {
	if (!host || /[`\s\r\n/\\"']/.test(host)) {
		throw new Error("INVALID_ROUTE_HOST");
	}
	return host;
};

const assertSafePath = (path: string): string => {
	if (!path.startsWith("/") || /[`\r\n]/.test(path)) {
		throw new Error("INVALID_ROUTE_PATH");
	}
	return path;
};

export const allocationKey = (
	serviceName: string,
	containerPort: number,
) => `${serviceName}:${containerPort}`;

/**
 * Build the file-provider dynamic configuration for all enabled Compose
 * domains routed by a centralized ingress. Pure function: it never performs
 * I/O, so callers and tests can validate the deterministic output.
 */
export function buildCentralizedComposeConfig(params: {
	appName: string;
	domains: CentralizedDomainLike[];
	privateAddress: string;
	allocations: Record<string, number>;
}): FileConfig {
	const { appName, domains, privateAddress, allocations } = params;
	const config: FileConfig = {
		http: { routers: {}, services: {}, middlewares: {} },
	};

	for (const domain of domains) {
		if (!domain.enabled) continue;
		const serviceName = domain.serviceName;
		if (!serviceName) continue;
		const containerPort = domain.port ?? 3000;
		const allocatedPort = allocations[allocationKey(serviceName, containerPort)];
		if (!allocatedPort) continue;
		const key = String(domain.uniqueConfigKey);
		const host = assertSafeHost(toPunycode(domain.host));
		const routePath =
			domain.path && domain.path !== "/" ? assertSafePath(domain.path) : null;
		const rule = `${hostRule(host)}${routePath ? ` && PathPrefix(\`${domain.path}\`)` : ""}`;

		const serviceId = centralizedServiceName(appName, key);
		config.http!.services![serviceId] = {
			loadBalancer: {
				servers: [{ url: `http://${privateAddress}:${allocatedPort}` }],
				passHostHeader: true,
			},
		};

		const { stripPrefix: stripName, addPrefix: addName } =
			centralizedMiddlewareNames(appName, key);
		if (domain.stripPath && routePath) {
			config.http!.middlewares![stripName] = {
				stripPrefix: { prefixes: [domain.path!] },
			};
		}
		if (
			domain.internalPath &&
			domain.internalPath !== "/" &&
			domain.internalPath !== domain.path
		) {
			config.http!.middlewares![addName] = {
				addPrefix: { prefix: domain.internalPath },
			};
		}

		const baseMiddlewares = (includeGatewayErrors: boolean): string[] => {
			const list: string[] = [];
			if (includeGatewayErrors) {
				list.push(GATEWAY_ERRORS_MIDDLEWARE_NAME);
			}
			if (domain.stripPath && routePath) list.push(stripName);
			if (
				domain.internalPath &&
				domain.internalPath !== "/" &&
				domain.internalPath !== domain.path
			)
				list.push(addName);
			if (domain.middlewares?.length) list.push(...domain.middlewares);
			return list;
		};

		const https = Boolean(domain.https);
		const customEntrypoint = domain.customEntrypoint || null;
		const tls = https
			? routerTls({
					...domain,
					https: Boolean(domain.https),
					tlsPlan: domain.tlsPlan,
				})
			: {};

		if (customEntrypoint) {
			const routerName = centralizedRouterName(appName, key, customEntrypoint);
			config.http!.routers![routerName] = {
				rule,
				service: serviceId,
				entryPoints: [customEntrypoint],
				middlewares: baseMiddlewares(true),
				...(https ? { tls } : {}),
			};
		} else {
			const webRouterName = centralizedRouterName(appName, key, "web");
			if (https) {
				config.http!.routers![webRouterName] = {
					rule,
					service: serviceId,
					entryPoints: ["web"],
					middlewares: ["redirect-to-https"],
				};
				const secureRouterName = centralizedRouterName(
					appName,
					key,
					"websecure",
				);
				config.http!.routers![secureRouterName] = {
					rule,
					service: serviceId,
					entryPoints: ["websecure"],
					middlewares: baseMiddlewares(true),
					tls,
				};
			} else {
				config.http!.routers![webRouterName] = {
					rule,
					service: serviceId,
					entryPoints: ["web"],
					middlewares: baseMiddlewares(true),
				};
			}
		}
	}

	return config;
}

const workloadOrganizationId = async (
	compose: CentralizedComposeLike,
): Promise<string | null> => {
	try {
		const row = await db.query.compose.findFirst({
			where: (table: any, { eq: eqFn }: any) =>
				eqFn(table.composeId, compose.composeId),
			columns: { composeId: true },
			with: {
				environment: { with: { project: { columns: { organizationId: true } } } },
			},
		});
		return (
			(row as any)?.environment?.project?.organizationId ?? null
		);
	} catch {
		return null;
	}
};

/**
 * Publish (or remove) all managed dynamic routes for a Compose workload on the
 * effective ingress server. No-op for distributed/local ingress.
 */
export async function publishCentralizedComposeRoutes(params: {
	compose: CentralizedComposeLike & { serverId?: string | null };
	domains: CentralizedDomainLike[];
	organizationId?: string | null;
}): Promise<{ published: boolean; ingressServerId: string | null; file?: string }> {
	const { compose, domains } = params;
	const organizationId =
		params.organizationId ?? (await workloadOrganizationId(compose));
	if (!organizationId || !compose.serverId) {
		return { published: false, ingressServerId: null };
	}
	if (compose.composeType && compose.composeType !== "docker-compose") {
		throw new IngressError(
			"CENTRALIZED_SWARM_UNSUPPORTED",
			`Centralized ingress is not supported for Docker Swarm workloads (${compose.appName}). Use distributed ingress or Docker Compose.`,
			compose.serverId,
		);
	}
	const ingress = await resolveIngressTarget({
		organizationId,
		workloadServerId: compose.serverId,
	});
	if (!isCentralizedIngress(ingress)) {
		return { published: false, ingressServerId: ingress.ingressServerId };
	}
	if (!ingress.ingressServerId && !ingress.workloadServerId) {
		return { published: false, ingressServerId: null };
	}
	const privateAddress = ingress.privateRoutingAddress;
	if (!privateAddress) {
		throw new IngressError(
			"REMOTE_PRIVATE_ADDRESS_MISSING",
			`Server ${compose.serverId} has no usable private routing address. Configure one before routing public domains.`,
			compose.serverId,
		);
	}

	const allocations: Record<string, number> = {};
	const upstreamByDomain = new Map<string, string>();
	for (const domain of domains) {
		if (!domain.enabled || !domain.serviceName) continue;
		const containerPort = domain.port ?? 3000;
		const allocation = await allocatePrivatePort({
			organizationId,
			serverId: compose.serverId,
			composeId: compose.composeId,
			serviceName: domain.serviceName,
			containerPort,
		});
		allocations[allocationKey(domain.serviceName, containerPort)] =
			allocation.allocatedPort;
		upstreamByDomain.set(
			String(domain.uniqueConfigKey),
			`http://${privateAddress}:${allocation.allocatedPort}`,
		);
	}

	const config = buildCentralizedComposeConfig({
		appName: compose.appName,
		domains,
		privateAddress,
		allocations,
	});
	const file = centralizedComposeFileName(compose.appName);
	const ingressServerId = ingress.ingressServerId;
	if (hasMeaningfulTraefikResources(config)) {
		await applyTraefikConfig(config, file, { serverId: ingressServerId });
	} else {
		// No enabled routes: writing an empty config removes the managed file.
		await applyTraefikConfig({ http: {} }, file, { serverId: ingressServerId });
	}

	// Persist resolved routing metadata for diagnostics (best effort).
	for (const domain of domains) {
		const upstream =
			upstreamByDomain.get(String(domain.uniqueConfigKey)) ?? null;
		try {
			await db
				.update(domainsTable)
				.set({
					ingressServerId: ingressServerId ?? null,
					upstreamUrl: upstream,
				})
				.where(
					eq(
						domainsTable.domainId,
						(domain as CentralizedDomainLike & { domainId?: string }).domainId ?? "",
					),
				);
		} catch {
			// Metadata persistence must not hide a successfully published route.
		}
	}
	return { published: true, ingressServerId, file };
}

/** Remove the managed centralized route file for a Compose. */
export async function removeCentralizedComposeRoutes(params: {
	compose: CentralizedComposeLike & { serverId?: string | null };
	organizationId?: string | null;
}): Promise<boolean> {
	const { compose } = params;
	const organizationId =
		params.organizationId ?? (await workloadOrganizationId(compose));
	if (!organizationId || !compose.serverId) return false;
	const ingress = await resolveIngressTarget({
		organizationId,
		workloadServerId: compose.serverId,
	});
	if (!isCentralizedIngress(ingress)) return false;
	const file = centralizedComposeFileName(compose.appName);
	await applyTraefikConfig(
		{ http: {} },
		file,
		{ serverId: ingress.ingressServerId },
	);
	return true;
}
