import { isIP } from "node:net";

/**
 * Explicit ingress ownership.
 *
 * - `centralized`: the primary Notploy instance (or a chosen ingress server)
 *   terminates TLS and routes public traffic to a remote workload.
 * - `distributed`: the workload server manages its own Traefik and TLS.
 * - `dedicated`: a dedicated ingress server that is neither the main instance
 *   nor the workload server.
 */
export type IngressMode = "centralized" | "distributed" | "dedicated";

export type IngressTransport =
	| "local-docker"
	| "private-network"
	| "wireguard"
	| "tunnel";

export interface IngressCapabilities {
	/** The ingress server owns Traefik and public routing. */
	publicRouting: boolean;
	/** The ingress server owns TLS and ACME certificate lifecycle. */
	tls: boolean;
	/** Workload traffic uses a private address between workload and ingress. */
	privateNetworking: boolean;
}

export interface ResolvedIngressTarget {
	organizationId: string;
	/** Server that executes the workload. `null` means the local instance. */
	workloadServerId: string | null;
	/** Server that owns public routing and Traefik. `null` means local instance. */
	ingressServerId: string | null;
	ingressMode: IngressMode;
	/** Server that owns the public certificate lifecycle. */
	tlsOwnerServerId: string | null;
	transport: IngressTransport;
	/** Address the ingress uses to reach the workload. */
	privateRoutingAddress: string | null;
	/** Supported operations for this resolved topology. */
	capabilities: IngressCapabilities;
}

export type IngressErrorCode =
	| "INGRESS_CONFIGURATION_MISSING"
	| "INGRESS_SERVER_UNAVAILABLE"
	| "INGRESS_SERVER_ORGANIZATION_MISMATCH"
	| "INGRESS_MODE_UNSUPPORTED"
	| "INGRESS_TRANSPORT_UNSUPPORTED"
	| "CENTRALIZED_SWARM_UNSUPPORTED"
	| "REMOTE_PRIVATE_ADDRESS_MISSING"
	| "REMOTE_PRIVATE_ADDRESS_INVALID"
	| "REMOTE_SERVICE_IDENTITY_MISMATCH";

export class IngressError extends Error {
	readonly code: IngressErrorCode;
	readonly serverId: string | null;

	constructor(code: IngressErrorCode, detail: string, serverId?: string | null) {
		super(`${code}: ${detail}`);
		this.name = "IngressError";
		this.code = code;
		this.serverId = serverId ?? null;
	}
}

const VALID_MODES = new Set<IngressMode>([
	"centralized",
	"distributed",
	"dedicated",
]);

const VALID_TRANSPORTS = new Set<IngressTransport>([
	"local-docker",
	"private-network",
	"wireguard",
	"tunnel",
]);

/** Transports that are implemented for cross-server centralized routing. */
const SUPPORTED_CENTRALIZED_TRANSPORTS = new Set<IngressTransport>([
	"private-network",
]);

const normalizeMode = (value: unknown): IngressMode | null =>
	typeof value === "string" && VALID_MODES.has(value as IngressMode)
		? (value as IngressMode)
		: null;

const normalizeTransport = (value: unknown): IngressTransport | null =>
	typeof value === "string" && VALID_TRANSPORTS.has(value as IngressTransport)
		? (value as IngressTransport)
		: null;

/**
 * Returns true when the address can be used as a private workload upstream:
 * a concrete IPv4/IPv6 address that is not unspecified, loopback or link-local.
 */
export const isUsablePrivateRoutingAddress = (
	value: string | null | undefined,
): boolean => {
	const address = typeof value === "string" ? value.trim() : "";
	if (!address) return false;
	if (isIP(address) === 0) return false;
	const lower = address.toLowerCase();
	if (lower === "0.0.0.0" || lower === "::" || lower === "localhost") return false;
	if (lower.startsWith("127.") || lower === "::1") return false;
	if (lower.startsWith("169.254.") || /^fe[89ab][0-9a-f]:/i.test(lower)) return false;
	return true;
};

export const ingressHost = (address: string) =>
	isIP(address) === 6 ? `[${address}]` : address;

interface ServerRow {
	serverId: string;
	organizationId: string;
	ipAddress: string | null;
	ingressMode?: string | null;
	ingressServerId?: string | null;
	privateRoutingAddress?: string | null;
	networkTransport?: string | null;
}

