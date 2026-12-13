import {
	canEditDeployGitSource,
	getAccessibleGitProviderIds,
} from "@notploy/server/services/git-provider";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockDb = vi.hoisted(() => ({
	query: {
		gitProvider: {
			findMany: vi.fn(),
			findFirst: vi.fn(),
		},
		member: {
			findFirst: vi.fn(),
		},
	},
}));

vi.mock("@notploy/server/db", () => ({ db: mockDb }));

const ORG_ID = "org-1";
const USER_OWNER = "user-owner";
const USER_ADMIN = "user-admin";
const USER_MEMBER = "user-member";
const USER_MEMBER_2 = "user-member-2";

const providerOwned = {
	gitProviderId: "gp-owned",
	userId: USER_MEMBER,
	sharedWithOrganization: false,
	sharedWithInstance: false,
};
const providerShared = {
	gitProviderId: "gp-shared",
	userId: USER_OWNER,
	sharedWithOrganization: true,
	sharedWithInstance: false,
};
const providerPrivate = {
	gitProviderId: "gp-private",
	userId: USER_OWNER,
	sharedWithOrganization: false,
	sharedWithInstance: false,
};
const providerOtherMember = {
	gitProviderId: "gp-other",
	userId: USER_MEMBER_2,
	sharedWithOrganization: false,
	sharedWithInstance: false,
};

/** A connection another organization shares with the whole instance. */
const providerInstanceShared = {
	gitProviderId: "gp-instance",
	userId: USER_OWNER,
	sharedWithOrganization: false,
	sharedWithInstance: true,
};

const allProviders = [
	providerOwned,
	providerShared,
	providerPrivate,
	providerOtherMember,
];

function session(userId: string) {
	return { userId, activeOrganizationId: ORG_ID };
}

/**
 * Primes the two provider queries `getAccessibleGitProviderIds` runs.
 *
 * It reads the organization scope and the instance-wide scope with two separate
 * `findMany` calls, so a single `mockResolvedValue` would hand the same rows to
 * both and make every provider look shared with the instance.
 */
function primeFindMany(options?: {
	organization?: typeof allProviders;
	instance?: typeof allProviders;
}) {
	mockDb.query.gitProvider.findMany.mockReset();
	mockDb.query.gitProvider.findMany.mockResolvedValueOnce(
		options?.organization ?? allProviders,
	);
	mockDb.query.gitProvider.findMany.mockResolvedValueOnce(
		options?.instance ?? [],
	);
	mockDb.query.gitProvider.findMany.mockResolvedValue([]);
}

beforeEach(() => {
	vi.clearAllMocks();
	primeFindMany();
});

describe("getAccessibleGitProviderIds", () => {
	describe("owner", () => {
		beforeEach(() => {
			mockDb.query.member.findFirst.mockResolvedValue({
				role: "owner",
				accessedGitProviders: [],
			});
		});

		it("returns all org providers", async () => {
			const ids = await getAccessibleGitProviderIds(session(USER_OWNER));
			expect(ids).toEqual(new Set(allProviders.map((p) => p.gitProviderId)));
		});

		it("includes providers owned by other members", async () => {
			const ids = await getAccessibleGitProviderIds(session(USER_OWNER));
			expect(ids.has(providerOwned.gitProviderId)).toBe(true);
			expect(ids.has(providerOtherMember.gitProviderId)).toBe(true);
		});
	});

	describe("admin", () => {
		beforeEach(() => {
			mockDb.query.member.findFirst.mockResolvedValue({
				role: "admin",
				accessedGitProviders: [],
			});
		});

		it("returns all org providers", async () => {
			const ids = await getAccessibleGitProviderIds(session(USER_ADMIN));
			expect(ids).toEqual(new Set(allProviders.map((p) => p.gitProviderId)));
		});

		it("includes providers owned by other members — fixes issue #4469", async () => {
			const ids = await getAccessibleGitProviderIds(session(USER_ADMIN));
			expect(ids.has(providerPrivate.gitProviderId)).toBe(true);
			expect(ids.has(providerOtherMember.gitProviderId)).toBe(true);
		});
	});

	describe("member", () => {
		function asMember(accessedGitProviders: string[]) {
			mockDb.query.member.findFirst.mockResolvedValue({
				role: "member",
				accessedGitProviders,
			});
		}

		it("can access their own provider", async () => {
			asMember([]);
			const ids = await getAccessibleGitProviderIds(session(USER_MEMBER));
			expect(ids.has(providerOwned.gitProviderId)).toBe(true);
		});

		it("can access shared providers without any assignment", async () => {
			asMember([]);
			const ids = await getAccessibleGitProviderIds(session(USER_MEMBER));
			expect(ids.has(providerShared.gitProviderId)).toBe(true);
		});

		it("can use a private provider explicitly assigned to them", async () => {
			asMember([providerPrivate.gitProviderId]);
			const ids = await getAccessibleGitProviderIds(session(USER_MEMBER));
			expect(ids.has(providerPrivate.gitProviderId)).toBe(true);
		});

		it("cannot access a private provider that is neither owned, shared nor assigned", async () => {
			asMember([]);
			const ids = await getAccessibleGitProviderIds(session(USER_MEMBER));
			expect(ids.has(providerPrivate.gitProviderId)).toBe(false);
		});

		it("cannot access private providers of other members when not assigned", async () => {
			asMember([providerPrivate.gitProviderId]);
			const ids = await getAccessibleGitProviderIds(session(USER_MEMBER));
			expect(ids.has(providerOtherMember.gitProviderId)).toBe(false);
		});
	});

	describe("member with no member record", () => {
		beforeEach(() => {
			mockDb.query.member.findFirst.mockResolvedValue(null);
		});

		it("only returns own providers and shared ones", async () => {
			const ids = await getAccessibleGitProviderIds(session(USER_MEMBER));
			expect(ids.has(providerOwned.gitProviderId)).toBe(true);
			expect(ids.has(providerShared.gitProviderId)).toBe(true);
			expect(ids.has(providerPrivate.gitProviderId)).toBe(false);
		});
	});

	describe("instance-wide sharing", () => {
		beforeEach(() => {
			primeFindMany({ instance: [providerInstanceShared] });
			mockDb.query.member.findFirst.mockResolvedValue({
				role: "member",
				accessedGitProviders: [],
			});
		});

		it("lets a member of another organization use an instance-shared provider", async () => {
			const ids = await getAccessibleGitProviderIds(session(USER_MEMBER));
			expect(ids.has(providerInstanceShared.gitProviderId)).toBe(true);
		});
	});

	describe("empty org", () => {
		beforeEach(() => {
			primeFindMany({ organization: [] });
			mockDb.query.member.findFirst.mockResolvedValue({
				role: "admin",
				accessedGitProviders: [],
			});
		});

		it("returns empty set when org has no providers", async () => {
			const ids = await getAccessibleGitProviderIds(session(USER_ADMIN));
			expect(ids.size).toBe(0);
		});
	});
});

