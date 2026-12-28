import { createHash } from "node:crypto";
import { db } from "@notploy/server/db";
import {
	deployments as deploymentsTable,
	domains as domainsTable,
	ingressRouteManifest,
	serverPortAllocation,
} from "@notploy/server/db/schema";
import { and, desc, eq, inArray, isNull, ne } from "drizzle-orm";
import { stringify } from "yaml";
import {
	IngressError,
	isCentralizedIngress,
	resolveIngressTarget,
	ingressHost,
} from "../../services/ingress";
import { allocatePrivatePort } from "../../services/port-allocation";
import { hostRule, routerTls, type TlsPlan } from "../tls/strategy";
import {
	applyTraefikConfig,
	checkTraefikRuntimeState,
	hasMeaningfulTraefikResources,
	readConfig,
	readRemoteConfig,
	type TraefikApplyVerification,
} from "./application";
import type { FileConfig } from "./file-types";
import { GATEWAY_ERRORS_MIDDLEWARE_NAME } from "./gateway-errors";
import { withTraefikLock } from "./lock";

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
		serviceName: centralizedServiceName(params.appName, params.uniqueConfigKey),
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

export const allocationKey = (serviceName: string, containerPort: number) =>
	`${serviceName}:${containerPort}`;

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
		const allocatedPort =
			allocations[allocationKey(serviceName, containerPort)];
		if (!allocatedPort) continue;
		const key = String(domain.uniqueConfigKey);
		const host = assertSafeHost(toPunycode(domain.host));
		const routePath =
			domain.path && domain.path !== "/" ? assertSafePath(domain.path) : null;
		const rule = `${hostRule(host)}${routePath ? ` && PathPrefix(\`${domain.path}\`)` : ""}`;

		const serviceId = centralizedServiceName(appName, key);
		config.http!.services![serviceId] = {
			loadBalancer: {
				servers: [{ url: `http://${ingressHost(privateAddress)}:${allocatedPort}` }],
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

	// Traefik's file provider rejects empty standalone sections such as
	// `middlewares: {}`. Omit sections that contain no resources so the
	// generated file is always accepted by Traefik.
	const http = config.http;
	if (http) {
		if (http.middlewares && Object.keys(http.middlewares).length === 0) {
			delete http.middlewares;
		}
		if (http.routers && Object.keys(http.routers).length === 0) {
			delete http.routers;
		}
		if (http.services && Object.keys(http.services).length === 0) {
			delete http.services;
		}
	}

	return config;
}

// ---------------------------------------------------------------------------
// Ownership manifest
// ---------------------------------------------------------------------------

export interface CentralizedOwnershipManifest {
	organizationId?: string | null;
	composeId?: string;
	appName: string;
	workloadServerId?: string | null;
	ingressServerId?: string | null;
	/** Deterministic configuration generation (hash of the generated config). */
	generation: string;
	/** Immutable deployment revision owning this manifest lifetime. */
	deploymentRevision?: string | null;
	/** Managed Traefik dynamic file basename, without extension. */
	file: string;
	routers: string[];
	services: string[];
	middlewares: string[];
	allocationIds?: string[];
}

export const centralizedConfigGeneration = (config: FileConfig): string =>
	createHash("sha256").update(stringify(config)).digest("hex");

export const buildCentralizedOwnership = (params: {
	appName: string;
	config: FileConfig;
	organizationId?: string | null;
	composeId?: string;
	workloadServerId?: string | null;
	ingressServerId?: string | null;
	allocationIds?: string[];
	deploymentRevision?: string | null;
}): CentralizedOwnershipManifest => {
	const http = params.config.http ?? {};
	return {
		organizationId: params.organizationId ?? null,
		composeId: params.composeId,
		appName: params.appName,
		workloadServerId: params.workloadServerId ?? null,
		ingressServerId: params.ingressServerId ?? null,
		deploymentRevision: params.deploymentRevision ?? null,
		generation:
			Object.keys(http.routers ?? {}).length === 0 &&
			Object.keys(http.services ?? {}).length === 0
				? createHash("sha256")
						.update(`empty:${centralizedComposeFileName(params.appName)}`)
						.digest("hex")
				: centralizedConfigGeneration(params.config),
		file: centralizedComposeFileName(params.appName),
		routers: Object.keys(http.routers ?? {}),
		services: Object.keys(http.services ?? {}),
		middlewares: Object.keys(http.middlewares ?? {}),
		allocationIds: params.allocationIds ?? [],
	};
};

const manifestToOwnership = (
	row: typeof ingressRouteManifest.$inferSelect,
): CentralizedOwnershipManifest => ({
	organizationId: row.organizationId,
	composeId: row.composeId,
	appName: row.appName,
	workloadServerId: row.workloadServerId,
	ingressServerId: row.ingressServerId,
	deploymentRevision: row.deploymentRevision ?? null,
	generation: row.generation,
	file: row.file,
	routers: row.routers ?? [],
	services: row.services ?? [],
	middlewares: row.middlewares ?? [],
	allocationIds: row.allocationIds ?? [],
});

