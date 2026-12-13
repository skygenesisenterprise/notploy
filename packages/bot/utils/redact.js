/**
 * Secret redaction.
 *
 * Used by the diagnostic workflow, GitHub issue previews and audit records.
 * It removes the shapes of credentials operators actually paste into a support
 * request (tokens, keys, connection strings, cookies) and leaves the rest of the
 * text untouched, so a redacted report stays useful.
 */

const PATTERNS = [
	[
		/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
		"[redacted private key]",
	],
	[/\bgh[pousr]_[A-Za-z0-9]{16,}\b/g, "[redacted github token]"],
	[/\bgithub_pat_[A-Za-z0-9_]{20,}\b/g, "[redacted github token]"],
	[/\bglpat-[A-Za-z0-9_-]{16,}\b/g, "[redacted gitlab token]"],
	[/\bxox[abprs]-[A-Za-z0-9-]{10,}\b/g, "[redacted slack token]"],
	[/\b(sk|rk)_(live|test)_[A-Za-z0-9]{10,}\b/g, "[redacted api key]"],
	[/\b(AKIA|ASIA)[A-Z0-9]{16}\b/g, "[redacted access key]"],
	[
		/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g,
		"[redacted jwt]",
	],
	[/\bBearer\s+[A-Za-z0-9._~+/-]{12,}=*/gi, "Bearer [redacted]"],
	[/\b([a-z][a-z0-9+.-]*:\/\/)([^\s:/@]+):([^\s@/]+)@/gi, "$1[redacted]@"],
	[
		/\b(password|passwd|pwd|secret|token|api[_-]?key|apikey|access[_-]?key|private[_-]?key|client[_-]?secret|authorization)\b(\s*[:=]\s*)("([^"]*)"|'([^']*)'|[^\s,;]+)/gi,
		"$1$2[redacted]",
	],
	[
		/\b(discord[_-]?token|DISCORD_[A-Z_]*TOKEN)\b(\s*[:=]\s*)\S+/gi,
		"$1$2[redacted]",
	],
];

/** True when the value looks like a credential rather than a harmless string. */
export function looksLikeSecret(value) {
	if (typeof value !== "string" || value.length < 8) return false;
	return PATTERNS.some(([pattern]) => {
		pattern.lastIndex = 0;
		return pattern.test(value);
	});
}

export function redactSecrets(value) {
	if (value === null || value === undefined) return "";
	let text = typeof value === "string" ? value : String(value);
	for (const [pattern, replacement] of PATTERNS) {
		pattern.lastIndex = 0;
		text = text.replace(pattern, replacement);
	}
	return text;
}

/** Keys a diagnostic bundle must never carry, whatever their value. */
export const FORBIDDEN_BUNDLE_KEYS = Object.freeze([
	"password",
	"passwd",
	"secret",
	"token",
	"accesstoken",
	"access_token",
	"refreshtoken",
	"refresh_token",
	"apikey",
	"api_key",
	"privatekey",
	"private_key",
	"sshprivatekey",
	"clientsecret",
	"client_secret",
	"connectionstring",
	"connection_string",
	"databaseurl",
	"database_url",
	"authorization",
	"cookie",
]);

export function isForbiddenKey(key) {
	return FORBIDDEN_BUNDLE_KEYS.includes(
		String(key)
			.toLowerCase()
			.replace(/[-.\s]/g, ""),
	);
}
