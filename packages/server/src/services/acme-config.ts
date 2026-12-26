import os from "node:os";
import { z } from "zod";
import { resolveCanonicalWebServerEmail } from "./web-server-canonical";

export type AcmeEmailState =
	| "configured"
	| "missing"
	| "invalid"
	| "conflicting";

export type AcmeEmailProvenance =
	| "instance-settings"
	| "local-traefik"
	| "remote-traefik"
	| "explicit"
	| "inherited-instance"
	| "none";

export interface ResolvedAcmeEmail {
	email: string | null;
	state: AcmeEmailState;
	source: "database" | "traefik" | "none";
	databaseEmail: string | null;
	traefikEmail: string | null;
	message?: string;
	targetServerId?: string | null;
	scope?: "local" | "remote";
	provenance?: AcmeEmailProvenance;
	/** Human-readable list of configuration sources that were inspected. */
	sources?: string[];
	inheritedFrom?: "instance" | null;
}

export const PLACEHOLDER_EMAILS = new Set([
	"test@localhost.com",
	"test@example.com",
	"",
]);

const normalizeEmail = (value: string | null | undefined): string | null => {
	const trimmed = typeof value === "string" ? value.trim() : "";
	return trimmed.length > 0 ? trimmed : null;
};

const isPlaceholderEmail = (email: string | null): boolean => {
	if (!email) return false;
	return PLACEHOLDER_EMAILS.has(email.toLowerCase());
};

const isValidEmail = (email: string): boolean =>
	z.string().email().safeParse(email).success;

export const inspectAcmeEmail = (
	value: string | null | undefined,
): { email: string | null; state: "configured" | "missing" | "invalid" } => {
	if (value != null && typeof value !== "string")
		return { email: null, state: "invalid" };
	const email = normalizeEmail(value);
	if (!email) return { email: null, state: "missing" };
	if (isPlaceholderEmail(email)) return { email: null, state: "missing" }; // legacy placeholder treated as unconfigured
	if (!isValidEmail(email)) return { email, state: "invalid" };
	return { email, state: "configured" };
};

interface DecoratedInput {
	targetServerId?: string | null;
	scope?: "local" | "remote";
	provenance?: AcmeEmailProvenance;
	sources?: string[];
	inheritedFrom?: "instance" | null;
}

const decorate = (
	resolved: ResolvedAcmeEmail,
	input: DecoratedInput,
): ResolvedAcmeEmail => ({
	...resolved,
	targetServerId: input.targetServerId ?? resolved.targetServerId ?? null,
	scope: input.scope ?? resolved.scope ?? "local",
	provenance: input.provenance ?? resolved.provenance ?? "none",
	sources: input.sources ?? resolved.sources ?? [],
	inheritedFrom: input.inheritedFrom ?? resolved.inheritedFrom ?? null,
});

export function resolveAcmeEmailFromValues(
	input: {
		dbEmail?: string | null;
		traefikEmail?: string | null;
	} & DecoratedInput,
): ResolvedAcmeEmail {
	const traefik = inspectAcmeEmail(input.traefikEmail);
	const dbState = inspectAcmeEmail(input.dbEmail);

	const finish = (resolved: ResolvedAcmeEmail) => decorate(resolved, input);

	if (dbState.state === "invalid") {
		// Invalid persisted value must not override a valid Traefik configuration.
		if (traefik.state === "configured") {
			return finish({
				email: traefik.email,
				state: "conflicting",
				source: "traefik",
				databaseEmail: dbState.email,
				traefikEmail: traefik.email,
				message:
					"Stored ACME contact email is invalid; using Traefik configuration.",
			});
		}
		return finish({
			email: null,
			state: "invalid",
			source: "database",
			databaseEmail: dbState.email,
			traefikEmail: traefik.email,
			message: "Stored ACME contact email is invalid.",
		});
	}
	if (dbState.state === "configured") {
		if (
			traefik.state === "configured" &&
			traefik.email!.toLowerCase() !== dbState.email!.toLowerCase()
		) {
			// DB is explicit admin setting; prefer it but report conflict for diagnostics/reconciliation.
			return finish({
				email: dbState.email,
				state: "conflicting",
				source: "database",
				databaseEmail: dbState.email,
				traefikEmail: traefik.email,
				message:
					"Stored ACME contact email differs from Traefik configuration.",
			});
		}
		if (traefik.state === "invalid") {
			return finish({
				email: dbState.email,
				state: "conflicting",
				source: "database",
				databaseEmail: dbState.email,
				traefikEmail: traefik.email,
				message: "Traefik ACME contact email is invalid.",
			});
		}
		return finish({
			email: dbState.email,
			state: "configured",
			source: "database",
			databaseEmail: dbState.email,
			traefikEmail: traefik.email,
		});
	}

	// No usable DB email. Fall back to Traefik only when it is valid.
	if (traefik.state === "configured") {
		return finish({
			email: traefik.email,
			state: "configured",
			source: "traefik",
			databaseEmail: null,
			traefikEmail: traefik.email,
		});
	}
	if (traefik.state === "invalid") {
		return finish({
			email: null,
			state: "invalid",
			source: "traefik",
			databaseEmail: null,
			traefikEmail: traefik.email,
			message: "Traefik ACME contact email is invalid.",
		});
	}

	return finish({
		email: null,
		state: "missing",
		source: "none",
		databaseEmail: null,
		traefikEmail: null,
		message: "ACME contact email is not configured.",
	});
}