export const loadActiveCentralizedManifest = async (params: {
	composeId?: string;
	file?: string;
	ingressServerId?: string | null;
}): Promise<CentralizedOwnershipManifest | null> => {
	try {
		const conditions = [eq(ingressRouteManifest.active, true)];
		if (params.composeId) {
			conditions.push(eq(ingressRouteManifest.composeId, params.composeId));
		}
		if (params.file) {
			conditions.push(eq(ingressRouteManifest.file, params.file));
		}
		if (params.ingressServerId !== undefined) {
			conditions.push(
				params.ingressServerId === null
					? isNull(ingressRouteManifest.ingressServerId)
					: eq(
							ingressRouteManifest.ingressServerId,
							params.ingressServerId,
						),
			);
		}
		const row = await db.query.ingressRouteManifest.findFirst({
			where: and(...conditions),
			orderBy: (table, { desc }) => [desc(table.updatedAt)],
		});
		return row ? manifestToOwnership(row) : null;
	} catch {
		return null;
	}
};

/** Latest deployment revision of a Compose, used as workload owning token. */
export const latestComposeDeploymentRevision = async (
	composeId: string,
): Promise<string | null> => {
	try {
		const rows = await db
			.select({ deploymentId: deploymentsTable.deploymentId })
			.from(deploymentsTable)
			.where(eq(deploymentsTable.composeId, composeId))
			.orderBy(desc(deploymentsTable.createdAt))
			.limit(1);
		return rows[0]?.deploymentId ?? null;
	} catch {
		return null;
	}
};

export const persistCentralizedManifest = async (params: {
	ownership: CentralizedOwnershipManifest;
	composeId: string;
	workloadServerId: string | null;
	ingressServerId: string | null;
	organizationId: string;
}): Promise<void> => {
	const now = new Date().toISOString();
	const { ownership } = params;
	const deploymentRevision = ownership.deploymentRevision ?? null;
	await db.transaction(async (tx) => {
		// Atomic active-manifest replacement. Refuse to take ownership of a
		// managed file that is currently active for another organization or
		// Compose; an unsuccessful update must keep the previous ownership.
		const conflicting = await tx
			.select({
				id: ingressRouteManifest.id,
				organizationId: ingressRouteManifest.organizationId,
				composeId: ingressRouteManifest.composeId,
			})
			.from(ingressRouteManifest)
			.where(
				and(
					eq(ingressRouteManifest.active, true),
					eq(ingressRouteManifest.file, ownership.file),
					params.ingressServerId === null
						? isNull(ingressRouteManifest.ingressServerId)
						: eq(
								ingressRouteManifest.ingressServerId,
								params.ingressServerId,
							),
				),
			);
		const other = conflicting.find(
			(row) =>
				row.composeId !== params.composeId ||
				row.organizationId !== params.organizationId,
		);
		if (other) throw new Error("INGRESS_MANIFEST_OWNERSHIP_CONFLICT");
		await tx
			.update(ingressRouteManifest)
			.set({ active: false, updatedAt: now })
			.where(
				and(
					eq(ingressRouteManifest.composeId, params.composeId),
					eq(ingressRouteManifest.active, true),
				),
			);
		await tx
			.insert(ingressRouteManifest)
			.values({
				organizationId: params.organizationId,
				composeId: params.composeId,
				appName: ownership.appName,
				workloadServerId: params.workloadServerId,
				ingressServerId: params.ingressServerId,
				deploymentRevision,
				generation: ownership.generation,
				file: ownership.file,
				routers: ownership.routers,
				services: ownership.services,
				middlewares: ownership.middlewares,
				allocationIds: ownership.allocationIds ?? [],
				active: true,
				createdAt: now,
				updatedAt: now,
			})
			.onConflictDoUpdate({
				target: [
					ingressRouteManifest.ingressServerId,
					ingressRouteManifest.file,
					ingressRouteManifest.generation,
				],
				set: {
					organizationId: params.organizationId,
					composeId: params.composeId,
					appName: ownership.appName,
					workloadServerId: params.workloadServerId,
					deploymentRevision,
					routers: ownership.routers,
					services: ownership.services,
					middlewares: ownership.middlewares,
					allocationIds: ownership.allocationIds ?? [],
					active: true,
					updatedAt: now,
				},
			});
	});
};

/**
 * Compare-and-set manifest deactivation. Only the exact historical ownership
 * generation with the same organization, Compose, ingress server and
 * deployment revision is deactivated. Newer manifests stay untouched.
 */
export const deactivateCentralizedManifests = async (params: {
	composeId?: string;
	file?: string;
	generation?: string;
	deploymentRevision?: string | null;
	organizationId?: string | null;
	ingressServerId?: string | null;
	keepComposeId?: string;
}): Promise<number> => {
	const conditions = [eq(ingressRouteManifest.active, true)];
	if (params.composeId) {
		conditions.push(eq(ingressRouteManifest.composeId, params.composeId));
	}
	if (params.keepComposeId) {
		conditions.push(ne(ingressRouteManifest.composeId, params.keepComposeId));
	}
	if (params.file) {
		conditions.push(eq(ingressRouteManifest.file, params.file));
	}
	if (params.generation) {
		conditions.push(eq(ingressRouteManifest.generation, params.generation));
	}
	if (params.deploymentRevision !== undefined) {
		conditions.push(
			params.deploymentRevision === null
				? isNull(ingressRouteManifest.deploymentRevision)
				: eq(
						ingressRouteManifest.deploymentRevision,
						params.deploymentRevision,
					),
		);
	}
	if (params.organizationId !== undefined) {
		conditions.push(
			params.organizationId === null
				? isNull(ingressRouteManifest.organizationId)
				: eq(ingressRouteManifest.organizationId, params.organizationId),
		);
	}
	if (params.ingressServerId !== undefined) {
		conditions.push(
			params.ingressServerId === null
				? isNull(ingressRouteManifest.ingressServerId)
				: eq(
						ingressRouteManifest.ingressServerId,
						params.ingressServerId,
					),
		);
	}
	const updated = await db
		.update(ingressRouteManifest)
		.set({ active: false, updatedAt: new Date().toISOString() })
		.where(and(...conditions))
		.returning({ id: ingressRouteManifest.id });
	return updated.length;
};

