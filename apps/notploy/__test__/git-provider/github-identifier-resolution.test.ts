import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Regression test for the Project Services GitHub source (#165).
 *
 * The repository selector can hold either identifier: `githubId`, which the
 * GitHub settings dialog stores, or `gitProviderId`, which every normalized
 * Project Services component exposes. Looking one up as the other returned
 * NOT_FOUND (HTTP 404, and HTTP 400 through the endpoints that wrap it), so the
 * repository list could not be loaded at all.
 */
const mockDb = vi.hoisted(() => ({
	query: {
		github: {
			findFirst: vi.fn(),
		},
	},
}));

vi.mock("@notploy/server/db", () => ({ db: mockDb }));
vi.mock("@notploy/server/services/preview-deployment", () => ({
	updatePreviewDeployment: vi.fn(),
}));
vi.mock("@notploy/server/services/github-device-flow", () => ({
	getGithubUserToken: vi.fn(),
}));
vi.mock("@octokit/auth-app", () => ({ createAppAuth: vi.fn() }));

import { resolveGithubConnection } from "@notploy/server/services/github";

const githubRow = {
	githubId: "gh-row-1",
	gitProviderId: "gp-connection-1",
	githubAppMode: "official",
	gitProvider: { gitProviderId: "gp-connection-1", organizationId: "org-1" },
};

beforeEach(() => {
	vi.clearAllMocks();
});

describe("resolveGithubConnection", () => {
	it("resolves a legacy githubId without a second lookup", async () => {
		mockDb.query.github.findFirst.mockResolvedValueOnce(githubRow);

		const resolved = await resolveGithubConnection("gh-row-1");

		expect(resolved.github).toBe(githubRow);
		expect(resolved.matchedBy).toBe("githubId");
		expect(mockDb.query.github.findFirst).toHaveBeenCalledTimes(1);
	});

	it("resolves a normalized gitProviderId when no github row matches", async () => {
		mockDb.query.github.findFirst
			.mockResolvedValueOnce(null)
			.mockResolvedValueOnce(githubRow);

		const resolved = await resolveGithubConnection("gp-connection-1");

		expect(resolved.github).toBe(githubRow);
		expect(resolved.matchedBy).toBe("gitProviderId");
		expect(mockDb.query.github.findFirst).toHaveBeenCalledTimes(2);
	});

	it("reports an unknown identifier as NOT_FOUND instead of an empty list", async () => {
		mockDb.query.github.findFirst.mockResolvedValue(null);

		await expect(resolveGithubConnection("gh-missing")).rejects.toMatchObject({
			code: "NOT_FOUND",
		});
	});

	it("rejects an empty identifier before querying the database", async () => {
		await expect(resolveGithubConnection("   ")).rejects.toMatchObject({
			code: "NOT_FOUND",
		});
		expect(mockDb.query.github.findFirst).not.toHaveBeenCalled();
	});

	it("returns the credential row, never the plain connection row", async () => {
		mockDb.query.github.findFirst
			.mockResolvedValueOnce(null)
			.mockResolvedValueOnce(githubRow);

		const resolved = await resolveGithubConnection("gp-connection-1");

		// The caller needs the token columns and the linked installation, which
		// only exist on the `github` row.
		expect(resolved.github.githubId).toBe("gh-row-1");
		expect(resolved.github).not.toBe(githubRow.gitProvider);
	});
});
