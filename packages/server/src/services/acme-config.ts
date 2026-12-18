import { z } from "zod";
import { getWebServerSettings } from "./web-server-settings";
import { getStaticConfig } from "./traefik-runtime";

export type AcmeEmailState = "configured" | "missing" | "invalid" | "conflicting";

export interface ResolvedAcmeEmail {
	email: string | null;
	state: AcmeEmailState;
	source: "database" | "traefik" | "none";
	databaseEmail: string | null;
	traefikEmail: string | null;
	message?: string;
}

export const PLACEHOLDER_EMAILS = new Set(["test@localhost.com", "test@example.com", ""]);

const normalizeEmail = (value: string | null | undefined): string | null => {
	const trimmed = value?.trim() ?? "";
	return trimmed.length > 0 ? trimmed : null;
};

const isPlaceholderEmail = (email: string | null): boolean => {
	if (!email) return false;
	return PLACEHOLDER_EMAILS.has(email.toLowerCase());
};

const isValidEmail = (email: string): boolean => z.string().email().safeParse(email).success;

export const inspectAcmeEmail = (value: string | null | undefined): { email: string | null; state: "configured" | "missing" | "invalid" } => {
	const email = normalizeEmail(value);
	if (!email) return { email: null, state: "missing" };
	if (isPlaceholderEmail(email)) return { email: null, state: "missing" }; // legacy placeholder treated as unconfigured
	if (!isValidEmail(email)) return { email, state: "invalid" };
	return { email, state: "configured" };
};

export function resolveAcmeEmailFromValues(input: {
	dbEmail?: string | null;
	traefikEmail?: string | null;
}): ResolvedAcmeEmail {
	const traefik = inspectAcmeEmail(input.traefikEmail);
	const dbState = inspectAcmeEmail(input.dbEmail);

	if (dbState.state === "invalid") {
		// Invalid persisted value must not override a valid Traefik configuration.
		if (traefik.state === "configured") {
			return {
				email: traefik.email,
				state: "conflicting",
				source: "traefik",
				databaseEmail: dbState.email,
				traefikEmail: traefik.email,
				message: "Stored ACME contact email is invalid; using Traefik configuration.",
			};
		}
		return {
			email: null,
			state: "invalid",
			source: "database",
			databaseEmail: dbState.email,
			traefikEmail: traefik.email,
			message: "Stored ACME contact email is invalid.",
		};
	}
	if (dbState.state === "configured") {
		if (traefik.state === "configured" && traefik.email!.toLowerCase() !== dbState.email!.toLowerCase()) {
			// DB is explicit admin setting; prefer it but report conflict for diagnostics/reconciliation.
			return {
				email: dbState.email,
				state: "conflicting",
				source: "database",
				databaseEmail: dbState.email,
				traefikEmail: traefik.email,
				message: "Stored ACME contact email differs from Traefik configuration.",
			};
		}
		if (traefik.state === "invalid") {
			return {
				email: dbState.email,
				state: "conflicting",
				source: "database",
				databaseEmail: dbState.email,
				traefikEmail: traefik.email,
				message: "Traefik ACME contact email is invalid.",
			};
		}
		return { email: dbState.email, state: "configured", source: "database", databaseEmail: dbState.email, traefikEmail: traefik.email };
	}

	// No usable DB email. Fall back to Traefik only when it is valid.
	if (traefik.state === "configured") {
		return { email: traefik.email, state: "configured", source: "traefik", databaseEmail: null, traefikEmail: traefik.email };
	}
	if (traefik.state === "invalid") {
		return {
			email: null,
			state: "invalid",
			source: "traefik",
			databaseEmail: null,
			traefikEmail: traefik.email,
			message: "Traefik ACME contact email is invalid.",
		};
	}

	return { email: null, state: "missing", source: "none", databaseEmail: null, traefikEmail: null, message: "ACME contact email is not configured." };
}

export async function resolveAcmeEmail(serverId: string | null, provided?: string | null): Promise<ResolvedAcmeEmail> {
	const { config } = await getStaticConfig(serverId);
	const traefikRaw = config?.certificatesResolvers?.letsencrypt?.acme?.email;
	let dbRaw: string | null | undefined = provided;
	if (serverId === null && provided === undefined) {
		const settings = await getWebServerSettings();
		dbRaw = settings?.letsEncryptEmail;
	}
	return resolveAcmeEmailFromValues({
		dbEmail: typeof dbRaw === "string" ? dbRaw : dbRaw ?? null,
		traefikEmail: typeof traefikRaw === "string" ? traefikRaw : null,
	});
}

export async function requireAcmeEmail(serverId: string | null, provided?: string | null): Promise<string> {
	const resolved = await resolveAcmeEmail(serverId, provided);
	if (resolved.state === "configured") return resolved.email!;
	if (resolved.state === "conflicting") {
		// Only allow when conflict is "invalid DB but valid Traefik" (we selected traefik source).
		if (resolved.source === "traefik" && resolved.email) return resolved.email;
		throw new Error("ACME_EMAIL_CONFIGURATION_MISMATCH");
	}
	if (resolved.state === "invalid") throw new Error("ACME_EMAIL_INVALID");
	throw new Error("ACME_EMAIL_NOT_CONFIGURED");
}