// ---------------------------------------------------------------------------
// Runtime verification (pure helpers)
// ---------------------------------------------------------------------------

export interface CentralizedRuntimeObservation {
	runtimeAvailable: boolean;
	routers: Array<{
		name: string;
		provider?: string;
		status?: string;
		rule?: string | null;
		service?: string | null;
		entryPoints?: string[];
		middlewares?: string[];
		tls?: boolean | Record<string, unknown> | null;
		certResolver?: string | null;
		error?: string | null;
	}>;
	services: Array<{
		name: string;
		provider?: string;
		status?: string;
		type?: string;
		servers?: string[] | null;
	}>;
	middlewares?: Array<{ name: string; provider?: string; status?: string }>;
}

export interface CentralizedRemovalVerification {
	verified: boolean;
	fileRemoved: boolean;
	runtimeAvailable: boolean;
	issues: string[];
	checkedAt: string;
}

/**
 * Verify a centralized route generation was removed using exact ownership
 * identities. Provider suffixes (@file) are normalized. Unavailable runtime
 * data is never treated as proof of removal, and unrelated resources are
 * ignored because only exact owned identities are inspected.
 */
export const verifyCentralizedOwnershipRemoved = (params: {
	ownership: Pick<
		CentralizedOwnershipManifest,
		"file" | "routers" | "services" | "middlewares"
	>;
	fileExists: boolean;
	observation: CentralizedRuntimeObservation | null;
}): CentralizedRemovalVerification => {
	const issues: string[] = [];
	const fileRemoved = !params.fileExists;
	if (!fileRemoved) issues.push("CONFIGURATION_NOT_REMOVED");
	const observation = params.observation;
	if (!observation?.runtimeAvailable) {
		issues.push("RUNTIME_VERIFICATION_UNAVAILABLE");
		return {
			verified: false,
			fileRemoved,
			runtimeAvailable: false,
			issues,
			checkedAt: new Date().toISOString(),
		};
	}
	const check = (
		items: Array<{ name: string; status?: string }> | undefined,
		owned: string[],
		kind: string,
	) => {
		const ownedIds = new Set(owned.map(normalizeTraefikIdentity));
		for (const item of items ?? []) {
			if (!ownedIds.has(normalizeTraefikIdentity(item.name))) continue;
			if (item.status === "disabled") continue;
			issues.push(
				`${kind}_REMOVAL_NOT_APPLIED:${normalizeTraefikIdentity(item.name)}`,
			);
		}
	};
	check(observation.routers, params.ownership.routers, "ROUTER");
	check(observation.services, params.ownership.services, "SERVICE");
	check(
		observation.middlewares,
		params.ownership.middlewares ?? [],
		"MIDDLEWARE",
	);
	return {
		verified: issues.length === 0,
		fileRemoved,
		runtimeAvailable: true,
		issues,
		checkedAt: new Date().toISOString(),
	};
};

/** Pure expected-vs-observed runtime comparison for one desired config. */
export const checkCentralizedRuntimeConfig = (params: {
	expected: FileConfig;
	observation: CentralizedRuntimeObservation | null;
}): { ok: boolean; runtimeAvailable: boolean; issues: string[] } => {
	if (!params.observation?.runtimeAvailable) {
		return {
			ok: false,
			runtimeAvailable: false,
			issues: ["RUNTIME_VERIFICATION_UNAVAILABLE"],
		};
	}
	const issues = checkTraefikRuntimeState({
		expected: params.expected,
		routers: params.observation.routers as never,
		services: params.observation.services as never,
		middlewares: (params.observation.middlewares ?? undefined) as never,
	});
	return {
		ok: issues.length === 0,
		runtimeAvailable: true,
		issues,
	};
};

// ---------------------------------------------------------------------------
// Backend readiness
// ---------------------------------------------------------------------------

export type BackendReadinessStatus =
	| "ready"
	| "stopped"
	| "container_missing"
	| "missing_binding"
	| "wrong_binding"
	| "public_binding"
	| "unavailable";

export interface BackendReadiness {
	serviceName: string;
	containerPort: number;
	allocatedPort: number;
	address: string;
	status: BackendReadinessStatus;
	detail?: string;
	redeployRequired: boolean;
}

/**
 * Inspect the real workload containers on the workload server before a route
 * is advertised. A database reservation proves intent only; the container
 * must be running and bound to the expected private address/port.
 */
