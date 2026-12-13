// utils/github-utils.ts
// This file contains client-safe utilities for GitHub integration.
// Duplicates parseGithubBaseUrl from @notploy/server, which cannot be imported
// here (node-only modules). Kept in step by github-url-parity.test.ts.

export const DEFAULT_GITHUB_URL = "https://github.com";

interface ResolvedGithubBaseUrl {
	baseUrl: string;
	error?: string;
}

export const resolveGithubBaseUrl = (value: string): ResolvedGithubBaseUrl => {
	const raw = value.trim() || DEFAULT_GITHUB_URL;
	const withScheme = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;

	let parsed: URL;
	try {
		parsed = new URL(withScheme);
	} catch {
		// Keep the raw value rather than defaulting: the failure stays visible.
		return { baseUrl: withScheme, error: `"${raw}" is not a valid URL` };
	}

	if (parsed.protocol !== "https:") {
		return {
			baseUrl: parsed.origin,
			error:
				"Only https is supported. Creating the app over http would leave it orphaned on your instance.",
		};
	}

	// "acme.ghe.com." resolves the same as "acme.ghe.com", but the trailing dot
	// would slip past the checks below.
	if (parsed.hostname.endsWith(".")) {
		parsed.hostname = parsed.hostname.replace(/\.+$/, "");
	}

	const { hostname } = parsed;

	if (!hostname.includes(".")) {
		return {
			baseUrl: parsed.origin,
			error: `"${hostname}" is not a fully qualified hostname`,
		};
	}

	return { baseUrl: parsed.origin };
};

/**
 * App mode of a GitHub connection: the official Notploy App or a custom one.
 *
 * The mode is never chosen in the UI. It follows the endpoint only, so the same
 * form always produces the same kind of connection.
 */
export type GithubAppMode = "official" | "custom";

/** Host of a GitHub endpoint, defaulting to github.com when none is typed. */
const githubHostOf = (value?: string | null): string => {
	const raw = value?.trim();
	if (!raw) return "github.com";

	try {
		const url = new URL(raw.includes("://") ? raw : `https://${raw}`);
		return url.hostname.toLowerCase().replace(/\.+$/, "");
	} catch {
		return "";
	}
};

/** True only for the public github.com host, never for GHES or `*.ghe.com`. */
export const isGithubDotCom = (value?: string | null): boolean => {
	const host = githubHostOf(value);
	return host === "github.com" || host === "www.github.com";
};

/**
 * Client mirror of the server `resolveGithubAppMode`.
 *
 * Kept in step by github-app-mode.test.ts, like the base URL parser above.
 * github.com always uses the official App; every other host keeps the custom
 * manifest flow, which is the only one GHES supports.
 */
export const resolveGithubAppMode = (options: {
	endpoint?: string | null;
}): GithubAppMode => (isGithubDotCom(options.endpoint) ? "official" : "custom");

/** What the Add GitHub Provider dialog may offer for an endpoint. */
export type GithubAppAction =
	| { kind: "loading" }
	| { kind: "install" }
	| { kind: "create" }
	| { kind: "error"; message: string };

/**
 * Single decision for the creation UI.
 *
 * Only two actions exist: install the official App, or create a custom one for
 * a GitHub Enterprise host. While the official App metadata is loading, or if
 * that request failed, the custom creation action is never offered: a failed
 * metadata request must not turn into a stray private App on github.com.
 */
export const resolveGithubAppAction = (options: {
	endpoint?: string | null;
	metadata:
		| { status: "loading" }
		| { status: "error" }
		| { status: "success"; available: boolean };
}): GithubAppAction => {
	const base = resolveGithubBaseUrl(options.endpoint ?? "");
	if (base.error) return { kind: "error", message: base.error };

	// A GitHub Enterprise host never depends on the official App metadata.
	if (resolveGithubAppMode({ endpoint: base.baseUrl }) === "custom") {
		return { kind: "create" };
	}

	if (options.metadata.status === "loading") return { kind: "loading" };

	if (options.metadata.status === "error") {
		return {
			kind: "error",
			message:
				"Could not load the official Notploy GitHub App. Check that this instance can reach github.com, then try again. A custom GitHub App is not created automatically.",
		};
	}

	if (!options.metadata.available) {
		return {
			kind: "error",
			message:
				"The official Notploy GitHub App is not available. Try again later, or use a GitHub Enterprise host with its own App.",
		};
	}

	return { kind: "install" };
};