const fetchServerRow = async (
	serverId: string,
): Promise<ServerRow | null | "unavailable"> => {
	try {
		const { db } = await import("../db");
		const query = (db.query as any)?.server;
		if (typeof query?.findFirst !== "function") return "unavailable";
		const row = await query.findFirst({
			where: (table: any, { eq }: any) => eq(table.serverId, serverId),
			columns: {
				serverId: true,
				organizationId: true,
				ipAddress: true,
				ingressMode: true,
				ingressServerId: true,
				privateRoutingAddress: true,
				networkTransport: true,
			},
		});
		return row ? (row as ServerRow) : null;
	} catch {
		return "unavailable";
	}
};

/**
 * Authoritative resolver for the routing topology of a workload.
 *
 * Deterministic defaults preserve existing installations:
 * - local workload -> local ingress (`distributed` behaviour).
 * - remote Docker Compose -> primary instance, independent of server mode.
 * - other remote workload without explicit ingress settings -> `distributed`
 *   (workload server owns Traefik and TLS).
 * - remote workload with `ingressMode = "centralized"` -> the main instance
 *   (or `ingressServerId`) owns routing and TLS.
 */
export async function resolveIngressTarget(input: {
	organizationId: string;
	workloadServerId?: string | null;
	composeType?: string | null;
	/** Optional persisted override, e.g. from a domain row. */
	ingressServerIdOverride?: string | null;
}): Promise<ResolvedIngressTarget> {
	const { organizationId } = input;
	const workloadServerId = input.workloadServerId ?? null;
	const localCapabilities: IngressCapabilities = {
		publicRouting: true,
		tls: true,
		privateNetworking: false,
	};

	if (!workloadServerId) {
		return {
			organizationId,
			workloadServerId: null,
			ingressServerId: null,
			ingressMode: "distributed",
			tlsOwnerServerId: null,
			transport: "local-docker",
			privateRoutingAddress: null,
			capabilities: localCapabilities,
		};
	}

	const workload = await fetchServerRow(workloadServerId);

	// Unreadable or missing server data: keep the existing distributed
	// behaviour so unrelated flows do not change. Authorization is checked by
	// the caller before a route is created. Explicit ingress server references
	// still fail closed below.
	if (workload === "unavailable" || workload === null) {
		if (input.composeType === "docker-compose")
			throw new IngressError(
				"INGRESS_SERVER_UNAVAILABLE",
				"Cannot verify the remote Compose server.",
				workloadServerId,
			);
		return {
			organizationId,
			workloadServerId,
			ingressServerId: workloadServerId,
			ingressMode: "distributed",
			tlsOwnerServerId: workloadServerId,
			transport: "private-network",
			privateRoutingAddress: null,
			capabilities: { ...localCapabilities, privateNetworking: true },
		};
	}

	if (workload.organizationId !== organizationId) {
		throw new IngressError(
			"INGRESS_SERVER_ORGANIZATION_MISMATCH",
			`Server ${workloadServerId} does not belong to this organization.`,
			workloadServerId,
		);
	}

	const configuredMode = workload.ingressMode;
	if (
		configuredMode != null &&
		String(configuredMode).trim() !== "" &&
		normalizeMode(configuredMode) === null
	) {
		throw new IngressError(
			"INGRESS_CONFIGURATION_MISSING",
			`Server ${workloadServerId} has an unsupported ingress mode.`,
			workloadServerId,
		);
	}
	const serverMode = normalizeMode(workload.ingressMode) ?? "distributed";
	const primaryCompose = input.composeType === "docker-compose";
	const mode = primaryCompose ? "centralized" : serverMode;
	if (mode === "dedicated") {
		// Dedicated ingress has no complete lifecycle yet. Never expose it as
		// operational; existing rows fail with a structured capability error.
		throw new IngressError(
			"INGRESS_MODE_UNSUPPORTED",
			`Dedicated ingress mode is not supported yet. Use centralized or distributed ingress on server ${workloadServerId}.`,
			workloadServerId,
		);
	}
	const rawTransport = workload.networkTransport;
	const normalizedTransport = normalizeTransport(rawTransport);
	if (
		rawTransport != null &&
		String(rawTransport).trim() !== "" &&
		normalizedTransport === null
	) {
		throw new IngressError(
			"INGRESS_TRANSPORT_UNSUPPORTED",
			`Server ${workloadServerId} uses an unknown network transport.`,
			workloadServerId,
		);
	}
	const transport = normalizedTransport ?? "private-network";
	const configuredAddress =
		typeof workload.privateRoutingAddress === "string"
			? workload.privateRoutingAddress.trim()
			: "";
	// An explicit address is authoritative: never silently replace an invalid
	// administrator-provided address with the server connection IP.
	const privateRoutingAddress = configuredAddress
		? isUsablePrivateRoutingAddress(configuredAddress)
			? configuredAddress
			: null
		: isUsablePrivateRoutingAddress(workload.ipAddress)
			? workload.ipAddress!.trim()
			: null;

	if (mode === "distributed") {
		return {
			organizationId,
			workloadServerId,
			ingressServerId: workloadServerId,
			ingressMode: "distributed",
			tlsOwnerServerId: workloadServerId,
			transport,
			privateRoutingAddress,
			capabilities: { ...localCapabilities, privateNetworking: true },
		};
	}

	// Centralized: the main instance is the ingress unless an explicit ingress
	// server is configured. `null` refers to the primary Notploy instance.
	const requestedIngress = primaryCompose
		? null
		: input.ingressServerIdOverride !== undefined
			? input.ingressServerIdOverride
			: workload.ingressServerId ?? null;

	let ingressServerId: string | null = requestedIngress;

	if (ingressServerId) {
		const ingress = await fetchServerRow(ingressServerId);
		if (ingress === null) {
			throw new IngressError(
				"INGRESS_SERVER_UNAVAILABLE",
				`Ingress server ${ingressServerId} was not found.`,
				ingressServerId,
			);
		}
		if (ingress === "unavailable") {
			// Cannot verify ownership; fall back to the main instance only when
			// no explicit ingress server is stored.
			if (workload.ingressServerId) {
				throw new IngressError(
					"INGRESS_SERVER_UNAVAILABLE",
					`Ingress server ${ingressServerId} could not be verified.`,
					ingressServerId,
				);
			}
			ingressServerId = null;
		} else if (ingress.organizationId !== organizationId) {
			throw new IngressError(
				"INGRESS_SERVER_ORGANIZATION_MISMATCH",
				`Ingress server ${ingressServerId} does not belong to this organization.`,
				ingressServerId,
			);
		}
	}

	// Centralized routing on the workload server itself is distributed.
	const effectiveMode: IngressMode =
		ingressServerId === workloadServerId ? "distributed" : mode;
	const effectiveIngressServerId =
		effectiveMode === "distributed" ? workloadServerId : ingressServerId;
	const crossServer = effectiveIngressServerId !== workloadServerId;

	if (crossServer) {
		if (
			primaryCompose &&
			(!privateRoutingAddress ||
				!/^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|f[cd][\da-f]{2}:)/i.test(privateRoutingAddress))
		) {
			throw new IngressError(
				"REMOTE_PRIVATE_ADDRESS_INVALID",
				"Configure a private network address for the remote Compose service before routing through the main instance.",
				workloadServerId,
			);
		}
		if (!SUPPORTED_CENTRALIZED_TRANSPORTS.has(transport)) {
			throw new IngressError(
				"INGRESS_TRANSPORT_UNSUPPORTED",
				`Network transport ${transport} is not supported for centralized ingress on server ${workloadServerId}. Use private-network.`,
				workloadServerId,
			);
		}
		if (!privateRoutingAddress) {
			throw new IngressError(
				configuredAddress
					? "REMOTE_PRIVATE_ADDRESS_INVALID"
					: "REMOTE_PRIVATE_ADDRESS_MISSING",
				configuredAddress
					? `Server ${workloadServerId} has an invalid private routing address.`
					: `Server ${workloadServerId} has no usable private routing address. Configure one before using centralized ingress.`,
				workloadServerId,
			);
		}
	}

	return {
		organizationId,
		workloadServerId,
		ingressServerId: effectiveIngressServerId,
		ingressMode: effectiveMode,
		tlsOwnerServerId: effectiveIngressServerId,
		transport: crossServer ? transport : "local-docker",
		privateRoutingAddress,
		capabilities: {
			publicRouting: true,
			tls: true,
			privateNetworking: crossServer,
		},
	};
}

/** True when routes and TLS are owned by a different server than the workload. */
export const isCentralizedIngress = (target: ResolvedIngressTarget): boolean =>
	target.ingressMode !== "distributed" &&
	target.workloadServerId !== null &&
	target.ingressServerId !== target.workloadServerId;

export const describeIngressTarget = (target: ResolvedIngressTarget) =>
	`mode=${target.ingressMode} workload=${target.workloadServerId ?? "local"} ingress=${target.ingressServerId ?? "local"} tlsOwner=${target.tlsOwnerServerId ?? "local"}`;