/** Structured ACME configuration error (no secret material is included). */
export class AcmeConfigError extends Error {
	readonly code: string;
	readonly targetServerId: string | null;
	readonly scope: "local" | "remote";
	readonly sources: string[];
	readonly state: AcmeEmailState | "missing";
	readonly detail: string;

	constructor(
		code: string,
		resolved: ResolvedAcmeEmail,
		detail?: string,
	) {
		const sources = resolved.sources ?? [];
		const target = resolved.targetServerId ?? "local";
		const scope = resolved.scope ?? "local";
		const state = resolved.state;
		const base = `${code}: target=${target} scope=${scope} state=${state} checked=${sources.length ? sources.join(",") : "none"}`;
		super(detail ? `${base} detail=${detail}` : base);
		this.name = "AcmeConfigError";
		this.code = code;
		this.targetServerId = resolved.targetServerId ?? null;
		this.scope = scope;
		this.sources = sources;
		this.state = state;
		this.detail = detail ?? base;
	}
}

interface StoredInstanceConfig {
	email: string | null;
	valid: boolean;
	sources: string[];
	conflict?: string;
	serverIp?: string | null;
}

const inspectSettingsRows = (
	rows: Array<{ id?: string | null; letsEncryptEmail?: string | null; serverIp?: string | null }>,
): StoredInstanceConfig => {
	// Canonical resolution shared with settings reads, TLS planning and the
	// dashboard. Conflicting rows use the documented "most recently updated"
	// priority and always produce an explicit conflict diagnostic.
	const resolved = resolveCanonicalWebServerEmail(rows);
	return {
		email: resolved.email,
		valid: resolved.valid,
		sources: resolved.sources,
		conflict: resolved.conflictMessage ?? undefined,
		serverIp: resolved.serverIp,
	};
};

const readStoredInstanceConfig = async (): Promise<StoredInstanceConfig> => {
	const { db } = await import("../db");
	const query = db.query.webServerSettings as unknown as {
		findMany?: (args: unknown) => Promise<any[]>;
		findFirst?: (args: unknown) => Promise<any | null>;
	};
	const orderBy = (row: any, { asc }: any) => [asc(row.createdAt), asc(row.id)];
	const columns = {
		id: true,
		letsEncryptEmail: true,
		serverIp: true,
		createdAt: true,
		updatedAt: true,
		host: true,
		https: true,
		certificateType: true,
		customCertResolver: true,
		tlsPlan: true,
	};
	if (typeof query?.findMany === "function") {
		const rows = await query.findMany({ columns, orderBy });
		return inspectSettingsRows(rows ?? []);
	}
	if (typeof query?.findFirst === "function") {
		const row = await query.findFirst({ columns, orderBy });
		return inspectSettingsRows(row ? [row] : []);
	}
	return { email: null, valid: false, sources: ["instance-settings:unavailable"] };
};

const localInterfaceAddresses = (): Set<string> => {
	const addresses = new Set<string>();
	for (const entries of Object.values(os.networkInterfaces())) {
		for (const entry of entries ?? []) {
			if (entry.address) addresses.add(entry.address.toLowerCase());
		}
	}
	return addresses;
};

