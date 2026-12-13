import {
	DEVICE_FLOW_DEFAULT_INTERVAL_SECONDS,
	GITHUB_DEVICE_FLOW_SCOPE,
	GITHUB_DEVICE_FLOW_ENDPOINTS,
	OFFICIAL_GITHUB_APP,
	classifyOfficialInstallation,
	getOfficialGithubAppSlug,
	getOfficialGithubInstallUrl,
	isGithubAccessTokenExpiring,
	isOfficialGithubAppAvailable,
	nextPollIntervalSeconds,
	parseGithubDeviceCode,
	parseGithubDeviceTokenResponse,
	parseGithubInstallations,
	resolveGithubAppMode,
} from "@notploy/server/utils/providers/github-official";
import { describe, expect, it } from "vitest";

/**
 * The official App is public: these identifiers appear in the installation URL
 * and in the device flow, so a change here is a change of app, not a secret
 * rotation.
 */
describe("official GitHub App identifiers", () => {
	it("exposes the registered public identifiers", () => {
		expect(OFFICIAL_GITHUB_APP.slug).toBe("notploy");
		expect(OFFICIAL_GITHUB_APP.appId).toBe(6197887);
		expect(OFFICIAL_GITHUB_APP.clientId).toBe("Iv23liJtpQnzN0XXm3uy");
		expect(OFFICIAL_GITHUB_APP.owner).toBe("skygenesisenterprise");
	});

	it("does not read a broker token or URL", () => {
		const env = {};
		expect(getOfficialGithubAppSlug(env)).toBe("notploy");
	});

	it("overrides the slug through the environment only", () => {
		expect(getOfficialGithubAppSlug({ NOTPLOY_GITHUB_APP_SLUG: "acme" })).toBe(
			"acme",
		);
		expect(() =>
			getOfficialGithubAppSlug({ NOTPLOY_GITHUB_APP_SLUG: "../evil" }),
		).toThrow();
	});

	it("builds the installation URL without a callback or state secret", () => {
		expect(getOfficialGithubInstallUrl()).toBe(
			"https://github.com/apps/notploy/installations/new",
		);
	});

	it("preselects the account when its numeric id is known", () => {
		// The organization typed in Notploy is opened directly on GitHub, so the
		// install page does not ask the user to choose it again.
		expect(getOfficialGithubInstallUrl({ accountId: 4242 })).toBe(
			"https://github.com/apps/notploy/installations/new/permissions?suggested_target_id=4242",
		);
	});

	it("keeps the plain install page when the account is unknown", () => {
		expect(getOfficialGithubInstallUrl({ accountId: null })).toBe(
			"https://github.com/apps/notploy/installations/new",
		);
	});

	it("is available on github.com without any environment variable", () => {
		expect(isOfficialGithubAppAvailable()).toBe(true);
		expect(isOfficialGithubAppAvailable("https://github.com")).toBe(true);
	});

	it("keeps the custom mode on GitHub Enterprise hosts", () => {
		expect(isOfficialGithubAppAvailable("https://github.example.com")).toBe(
			false,
		);
		expect(resolveGithubAppMode({ endpoint: "https://acme.ghe.com" })).toBe(
			"custom",
		);
		expect(resolveGithubAppMode({ endpoint: "https://github.com" })).toBe(
			"official",
		);
		expect(
			resolveGithubAppMode({
				endpoint: "https://github.com",
				requested: "custom",
			}),
		).toBe("custom");
	});
});

describe("device code parsing", () => {
	it("reads a complete answer", () => {
		expect(
			parseGithubDeviceCode({
				device_code: "dev-123",
				user_code: "ABCD-1234",
				verification_uri: "https://github.com/login/device",
				expires_in: 900,
				interval: 5,
			}),
		).toEqual({
			deviceCode: "dev-123",
			userCode: "ABCD-1234",
			verificationUri: "https://github.com/login/device",
			expiresIn: 900,
			intervalSeconds: 5,
		});
	});

	it("rejects an incomplete answer instead of starting a broken poll", () => {
		expect(() => parseGithubDeviceCode({ user_code: "ABCD" })).toThrow();
	});

	it("caps an absurd interval", () => {
		expect(
			parseGithubDeviceCode({
				device_code: "d",
				user_code: "u",
				verification_uri: "https://github.com/login/device",
				interval: 100000,
			}).intervalSeconds,
		).toBeLessThanOrEqual(60);
	});

	it("requests an expiring token through offline_access", () => {
		expect(GITHUB_DEVICE_FLOW_SCOPE).toBe("offline_access");
		expect(GITHUB_DEVICE_FLOW_ENDPOINTS.token).toBe(
			"https://github.com/login/oauth/access_token",
		);
	});
});