describe("canEditDeployGitSource", () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	describe("owner", () => {
		it("can edit deploy using any provider", async () => {
			mockDb.query.member.findFirst.mockResolvedValue({ role: "owner" });
			const result = await canEditDeployGitSource(
				providerPrivate.gitProviderId,
				session(USER_OWNER),
			);
			expect(result).toBe(true);
		});
	});

	describe("admin", () => {
		beforeEach(() => {
			mockDb.query.member.findFirst.mockResolvedValue({ role: "admin" });
		});

		it("cannot edit deploy using owner's private provider (not shared)", async () => {
			mockDb.query.gitProvider.findFirst.mockResolvedValue({
				userId: USER_OWNER,
				sharedWithOrganization: false,
			});
			const result = await canEditDeployGitSource(
				providerPrivate.gitProviderId,
				session(USER_ADMIN),
			);
			expect(result).toBe(false);
		});

		it("can edit deploy using a provider shared with the org", async () => {
			mockDb.query.gitProvider.findFirst.mockResolvedValue({
				userId: USER_OWNER,
				sharedWithOrganization: true,
			});
			const result = await canEditDeployGitSource(
				providerShared.gitProviderId,
				session(USER_ADMIN),
			);
			expect(result).toBe(true);
		});

		it("can edit deploy using their own provider", async () => {
			mockDb.query.gitProvider.findFirst.mockResolvedValue({
				userId: USER_ADMIN,
				sharedWithOrganization: false,
			});
			const result = await canEditDeployGitSource(
				"gp-admin-owned",
				session(USER_ADMIN),
			);
			expect(result).toBe(true);
		});
	});

	describe("member", () => {
		beforeEach(() => {
			mockDb.query.member.findFirst.mockResolvedValue({ role: "member" });
		});

		it("can edit deploy using their own provider", async () => {
			mockDb.query.gitProvider.findFirst.mockResolvedValue({
				userId: USER_MEMBER,
				sharedWithOrganization: false,
			});
			const result = await canEditDeployGitSource(
				providerOwned.gitProviderId,
				session(USER_MEMBER),
			);
			expect(result).toBe(true);
		});

		it("can edit deploy using a provider shared with the org", async () => {
			mockDb.query.gitProvider.findFirst.mockResolvedValue({
				userId: USER_OWNER,
				sharedWithOrganization: true,
			});
			const result = await canEditDeployGitSource(
				providerShared.gitProviderId,
				session(USER_MEMBER),
			);
			expect(result).toBe(true);
		});

		it("cannot edit deploy using owner's private provider even when assigned", async () => {
			// Key case: provider owned by the owner and not shared, member has it
			// in accessedGitProviders but still cannot change the branch of the owner deploy
			mockDb.query.gitProvider.findFirst.mockResolvedValue({
				userId: USER_OWNER,
				sharedWithOrganization: false,
			});
			const result = await canEditDeployGitSource(
				providerPrivate.gitProviderId,
				session(USER_MEMBER),
			);
			expect(result).toBe(false);
		});

		it("cannot edit deploy using another member's private provider", async () => {
			mockDb.query.gitProvider.findFirst.mockResolvedValue({
				userId: USER_MEMBER_2,
				sharedWithOrganization: false,
			});
			const result = await canEditDeployGitSource(
				providerOtherMember.gitProviderId,
				session(USER_MEMBER),
			);
			expect(result).toBe(false);
		});

		it("returns false if provider does not exist", async () => {
			mockDb.query.gitProvider.findFirst.mockResolvedValue(null);
			const result = await canEditDeployGitSource(
				"nonexistent-id",
				session(USER_MEMBER),
			);
			expect(result).toBe(false);
		});
	});
});
