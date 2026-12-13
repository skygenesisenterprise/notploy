import { beforeEach, describe, expect, it, vi } from "vitest";

// Mock the DB so the REAL getAccessibleGitProviderIds (called internally by
// assertGitProviderAccess) runs against controlled data. Mocking the exported
// function would NOT intercept the intra-module call, so we mock one layer down.
const mockDb = vi.hoisted(() => ({
	query: {
		gitProvider: {
			findMany: vi.fn(),
		},
		member: {
			findFirst: vi.fn(),
		},
	},
}));
vi.mock("@notploy/server/db", () => ({ db: mockDb }));

import { assertGitProviderAccess } from "@notploy/server/services/git-provider";

const ORG = "org-1";
const USER = "user-member";
const session = { userId: USER, activeOrganizationId: ORG };

// Provider owned by USER within ORG -> should be accessible.
const providerMine = {
	gitProviderId: "gp-mine",
	userId: USER,
	sharedWithOrganization: false,
};
// Provider owned by someone else within ORG, not shared, not assigned.
const providerOther = {
	gitProviderId: "gp-other",
	userId: "user-2",
	sharedWithOrganization: false,
};

beforeEach(() => {
	vi.clearAllMocks();
	// Two calls: the organization scope, then the instance-wide scope. The
	// second one must stay empty, otherwise every provider looks as if it were
	// shared with the whole instance.
	mockDb.query.gitProvider.findMany.mockReset();
	mockDb.query.gitProvider.findMany.mockResolvedValueOnce([
		providerMine,
		providerOther,
	]);
	mockDb.query.gitProvider.findMany.mockResolvedValueOnce([]);
	mockDb.query.gitProvider.findMany.mockResolvedValue([]);
	mockDb.query.member.findFirst.mockResolvedValue({
		role: "member",
		accessedGitProviders: [],
	});
});

describe("assertGitProviderAccess (git provider IDOR guard)", () => {
	it("rejects a provider from another organization with NOT_FOUND (cross-org IDOR)", async () => {
		// The provider really belongs to the other organization, so it is not in
		// the caller's accessible set: the id must be indistinguishable from a
		// missing one.
		await expect(
			assertGitProviderAccess(session, {
				gitProviderId: "gp-other",
				organizationId: "org-2",
			}),
		).rejects.toMatchObject({ code: "NOT_FOUND" });
	});

	it("rejects a same-org provider the caller is not entitled to with FORBIDDEN", async () => {
		await expect(
			assertGitProviderAccess(session, {
				gitProviderId: "gp-other",
				organizationId: ORG,
			}),
		).rejects.toMatchObject({ code: "FORBIDDEN" });
	});

	it("allows a same-org provider the caller owns", async () => {
		await expect(
			assertGitProviderAccess(session, {
				gitProviderId: "gp-mine",
				organizationId: ORG,
			}),
		).resolves.toBeUndefined();
	});

	it("throws a TRPCError so tRPC maps the HTTP status", async () => {
		const err = await assertGitProviderAccess(session, {
			gitProviderId: "gp-other",
			organizationId: "org-2",
		}).catch((e) => e);
		// `instanceof` is unreliable here: the service resolves its own copy of
		// `@trpc/server` from the workspace package. The name and the code are
		// what tRPC reads to map the HTTP status.
		expect(err).toMatchObject({ name: "TRPCError", code: "NOT_FOUND" });
	});
});