/**
 * A remote server row that points at the local host (for example the main
 * server registered as a managed server) targets the local Traefik. All other
 * serverIds are treated as remote and never inherit the instance database
 * unless the explicit inheritance policy allows it.
 */
const classifyTarget = async (
	serverId: string | null,
	organizationId?: string | null,
): Promise<{
	scope: "local" | "remote";
	sources: string[];
	serverFound: boolean;
	organizationMismatch: boolean;
}> => {
	if (!serverId) {
		return {
			scope: "local",
			sources: ["instance-settings"],
			serverFound: true,
			organizationMismatch: false,
		};
	}
	try {
		const { db } = await import("../db");
		// Keep the relational query object as the receiver: Drizzle's findFirst
		// reads its schema from `this`, so extracting the method unbound fails.
		const serverQuery = (db.query as any)?.server;
		if (typeof serverQuery?.findFirst !== "function") {
			return {
				scope: "remote",
				sources: [`server:${serverId}:unavailable`],
				serverFound: false,
				organizationMismatch: false,
			};
		}
		const serverRow = await serverQuery.findFirst({
			where: (row: any, { eq }: any) => eq(row.serverId, serverId),
			columns: { ipAddress: true, organizationId: true },
		});
		if (!serverRow) {
			return {
				scope: "remote",
				sources: [`server:${serverId}:not-found`],
				serverFound: false,
				organizationMismatch: false,
			};
		}
		// An IP match alone is not an authorization across organizations. When
		// the caller supplies its organization, a server row owned by another
		// organization must never be treated as local or allowed to inherit.
		const organizationMismatch =
			Boolean(organizationId) &&
			serverRow.organizationId !== organizationId;
		if (organizationMismatch) {
			return {
				scope: "remote",
				sources: [`server:${serverId}:organization-mismatch`],
				serverFound: true,
				organizationMismatch: true,
			};
		}
		const ip = typeof serverRow.ipAddress === "string" ? serverRow.ipAddress.trim().toLowerCase() : "";
		if (!ip) {
			return {
				scope: "remote",
				sources: [`server:${serverId}:ip-unknown`],
				serverFound: true,
				organizationMismatch: false,
			};
		}
		let matchesLocal = localInterfaceAddresses().has(ip);
		if (!matchesLocal) {
			try {
				const stored = await readStoredInstanceConfig();
				if (stored.serverIp && stored.serverIp.toLowerCase() === ip) {
					matchesLocal = true;
				}
			} catch {
				// Instance settings are unavailable; do not infer local ownership.
			}
		}
		return {
			scope: matchesLocal ? "local" : "remote",
			sources: [
				matchesLocal
					? `server:${serverId}:local-ip`
					: `server:${serverId}:remote-ip`,
			],
			serverFound: true,
			organizationMismatch: false,
		};
	} catch {
		return {
			scope: "remote",
			sources: [`server:${serverId}:lookup-failed`],
			serverFound: false,
			organizationMismatch: false,
		};
	}
};

const remoteInheritanceEnabled = (): boolean =>
	(process.env.NOTPLOY_REMOTE_ACME_INHERITANCE ?? "")
		.split(",")
		.map((value) => value.trim().toLowerCase())
		.includes("instance");