export async function inspectBackendReadiness(params: {
	serverId: string;
	appName: string;
	address: string;
	expectedOwnership?: {
		organizationId: string;
		composeId: string;
		workloadServerId: string;
		deploymentRevision?: string | null;
	};
	targets: Array<{
		serviceName: string;
		containerPort: number;
		allocatedPort: number;
		protocol?: "tcp" | "udp";
	}>;
}): Promise<BackendReadiness[]> {
	const { serverId, address, targets, expectedOwnership } = params;
	const failed = (
		status: BackendReadinessStatus,
		detail?: string,
		redeployRequired = status !== "unavailable",
	): BackendReadiness[] =>
		targets.map((target) => ({
			...target,
			address,
			status,
			detail,
			redeployRequired,
		}));
	let docker: any;
	try {
		const { getRemoteDocker } = await import("../servers/remote-docker");
		docker = await getRemoteDocker(serverId);
	} catch (error) {
		return failed(
			"unavailable",
			error instanceof Error ? error.message : "Docker unavailable",
			false,
		);
	}
	let containers: any[];
	try {
		containers = (await docker.listContainers({
			all: true,
			filters: { label: [`com.docker.compose.project=${params.appName}`] },
		})) as any[];
	} catch (error) {
		return failed(
			"unavailable",
			error instanceof Error ? error.message : "Docker inspect failed",
			false,
		);
	}
	return targets.map((target): BackendReadiness => {
		const base = {
			serviceName: target.serviceName,
			containerPort: target.containerPort,
			allocatedPort: target.allocatedPort,
			address,
		};
		const protocol = target.protocol ?? "tcp";
		const candidates = (containers ?? []).filter((container) => {
			const labels = container.Labels ?? {};
			if (
				labels["com.docker.compose.project"] !== params.appName ||
				labels["com.docker.compose.service"] !== target.serviceName
			)
				return false;
			if (!expectedOwnership) return true;
			// Containers managed by Notploy centralized ingress must carry the
			// exact ownership identity of this deployment. A reused application
			// name or a different deployment revision is never accepted.
			if (labels["notploy.ingress.managed"] !== "true") return false;
			if (labels["notploy.ingress.organizationId"] !== expectedOwnership.organizationId)
				return false;
			if (labels["notploy.ingress.composeId"] !== expectedOwnership.composeId)
				return false;
			if (
				labels["notploy.ingress.workloadServerId"] !==
				expectedOwnership.workloadServerId
			)
				return false;
			if (
				expectedOwnership.deploymentRevision &&
				labels["notploy.ingress.deploymentRevision"] !==
					expectedOwnership.deploymentRevision
			)
				return false;
			return true;
		});
		if (!candidates.length) {
			return {
				...base,
				status: "container_missing",
				detail: `no container found for service ${target.serviceName}`,
				redeployRequired: true,
			};
		}
		const running = candidates.filter(
			(container) => !container.State || container.State === "running",
		);
		if (!running.length) {
			return {
				...base,
				status: "stopped",
				detail: `container state=${candidates[0]?.State ?? "unknown"}`,
				redeployRequired: false,
			};
		}
		let publicBinding = false;
		let wrongBinding: string | null = null;
		for (const container of running) {
			const ports = Array.isArray(container.Ports) ? container.Ports : [];
			const samePort = ports.filter(
				(port: any) =>
					port.PublicPort === target.allocatedPort &&
					(!port.Type || String(port.Type).toLowerCase() === protocol),
			);
			if (
				samePort.some((port: any) => port.IP === "0.0.0.0" || port.IP === "::")
			) {
				publicBinding = true;
			}
			const matches = samePort.some(
				(port: any) =>
					(port.PrivatePort === undefined ||
						port.PrivatePort === target.containerPort) &&
					(!port.IP || port.IP === address),
			);
			if (matches && !publicBinding) {
				return { ...base, status: "ready", redeployRequired: false };
			}
			if (samePort.length) {
				wrongBinding = samePort
					.map(
						(port: any) =>
							`${port.IP ?? "*"}:${port.PublicPort}->${port.PrivatePort}`,
					)
					.join(", ");
			}
		}
		if (publicBinding) {
			return {
				...base,
				status: "public_binding",
				detail: `port ${target.allocatedPort} is bound to 0.0.0.0/::`,
				redeployRequired: true,
			};
		}
		if (wrongBinding) {
			return {
				...base,
				status: "wrong_binding",
				detail: `observed ${wrongBinding}; expected ${address}:${target.allocatedPort}:${target.containerPort}/${protocol}`,
				redeployRequired: true,
			};
		}
		return {
			...base,
			status: "missing_binding",
			detail: `expected ${address}:${target.allocatedPort}:${target.containerPort}/${protocol}`,
			redeployRequired: true,
		};
	});
}

// ---------------------------------------------------------------------------
// Publish / remove
// ---------------------------------------------------------------------------

const workloadOrganizationId = async (
	compose: CentralizedComposeLike,
): Promise<string | null> => {
	try {
		const row = await db.query.compose.findFirst({
			where: (table: any, { eq: eqFn }: any) =>
				eqFn(table.composeId, compose.composeId),
			columns: { composeId: true },
			with: {
				environment: {
					with: { project: { columns: { organizationId: true } } },
				},
			},
		});
		return (row as any)?.environment?.project?.organizationId ?? null;
	} catch {
		return null;
	}
};

const readManagedFile = async (
	file: string,
	serverId: string | null,
): Promise<string | null> => {
	try {
		return serverId ? await readRemoteConfig(serverId, file) : readConfig(file);
	} catch {
		return null;
	}
};

const observeRuntime = async (
	serverId: string | null,
): Promise<CentralizedRuntimeObservation | null> => {
	try {
		const { getTraefikRuntimeOverview } = await import(
			"../../services/traefik-runtime"
		);
		const overview = await getTraefikRuntimeOverview(serverId, true);
					return {
				runtimeAvailable: Boolean(overview.runtimeAvailable),
				routers: overview.routers.map((router) => ({
					name: router.name,
					provider: router.provider,
					status: router.status,
					rule: router.rule,
					service: router.service,
					entryPoints: router.entryPoints,
					middlewares: router.middlewares,
					tls: router.tls,
					certResolver: router.certResolver,
					error: router.error,
				})),
				services: overview.services.map((service) => ({
					name: service.name,
					provider: service.provider,
					status: service.status,
					type: service.type,
					servers: service.servers,
				})),
				middlewares: overview.middlewares.map((middleware) => ({
					name: middleware.name,
					provider: middleware.provider,
					status: middleware.status,
				})),
			};
	} catch {
		return null;
	}
};

