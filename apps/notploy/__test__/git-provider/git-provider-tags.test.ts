import {
	getGitProviderAdapter,
	getGitProviderCapabilities,
	gitProviderTypes,
} from "@notploy/server/utils/providers";
import { listGitProviderTags } from "@notploy/server/services/git-provider";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockDb = vi.hoisted(() => ({
	query: {
		gitProvider: {
			findFirst: vi.fn(),
		},
	},
}));

vi.mock("@notploy/server/db", () => ({ db: mockDb }));

const jsonResponse = (body: unknown) =>
	new Response(JSON.stringify(body), {
		status: 200,
		headers: { "content-type": "application/json" },
	});

beforeEach(() => {
	vi.clearAllMocks();
});

afterEach(() => {
	vi.unstubAllGlobals();
});

describe("capability contract", () => {
	it("never declares a capability the adapter does not implement", () => {
		for (const providerType of gitProviderTypes) {
			const adapter = getGitProviderAdapter(providerType);
			expect(Boolean(adapter.getTags)).toBe(
				adapter.getCapabilities().tags,
			);
		}
	});

	it("declares tags only where the endpoint exists", () => {
		const withTags = [
			"github",
			"gitlab",
			"bitbucket",
			"gitea",
			"forgejo",
			"codeberg",
			"azuredevops",
			"bitbucketdatacenter",
			"gerrit",
		] as const;

		for (const providerType of withTags) {
			expect(getGitProviderCapabilities(providerType).tags).toBe(true);
		}

		// CodeCommit has no git-tag API and Secure Source Manager is limited to
		// repository discovery; reporting tags there would be a guess.
		expect(getGitProviderCapabilities("codecommit").tags).toBe(false);
		expect(getGitProviderCapabilities("securesourcemanager").tags).toBe(false);
	});

	it("keeps the safe default for capabilities a provider does not have", () => {
		// Gitea has no application install model and Bitbucket Cloud has no
		// organization browsing; a new capability must not flip these.
		expect(getGitProviderCapabilities("gitea").appAuthorization).toBe(false);
		expect(getGitProviderCapabilities("bitbucket").organizations).toBe(false);
		expect(getGitProviderCapabilities("bitbucket").webhooks).toBe(false);
	});
});

describe("listGitProviderTags", () => {
	it("normalizes Gitea tags", async () => {
		mockDb.query.gitProvider.findFirst.mockResolvedValue({
			providerType: "gitea",
			gitea: {
				accessToken: "token",
				clientId: "client",
				clientSecret: "secret",
				giteaUrl: "https://gitea.example.com",
			},
		});
		const fetchMock = vi.fn().mockResolvedValue(
			jsonResponse([
				{ name: "v2.0.0", commit: { id: "c2" } },
				{ name: "v1.0.0", commit: { id: "c1" } },
			]),
		);
		vi.stubGlobal("fetch", fetchMock);

		const tags = await listGitProviderTags("gp-1", { fullName: "acme/app" });

		expect(tags).toEqual([
			{ name: "v2.0.0", commitSha: "c2" },
			{ name: "v1.0.0", commitSha: "c1" },
		]);
		expect(String(fetchMock.mock.calls[0]?.[0])).toContain(
			"/api/v1/repos/acme/app/tags",
		);
	});

	it("normalizes Bitbucket tags through the paginated refs endpoint", async () => {
		mockDb.query.gitProvider.findFirst.mockResolvedValue({
			providerType: "bitbucket",
			bitbucket: {
				apiToken: "token",
				bitbucketEmail: "dev@example.com",
				bitbucketWorkspaceName: "acme",
			},
		});
		const fetchMock = vi
			.fn()
			.mockResolvedValue(
				jsonResponse({ values: [{ name: "v1.4.0", target: { hash: "abc" } }] }),
			);
		vi.stubGlobal("fetch", fetchMock);

		const tags = await listGitProviderTags("gp-2", {
			owner: "acme",
			name: "app",
		});

		expect(tags).toEqual([{ name: "v1.4.0", commitSha: "abc" }]);
		expect(String(fetchMock.mock.calls[0]?.[0])).toContain(
			"/2.0/repositories/acme/app/refs/tags",
		);
	});

	it("refuses to call a provider without credentials", async () => {
		mockDb.query.gitProvider.findFirst.mockResolvedValue({
			providerType: "gitea",
			gitea: { accessToken: null, clientId: null, clientSecret: null },
		});

		await expect(
			listGitProviderTags("gp-3", { fullName: "acme/app" }),
		).rejects.toThrow(/not authorized/i);
	});
});
