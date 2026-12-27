import {
	buildUpdatePlan,
	getActiveUpdateOperation,
	getReleaseForClient,
	getRecoveryAssessment,
	getUpdateOperationById,
	getUpdatePreferences,
	getUpdatesOverview,
	isInstanceAdmin,
	isManagedCloud,
	isUpdateManagerError,
	listReleasesForClient,
	listUpdateHistory,
	listUpdateOperationEvents,
	pinVersion,
	serializeOperation,
	startUpdateOperation,
	unpinVersion,
	updatePreferencesFromApi,
} from "@notploy/server";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { audit } from "@/server/api/utils/audit";
import packageInfo from "../../../package.json";
import {
	createTRPCRouter,
	instanceAdminProcedure,
	protectedProcedure,
} from "../trpc";

const channelSchema = z.enum(["stable", "candidate", "beta", "alpha"]);
const filterSchema = z.enum([
	"eligible",
	"stable",
	"candidate",
	"beta",
	"alpha",
	"all",
]);
const tagSchema = z.string().trim().min(1).max(160);

const assertSelfEdition = () => {
	if (isManagedCloud()) {
		throw new TRPCError({
			code: "PRECONDITION_FAILED",
			message:
				"UPDATE_SELF_ONLY: Update management is only available on Notploy Self installations.",
		});
	}
};

/** Self-only, instance-administrator-only procedure for all update actions. */
const selfInstanceAdminProcedure = instanceAdminProcedure.use(
	async ({ next }) => {
		assertSelfEdition();
		return next();
	},
);

const toUpdateError = (error: unknown): never => {
	if (error instanceof TRPCError) throw error;
	if (isUpdateManagerError(error)) {
		let code: TRPCError["code"] = "PRECONDITION_FAILED";
		if (error.code === "UPDATE_RELEASE_NOT_FOUND") code = "NOT_FOUND";
		else if (
			error.code === "UPDATE_ALREADY_RUNNING" ||
			error.code === "UPDATE_ARTIFACT_CHANGED" ||
			error.code === "UPDATE_VERSION_PINNED" ||
			error.code === "UPDATE_DOWNGRADE_BLOCKED" ||
			error.code === "UPDATE_RECOVERY_REQUIRED"
		)
			code = "CONFLICT";
		else if (
			error.code === "UPDATE_UNSAFE_INPUT" ||
			error.code === "UPDATE_RELEASE_INCOMPATIBLE" ||
			error.code === "UPDATE_CHANNEL_MISMATCH" ||
			error.code === "UPDATE_UNSUPPORTED_INSTALLATION"
		)
			code = "BAD_REQUEST";
		else if (
			error.code === "UPDATE_CATALOG_UNAVAILABLE" ||
			error.code === "UPDATE_EXECUTOR_UNAVAILABLE"
		)
			code = "SERVICE_UNAVAILABLE";
		throw new TRPCError({
			code,
			message: `${error.code}: ${error.message}`,
			cause: error,
		});
	}
	throw new TRPCError({
		code: "INTERNAL_SERVER_ERROR",
		message:
			error instanceof Error && error.message
				? error.message
				: "Update operation failed.",
	});
};