export interface ManagedRemoval {
	removed: boolean;
	verified: boolean;
	pending: boolean;
	fileRemoved: boolean;
	runtimeAvailable: boolean;
	issues: string[];
}

const verifyOwnershipRemovedNow = async (
	ownership: Pick<
		CentralizedOwnershipManifest,
		"file" | "routers" | "services" | "middlewares"
	>,
	serverId: string | null,
): Promise<CentralizedRemovalVerification> => {
	const fileExists = (await readManagedFile(ownership.file, serverId)) !== null;
	const observation = await observeRuntime(serverId);
	return verifyCentralizedOwnershipRemoved({
		ownership,
		fileExists,
		observation,
	});
};

const removeManagedFile = async (params: {
	ingressServerId: string | null;
	ownership: CentralizedOwnershipManifest;
}): Promise<ManagedRemoval> => {
	const { ingressServerId, ownership } = params;
	const file = ownership.file;
	const exists = (await readManagedFile(file, ingressServerId)) !== null;
	if (exists) {
		const result = await applyTraefikConfig({ http: {} }, file, {
			serverId: ingressServerId,
			verify: async () => {
				const check = await verifyOwnershipRemovedNow(
					ownership,
					ingressServerId,
				);
				if (!check.fileRemoved) throw new Error("CONFIGURATION_NOT_REMOVED");
				if (check.runtimeAvailable && !check.verified) {
					// Confirmed removal failure: throw so apply rolls back and keeps
					// the previous valid route file instead of dropping ownership.
					throw new Error(
						`ROUTER_REMOVAL_NOT_APPLIED: ${check.issues.join("; ")}`,
					);
				}
				return {
					status: check.runtimeAvailable
						? "configuration-operational"
						: "runtime-verification-unavailable",
					runtimeAvailable: check.runtimeAvailable,
					runtimeVerified: check.verified,
					fileApplied: true,
					issues: check.issues,
					appName: file,
					checkedAt: check.checkedAt,
				};
			},
		});
		const verification = result.verification;
		return {
			removed: true,
			verified: Boolean(verification?.runtimeVerified),
			pending: !verification?.runtimeVerified,
			fileRemoved: true,
			runtimeAvailable: Boolean(verification?.runtimeAvailable),
			issues: verification?.issues ?? [],
		};
	}
	const check = await verifyOwnershipRemovedNow(ownership, ingressServerId);
	return {
		removed: false,
		verified: check.verified,
		pending: !check.verified,
		fileRemoved: true,
		runtimeAvailable: check.runtimeAvailable,
		issues: check.issues,
	};
};

export type CentralizedIngressStatus =
	| "not_applicable"
	| "pending"
	| "active"
	| "degraded";

export interface CentralizedPublishResult {
	published: boolean;
	ingressServerId: string | null;
	file?: string;
	generation?: string;
	status: CentralizedIngressStatus;
	runtimeVerified: boolean;
	fileApplied: boolean;
	changed: boolean;
	diagnostics: Array<{ code: string; detail?: string; serviceName?: string }>;
	redeployRequiredServices: string[];
}

const updateDomainRoutingMetadata = async (
	domains: CentralizedDomainLike[],
	ingressServerId: string | null,
	upstreamByDomain: Map<string, string> | null,
) => {
	for (const domain of domains) {
		const upstream =
			upstreamByDomain?.get(String(domain.uniqueConfigKey)) ?? null;
		const row = domain as CentralizedDomainLike & {
			domainId?: string;
			ingressServerId?: string | null;
			upstreamUrl?: string | null;
		};
		const domainId = row.domainId;
		if (!domainId) continue;
		if (
			row.ingressServerId !== undefined &&
			(row.ingressServerId ?? null) === (ingressServerId ?? null) &&
			(row.upstreamUrl ?? null) === upstream
		) {
			continue;
		}
		try {
			await db
				.update(domainsTable)
				.set({
					ingressServerId: ingressServerId ?? null,
					upstreamUrl: upstream,
				})
				.where(eq(domainsTable.domainId, domainId));
		} catch {
			// Metadata persistence must not hide a published route.
		}
	}
};

const markDomainsRedeployRequired = async (
	domains: CentralizedDomainLike[],
) => {
	for (const domain of domains) {
		const domainId = (domain as CentralizedDomainLike & { domainId?: string })
			.domainId;
		if (!domainId || !domain.tlsPlan || domain.tlsPlan.redeployRequired)
			continue;
		try {
			await db
				.update(domainsTable)
				.set({ tlsPlan: { ...domain.tlsPlan, redeployRequired: true } })
				.where(eq(domainsTable.domainId, domainId));
		} catch {
			// Best effort; compose ingress status still reports the requirement.
		}
	}
};

/**
 * Publish (or remove) all managed dynamic routes for a Compose workload on the
 * effective ingress server. No-op for distributed/local ingress.
 *
 * Backend bindings are verified on the workload server before a route is
 * advertised. Runtime verification results are propagated to the caller so a
 * written file never becomes "active" without evidence.
 */