export async function resolveAcmeEmail(
	serverId: string | null | undefined,
	provided?: string | null,
	organizationId?: string | null,
): Promise<ResolvedAcmeEmail> {
	const targetServerId = serverId ?? null;
	const { getStaticConfig } = await import("./traefik-runtime");
	const target = await classifyTarget(targetServerId, organizationId);
	const scope = target.scope;
	const configServerId = scope === "local" ? null : targetServerId;
	const { config, raw: rawStaticConfig } = await getStaticConfig(configServerId);
	const traefikRaw = config?.certificatesResolvers?.letsencrypt?.acme?.email;
	const traefikEmail = typeof traefikRaw === "string" ? traefikRaw : null;
	const explicit = inspectAcmeEmail(provided);
	const sources = [
		...target.sources,
		scope === "local"
			? "traefik-static:local"
			: `traefik-static:server:${targetServerId}`,
	];

	let dbEmail: string | null = null;
	let provenance: AcmeEmailProvenance = "none";
	let inheritedFrom: "instance" | null = null;
	let conflictMessage: string | undefined;

	if (explicit.state === "configured") {
		// Explicit authorized configuration has the highest precedence.
		dbEmail = explicit.email;
		provenance = scope === "local" ? "instance-settings" : "explicit";
		sources.push("explicit");
	} else if (explicit.state === "invalid") {
		// A non-empty invalid value is an explicit configuration error; never
		// replace it silently with another source.
		dbEmail = typeof provided === "string" ? provided : null;
		provenance = "explicit";
		sources.push("explicit");
	} else if (scope === "local") {
		// Instance/local scope. Null, empty or placeholder frontend values must
		// never suppress a valid stored instance configuration.
		const stored = await readStoredInstanceConfig();
		dbEmail = stored.email;
		sources.push(...stored.sources);
		if (stored.valid) provenance = "instance-settings";
		conflictMessage = stored.conflict;
	} else if (target.organizationMismatch) {
		// Cross-organization target: read only its own Traefik configuration.
		// Never inherit the instance database configuration.
		sources.push("remote-policy:organization-mismatch");
	} else if (remoteInheritanceEnabled()) {
		// Explicit opt-in inheritance policy for remote servers. Only a missing
		// remote Traefik email inherits the instance email; an invalid remote
		// configuration stays an explicit error. A server whose row could not
		// be read or verified (inaccessible/not found/lookup failure) fails
		// closed: no inheritance is assumed from partial evidence.
		const remoteInspect = inspectAcmeEmail(traefikEmail);
		if (!target.serverFound || (scope === "remote" && !rawStaticConfig)) {
			// Missing or unreadable remote configuration: never inherit from
			// partial evidence. The caller receives an explicit diagnostic.
			sources.push("remote-policy:inheritance-unavailable");
		} else if (remoteInspect.state === "missing") {
			try {
				const stored = await readStoredInstanceConfig();
				sources.push(...stored.sources);
				if (stored.valid && stored.email) {
					dbEmail = stored.email;
					provenance = "inherited-instance";
					inheritedFrom = "instance";
					conflictMessage = stored.conflict;
				}
			} catch {
				sources.push("instance-settings:unavailable");
			}
		}
	} else {
		sources.push("remote-policy:isolated");
	}

	if (provenance === "none" && dbEmail === null && scope === "local") {
		// Keep provenance informative for diagnostics when no email exists.
		provenance = "none";
	}

	const resolved = resolveAcmeEmailFromValues({
		dbEmail,
		traefikEmail,
		targetServerId,
		scope,
		provenance,
		sources,
		inheritedFrom,
	});
	if (
		conflictMessage &&
		(resolved.state === "configured" || resolved.state === "conflicting")
	) {
		return {
			...resolved,
			state: "conflicting",
			message: conflictMessage,
		};
	}
	if (resolved.state === "configured" && resolved.source === "traefik") {
		return {
			...resolved,
			provenance:
				scope === "local" ? "local-traefik" : "remote-traefik",
		};
	}
	return resolved;
}

export async function requireAcmeEmail(
	serverId: string | null,
	provided?: string | null,
	organizationId?: string | null,
): Promise<string> {
	const resolved = await resolveAcmeEmail(serverId, provided, organizationId);
	if (resolved.state === "configured") return resolved.email!;
	if (resolved.state === "conflicting") {
		// Admin correction path: prefer an explicitly configured valid DB email.
		// Also accept valid Traefik fallback when DB is invalid/missing.
		if (resolved.email) return resolved.email;
		throw new AcmeConfigError(
			"ACME_EMAIL_CONFIGURATION_MISMATCH",
			resolved,
			resolved.message,
		);
	}
	if (resolved.state === "invalid") {
		throw new AcmeConfigError(
			"ACME_EMAIL_INVALID",
			resolved,
			resolved.message,
		);
	}
	throw new AcmeConfigError(
		"ACME_EMAIL_NOT_CONFIGURED",
		resolved,
		resolved.message,
	);
}

export const describeAcmeConfig = (resolved: ResolvedAcmeEmail): string =>
	`target=${resolved.targetServerId ?? "local"} scope=${resolved.scope ?? "local"} state=${resolved.state} source=${resolved.provenance ?? resolved.source} checked=${(resolved.sources ?? []).join(",")}`;