export const updatesRouter = createTRPCRouter({
	/**
	 * Lightweight capability probe for UI visibility. Never exposes update data
	 * or performs release polling: Cloud and non-instance-admins get false.
	 */
	access: protectedProcedure.query(async ({ ctx }) => {
		const canManage = !isManagedCloud()
			? await isInstanceAdmin({
					id: ctx.user.id,
					email: ctx.user.email,
					isInstanceAdmin: ctx.user.isInstanceAdmin,
					viaApiKey: ctx.user.viaApiKey,
				})
			: false;
		return { canManage, edition: isManagedCloud() ? "cloud" : "self" };
	}),

	getOverview: selfInstanceAdminProcedure.query(async () => {
		try {
			return await getUpdatesOverview({ packageVersion: packageInfo.version });
		} catch (error) {
			return toUpdateError(error);
		}
	}),

	getInstalledVersion: selfInstanceAdminProcedure.query(async () => {
		const overview = await getUpdatesOverview({
			packageVersion: packageInfo.version,
		});
		return overview.installed;
	}),

	getSettings: selfInstanceAdminProcedure.query(async () => {
		return getUpdatePreferences();
	}),

	updateSettings: selfInstanceAdminProcedure
		.input(
			z.object({
				channel: channelSchema.optional(),
				updatePolicy: z.enum(["manual", "notify_only"]).optional(),
				pinnedVersion: z.string().trim().max(160).nullable().optional(),
				automaticChecksEnabled: z.boolean().optional(),
				notificationsEnabled: z.boolean().optional(),
				automaticUpdatesEnabled: z.boolean().optional(),
				maintenanceWindow: z.string().trim().max(120).nullable().optional(),
				backupBeforeUpdate: z.boolean().optional(),
			}),
		)
		.mutation(async ({ input, ctx }) => {
			try {
				const result = await updatePreferencesFromApi(input, {
					packageVersion: packageInfo.version,
				});
				await audit(ctx, {
					action: "update",
					resourceType: "settings",
					resourceName: "update-preferences",
				});
				return result;
			} catch (error) {
				return toUpdateError(error);
			}
		}),

	listReleases: selfInstanceAdminProcedure
		.input(
			z
				.object({
					filter: filterSchema.optional(),
					page: z.number().int().min(1).max(100).optional(),
					pageSize: z.number().int().min(1).max(25).optional(),
					refresh: z.boolean().optional(),
					checkArtifacts: z.boolean().optional(),
				})
				.optional(),
		)
		.query(async ({ input }) => {
			try {
				return await listReleasesForClient({
					...input,
					packageVersion: packageInfo.version,
				});
			} catch (error) {
				return toUpdateError(error);
			}
		}),

	getRelease: selfInstanceAdminProcedure
		.input(
			z.object({
				tag: tagSchema,
				refreshArtifacts: z.boolean().optional(),
				overridePin: z.boolean().optional(),
			}),
		)
		.query(async ({ input }) => {
			try {
				return await getReleaseForClient(input.tag, {
					packageVersion: packageInfo.version,
					refreshArtifacts: input.refreshArtifacts,
					overridePin: input.overridePin,
				});
			} catch (error) {
				return toUpdateError(error);
			}
		}),

	checkForUpdates: selfInstanceAdminProcedure
		.input(z.object({ refresh: z.boolean().optional() }).optional())
		.mutation(async ({ input }) => {
			try {
				return await getUpdatesOverview({
					packageVersion: packageInfo.version,
					refresh: input?.refresh !== false,
				});
			} catch (error) {
				return toUpdateError(error);
			}
		}),

	getCompatibility: selfInstanceAdminProcedure
		.input(
			z.object({
				tag: tagSchema,
				overridePin: z.boolean().optional(),
			}),
		)
		.query(async ({ input }) => {
			try {
				const detail = await getReleaseForClient(input.tag, {
					packageVersion: packageInfo.version,
					overridePin: input.overridePin,
				});
				return {
					release: detail.release,
					eligibility: detail.release.eligibility,
					compatibility: detail.release.compatibility,
				};
			} catch (error) {
				return toUpdateError(error);
			}
		}),

	runPreflight: selfInstanceAdminProcedure
		.input(
			z.object({
				tag: tagSchema,
				overridePin: z.boolean().optional(),
			}),
		)
		.mutation(async ({ input }) => {
			try {
				const { plan } = await buildUpdatePlan({
					packageVersion: packageInfo.version,
					targetTag: input.tag,
					overridePin: input.overridePin,
					refreshArtifacts: true,
				});
				return { plan, checks: plan.preflight };
			} catch (error) {
				return toUpdateError(error);
			}
		}),

	createPlan: selfInstanceAdminProcedure
		.input(
			z.object({
				tag: tagSchema,
				overridePin: z.boolean().optional(),
			}),
		)
		.mutation(async ({ input }) => {
			try {
				const { plan } = await buildUpdatePlan({
					packageVersion: packageInfo.version,
					targetTag: input.tag,
					overridePin: input.overridePin,
				});
				return { plan };
			} catch (error) {
				return toUpdateError(error);
			}
		}),

	start: selfInstanceAdminProcedure
		.input(
			z.object({
				tag: tagSchema,
				idempotencyKey: z.string().trim().min(8).max(128).optional(),
				overridePin: z.boolean().optional(),
				acknowledgePrerelease: z.boolean().optional(),
				acknowledgeMajor: z.boolean().optional(),
				acknowledgeManualRecovery: z.boolean().optional(),
				planId: z.string().trim().max(128).optional(),
			}),
		)
		.mutation(async ({ input, ctx }) => {
			try {
				const result = await startUpdateOperation({
					packageVersion: packageInfo.version,
					targetTag: input.tag,
					idempotencyKey: input.idempotencyKey,
					requestedBy: ctx.user.id,
					overridePin: input.overridePin,
					acknowledgePrerelease: input.acknowledgePrerelease,
					acknowledgeMajor: input.acknowledgeMajor,
					acknowledgeManualRecovery: input.acknowledgeManualRecovery,
					planId: input.planId,
				});
				await audit(ctx, {
					action: "update",
					resourceType: "settings",
					resourceName: "notploy-version",
				});
				return {
					operation: serializeOperation(result.operation),
					plan: result.plan,
				};
			} catch (error) {
				return toUpdateError(error);
			}
		}),

	getOperation: selfInstanceAdminProcedure
		.input(z.object({ id: z.string().trim().min(1).max(128) }))
		.query(async ({ input }) => {
			const operation = await getUpdateOperationById(input.id);
			if (!operation) {
				throw new TRPCError({
					code: "NOT_FOUND",
					message: "UPDATE_RELEASE_NOT_FOUND: Update operation not found.",
				});
			}
			return serializeOperation(operation);
		}),

	getActiveOperation: selfInstanceAdminProcedure.query(async () => {
		const operation = await getActiveUpdateOperation();
		return operation ? serializeOperation(operation) : null;
	}),

	getHistory: selfInstanceAdminProcedure
		.input(z.object({ limit: z.number().int().min(1).max(100).optional() }).optional())
		.query(async ({ input }) => {
			const rows = await listUpdateHistory(input?.limit ?? 20);
			return { operations: rows.map(serializeOperation) };
		}),

	getEvents: selfInstanceAdminProcedure
		.input(
			z.object({
				operationId: z.string().trim().min(1).max(128),
				limit: z.number().int().min(1).max(500).optional(),
			}),
		)
		.query(async ({ input }) => {
			const operation = await getUpdateOperationById(input.operationId);
			if (!operation) {
				throw new TRPCError({
					code: "NOT_FOUND",
					message: "UPDATE_RELEASE_NOT_FOUND: Update operation not found.",
				});
			}
			const events = await listUpdateOperationEvents(
				input.operationId,
				input.limit ?? 200,
			);
			return { events };
		}),

	pinVersion: selfInstanceAdminProcedure
		.input(z.object({ version: tagSchema }))
		.mutation(async ({ input, ctx }) => {
			try {
				const result = await pinVersion(input.version, {
					packageVersion: packageInfo.version,
				});
				await audit(ctx, {
					action: "update",
					resourceType: "settings",
					resourceName: "update-pin",
				});
				return result;
			} catch (error) {
				return toUpdateError(error);
			}
		}),

	unpinVersion: selfInstanceAdminProcedure.mutation(async ({ ctx }) => {
		try {
			const result = await unpinVersion({ packageVersion: packageInfo.version });
			await audit(ctx, {
				action: "update",
				resourceType: "settings",
				resourceName: "update-pin",
			});
			return result;
		} catch (error) {
			return toUpdateError(error);
		}
	}),

	getRecoveryOptions: selfInstanceAdminProcedure
		.input(
			z.object({ operationId: z.string().trim().max(128).optional() }).optional(),
		)
		.query(async ({ input }) => {
			try {
				return await getRecoveryAssessment({
					packageVersion: packageInfo.version,
					operationId: input?.operationId,
				});
			} catch (error) {
				return toUpdateError(error);
			}
		}),
});
