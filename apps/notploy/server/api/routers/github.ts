import {
	assertGitProviderAccess,
	cancelGithubDeviceFlow,
	canViewGitProviderSecrets,
	completeGithubDeviceFlow,
	createGithub,
	type GitProviderBranch,
	type GitProviderRepository,
	getAccessibleGitProviderIds,
	getOfficialGithubAppSlug,
	getOfficialGithubInstallUrl,
	haveGithubRequirements,
	isOfficialGithubAppAvailable,
	listGitProviderBranches,
	listGitProviderRepositories,
	pollGithubDeviceFlow,
	removeGitProvider,
	resolveGithubAccountId,
	resolveGithubAppMode,
	resolveGithubConnection,
	startGithubDeviceFlow,
	updateGithub,
	updateGitProvider,
} from "@notploy/server";
import { db } from "@notploy/server/db";
import { github } from "@notploy/server/db/schema";
import { TRPCError } from "@trpc/server";
import { eq } from "drizzle-orm";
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

/**
 * Fields that must never reach a browser, even to an owner.
 *
 * The official credential is a user token: it acts as the person who
 * authorized it, so it is write-only from the UI's point of view.
 */
const REDACTED_GITHUB_FIELDS = {
	githubPrivateKey: null,
	githubClientSecret: null,
	githubWebhookSecret: null,
	githubUserAccessToken: null,
	githubUserRefreshToken: null,
} as const;

/**
 * Resolves the GitHub connection a Project Services form identifies.
 *
 * Project Services holds the normalized `gitProviderId` (it is what the source
 * picker and `gitProvider.getAll` expose), while the GitHub dialog and services
 * created before the unified layer hold the `githubId`. Both are accepted, but
 * they are resolved explicitly instead of being assumed to be the same value —
 * that assumption is what made the repository selector fail with an HTTP
 * 400/404 instead of returning a repository list.
 */
const resolveAccessibleGithubProvider = async (
	ctx: { session: { userId: string; activeOrganizationId: string } },
	identifier: string,
) => {
	const { github: provider } = await resolveGithubConnection(identifier);
	await assertGitProviderAccess(ctx.session, provider.gitProvider);
	return provider;
};

/**
 * Repository shape the legacy `getGithubRepositories` endpoint has always
 * returned.
 *
 * The Project Services repository selector keys on `url` and reads
 * `owner.login` / `name`, so the unified payload is mapped back instead of
 * changing a public contract the SDK and the CLI already consume.
 */
const toGithubRepository = (repository: GitProviderRepository) => ({
	id: repository.id,
	name: repository.name,
	fullName: repository.fullName,
	full_name: repository.fullName,
	url: repository.webUrl,
	html_url: repository.webUrl,
	private: repository.private,
	default_branch: repository.defaultBranch,
	owner: { login: repository.owner },
	permissions: repository.canPush === null ? null : { push: repository.canPush },
});

/** Branch shape the legacy `getGithubBranches` endpoint has always returned. */
const toGithubBranch = (branch: GitProviderBranch) => ({
	name: branch.name,
	protected: branch.protected,
	commit: { sha: branch.commitSha },
});

