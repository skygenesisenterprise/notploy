import { requestOfficialInstallation } from "@notploy/server/services/github-broker";
import {
	buildOfficialGithubState,
	classifyOfficialInstallation,
	getOfficialGithubAppSlug,
	getOfficialGithubInstallUrl,
	isGithubDotCom,
	parseOfficialGithubState,
	resolveGithubAppMode,
} from "@notploy/server/utils/providers/github-official";
import { describe, expect, it } from "vitest";

describe("resolveGithubAppMode", () => {
	it("uses the official app on github.com when the service is configured", () => {
		expect(
			resolveGithubAppMode({
				endpoint: "https://github.com",
				officialAvailable: true,
			}),
		).toBe("official");
	});

	it("keeps custom mode when the operator asked for it", () => {
		expect(
			resolveGithubAppMode({
				requested: "custom",
				endpoint: "https://github.com",
				officialAvailable: true,
			}),
		).toBe("custom");
	});

	it("never offers the official app on GitHub Enterprise", () => {
		expect(
			resolveGithubAppMode({
				endpoint: "https://ghe.acme.com",
				officialAvailable: true,
			}),
		).toBe("custom");
		expect(
			resolveGithubAppMode({
				endpoint: "https://acme.ghe.com",
				officialAvailable: true,
			}),
		).toBe("custom");
	});

	it("falls back to custom when the integration service is missing", () => {
		expect(
			resolveGithubAppMode({
				endpoint: "https://github.com",
				officialAvailable: false,
			}),
		).toBe("custom");
	});
});

describe("isGithubDotCom", () => {
	it("accepts the public host with or without a scheme", () => {
		expect(isGithubDotCom("https://github.com")).toBe(true);
		expect(isGithubDotCom("github.com")).toBe(true);
		expect(isGithubDotCom(null)).toBe(true);
	});

	it("rejects a look-alike host", () => {
		expect(isGithubDotCom("https://github.com.evil.test")).toBe(false);
		expect(isGithubDotCom("https://ghe.acme.com")).toBe(false);
	});
});

describe("official app slug and install URL", () => {
	it("defaults to the registered slug", () => {
		expect(getOfficialGithubAppSlug({})).toBe("notploy");
	});

	it("accepts an override", () => {
		expect(
			getOfficialGithubAppSlug({ NOTPLOY_GITHUB_APP_SLUG: "notploy-staging" }),
		).toBe("notploy-staging");
	});

	it("rejects a slug that could escape the app path", () => {
		expect(() =>
			getOfficialGithubAppSlug({ NOTPLOY_GITHUB_APP_SLUG: "../evil" }),
		).toThrow(/slug/i);
	});

	it("builds the installation URL with a state parameter", () => {
		const url = new URL(
			getOfficialGithubInstallUrl({ slug: "notploy", state: "abc" }),
		);
		expect(url.host).toBe("github.com");
		expect(url.pathname).toBe("/apps/notploy/installations/new");
		expect(url.searchParams.get("state")).toBe("abc");
	});
});

describe("official installation state", () => {
	const state = {
		gitProviderId: "gp_123",
		userId: "user_456",
		requestId: "req_789",
	};

	it("round-trips", () => {
		expect(parseOfficialGithubState(buildOfficialGithubState(state))).toEqual(
			state,
		);
	});

	it("rejects another action and malformed values", () => {
		expect(parseOfficialGithubState("gh_setup:gp:user")).toBeNull();
		expect(parseOfficialGithubState("gh_official:gp:user")).toBeNull();
		expect(parseOfficialGithubState(undefined)).toBeNull();
		expect(
			parseOfficialGithubState("gh_official:gp:user:req:extra"),
		).toBeNull();
	});
});

describe("classifyOfficialInstallation", () => {
	it("does not report a pending organization approval as connected", () => {
		expect(
			classifyOfficialInstallation({ organizationApprovalPending: true }),
		).toBe("pendingApproval");
	});

	it("reports suspension and revocation before approval", () => {
		expect(
			classifyOfficialInstallation({
				suspendedAt: "2026-12-13T00:00:00.000Z",
			}),
		).toBe("suspended");
		expect(
			classifyOfficialInstallation({
				revokedAt: "2026-12-13T00:00:00.000Z",
				suspendedAt: "2026-12-13T00:00:00.000Z",
			}),
		).toBe("revoked");
	});
});

describe("integration service client", () => {
	it("fails closed without an instance token", async () => {
		await expect(
			requestOfficialInstallation({
				gitProviderId: "gp_123",
				organizationId: "org_1",
				userId: "user_1",
				setupUrl: "https://notploy.example.com/api/providers/github/setup",
			}),
		).rejects.toThrow(/integration service/i);
	});
});
