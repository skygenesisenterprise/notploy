import { TRPCError } from "@trpc/server";

/**
 * Client of the official integration service (#165 §4).
 *
 * The service owns the public Notploy GitHub App private key and routes public
 * callbacks, so this module never sees them: an instance authenticates
 * outbound with its own token and receives only what it needs — a single-use
 * connection request, a verified installation binding and short-lived,
 * repository-scoped installation tokens.
 *
 * Everything fails closed: without a token, or when the service is down, the
 * caller gets an explicit error instead of a connection that looks usable.
 */

const DEFAULT_BROKER_URL = "https://integrations.notploy.com";
const REQUEST_TIMEOUT_MS = 15_000;

const brokerUrl = () =>
	(process.env.NOTPLOY_INTEGRATIONS_URL?.trim() || DEFAULT_BROKER_URL).replace(
		/\/+$/,
		"",
	);

const brokerToken = () => process.env.NOTPLOY_INTEGRATIONS_TOKEN?.trim() || null;

export const isOfficialIntegrationConfigured = () => !!brokerToken();

export interface OfficialConnectionRequest {
	gitProviderId: string;
	organizationId: string;
	userId: string;
	/** Setup URL the service sends the browser back to after installation. */
	setupUrl: string;
	/** Expected account, used to compare what GitHub actually authorised. */
	targetAccount?: string | null;
}

export interface OfficialConnectionRequestResult {
	requestId: string;
	expiresAt: string;
}

export interface OfficialInstallationVerification {
	installationId: string;
	accountLogin: string;
	accountType: "User" | "Organization" | string;
	/** Per-connection webhook secret, so deliveries are verified locally. */
	webhookSecret: string | null;
	repositoryCount?: number;
	suspendedAt?: string | null;
}

export interface OfficialInstallationToken {
	token: string;
	expiresAt: string;
}

const brokerFetch = async <T>(
	path: string,
	init?: { method?: "POST" | "GET"; body?: unknown },
): Promise<T> => {
	const token = brokerToken();

	if (!token) {
		throw new TRPCError({
			code: "PRECONDITION_FAILED",
			message:
				"The official Notploy GitHub App needs the integration service. Set NOTPLOY_INTEGRATIONS_TOKEN, or connect a custom GitHub App instead.",
		});
	}

	let response: Response;
	try {
		response = await fetch(`${brokerUrl()}${path}`, {
			method: init?.method ?? "GET",
			headers: {
				Accept: "application/json",
				"Content-Type": "application/json",
				Authorization: `Bearer ${token}`,
			},
			body: init?.body === undefined ? undefined : JSON.stringify(init.body),
			signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
		});
	} catch (error) {
		throw new TRPCError({
			code: "BAD_GATEWAY",
			message: `The Notploy integration service could not be reached: ${
				error instanceof Error ? error.message : "network error"
			}`,
		});
	}

	if (!response.ok) {
		throw new TRPCError({
			code:
				response.status === 401 || response.status === 403
					? "UNAUTHORIZED"
					: response.status === 404
						? "NOT_FOUND"
						: "BAD_GATEWAY",
			message: `The Notploy integration service answered ${response.status}`,
		});
	}

	return (await response.json()) as T;
};

/**
 * Creates an expiring, single-use request that ties an installation to this
 * instance, organization and user before the browser leaves for GitHub.
 */
export const requestOfficialInstallation = (
	input: OfficialConnectionRequest,
) =>
	brokerFetch<OfficialConnectionRequestResult>("/v1/github/connection-requests", {
		method: "POST",
		body: {
			gitProviderId: input.gitProviderId,
			organizationId: input.organizationId,
			userId: input.userId,
			setupUrl: input.setupUrl,
			targetAccount: input.targetAccount ?? null,
		},
	});

/**
 * Verifies the callback receipt and returns the bound installation.
 *
 * The installation id from the query string is never trusted on its own: only
 * the service can confirm which installation the verified request produced.
 */
export const verifyOfficialInstallation = (
	requestId: string,
	receipt: string,
) =>
	brokerFetch<OfficialInstallationVerification>(
		`/v1/github/connection-requests/${encodeURIComponent(requestId)}/verify`,
		{ method: "POST", body: { receipt } },
	);

interface CachedToken {
	token: string;
	/** Epoch milliseconds at which the token must no longer be used. */
	expiresAt: number;
}

const tokenCache = new Map<string, CachedToken>();

/** Keeps a token for half of its lifetime, so a slow build still has time left. */
const TOKEN_SAFETY_RATIO = 0.5;

/**
 * Short-lived installation token issued by the service.
 *
 * Cached per installation so a repository listing does not mint one per call,
 * but never past half its lifetime.
 */
export const getOfficialInstallationToken = async (
	installationId: string,
): Promise<string> => {
	const now = Date.now();
	const cached = tokenCache.get(installationId);

	if (cached && cached.expiresAt > now) {
		return cached.token;
	}

	const result = await brokerFetch<OfficialInstallationToken>(
		`/v1/github/installations/${encodeURIComponent(installationId)}/token`,
		{ method: "POST" },
	);

	const expiresAt = Date.parse(result.expiresAt);
	tokenCache.set(installationId, {
		token: result.token,
		expiresAt: Number.isNaN(expiresAt)
			? now + 60_000
			: now + Math.max(0, (expiresAt - now) * TOKEN_SAFETY_RATIO),
	});

	return result.token;
};

/** Drops a cached token, used when a connection is revoked or suspended. */
export const forgetOfficialInstallationToken = (installationId: string) => {
	tokenCache.delete(installationId);
};

/**
 * Sends a signed delivery from the service to an instance.
 *
 * Kept here so both sides describe the same contract: the service posts the raw
 * body and the signature header, and the instance verifies it with the
 * connection's webhook secret.
 */
export const OFFICIAL_WEBHOOK_SIGNATURE_HEADER = "x-notploy-instance-signature";