export async function publishCentralizedComposeRoutes(params: {
	compose: CentralizedComposeLike & { serverId?: string | null };
	domains: CentralizedDomainLike[];
	organizationId?: string | null;
}): Promise<CentralizedPublishResult> {
	const { compose, domains } = params;
	const organizationId =
		params.organizationId ?? (await workloadOrganizationId(compose));
	const base: CentralizedPublishResult = {
		published: false,
		ingressServerId: null,
		status: "not_applicable",
		runtimeVerified: false,
		fileApplied: false,
		changed: false,
		diagnostics: [],
		redeployRequiredServices: [],
	};
	if (!organizationId || !compose.serverId) {
		return base;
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
		composeType: compose.composeType,
	});
	if (!isCentralizedIngress(ingress)) {
		return { ...base, ingressServerId: ingress.ingressServerId };
	}
	if (!ingress.ingressServerId && !ingress.workloadServerId) {
		return base;
	}
	const privateAddress = ingress.privateRoutingAddress;
	if (!privateAddress) {
		throw new IngressError(
			"REMOTE_PRIVATE_ADDRESS_MISSING",
			`Server ${compose.serverId} has no usable private routing address. Configure one before routing public domains.`,
			compose.serverId,
		);
	}
	const ingressServerId = ingress.ingressServerId;
	const file = centralizedComposeFileName(compose.appName);
	// Capture narrowed values for use inside the async lock callback.
	const organizationIdValue: string = organizationId;
	const workloadServerId: string = compose.serverId;

	return await withTraefikLock(
		{ serverId: ingressServerId, resource: `file:${file}` },
		async (lock) => {
			await lock.assertOwned();
			const enabled = domains.filter(
				(domain) => domain.enabled && domain.serviceName,
			);
			const allocations: Record<string, number> = {};
			const upstreamByDomain = new Map<string, string>();
			const allocationIds: string[] = [];
			const targetsByService = new Map<
				string,
				{
					serviceName: string;
					containerPort: number;
					allocatedPort: number;
					protocol: "tcp";
				}
			>();
			for (const domain of enabled) {
				const containerPort = domain.port ?? 3000;
				const allocation = await allocatePrivatePort({
					organizationId: organizationIdValue,
					serverId: workloadServerId,
					composeId: compose.composeId,
					serviceName: domain.serviceName!,
					containerPort,
				});
				allocations[allocationKey(domain.serviceName!, containerPort)] =
					allocation.allocatedPort;
				upstreamByDomain.set(
					String(domain.uniqueConfigKey),
					`http://${ingressHost(privateAddress)}:${allocation.allocatedPort}`,
				);
				if (!allocationIds.includes(allocation.id)) {
					allocationIds.push(allocation.id);
				}
				targetsByService.set(
					allocationKey(domain.serviceName!, containerPort),
					{
						serviceName: domain.serviceName!,
						containerPort,
						allocatedPort: allocation.allocatedPort,
						protocol: "tcp",
					},
				);
			}

			// Truly empty desired state: withdraw previously owned routes.
			if (!enabled.length) {
				const previous = await loadActiveCentralizedManifest({
					composeId: compose.composeId,
				});
				let status: CentralizedIngressStatus = "not_applicable";
				let runtimeVerified = false;
				let diagnostics: CentralizedPublishResult["diagnostics"] = [];
				if (previous) {
					const removal = await removeManagedFile({
						ingressServerId,
						ownership: previous,
					});
					runtimeVerified = removal.verified;
					if (removal.verified) {
						await deactivateCentralizedManifests({
							composeId: compose.composeId,
							file: previous.file,
							generation: previous.generation,
							deploymentRevision: previous.deploymentRevision ?? null,
							organizationId: previous.organizationId ?? null,
							ingressServerId: previous.ingressServerId ?? null,
						});
						await updateDomainRoutingMetadata(domains, ingressServerId, null);
					} else {
						status = "pending";
						diagnostics = [
							{
								code: removal.issues[0] ?? "INGRESS_REMOVAL_PENDING",
								detail: removal.issues.join("; "),
							},
						];
					}
				} else {
					await updateDomainRoutingMetadata(domains, ingressServerId, null);
				}
				return {
					...base,
					ingressServerId,
					file,
					published: true,
					fileApplied: true,
					changed: Boolean(previous),
					status,
					runtimeVerified,
					diagnostics,
				};
			}

			// Verify real private backend bindings before publication.
			const readinessDeploymentRevision =
				await latestComposeDeploymentRevision(compose.composeId);
			const readiness = await inspectBackendReadiness({
				serverId: workloadServerId,
				appName: compose.appName,
				address: privateAddress,
				expectedOwnership: {
					organizationId: organizationIdValue,
					composeId: compose.composeId,
					workloadServerId,
					deploymentRevision: readinessDeploymentRevision,
				},
				targets: [...targetsByService.values()],
			});
			const diagnostics: CentralizedPublishResult["diagnostics"] = [];
			const unavailable = readiness.filter(
				(item) => item.status === "unavailable",
			);
			if (unavailable.length) {
				// Docker unreachable: preserve the current published routes and
				// report pending; reconciliation retries with bounded backoff.
				await updateDomainRoutingMetadata(domains, ingressServerId, null);
				return {
					...base,
					ingressServerId,
					file,
					status: "pending",
					diagnostics: [
						{
							code: "BACKEND_READINESS_UNAVAILABLE",
							detail: unavailable[0]?.detail,
						},
					],
				};
			}
			const readinessByKey = new Map(
				readiness.map((item) => [
					allocationKey(item.serviceName, item.containerPort),
					item,
				]),
			);
			const excludedKeys = new Set<string>();
			const redeployRequiredServices: string[] = [];
			for (const item of readiness) {
				if (item.status === "ready") continue;
				const key = allocationKey(item.serviceName, item.containerPort);
				if (item.status === "stopped") {
					// Keep the recoverable route; report the workload condition.
					diagnostics.push({
						code: "BACKEND_STOPPED",
						detail: `service ${item.serviceName}: ${item.detail ?? "container is not running"}`,
						serviceName: item.serviceName,
					});
					continue;
				}
				excludedKeys.add(key);
				redeployRequiredServices.push(item.serviceName);
				const code =
					item.status === "container_missing"
						? "BACKEND_CONTAINER_MISSING"
						: item.status === "missing_binding"
							? "BACKEND_PORT_BINDING_MISSING"
							: item.status === "wrong_binding"
								? "BACKEND_PORT_BINDING_MISMATCH"
								: "BACKEND_PORT_PUBLIC_BINDING";
				diagnostics.push({
					code,
					detail: `service ${item.serviceName}: ${item.detail ?? item.status}. Redeploy the workload to bind the allocated private port.`,
					serviceName: item.serviceName,
				});
			}
			if (redeployRequiredServices.length) {
				await markDomainsRedeployRequired(
					enabled.filter((domain) => {
						const item = readinessByKey.get(
							allocationKey(domain.serviceName!, domain.port ?? 3000),
						);
						return Boolean(
							item &&
								excludedKeys.has(
									allocationKey(domain.serviceName!, domain.port ?? 3000),
								),
						);
					}),
				);
			}
			const readyDomains = enabled.filter(
				(domain) =>
					!excludedKeys.has(
						allocationKey(domain.serviceName!, domain.port ?? 3000),
					),
			);
			const deploymentRevision = await latestComposeDeploymentRevision(
				compose.composeId,
			);
			const config = buildCentralizedComposeConfig({
				appName: compose.appName,
				domains: readyDomains,
				privateAddress,
				allocations,
			});
			const ownership = buildCentralizedOwnership({
				appName: compose.appName,
				config,
				organizationId,
				composeId: compose.composeId,
				workloadServerId: compose.serverId,
				ingressServerId,
				allocationIds,
				deploymentRevision,
			});

			if (!hasMeaningfulTraefikResources(config)) {
				// Enabled domains exist but none has a verified backend binding.
				// Withdraw any previously published routes so traffic is never
				// sent to an unverified endpoint or a different process.
				const previous = await loadActiveCentralizedManifest({
					composeId: compose.composeId,
				});
				let runtimeVerified = false;
				let removalIssue: string | null = null;
				if (previous) {
					try {
						const removal = await removeManagedFile({
							ingressServerId,
							ownership: previous,
						});
						runtimeVerified = removal.verified;
						if (removal.verified) {
							await deactivateCentralizedManifests({
								composeId: compose.composeId,
								file: previous.file,
								generation: previous.generation,
								deploymentRevision: previous.deploymentRevision ?? null,
								organizationId: previous.organizationId ?? null,
								ingressServerId: previous.ingressServerId ?? null,
							});
						} else {
							removalIssue = removal.issues[0] ?? "INGRESS_REMOVAL_PENDING";
						}
					} catch (error) {
						removalIssue =
							error instanceof Error ? error.message : "INGRESS_REMOVAL_FAILED";
					}
				}
				await updateDomainRoutingMetadata(domains, ingressServerId, null);
				if (removalIssue) {
					diagnostics.push({
						code: removalIssue.split(":")[0] ?? "INGRESS_REMOVAL_FAILED",
						detail: removalIssue,
					});
				}
				return {
					...base,
					ingressServerId,
					file,
					generation: ownership.generation,
					published: false,
					fileApplied: false,
					status: removalIssue ? "degraded" : "pending",
					runtimeVerified,
					diagnostics,
					redeployRequiredServices,
				};
			}

			const candidateYaml = stringify(config);
			const existing = await readManagedFile(file, ingressServerId);
			const activeManifest = await loadActiveCentralizedManifest({
				composeId: compose.composeId,
			});
			const fileOwner = await loadActiveCentralizedManifest({
				file,
				ingressServerId,
			});
			if (
				fileOwner &&
				(fileOwner.composeId !== compose.composeId ||
					fileOwner.organizationId !== organizationIdValue)
			) {
				throw new Error("INGRESS_MANIFEST_OWNERSHIP_CONFLICT");
			}
			const generationMatches =
				activeManifest?.generation === ownership.generation &&
				activeManifest?.composeId === compose.composeId &&
				(activeManifest?.deploymentRevision ?? null) ===
					(ownership.deploymentRevision ?? null) &&
				(activeManifest?.ingressServerId ?? null) === ingressServerId &&
				activeManifest?.organizationId === organizationIdValue;
			let changed = true;
			let verification: TraefikApplyVerification | null = null;
			if (existing === candidateYaml && generationMatches) {
				const observation = await observeRuntime(ingressServerId);
				const check = checkCentralizedRuntimeConfig({
					expected: config,
					observation,
				});
				if (check.ok) {
					changed = false;
				}
			}
			if (changed) {
				const result = await applyTraefikConfig(config, file, {
					serverId: ingressServerId,
				});
				verification = result.verification;
			}
			await lock.assertOwned();
			const runtimeVerified = changed
				? Boolean(verification?.runtimeVerified)
				: true;
			const runtimeIssues = verification?.issues ?? [];
			const failedRuntime =
				Boolean(verification?.runtimeAvailable) && runtimeIssues.length > 0;
			if (failedRuntime) {
				diagnostics.push({
					code: runtimeIssues[0] ?? "RUNTIME_VERIFICATION_FAILED",
					detail: runtimeIssues.join("; "),
				});
			} else if (!runtimeVerified) {
				diagnostics.push({
					code: "RUNTIME_VERIFICATION_UNAVAILABLE",
					detail:
						"Traefik runtime verification is unavailable; route publication is pending.",
				});
			}
			const status: CentralizedIngressStatus = runtimeVerified
				? diagnostics.length
					? "degraded"
					: "active"
				: failedRuntime
					? "degraded"
					: "pending";
			if (changed || !generationMatches) {
				await persistCentralizedManifest({
					ownership,
					composeId: compose.composeId,
					workloadServerId,
					ingressServerId,
					organizationId: organizationIdValue,
				});
			}
			await updateDomainRoutingMetadata(
				domains,
				ingressServerId,
				upstreamByDomain,
			);
			return {
				published: true,
				ingressServerId,
				file,
				generation: ownership.generation,
				status,
				runtimeVerified,
				fileApplied: true,
				changed,
				diagnostics,
				redeployRequiredServices,
			};
		},
	);
}

