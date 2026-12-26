import { z } from "zod";

/**
 * Canonical resolution of Web Server settings rows.
 *
 * Policy (deterministic, documented and shared by settings reads/writes, ACME
 * resolution, TLS planning, certificate verification/recovery and the admin
 * diagnostics):
 *
 * 1. Rows with no routing identity (empty/placeholder email, empty host,
 *    certificateType "none", no serverIp and no TLS plan) are legacy empty
 *    records and never shadow a configured row.
 * 2. Remaining valid rows are compared on routing fields. When every valid
 *    row has the same values the oldest row (createdAt, then id) is canonical.
 * 3. When valid rows contradict each other, the most recently updated valid
 *    row (updatedAt, then createdAt, then id) is canonical and the conflict is
 *    reported explicitly. No row is deleted or merged automatically.
 * 4. When no valid row exists, the oldest row is returned as-is so an
 *    administrative correction can proceed deterministically.
 *
 * No row is ever deleted, and contradictory rows are never rewritten.
 */
export interface WebServerSettingsLike {
	id?: string | null;
	host?: string | null;
	serverIp?: string | null;
	https?: boolean | null;
	certificateType?: string | null;
	customCertResolver?: string | null;
	letsEncryptEmail?: string | null;
	tlsPlan?: unknown;
	createdAt?: Date | string | null;
	updatedAt?: Date | string | null;
}

export type WebServerSettingsResolutionState =
	| "none"
	| "single"
	| "legacy-empty"
	| "identical"
	| "conflict";

export interface WebServerSettingsResolution<T extends WebServerSettingsLike> {
	settings: T | null;
	rowId: string | null;
	rowIds: string[];
	validRowIds: string[];
	state: WebServerSettingsResolutionState;
	conflict: {
		fields: string[];
		rowIds: string[];
		canonicalRowId: string | null;
		message: string;
	} | null;
	/** Deterministic priority used when rows conflict. */
	policy: "oldest-identical" | "most-recently-updated" | "oldest-only" | "none";
}

const PLACEHOLDER_EMAILS = new Set(["test@localhost.com", "test@example.com"]);
const validEmail = (value: string) => z.string().email().safeParse(value).success;

export const normalizeCanonicalEmail = (value: string | null | undefined): string | null => {
	if (typeof value !== "string") return null;
	const trimmed = value.trim();
	if (!trimmed) return null;
	if (PLACEHOLDER_EMAILS.has(trimmed.toLowerCase())) return null;
	return trimmed;
};

const validResolvableEmail = (value: string | null | undefined): string | null => {
	const email = normalizeCanonicalEmail(value);
	return email && validEmail(email) ? email : null;
};

const timeValue = (value: Date | string | null | undefined): number => {
	if (!value) return 0;
	const parsed = value instanceof Date ? value.getTime() : Date.parse(value);
	return Number.isFinite(parsed) ? parsed : 0;
};

const tieBreak = (a: WebServerSettingsLike, b: WebServerSettingsLike) => {
	const created = timeValue(a.createdAt) - timeValue(b.createdAt);
	if (created !== 0) return created;
	return String(a.id ?? "").localeCompare(String(b.id ?? ""));
};

export const hasWebServerRoutingIdentity = (row: WebServerSettingsLike): boolean => {
	const host = typeof row.host === "string" ? row.host.trim() : "";
	const certificateType = row.certificateType ?? "none";
	const email = normalizeCanonicalEmail(row.letsEncryptEmail);
	// serverIp alone is not a routing identity: a legacy empty row may still
	// carry the detected panel address and must not shadow a configured row.
	return Boolean(
		host ||
			email ||
			(certificateType && certificateType !== "none") ||
			row.tlsPlan,
	);
};

const routingFingerprint = (row: WebServerSettingsLike) => {
	const email = normalizeCanonicalEmail(row.letsEncryptEmail);
	return JSON.stringify({
		host: typeof row.host === "string" ? row.host.trim().toLowerCase().replace(/\.$/, "") : "",
		serverIp: typeof row.serverIp === "string" ? row.serverIp.trim().toLowerCase() : "",
		https: Boolean(row.https),
		certificateType: row.certificateType ?? "none",
		customCertResolver: row.customCertResolver ?? null,
		// Invalid persisted email stays part of the identity so it is surfaced
		// instead of silently overwritten by another row.
		letsEncryptEmail: email ? email.toLowerCase() : null,
		tlsPlan: row.tlsPlan ?? null,
	});
};

const differingFields = (rows: WebServerSettingsLike[]): string[] => {
	const fields: Array<keyof WebServerSettingsLike> = [
		"host",
		"serverIp",
		"https",
		"certificateType",
		"customCertResolver",
		"letsEncryptEmail",
		"tlsPlan",
	];
	const normalized = (row: WebServerSettingsLike, field: keyof WebServerSettingsLike) => {
		if (field === "host") return typeof row.host === "string" ? row.host.trim().toLowerCase().replace(/\.$/, "") : "";
		if (field === "serverIp") return typeof row.serverIp === "string" ? row.serverIp.trim().toLowerCase() : "";
		if (field === "letsEncryptEmail") return normalizeCanonicalEmail(row.letsEncryptEmail)?.toLowerCase() ?? null;
		if (field === "https") return Boolean(row.https);
		if (field === "certificateType") return row.certificateType ?? "none";
		if (field === "customCertResolver") return row.customCertResolver ?? null;
		return JSON.stringify(row.tlsPlan ?? null);
	};
	return fields.filter((field) => {
		const first = normalized(rows[0]!, field);
		return rows.some((row) => normalized(row, field) !== first);
	});
};

