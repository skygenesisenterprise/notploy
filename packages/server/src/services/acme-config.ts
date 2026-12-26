import os from "node:os";
import { z } from "zod";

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
	rows: Array<{ id?: string | null; letsEncryptEmail?: string | null }>,
): StoredInstanceConfig => {
	const validEmails: string[] = [];
	let invalidRaw: string | null = null;
	const sources = rows.map((row, index) => `instance-settings:${row.id ?? index}`);
	if (!sources.length) sources.push("instance-settings:none");
	for (const row of rows) {
		const inspected = inspectAcmeEmail(row.letsEncryptEmail ?? null);
		if (inspected.state === "configured" && inspected.email) {
			if (!validEmails.some((e) => e.toLowerCase() === inspected.email!.toLowerCase())) {
				validEmails.push(inspected.email);
			}
		} else if (inspected.state === "invalid" && invalidRaw === null) {
			invalidRaw = inspected.email;
		}
	}
	if (validEmails.length > 1) {
		return {
			email: validEmails[0]!,
			valid: true,
			sources,
			conflict: `Multiple Web Server configurations define different ACME emails (${validEmails.length} records). Using the first valid record.`,
		};
	}
	if (validEmails.length === 1) {
		return { email: validEmails[0]!, valid: true, sources };
	}
	return { email: invalidRaw, valid: false, sources };
};

const readStoredInstanceConfig = async (): Promise<StoredInstanceConfig> => {
	const { db } = await import("../db");
	const query = db.query.webServerSettings as unknown as {
		findMany?: (args: unknown) => Promise<any[]>;
		findFirst?: (args: unknown) => Promise<any | null>;
	};
	const orderBy = (row: any, { asc }: any) => [asc(row.createdAt)];
	if (typeof query?.findMany === "function") {
		const rows = await query.findMany({
			columns: { id: true, letsEncryptEmail: true, serverIp: true },
			orderBy,
		});
		const inspected = inspectSettingsRows(rows ?? []);
		const serverIp = rows?.[0]?.serverIp ?? null;
		return { ...inspected, serverIp: typeof serverIp === "string" ? serverIp : null };
	}
	if (typeof query?.findFirst === "function") {
		const row = await query.findFirst({
			columns: { id: true, letsEncryptEmail: true, serverIp: true },
			orderBy,
		});
		const inspected = inspectSettingsRows(row ? [row] : []);
		return {
			...inspected,
			serverIp:
				typeof row?.serverIp === "string" && row.serverIp.trim()
					? row.serverIp.trim()
					: null,
		};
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
): Promise<{
	scope: "local" | "remote";
	sources: string[];
	serverFound: boolean;
}> => {
	if (!serverId) {
		return { scope: "local", sources: ["instance-settings"], serverFound: true };
	}
	try {
		const { db } = await import("../db");
		const findServer = (db.query as any)?.server?.findFirst;
		if (typeof findServer !== "function") {
			return {
				scope: "remote",
				sources: [`server:${serverId}:unavailable`],
				serverFound: false,
			};
		}
		const serverRow = await findServer({
			where: (row: any, { eq }: any) => eq(row.serverId, serverId),
			columns: { ipAddress: true, organizationId: true },
		});
		if (!serverRow) {
			return {
				scope: "remote",
				sources: [`server:${serverId}:not-found`],
				serverFound: false,
			};
		}
		const ip = typeof serverRow.ipAddress === "string" ? serverRow.ipAddress.trim().toLowerCase() : "";
		if (!ip) {
			return {
				scope: "remote",
				sources: [`server:${serverId}:ip-unknown`],
				serverFound: true,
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
		};
	} catch {
		return {
			scope: "remote",
			sources: [`server:${serverId}:lookup-failed`],
			serverFound: false,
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
): Promise<ResolvedAcmeEmail> {
	const targetServerId = serverId ?? null;
	const { getStaticConfig } = await import("./traefik-runtime");
	const target = await classifyTarget(targetServerId);
	const scope = target.scope;
	const configServerId = scope === "local" ? null : targetServerId;
	const { config } = await getStaticConfig(configServerId);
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
	} else if (remoteInheritanceEnabled()) {
		// Explicit opt-in inheritance policy for remote servers. Only a missing
		// remote Traefik email inherits the instance email; an invalid remote
		// configuration stays an explicit error. No cross-organization config
		// is ever read: Web Server settings are instance-global.
		const remoteInspect = inspectAcmeEmail(traefikEmail);
		if (remoteInspect.state === "missing") {
			try {
				const stored = await readStoredInstanceConfig();
				sources.push(...stored.sources);
				if (stored.valid && stored.email) {
					dbEmail = stored.email;
					provenance = "inherited-instance";
					inheritedFrom = "instance";
				}
			} catch {
				sources.push("instance-settings:unavailable");
			}
		}
	} else {
		sources.push(`remote-policy:${remoteInheritanceEnabled() ? "instance" : "isolated"}`);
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
	if (conflictMessage && resolved.state === "configured") {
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
): Promise<string> {
	const resolved = await resolveAcmeEmail(serverId, provided);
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
