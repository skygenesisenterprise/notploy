import {
	assertGitProviderAccess,
	buildOfficialGithubState,
	canViewGitProviderSecrets,
	createGithub,
	findGithubById,
	getAccessibleGitProviderIds,
	getGithubBranches,
	getGithubRepositories,
	getNotployUrl,
	getOfficialGithubAppSlug,
	getOfficialGithubInstallUrl,
	haveGithubRequirements,
	isOfficialGithubIntegrationAvailable,
	isOfficialIntegrationConfigured,
	removeGitProvider,
	requestOfficialInstallation,
	updateGithub,
	updateGitProvider,
} from "@notploy/server";
import { db } from "@notploy/server/db";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import {
	createTRPCRouter,
	protectedProcedure,
	withPermission,
} from "@/server/api/trpc";
import { audit } from "@/server/api/utils/audit";
import {
	apiFindGithubBranches,
	apiFindOneGithub,
	apiUpdateGithub,
} from "@/server/db/schema";

export const githubRouter = createTRPCRouter({
	one: protectedProcedure
		.input(apiFindOneGithub)
		.query(async ({ input, ctx }) => {
			const github = await findGithubById(input.githubId);
			await assertGitProviderAccess(ctx.session, github.gitProvider);

			if (!(await canViewGitProviderSecrets(ctx.session, github.gitProvider))) {
				return {
					...github,
					githubClientSecret: null,
					githubPrivateKey: null,
					githubWebhookSecret: null,
				};
			}

			return github;
		}),
	getGithubRepositories: protectedProcedure
		.input(apiFindOneGithub)
		.query(async ({ input, ctx }) => {
			const github = await findGithubById(input.githubId);
			await assertGitProviderAccess(ctx.session, github.gitProvider);
			return await getGithubRepositories(input.githubId);
		}),
	getGithubBranches: protectedProcedure
		.input(apiFindGithubBranches)
		.query(async ({ input, ctx }) => {
			if (input.githubId) {
				const github = await findGithubById(input.githubId);
				await assertGitProviderAccess(ctx.session, github.gitProvider);
			}
			return await getGithubBranches(input);
		}),
	/**
	 * Public identifiers of the official Notploy App and whether this instance
	 * can use it. The private key and client secret are never exposed here.
	 */
	officialApp: protectedProcedure.query(() => ({
		available: isOfficialGithubIntegrationAvailable(),
		configured: isOfficialIntegrationConfigured(),
		slug: getOfficialGithubAppSlug(),
		installationUrl: getOfficialGithubInstallUrl(),
	})),

	/**
	 * Starts the official installation on github.com.
	 *
	 * The local provider row is created first so the callback has something to
	 * bind to. If the integration service refuses to create the request, the row
	 * is removed: a connection without an installation must not stay behind.
	 */
	startOfficialInstallation: withPermission("gitProviders", "create")
		.input(
			z.object({
				name: z.string().trim().min(1),
				targetAccount: z.string().trim().optional(),
			}),
		)
		.meta({
			openapi: { enabled: false, method: "GET", path: "/internal/hidden" },
		})
		.mutation(async ({ ctx, input }) => {
			if (!isOfficialGithubIntegrationAvailable()) {
				throw new TRPCError({
					code: "PRECONDITION_FAILED",
					message:
						"The official Notploy GitHub App needs the integration service. Set NOTPLOY_INTEGRATIONS_TOKEN, or create a custom GitHub App.",
				});
			}

			const created = await createGithub(
				{
					name: input.name,
					githubAppMode: "official",
					githubUrl: "https://github.com",
					// The webhook secret is issued by the integration service and
					// stored by the callback, never generated locally.
					githubWebhookSecret: null,
				},
				ctx.session.activeOrganizationId,
				ctx.session.userId,
			);

			if (!created) {
				throw new TRPCError({
					code: "BAD_REQUEST",
					message: "Error creating the Git provider",
				});
			}

			try {
				const baseUrl = await getNotployUrl();
				const request = await requestOfficialInstallation({
					gitProviderId: created.gitProviderId,
					organizationId: ctx.session.activeOrganizationId,
					userId: ctx.session.userId,
					setupUrl: `${baseUrl}/api/providers/github/setup`,
					targetAccount: input.targetAccount,
				});

				const expiresAt = Date.parse(request.expiresAt);
				await updateGithub(created.githubId, {
					githubConnectionRequestId: request.requestId,
					// Fall back to ten minutes when the service sends no usable date.
					githubConnectionRequestExpiresAt: Number.isNaN(expiresAt)
						? Math.floor(Date.now() / 1000) + 600
						: Math.floor(expiresAt / 1000),
				});

				return {
					githubId: created.githubId,
					gitProviderId: created.gitProviderId,
					installUrl: getOfficialGithubInstallUrl({
						state: buildOfficialGithubState({
							gitProviderId: created.gitProviderId,
							userId: ctx.session.userId,
							requestId: request.requestId,
						}),
					}),
				};
			} catch (error) {
				await removeGitProvider(created.gitProviderId).catch(() => undefined);
				throw error;
			}
		}),

	githubProviders: protectedProcedure.query(async ({ ctx }) => {
		const accessibleIds = await getAccessibleGitProviderIds(ctx.session);

		let result = await db.query.github.findMany({
			with: {
				gitProvider: true,
			},
		});

		result = result.filter(
			(provider) =>
				provider.gitProvider.organizationId ===
					ctx.session.activeOrganizationId &&
				accessibleIds.has(provider.gitProvider.gitProviderId),
		);

		const filtered = result
			.filter((provider) => haveGithubRequirements(provider))
			.map((provider) => {
				return {
					githubId: provider.githubId,
					githubUrl: provider.githubUrl,
					gitProvider: {
						...provider.gitProvider,
					},
				};
			});

		return filtered;
	}),

	testConnection: protectedProcedure
		.input(apiFindOneGithub)
		.mutation(async ({ input, ctx }) => {
			try {
				const github = await findGithubById(input.githubId);
				await assertGitProviderAccess(ctx.session, github.gitProvider);
				const result = await getGithubRepositories(input.githubId);
				return `Found ${result.length} repositories`;
			} catch (err) {
				throw new TRPCError({
					code: "BAD_REQUEST",
					message: err instanceof Error ? err?.message : `Error: ${err}`,
				});
			}
		}),
	update: withPermission("gitProviders", "create")
		.input(apiUpdateGithub)
		.mutation(async ({ input, ctx }) => {
			await updateGitProvider(input.gitProviderId, {
				name: input.name,
				organizationId: ctx.session.activeOrganizationId,
			});

			await updateGithub(input.githubId, {
				...input,
			});

			await audit(ctx, {
				action: "update",
				resourceType: "gitProvider",
				resourceId: input.gitProviderId,
				resourceName: input.name,
			});
		}),
});