export interface CentralizedRemovalResult {
	applicable: boolean;
	removed: boolean;
	verified: boolean;
	pending: boolean;
	file?: string;
	generation?: string;
	issues: string[];
	ownership?: CentralizedOwnershipManifest;
}

const deriveOwnershipForCompose = async (params: {
	compose: CentralizedComposeLike & { serverId?: string | null };
	domains: CentralizedDomainLike[];
	privateAddress: string;
	organizationId: string;
	ingressServerId: string | null;
}): Promise<CentralizedOwnershipManifest> => {
	const allocations: Record<string, number> = {};
	const allocationIds: string[] = [];
	try {
		const rows = await db.query.serverPortAllocation.findMany({
			where: eq(serverPortAllocation.composeId, params.compose.composeId),
		});
		for (const row of rows) {
			allocations[allocationKey(row.serviceName, row.containerPort)] =
				row.allocatedPort;
			allocationIds.push(row.id);
		}
	} catch {
		// No allocation rows readable; ownership still includes deterministic names.
	}
	// Always fill missing allocation keys with a placeholder so deterministic
	// router/service/middleware identities are captured even before the first
	// deployment has created a binding.
	for (const domain of params.domains) {
		if (!domain.enabled || !domain.serviceName) continue;
		const key = allocationKey(domain.serviceName, domain.port ?? 3000);
		if (!allocations[key]) allocations[key] = 1;
	}
	const config = buildCentralizedComposeConfig({
		appName: params.compose.appName,
		domains: params.domains,
		privateAddress: params.privateAddress,
		allocations,
	});
	return buildCentralizedOwnership({
		appName: params.compose.appName,
		config,
		organizationId: params.organizationId,
		composeId: params.compose.composeId,
		workloadServerId: params.compose.serverId ?? null,
		ingressServerId: params.ingressServerId,
		allocationIds,
		deploymentRevision: await latestComposeDeploymentRevision(
			params.compose.composeId,
		),
	});
};

