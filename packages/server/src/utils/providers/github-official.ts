import { TRPCError } from "@trpc/server";

/**
 * Official public Notploy GitHub App (#165 §3).
 *
 * The app is registered once, under `skygenesisenterprise`. Its slug, app id and
 * client id are public identifiers: they appear in the installation URL and in
 * browser redirects. The private key and the client secret are **not** here and
 * must never ship with a Self image — they stay in the integration service
 * (`integrations.notploy.com`), which mints installation tokens per binding.
 *
 * The slug stays overridable until registration is stable, as the issue asks:
 * a fork or a test deployment can point at its own app without a code change.
 */
export const OFFICIAL_GITHUB_APP = {
	slug: "notploy",
	appId: 6197887,
	clientId: "Iv23liJtpQnzN0XXm3uy",
	owner: "skygenesisenterprise",
} as const;

/** How a GitHub connection obtained its credentials. */
export type GithubAppMode = "official" | "custom";

const SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/;

type Env = Record<string, string | undefined>;

/**
 * Resolved slug of the official app.
 *
 * Validated so a malformed environment value cannot produce a redirect to an
 * arbitrary path on github.com.
 */
export const getOfficialGithubAppSlug = (env: Env = process.env): string => {
	const slug = env.NOTPLOY_GITHUB_APP_SLUG?.trim() || OFFICIAL_GITHUB_APP.slug;

	if (!SLUG_PATTERN.test(slug)) {
		throw new TRPCError({
			code: "INTERNAL_SERVER_ERROR",
			message: "NOTPLOY_GITHUB_APP_SLUG must be a GitHub App slug",
		});
	}

	return slug;
};

/** Host of a GitHub endpoint, defaulting to github.com when none is stored. */
export const githubHostOf = (value?: string | null): string => {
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
 * True when the integration service is configured for this instance.
 *
 * Official mode requires it: the instance has no app private key, so it cannot
 * mint an installation token on its own. Without a broker the UI must fall back
 * to custom mode instead of sending the user into an installation that cannot
 * be completed.
 */
export const isOfficialGithubIntegrationAvailable = (env: Env = process.env) =>
	!!env.NOTPLOY_INTEGRATIONS_TOKEN?.trim();

/**
 * Effective mode for a new connection.
 *
 * Official is limited to github.com and to an instance that can reach the
 * integration service; every other case keeps the custom (bring-your-own-app)
 * flow, which is what Self and Enterprise deployments already use.
 */
export const resolveGithubAppMode = (options: {
	requested?: GithubAppMode | null;
	endpoint?: string | null;
	officialAvailable?: boolean;
}): GithubAppMode => {
	if (options.requested === "custom") return "custom";
	if (options.officialAvailable === false) return "custom";
	if (!isGithubDotCom(options.endpoint)) return "custom";
	return "official";
};

/** Install URL of the official app. A state is required in practice. */
export const getOfficialGithubInstallUrl = (options?: {
	slug?: string;
	state?: string;
}): string => {
	const slug = options?.slug ?? getOfficialGithubAppSlug();
	const url = new URL(`https://github.com/apps/${slug}/installations/new`);

	if (options?.state) {
		url.searchParams.set("state", options.state);
	}

	return url.toString();
};

/**
 * State carried through the official installation redirect.
 *
 * It only holds identifiers, never a secret. `requestId` is the unpredictable
 * single-use value issued by the integration service; it is what proves the
 * callback belongs to the request this instance created.
 */
export interface OfficialGithubState {
	gitProviderId: string;
	userId: string;
	requestId: string;
}

export const buildOfficialGithubState = (state: OfficialGithubState) =>
	`gh_official:${state.gitProviderId}:${state.userId}:${state.requestId}`;

export const parseOfficialGithubState = (
	state?: string | null,
): OfficialGithubState | null => {
	if (!state) return null;
	const parts = state.split(":");
	if (parts.length !== 4 || parts[0] !== "gh_official") return null;

	const [, gitProviderId, userId, requestId] = parts;
	if (!gitProviderId || !userId || !requestId) return null;
	// The provider id and user id are nanoid-style tokens; reject anything that
	// could be a path or a header when the value is echoed back.
	if (!/^[A-Za-z0-9_-]+$/.test(requestId)) return null;

	return { gitProviderId, userId, requestId };
};

/**
 * Classifies an installation event for a connection.
 *
 * Pending organization approval must not look connected: GitHub reports the
 * installation before an owner accepts it, and deploying from it would fail.
 */
export type OfficialInstallationStatus =
	| "connected"
	| "pendingApproval"
	| "suspended"
	| "revoked";

export const classifyOfficialInstallation = (installation: {
	suspendedAt?: string | null;
	revokedAt?: string | null;
	organizationApprovalPending?: boolean;
}): OfficialInstallationStatus => {
	if (installation.revokedAt) return "revoked";
	if (installation.suspendedAt) return "suspended";
	if (installation.organizationApprovalPending) return "pendingApproval";
	return "connected";
};