export function resolveWebServerSettingsRows<T extends WebServerSettingsLike>(
	rows: T[],
): WebServerSettingsResolution<T> {
	const ordered = [...rows].sort(tieBreak);
	if (ordered.length === 0) {
		return {
			settings: null,
			rowId: null,
			rowIds: [],
			validRowIds: [],
			state: "none",
			conflict: null,
			policy: "none",
		};
	}
	const valid = ordered.filter(hasWebServerRoutingIdentity);
	const rowIds = ordered.map((row) => String(row.id ?? ""));
	if (valid.length === 0) {
		const settings = ordered[0]!;
		return {
			settings,
			rowId: settings.id ?? null,
			rowIds,
			validRowIds: [],
			state: "legacy-empty",
			conflict: null,
			policy: "oldest-only",
		};
	}
	if (valid.length === 1) {
		const settings = valid[0]!;
		return {
			settings,
			rowId: settings.id ?? null,
			rowIds,
			validRowIds: [String(settings.id ?? "")],
			state: "single",
			conflict: null,
			policy: "oldest-only",
		};
	}
	const fingerprints = new Set(valid.map(routingFingerprint));
	if (fingerprints.size === 1) {
		const settings = valid[0]!;
		return {
			settings,
			rowId: settings.id ?? null,
			rowIds,
			validRowIds: valid.map((row) => String(row.id ?? "")),
			state: "identical",
			conflict: null,
			policy: "oldest-identical",
		};
	}
	// Conflict: deterministic canonical priority is the most recently updated
	// valid row. Tie-break by createdAt then id.
	const canonical = [...valid].sort((a, b) => {
		const updated = timeValue(b.updatedAt) - timeValue(a.updatedAt);
		if (updated !== 0) return updated;
		return tieBreak(b, a);
	})[0]!;
	const fields = differingFields(valid);
	const canonicalRowId = canonical.id ?? null;
	return {
		settings: canonical,
		rowId: canonicalRowId,
		rowIds,
		validRowIds: valid.map((row) => String(row.id ?? "")),
		state: "conflict",
		conflict: {
			fields,
			rowIds: valid.map((row) => String(row.id ?? "")),
			canonicalRowId,
			message: `Multiple Web Server configurations define different ${fields.join(", ") || "settings"} (${valid.length} records). Using the most recently updated valid record as canonical.`,
		},
		policy: "most-recently-updated",
	};
}

/**
 * Resolve the effective ACME email from Web Server rows using the same
 * canonical policy as settings reads. Returns a conflict message when valid
 * rows disagree instead of picking the first valid row arbitrarily.
 */
export function resolveCanonicalWebServerEmail<T extends WebServerSettingsLike>(
	rows: T[],
): {
	email: string | null;
	invalidEmail: string | null;
	valid: boolean;
	state: WebServerSettingsResolutionState;
	conflictMessage: string | null;
	canonicalRowId: string | null;
	sources: string[];
	serverIp: string | null;
} {
	const resolution = resolveWebServerSettingsRows(rows);
	const sources = rows.map(
		(row, index) => `instance-settings:${row.id ?? index}`,
	);
	if (!sources.length) sources.push("instance-settings:none");
	const serverIpRaw = resolution.settings?.serverIp;
	const serverIp =
		typeof serverIpRaw === "string" && serverIpRaw.trim()
			? serverIpRaw.trim()
			: null;
	const validEmails = new Map<string, string>();
	let invalidEmail: string | null = null;
	for (const row of rows) {
		const normalized = normalizeCanonicalEmail(row.letsEncryptEmail);
		if (!normalized) continue;
		if (validEmail(normalized)) {
			if (!validEmails.has(normalized.toLowerCase())) {
				validEmails.set(normalized.toLowerCase(), normalized);
			}
		} else if (invalidEmail === null) {
			invalidEmail = normalized;
		}
	}
	if (validEmails.size > 0) {
		const canonicalEmail =
			validResolvableEmail(resolution.settings?.letsEncryptEmail) ??
			[...validEmails.values()][0]!;
		let state: WebServerSettingsResolutionState = resolution.state;
		if (validEmails.size > 1) {
			state = "conflict";
		} else if (resolution.state === "conflict") {
			// Rows contradict on non-email fields (for example host or https).
			state = "conflict";
		}
		const conflictMessage =
			validEmails.size > 1
				? resolution.conflict?.message ??
					`Multiple Web Server configurations define different ACME emails (${validEmails.size} records). Using the most recently updated valid record as canonical.`
				: resolution.conflict?.message ?? null;
		return {
			email: canonicalEmail,
			invalidEmail: null,
			valid: true,
			state: validEmails.size > 1 ? "conflict" : state,
			conflictMessage,
			canonicalRowId: resolution.rowId,
			sources,
			serverIp,
		};
	}
	return {
		email: invalidEmail,
		invalidEmail,
		valid: false,
		state: resolution.state,
		conflictMessage: resolution.conflict?.message ?? null,
		canonicalRowId: resolution.rowId,
		sources,
		serverIp,
	};
}