export const captureCentralizedOwnership = deriveOwnershipForCompose;

/**
 * Remove owned centralized resources without resolving the Compose row. Used
 * by durable cleanup reconciliation after the Compose row may already be gone.
 */
export async function removeCentralizedIngressOwnership(params: {
	ingressServerId: string | null;
	ownership: CentralizedOwnershipManifest;
}): Promise<ManagedRemoval> {
	return await withTraefikLock(
		{
			serverId: params.ingressServerId,
			resource: `file:${params.ownership.file}`,
		},
		async (lock) => {
			await lock.assertOwned();
			return await removeManagedFile(params);
		},
	);
}

/**
 * Remove the managed centralized route file for a Compose using exact
 * ownership identities. Returns whether removal is verified; an unavailable
 * runtime yields `verified: false` (pending), never a false success.
 */
export async function removeCentralizedComposeRoutes(params: {
	compose: CentralizedComposeLike & { serverId?: string | null };
	domains?: CentralizedDomainLike[];
	organizationId?: string | null;
	ownership?: CentralizedOwnershipManifest | null;
}): Promise<CentralizedRemovalResult> {
	const { compose } = params;
	const empty: CentralizedRemovalResult = {
		applicable: false,
		removed: false,
		verified: false,
		pending: false,
		issues: [],
	};
	const organizationId =
		params.organizationId ?? (await workloadOrganizationId(compose));
	if (!organizationId || !compose.serverId) return empty;
	const ingress = await resolveIngressTarget({
		organizationId,
		workloadServerId: compose.serverId,
		composeType: compose.composeType,
	});
	if (!isCentralizedIngress(ingress) && !params.ownership) return empty;
	const ingressServerId = ingress.ingressServerId;
	const ownership =
		params.ownership ??
		(await loadActiveCentralizedManifest({ composeId: compose.composeId })) ??
		(await deriveOwnershipForCompose({
			compose,
			domains: params.domains ?? [],
			privateAddress: ingress.privateRoutingAddress ?? "",
			organizationId,
			ingressServerId,
		}));
	return await withTraefikLock(
		{ serverId: ingressServerId, resource: `file:${ownership.file}` },
		async (lock) => {
			await lock.assertOwned();
			const removal = await removeManagedFile({
				ingressServerId,
				ownership,
			});
			return {
				applicable: true,
				removed: removal.removed,
				verified: removal.verified,
				pending: removal.pending,
				file: ownership.file,
				generation: ownership.generation,
				issues: removal.issues,
				ownership,
			};
		},
	);
}
