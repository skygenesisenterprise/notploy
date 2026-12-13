/**
 * Support bundle and diagnostic handling.
 *
 * The Discord application never connects to a user instance. A bundle is
 * produced locally by the operator, pasted into a ticket (or sent to the
 * dashboard), and processed here as **untrusted data**: size-limited, parsed
 * defensively, stripped of forbidden keys and redacted. Its content is never
 * executed and never interpreted as instructions.
 */

import {
	FORBIDDEN_BUNDLE_KEYS,
	isForbiddenKey,
	redactSecrets,
} from "../utils/redact.js";

export const MAX_BUNDLE_BYTES = 16 * 1024;

/** Top-level keys a bundle may carry. Everything else is dropped. */
export const ALLOWED_BUNDLE_KEYS = Object.freeze([
	"notployVersion",
	"os",
	"architecture",
	"docker",
	"dockerCompose",
	"deploymentMode",
	"components",
	"configMetadata",
	"recentErrors",
	"capabilities",
	"generatedAt",
]);

export function sanitizeDiagnostics(
	value,
	{ maxBytes = MAX_BUNDLE_BYTES } = {},
) {
	if (value === null || value === undefined) {
		return { text: null, redacted: false, truncated: false, bytes: 0 };
	}
	const raw = redactSecrets(String(value));
	const redacted = raw !== String(value);
	const bytes = Buffer.byteLength(raw, "utf8");
	if (bytes <= maxBytes) {
		return { text: raw, redacted, truncated: false, bytes };
	}
	const text = Buffer.from(raw, "utf8").subarray(0, maxBytes).toString("utf8");
	return { text, redacted, truncated: true, bytes: maxBytes };
}

function walk(value, removed, depth = 0) {
	if (depth > 6) return null;
	if (Array.isArray(value)) {
		return value.slice(0, 50).map((entry) => walk(entry, removed, depth + 1));
	}
	if (value && typeof value === "object") {
		const output = {};
		for (const [key, entry] of Object.entries(value).slice(0, 100)) {
			if (isForbiddenKey(key)) {
				removed.push(key);
				continue;
			}
			output[key] = walk(entry, removed, depth + 1);
		}
		return output;
	}
	if (typeof value === "string") return redactSecrets(value).slice(0, 2_000);
	if (typeof value === "number" || typeof value === "boolean" || value === null)
		return value;
	return null;
}

/**
 * Validate and sanitize a support bundle.
 *
 * @param {string|object} input Raw JSON text or an already parsed object.
 * @returns {{ok: boolean, bundle: object|null, removed: string[], warnings: string[], bytes: number}}
 */
export function parseSupportBundle(
	input,
	{ maxBytes = MAX_BUNDLE_BYTES } = {},
) {
	const warnings = [];

	let parsed = input;
	const bytes = Buffer.byteLength(
		typeof input === "string" ? input : JSON.stringify(input ?? {}),
		"utf8",
	);

	if (typeof input === "string") {
		if (bytes > maxBytes) {
			return {
				ok: false,
				bundle: null,
				removed: [],
				warnings: [`Bundle exceeds ${maxBytes} bytes`],
				bytes,
			};
		}
		const trimmed = input.trim();
		if (!trimmed.startsWith("{")) {
			return {
				ok: false,
				bundle: null,
				removed: [],
				warnings: ["Bundle must be a JSON object"],
				bytes,
			};
		}
		try {
			parsed = JSON.parse(trimmed);
		} catch {
			return {
				ok: false,
				bundle: null,
				removed: [],
				warnings: ["Bundle is not valid JSON"],
				bytes,
			};
		}
	}

	if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
		return {
			ok: false,
			bundle: null,
			removed: [],
			warnings: ["Bundle must be a JSON object"],
			bytes,
		};
	}

	const removed = [];
	const filtered = {};
	for (const [key, value] of Object.entries(parsed)) {
		if (!ALLOWED_BUNDLE_KEYS.includes(key)) {
			removed.push(key);
			continue;
		}
		filtered[key] = walk(value, removed);
	}

	if (
		removed.some((key) =>
			FORBIDDEN_BUNDLE_KEYS.includes(String(key).toLowerCase()),
		)
	) {
		warnings.push("Forbidden keys were removed before the bundle was accepted");
	}
	if (Object.keys(filtered).length === 0) {
		warnings.push("No supported field remained after sanitization");
	}

	return {
		ok: Object.keys(filtered).length > 0,
		bundle: filtered,
		removed,
		warnings,
		bytes,
	};
}

/** Human-readable summary of a parsed bundle. Never includes secret material. */
export function summarizeBundle(bundle) {
	if (!bundle) return [];
	const rows = [];
	if (bundle.notployVersion)
		rows.push(["Notploy version", String(bundle.notployVersion)]);
	if (bundle.os) rows.push(["Operating system", String(bundle.os)]);
	if (bundle.architecture)
		rows.push(["Architecture", String(bundle.architecture)]);
	if (bundle.docker) rows.push(["Docker", String(bundle.docker)]);
	if (bundle.dockerCompose)
		rows.push(["Docker Compose", String(bundle.dockerCompose)]);
	if (bundle.deploymentMode)
		rows.push(["Deployment mode", String(bundle.deploymentMode)]);
	if (Array.isArray(bundle.components)) {
		rows.push([
			"Components",
			bundle.components
				.slice(0, 8)
				.map((entry) =>
					entry && typeof entry === "object"
						? `${entry.name ?? "?"}: ${entry.status ?? "unknown"}`
						: String(entry),
				)
				.join(", "),
		]);
	}
	if (Array.isArray(bundle.recentErrors))
		rows.push(["Recent errors", `${bundle.recentErrors.length}`]);
	return rows;
}

/** Local instructions for `/notploy support diagnose`. No invented command. */
export function localDiagnosticsInstructions({ docsUrl, supportUrl }) {
	return [
		"The Notploy Discord application never connects to your instance.",
		"",
		"**1. Collect the bundle locally**",
		"Follow the support documentation to export a diagnostic bundle from your own instance:",
		`${docsUrl}/docs/core/troubleshooting`,
		"",
		"**2. Review it before sharing**",
		"Open the file, remove anything private, then compare it with the excluded list below.",
		"",
		"**3. Paste the important parts in your ticket**",
		"Use `/notploy support open` and put the sanitized JSON in the diagnostics field. The bot redacts known credential patterns again before saving.",
		"",
		"**Excluded from a bundle:** passwords, environment values, API credentials, GitHub tokens, SSH private keys, database connection strings, private topology and application data.",
		"",
		`Need the full procedure? ${supportUrl}/blob/master/.github/SUPPORT.md`,
	].join("\n");
}
