import {
	assertGitProviderAccess,
	canViewGitProviderSecrets,
	createGitForgeConnection,
	findGitForgeConnectionById,
	findGitProviderById,
	getAccessibleGitProviderIds,
	getGitProviderAdapter,
	getGitProviderCommit,
	getGitProviderHealth,
	getGitProviderIdentity,
	getGitProviderRepositoryPermissions,
	gitForgeProviderTypes,
	listGitProviderBranches,
	listGitProviderDescriptors,
	listGitProviderRepositories,
	listGitProviderTags,
	removeGitProvider,
	searchGitProviderRepositories,
	syncGithubOfficialConnection,
	updateGitForgeConnection,
	updateGitProvider,
} from "@notploy/server";
import { db } from "@notploy/server/db";
import { findMemberByUserId } from "@notploy/server/services/permission";
import { TRPCError } from "@trpc/server";
import { desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import {
	createTRPCRouter,
	protectedProcedure,
	withPermission,
} from "@/server/api/trpc";
import { audit } from "@/server/api/utils/audit";
import {
	apiCreateGitForgeConnection,
	apiFindOneGitForgeConnection,
	apiFindOneGitProvider,
	apiGetGitProviderCommit,
	apiListGitProviderBranches,
	apiListGitProviderRepositories,
	apiListGitProviderTags,
	apiRemoveGitProvider,
	apiSearchGitProviderRepositories,
	apiToggleShareGitProvider,
	apiUpdateGitForgeConnection,
	gitProvider,
} from "@/server/db/schema";

/**
 * Credentials of a normalized forge connection (#165).
 *
 * `providerType` is validated against the forge list, so a request cannot store
 * a GitHub connection in the shared table and bypass the App flow.
 */
const apiCreateForge = apiCreateGitForgeConnection.extend({
	providerType: z.enum(gitForgeProviderTypes),
});

/**
 * Loads a provider the caller is allowed to use, from the active organization.
 *
 * Using a shared provider is not the same privilege as reading its credentials,
 * but using it does mean the server will clone with them, so it is checked on
 * every generic procedure below.
 */
const requireUsableGitProvider = async (
	ctx: { session: { userId: string; activeOrganizationId: string } },
	gitProviderId: string,
) => {
	const provider = await findGitProviderById(gitProviderId);
	await assertGitProviderAccess(ctx.session, provider);
	return provider;
};

export const gitProviderRouter = createTRPCRouter({
	getAll: protectedProcedure.query(async ({ ctx }) => {
		const accessibleIds = await getAccessibleGitProviderIds(ctx.session);

		if (accessibleIds.size === 0) {
			return [];
		}

		const results = await db.query.gitProvider.findMany({
			with: {
				gitlab: true,
				bitbucket: true,
				github: true,
				gitea: true,
				forge: true,
			},
			orderBy: desc(gitProvider.createdAt),
			where: inArray(gitProvider.gitProviderId, [...accessibleIds]),
		});

		// Backfill the linked account label and type of official connections
		// created before they were stored, so the list and the “open” link are
		// right without a reauthorization.
		for (const row of results) {
			const github = row.github;
			if (
				github?.githubAppMode === "official" &&
				github.githubInstallationId &&
				(!github.githubOfficialAccountType || !github.githubOfficialAccountName)
			) {
				const synced = await syncGithubOfficialConnection(
					github as never,
				).catch(() => null);
				if (synced) {
					github.githubOfficialAccountType = synced.accountType;
					if (synced.name) github.githubOfficialAccountName = synced.name;
				}
			}
		}

		return results.map((r) => ({
			...r,
			isOwner: r.userId === ctx.session.userId,
			github: r.github
				? {
						githubId: r.github.githubId,
						githubAppName: r.github.githubAppName,
						githubAppId: r.github.githubAppId,
						githubInstallationId: r.github.githubInstallationId,
						githubUrl: r.github.githubUrl,
						githubAppMode: r.github.githubAppMode,
						githubOfficialAccountLogin: r.github.githubOfficialAccountLogin,
						githubOfficialAccountType: r.github.githubOfficialAccountType,
						githubOfficialAccountName: r.github.githubOfficialAccountName,
						githubReauthorizationRequiredAt:
							r.github.githubReauthorizationRequiredAt,
						// An official connection has no private key: its credential is the
						// user token, which is never exposed, so the stored tokens and the
						// installation are what decide.
						isConfigured:
							r.github.githubAppMode === "official"
								? !!(
										r.github.githubInstallationId &&
										r.github.githubUserAccessToken
									)
								: !!(
										r.github.githubPrivateKey &&
										r.github.githubAppId &&
										r.github.githubInstallationId
									),
					}
				: null,
			gitlab: r.gitlab
				? {
						gitlabId: r.gitlab.gitlabId,
						applicationId: r.gitlab.applicationId,
						gitlabUrl: r.gitlab.gitlabUrl,
						isConfigured: !!(r.gitlab.accessToken && r.gitlab.refreshToken),
					}
				: null,
			bitbucket: r.bitbucket
				? {
						bitbucketId: r.bitbucket.bitbucketId,
						bitbucketUsername: r.bitbucket.bitbucketUsername,
						// An API token is the supported credential; an app password
						// still authenticates but is reported as deprecated.
						isConfigured: !!(
							r.bitbucket.apiToken ||
							(r.bitbucket.bitbucketUsername && r.bitbucket.appPassword)
						),
						isDeprecated: !!(r.bitbucket.appPassword && !r.bitbucket.apiToken),
					}
				: null,
			gitea: r.gitea
				? {
						giteaId: r.gitea.giteaId,
						giteaUrl: r.gitea.giteaUrl,
						clientId: r.gitea.clientId,
						isConfigured: !!(r.gitea.accessToken && r.gitea.refreshToken),
					}
				: null,
			forge: r.forge
				? {
						gitForgeConnectionId: r.forge.gitForgeConnectionId,
						baseUrl: r.forge.baseUrl,
						namespace: r.forge.namespace,
						isConfigured: getGitProviderAdapter(r.providerType).hasRequirements(
							r.forge as never,
						),
					}
				: null,
		}));
	}),

	/**
	 * Health of a connection.
	 *
	 * `connected` means the provider could list repositories, which is the real
	 * precondition for deploying from a source repository — not merely that the
	 * API answered. Each other status carries the message and the remediation to
	 * show next to it.
	 */
	health: withPermission("gitProviders", "read")
		.input(apiFindOneGitProvider)
		.meta({
			openapi: { enabled: false, method: "GET", path: "/internal/hidden" },
		})
		.query(async ({ ctx, input }) => {
			await requireUsableGitProvider(ctx, input.gitProviderId);
			return await getGitProviderHealth(input.gitProviderId);
		}),

	/**
	 * Provider types that can be connected and what each supports, so the page
	 * can explain a provider's limits before one is configured.
	 */
	descriptors: withPermission("gitProviders", "read")
		.meta({
			openapi: { enabled: false, method: "GET", path: "/internal/hidden" },
		})
		.query(() => listGitProviderDescriptors()),

	/** Repositories a connection can deploy from, normalized. */
	repositories: withPermission("gitProviders", "read")
		.input(apiListGitProviderRepositories)
		.meta({
			openapi: { enabled: false, method: "GET", path: "/internal/hidden" },
		})
		.query(async ({ ctx, input }) => {
			await requireUsableGitProvider(ctx, input.gitProviderId);
			return await listGitProviderRepositories(input.gitProviderId, {
				limit: input.limit,
			});
		}),

	/** Repository search, with a client-side fallback for providers without one. */
	searchRepositories: withPermission("gitProviders", "read")
		.input(apiSearchGitProviderRepositories)
		.meta({
			openapi: { enabled: false, method: "GET", path: "/internal/hidden" },
		})
		.query(async ({ ctx, input }) => {
			await requireUsableGitProvider(ctx, input.gitProviderId);
			return await searchGitProviderRepositories(input.gitProviderId, input.q, {
				limit: input.limit,
			});
		}),

	/** Branches of a repository, normalized. */
	branches: withPermission("gitProviders", "read")
		.input(apiListGitProviderBranches)
		.meta({
			openapi: { enabled: false, method: "GET", path: "/internal/hidden" },
		})
		.query(async ({ ctx, input }) => {
			await requireUsableGitProvider(ctx, input.gitProviderId);
			return await listGitProviderBranches(
				input.gitProviderId,
				input.repository,
			);
		}),

	/** Tags of a repository, so a release ref can be picked and deployed. */
	tags: withPermission("gitProviders", "read")
		.input(apiListGitProviderTags)
		.meta({
			openapi: { enabled: false, method: "GET", path: "/internal/hidden" },
		})
		.query(async ({ ctx, input }) => {
			await requireUsableGitProvider(ctx, input.gitProviderId);
			return await listGitProviderTags(input.gitProviderId, input.repository);
		}),

	/** Resolves a branch, tag or short sha to the commit that would be built. */
	commit: withPermission("gitProviders", "read")
		.input(apiGetGitProviderCommit)
		.meta({
			openapi: { enabled: false, method: "GET", path: "/internal/hidden" },
		})
		.query(async ({ ctx, input }) => {
			await requireUsableGitProvider(ctx, input.gitProviderId);
			return await getGitProviderCommit(
				input.gitProviderId,
				input.repository,
				input.ref,
			);
		}),

	/** Account the connection acts as. */
	identity: withPermission("gitProviders", "read")
		.input(apiFindOneGitProvider)
		.meta({
			openapi: { enabled: false, method: "GET", path: "/internal/hidden" },
		})
		.query(async ({ ctx, input }) => {
			await requireUsableGitProvider(ctx, input.gitProviderId);
			return await getGitProviderIdentity(input.gitProviderId);
		}),

	/** Whether the connection may read / write a repository. */
	repositoryPermissions: withPermission("gitProviders", "read")
		.input(apiListGitProviderBranches)
		.meta({
			openapi: { enabled: false, method: "GET", path: "/internal/hidden" },
		})
		.query(async ({ ctx, input }) => {
			await requireUsableGitProvider(ctx, input.gitProviderId);
			return await getGitProviderRepositoryPermissions(
				input.gitProviderId,
				input.repository,
			);
		}),

	/** Credentials of a normalized forge connection, for the edit form. */
	forge: protectedProcedure
		.input(apiFindOneGitForgeConnection)
		.meta({
			openapi: { enabled: false, method: "GET", path: "/internal/hidden" },
		})
		.query(async ({ ctx, input }) => {
			const forge = await findGitForgeConnectionById(
				input.gitForgeConnectionId,
			);
			await assertGitProviderAccess(ctx.session, forge.gitProvider);

			// Secrets follow the same rule as the other providers: using a shared
			// connection is not reading its token.
			const canViewSecrets = await canViewGitProviderSecrets(
				ctx.session,
				forge.gitProvider,
			);

			return {
				...forge,
				accessToken: canViewSecrets ? forge.accessToken : null,
				clientSecret: canViewSecrets ? forge.clientSecret : null,
				refreshToken: canViewSecrets ? forge.refreshToken : null,
				hasAccessToken: !!forge.accessToken,
				hasClientSecret: !!forge.clientSecret,
			};
		}),

	/** Connect a forge stored in the shared credential table. */
	createForge: withPermission("gitProviders", "create")
		.input(apiCreateForge)
		.mutation(async ({ ctx, input }) => {
			const { providerType, ...values } = input;
			const created = await createGitForgeConnection(
				providerType,
				values,
				ctx.session.activeOrganizationId,
				ctx.session.userId,
			);

			await audit(ctx, {
				action: "create",
				resourceType: "gitProvider",
				resourceId: created.gitProviderId,
				resourceName: values.name,
			});

			return created;
		}),

	/** Update a forge connection: connection name plus credentials. */
	updateForge: withPermission("gitProviders", "create")
		.input(apiUpdateGitForgeConnection)
		.mutation(async ({ ctx, input }) => {
			const { gitForgeConnectionId, name, ...rest } = input;
			const forge = await findGitForgeConnectionById(gitForgeConnectionId);

			if (
				forge.gitProvider.organizationId !== ctx.session.activeOrganizationId
			) {
				throw new TRPCError({
					code: "UNAUTHORIZED",
					message: "You are not allowed to edit this Git provider",
				});
			}

			await updateGitProvider(forge.gitProviderId, { name });

			// Only the fields the form sent are written; an omitted secret stays
			// as it was instead of being wiped by an empty update.
			const patch: Record<string, string | null> = {};
			for (const [key, value] of Object.entries(rest)) {
				if (value === undefined) continue;
				patch[key] = typeof value === "string" ? value.trim() || null : value;
			}

			if (Object.keys(patch).length > 0) {
				await updateGitForgeConnection(gitForgeConnectionId, patch as never);
			}

			await audit(ctx, {
				action: "update",
				resourceType: "gitProvider",
				resourceId: forge.gitProviderId,
				resourceName: name,
			});
		}),

	/** Health probe of a forge connection. */
	testForge: withPermission("gitProviders", "read")
		.input(apiFindOneGitForgeConnection)
		.meta({
			openapi: { enabled: false, method: "GET", path: "/internal/hidden" },
		})
		.mutation(async ({ ctx, input }) => {
			const forge = await findGitForgeConnectionById(
				input.gitForgeConnectionId,
			);
			await assertGitProviderAccess(ctx.session, forge.gitProvider);
			return await getGitProviderHealth(forge.gitProviderId);
		}),

	toggleShare: protectedProcedure
		.input(apiToggleShareGitProvider)
		.mutation(async ({ input, ctx }) => {
			const provider = await findGitProviderById(input.gitProviderId);

			if (
				provider.userId !== ctx.session.userId ||
				provider.organizationId !== ctx.session.activeOrganizationId
			) {
				throw new TRPCError({
					code: "UNAUTHORIZED",
					message: "Only the owner can share this provider",
				});
			}

			await audit(ctx, {
				action: "update",
				resourceType: "gitProvider",
				resourceId: provider.gitProviderId,
				resourceName: provider.name ?? provider.gitProviderId,
			});

			return await updateGitProvider(input.gitProviderId, {
				...(input.sharedWithOrganization !== undefined
					? { sharedWithOrganization: input.sharedWithOrganization }
					: {}),
				...(input.sharedWithInstance !== undefined
					? { sharedWithInstance: input.sharedWithInstance }
					: {}),
			});
		}),

	allForPermissions: withPermission("member", "update").query(
		async ({ ctx }) => {
			return await db.query.gitProvider.findMany({
				columns: {
					gitProviderId: true,
					name: true,
					providerType: true,
				},
				orderBy: desc(gitProvider.createdAt),
				where: eq(gitProvider.organizationId, ctx.session.activeOrganizationId),
			});
		},
	),

	/**
	 * Deletes a connection.
	 *
	 * Every failure used to be caught and re-thrown as `BAD_REQUEST`, so a
	 * permission problem, a missing row and a database error all reached the
	 * browser as HTTP 400 with an opaque message. Each case now keeps its own
	 * status, and only an unexpected failure is a server error.
	 */
	remove: withPermission("gitProviders", "delete")
		.input(apiRemoveGitProvider)
		.mutation(async ({ input, ctx }) => {
			const gitProvider = await findGitProviderById(input.gitProviderId);

			// A connection shared with the instance is listed in every
			// organization, but only the organization that owns it may delete it.
			if (gitProvider.organizationId !== ctx.session.activeOrganizationId) {
				throw new TRPCError({
					code: "FORBIDDEN",
					message:
						"This Git provider belongs to another organization. Only that organization can delete it.",
				});
			}

			const memberRecord = await findMemberByUserId(
				ctx.user.id,
				ctx.session.activeOrganizationId,
			);
			const isPrivileged =
				memberRecord.role === "owner" || memberRecord.role === "admin";
			if (!isPrivileged && gitProvider.userId !== ctx.session.userId) {
				throw new TRPCError({
					code: "FORBIDDEN",
					message: "You can only delete your own Git providers",
				});
			}

			await audit(ctx, {
				action: "delete",
				resourceType: "gitProvider",
				resourceId: gitProvider.gitProviderId,
				resourceName: gitProvider.name ?? gitProvider.gitProviderId,
			});

			try {
				return await removeGitProvider(input.gitProviderId);
			} catch (error) {
				throw new TRPCError({
					code: "INTERNAL_SERVER_ERROR",
					message:
						"The Git provider could not be deleted. A service or a background job may still reference it.",
					cause: error,
				});
			}
		}),
});