describe("device token poll answers", () => {
	it("classifies a successful exchange", () => {
		expect(
			parseGithubDeviceTokenResponse({
				access_token: "ghu_123",
				refresh_token: "ghr_123",
				expires_in: 28800,
				token_type: "bearer",
				scope: "",
			}),
		).toEqual({
			kind: "authorized",
			accessToken: "ghu_123",
			refreshToken: "ghr_123",
			expiresIn: 28800,
			scope: null,
			tokenType: "bearer",
		});
	});

	it("treats authorization_pending as a wait", () => {
		expect(
			parseGithubDeviceTokenResponse({ error: "authorization_pending" }),
		).toEqual({ kind: "pending" });
	});

	it("treats slow_down as a wait with a longer interval", () => {
		expect(parseGithubDeviceTokenResponse({ error: "slow_down" })).toEqual({
			kind: "slowDown",
		});
		expect(nextPollIntervalSeconds(5)).toBe(10);
		expect(nextPollIntervalSeconds(58)).toBe(60);
	});

	it("stops on expired_token and access_denied", () => {
		expect(parseGithubDeviceTokenResponse({ error: "expired_token" })).toEqual({
			kind: "expired",
		});
		expect(parseGithubDeviceTokenResponse({ error: "access_denied" })).toEqual({
			kind: "denied",
		});
	});

	it("reports an unknown error instead of polling forever", () => {
		expect(
			parseGithubDeviceTokenResponse({
				error: "incorrect_client_credentials",
				error_description: "bad client",
			}),
		).toEqual({
			kind: "error",
			error: "incorrect_client_credentials",
			description: "bad client",
		});
	});

	it("uses the GitHub default interval when none is sent", () => {
		expect(DEVICE_FLOW_DEFAULT_INTERVAL_SECONDS).toBe(5);
	});
});

describe("token lifetime", () => {
	it("refreshes before the token expires", () => {
		const now = Date.parse("2026-12-13T12:00:00.000Z");
		expect(
			isGithubAccessTokenExpiring("2026-12-13T13:00:00.000Z", now),
		).toBe(false);
		expect(
			isGithubAccessTokenExpiring("2026-12-13T12:01:00.000Z", now),
		).toBe(true);
	});

	it("does not force a refresh for a token without an expiry", () => {
		expect(isGithubAccessTokenExpiring(null)).toBe(false);
		expect(isGithubAccessTokenExpiring("not-a-date")).toBe(true);
	});
});

describe("installations", () => {
	it("reads the accounts the App is installed on", () => {
		expect(
			parseGithubInstallations({
				installations: [
					{
						id: 12,
						account: { login: "acme", type: "Organization" },
						repository_selection: "selected",
					},
					{
						id: 13,
						account: { login: "octocat", type: "User" },
						repository_selection: "all",
					},
				],
			}),
		).toEqual([
			{
				installationId: "12",
				accountLogin: "acme",
				accountType: "Organization",
				repositorySelection: "selected",
				suspended: false,
			},
			{
				installationId: "13",
				accountLogin: "octocat",
				accountType: "User",
				repositorySelection: "all",
				suspended: false,
			},
		]);
	});

	it("marks a suspended installation", () => {
		expect(
			parseGithubInstallations({
				installations: [
					{
						id: 12,
						account: { login: "acme" },
						suspended_at: "2026-01-01T00:00:00Z",
					},
				],
			})[0]?.suspended,
		).toBe(true);
	});

	it("drops entries without an account login", () => {
		expect(parseGithubInstallations({ installations: [{ id: 1 }] })).toEqual(
			[],
		);
	});

	it("classifies pending organization approval as not connected", () => {
		expect(classifyOfficialInstallation({ organizationApprovalPending: true })).toBe(
			"pendingApproval",
		);
		expect(classifyOfficialInstallation({ suspendedAt: "2026-01-01" })).toBe(
			"suspended",
		);
		expect(classifyOfficialInstallation({})).toBe("connected");
	});
});