export const githubRouter = createTRPCRouter({
	one: protectedProcedure
		.input(apiFindOneGithub)
		.query(async ({ input, ctx }) => {
			const github = await resolveAccessibleGithubProvider(
				ctx,
				input.githubId,
			);

			if (!(await canViewGitProviderSecrets(ctx.session, github.gitProvider))) {
				return { ...github, ...REDACTED_GITHUB_FIELDS };
			}

			// Tokens stay hidden from every client: revoking and re-authorizing
			// is the supported way to rotate them.
			return {
				...github,
				...REDACTED_GITHUB_FIELDS,
				githubPrivateKey: github.githubPrivateKey,
				githubClientSecret: github.githubClientSecret,
				githubWebhookSecret: github.githubWebhookSecret,
			};
		}),
	/**
	 * Repositories of a connection, for the Project Services source selector.
	 *
	 * Delegates to the normalized provider service, so the repository list, the
	 * credential refresh and the error messages are the same as everywhere else
	 * in Notploy instead of a second GitHub-only implementation.
	 */
	getGithubRepositories: protectedProcedure
		.input(apiFindOneGithub)
		.query(async ({ input, ctx }) => {
			const github = await resolveAccessibleGithubProvider(
				ctx,
				input.githubId,
			);
			const repositories = await listGitProviderRepositories(
				github.gitProviderId,
			);
			return repositories.map(toGithubRepository);
		}),
	getGithubBranches: protectedProcedure
		.input(apiFindGithubBranches)
		.query(async ({ input, ctx }) => {
			if (!input.githubId) {
				return [];
			}
			const github = await resolveAccessibleGithubProvider(
				ctx,
				input.githubId,
			);
			const branches = await listGitProviderBranches(github.gitProviderId, {
				owner: input.owner,
				name: input.repo,
			});
			return branches.map(toGithubBranch);
		}),
	/**
	 * Public identifiers of the official Notploy App. The private key and client
	 * secret are not part of this app on any instance, and the device flow uses
	 * only the public client id.
	 */
	officialApp: protectedProcedure.query(() => ({
		available: isOfficialGithubAppAvailable(),
		slug: getOfficialGithubAppSlug(),
		installationUrl: getOfficialGithubInstallUrl(),
	})),

	/**
	 * Creates the local connection, then starts a native device authorization.
	 *
	 * The browser shows the code GitHub returns and the user approves it on
	 * github.com. No callback URL, no Notploy service and no client secret take
	 * part: the instance polls github.com itself.
	 */
	startDeviceFlow: withPermission("gitProviders", "create")
		.input(
			z.object({
				/** Optional local label; the linked GitHub account names the row. */
				name: z.string().trim().min(1).optional(),
				/**
				 * Organization typed in the form. It is resolved to a numeric id so the
				 * install page opens on that account instead of asking for it again.
				 */
				accountLogin: z.string().trim().optional(),
				/**
				 * Endpoint typed in the form. The mode is resolved from it on the
				 * server, so a client cannot ask for the official App on another host
				 * or for a custom App on github.com.
				 */
				endpoint: z.string().trim().optional(),
			}),
		)
		.meta({
			openapi: { enabled: false, method: "GET", path: "/internal/hidden" },
		})
		.mutation(async ({ ctx, input }) => {
			if (resolveGithubAppMode({ endpoint: input.endpoint }) !== "official") {
				throw new TRPCError({
					code: "PRECONDITION_FAILED",
					message:
						"The official Notploy GitHub App is only available on github.com. Create a custom GitHub App for this host.",
				});
			}

			// Resolve the typed organization before the install page opens: GitHub
			// then preselects it, and the user does not choose it twice.
			const accountId = await resolveGithubAccountId(input.accountLogin);

			const created = await createGithub(
				{
					// Renamed to the GitHub account once the installation is chosen.
					name: input.name ?? "GitHub",
					githubAppMode: "official",
					githubUrl: "https://github.com",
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
				const session = await startGithubDeviceFlow({
					gitProviderId: created.gitProviderId,
					organizationId: ctx.session.activeOrganizationId,
					userId: ctx.session.userId,
				});

				return {
					...session,
					githubId: created.githubId,
					gitProviderId: created.gitProviderId,
					installUrl: getOfficialGithubInstallUrl({ accountId }),
				};
			} catch (error) {
				// A connection without a credential must not stay behind.
				await removeGitProvider(created.gitProviderId).catch(() => undefined);
				throw error;
			}
		}),

	/** One poll. The client waits `intervalSeconds` between calls. */
	pollDeviceFlow: withPermission("gitProviders", "create")
		.input(z.object({ sessionId: z.string().min(1) }))
		.meta({
			openapi: { enabled: false, method: "GET", path: "/internal/hidden" },
		})
		.mutation(async ({ ctx, input }) =>
			pollGithubDeviceFlow({
				sessionId: input.sessionId,
				organizationId: ctx.session.activeOrganizationId,
				userId: ctx.session.userId,
			}),
		),

	/**
	 * Binds the chosen installation. The id comes from the browser, so it is
	 * checked against the installations the authorizing user can really reach.
	 */
	completeDeviceFlow: withPermission("gitProviders", "create")
		.input(
			z.object({
				sessionId: z.string().min(1),
				installationId: z.string().trim().min(1),
				/** Organization typed in the form, checked against GitHub. */
				targetAccount: z.string().trim().optional(),
			}),
		)
		.meta({
			openapi: { enabled: false, method: "GET", path: "/internal/hidden" },
		})
		.mutation(async ({ ctx, input }) => {
			const result = await completeGithubDeviceFlow({
				sessionId: input.sessionId,
				organizationId: ctx.session.activeOrganizationId,
				userId: ctx.session.userId,
				installationId: input.installationId,
				expectedAccount: input.targetAccount,
			});

			await audit(ctx, {
				action: "create",
				resourceType: "gitProvider",
				resourceId: result.gitProviderId,
				resourceName: result.accountLogin,
			});

			return result;
		}),

	cancelDeviceFlow: withPermission("gitProviders", "create")
		.input(
			z.object({
				sessionId: z.string().min(1),
				/** Drop the half-created connection when the user gives up. */
				removeProvider: z.boolean().default(false),
			}),
		)
		.meta({
			openapi: { enabled: false, method: "GET", path: "/internal/hidden" },
		})
		.mutation(async ({ ctx, input }) => {
			const { gitProviderId } = await cancelGithubDeviceFlow({
				sessionId: input.sessionId,
				organizationId: ctx.session.activeOrganizationId,
				userId: ctx.session.userId,
			});

			if (input.removeProvider) {
				const provider = await db.query.github.findFirst({
					where: eq(github.gitProviderId, gitProviderId),
				});
				// Only an unconfigured row is removed: an existing connection
				// being re-authorized keeps its repositories and services.
				if (
					provider &&
					!provider.githubInstallationId &&
					!provider.githubUserAccessToken
				) {
					await removeGitProvider(gitProviderId);
				}
			}

			return { gitProviderId };
		}),

	/**
	 * Starts a new device authorization for an existing connection, typically
	 * after the user left the organization or revoked the grant.
	 */
	reauthorizeDeviceFlow: withPermission("gitProviders", "create")
		.input(z.object({ githubId: z.string().min(1) }))
		.meta({
			openapi: { enabled: false, method: "GET", path: "/internal/hidden" },
		})
		.		mutation(async ({ ctx, input }) => {
			const provider = await resolveAccessibleGithubProvider(
				ctx,
				input.githubId,
			);

			if (provider.githubAppMode !== "official") {
				throw new TRPCError({
					code: "BAD_REQUEST",
					message: "Only the official Notploy App uses the device flow",
				});
			}

			const session = await startGithubDeviceFlow({
				gitProviderId: provider.gitProviderId,
				organizationId: ctx.session.activeOrganizationId,
				userId: ctx.session.userId,
			});

			// A reauthorization keeps the account the connection already uses.
			const accountId = await resolveGithubAccountId(
				provider.githubOfficialAccountLogin,
			);

			return {
				...session,
				githubId: provider.githubId,
				gitProviderId: provider.gitProviderId,
				installUrl: getOfficialGithubInstallUrl({ accountId }),
			};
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
				const github = await resolveAccessibleGithubProvider(
					ctx,
					input.githubId,
				);
				const result = await listGitProviderRepositories(
					github.gitProviderId,
				);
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
