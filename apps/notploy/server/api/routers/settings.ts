import {
	assignDashboardDomain,
	CLEANUP_CRON_JOB,
	checkGPUStatus,
	checkPortInUse,
	checkPostgresHealth,
	checkTraefikHealth,
	cleanupAll,
	cleanupAllBackground,
	cleanupBuilders,
	cleanupContainers,
	cleanupImages,
	cleanupSystem,
	cleanupVolumes,
	findServerById,
	getAccessibleServerIds,
	getConfiguredProduct,
	getDockerDiskUsage,
	getLogCleanupStatus,
	getNotployImageTag,
	getServerIpCandidates,
	getTraefikRuntimeOverview,
	getUpdateData,
	getUpdatesOverview,
	getUpdateStatus,
	getWebServerSettings,
	getWebServerSettingsResolution,
	getControlPlaneRuntimeStatus,
	IS_CLOUD,
	isExternalJobsEnabled,
	isManagedCloud,
	isUpdateManagerError,
	normalizeVersion,
	parseReleaseTag,
	parseRawConfig,
	paths,
	prepareEnvironmentVariables,
	processLogs,
	readConfig,
	readConfigInPath,
	readDirectory,
	readEnvironmentVariables,
	readMainConfig,
	readMonitoringConfig,
	readPorts,
	recreateDirectory,
	reloadDockerResource,
	sendDockerCleanupNotifications,
	setupGPUSupport,
	startLogCleanup,
	stopLogCleanup,
	startUpdateOperation,
	syncDomainToInternalDns,
	updateServerById,
	updateWebServerSettings,
	writeConfig,
	writeMainConfig,
	writeTraefikConfigInPath,
	writeTraefikSetup,
} from "@notploy/server";
import { db } from "@notploy/server/db";
import { toWebServerSettingsDto } from "@notploy/server/services/web-server-settings";
import { checkPermission } from "@notploy/server/services/permission";
import {
	isValidIpAddress,
	sortIpCandidates,
} from "@notploy/server/utils/ip-address";
import { generateOpenApiDocument } from "@notploy/trpc-openapi";
import { TRPCError } from "@trpc/server";
import { eq, sql } from "drizzle-orm";
import { scheduledJobs, scheduleJob } from "node-schedule";
import { parse, stringify } from "yaml";
import { z } from "zod";
import { audit } from "@/server/api/utils/audit";
import {
	apiAssignDomain,
	apiEnableDashboard,
	apiModifyTraefikConfig,
	apiReadStatsLogs,
	apiReadTraefikConfig,
	apiSaveSSHKey,
	apiServerSchema,
	apiTraefikConfig,
	apiUpdateDockerCleanup,
	apiUpdateWebServerBuildsConcurrency,
	projects,
	server,
} from "@/server/db/schema";
import { cleanAllDeploymentQueue } from "@/server/queues/queueSetup";
import { removeJob, schedule } from "@/server/utils/backup";
import packageInfo from "../../../package.json";
import { appRouter } from "../root";
import {
	assertInstanceAdmin,
	assertOrganizationAdmin,
	type AuthorizationContext,
} from "../authorization";
import {
	createTRPCRouter,
	instanceAdminProcedure,
	protectedProcedure,
	publicProcedure,
} from "../trpc";

/**
 * Product this instance was launched as, resolved once per process.
 *
 * `IS_CLOUD` is true for both Cloud and Console, so the UI cannot tell the two
 * operator surfaces apart from that flag alone. The sidebar and page titles
 * follow how the instance was started (`make docker-dev console`), not the
 * persisted instance identity — which is authoritative for authorization but may
 * have been minted for another product.
 */
const INSTANCE_PRODUCT = getConfiguredProduct();

/**
 * Remote target: organization administrator of the active organization, and
 * the server must belong to that organization (checked before any effect).
 * Local target: instance administrator only — the global ACME configuration is
 * shared by every organization and stays under instance control.
 */
async function authorizeAcmeTarget(
	target: string | null,
	organizationId: string,
	ctx: AuthorizationContext,
	mode: "read" | "write" = "write",
) {
	if (target) {
		assertOrganizationAdmin(ctx);
		const server = await findServerById(target);
		if (!server || server.organizationId !== organizationId)
			throw new TRPCError({
				code: "FORBIDDEN",
				message: "Cannot manage this server.",
			});
		return;
	}
	if (mode === "read") {
		// Organization administrators may read the effective global ACME status
		// to administer their own HTTPS domains; any other authenticated user
		// still needs instance privileges.
		if (
			ctx.user?.role !== "owner" &&
			ctx.user?.role !== "admin"
		) {
			await assertInstanceAdmin(ctx);
		}
	} else {
		// Only an instance administrator may modify the global ACME contact.
		await assertInstanceAdmin(ctx);
	}
	if (isManagedCloud())
		throw new TRPCError({
			code: "FORBIDDEN",
			message: "Cannot manage this server.",
		});
}

/**
 * Shared helper for administrative operations that can target a remote server
 * (organization scope + ownership check) or the local instance (instance scope).
 * Always called before any database write, SSH command or Docker effect.
 */
async function authorizeServerTarget(
	ctx: AuthorizationContext,
	serverId?: string | null,
) {
	if (serverId) {
		assertOrganizationAdmin(ctx);
		const server = await findServerById(serverId);
		if (!server || server.organizationId !== ctx.session?.activeOrganizationId)
			throw new TRPCError({
				code: "FORBIDDEN",
				message: "You are not authorized to access this server",
			});
		return;
	}
	await assertInstanceAdmin(ctx);
}

function dashboardError(error: unknown) {
	const reason = error instanceof Error ? error.message : "";
	const diagnostics: Array<[RegExp, TRPCError["code"], string]> = [
		[
			/^ACME_EMAIL_INVALID(?:\b|$)/,
			"BAD_REQUEST",
			"Enter a valid ACME contact email.",
		],
		[
			/^ACME_EMAIL_CONFIGURATION_MISMATCH(?:\b|$)/,
			"CONFLICT",
			"Reconcile the ACME email with Traefik before saving.",
		],
		[
			/^ACME_REMOTE_ACME_CONFIG_UNSYNCED(?:\b|$)/,
			"PRECONDITION_FAILED",
			"The remote Traefik ACME configuration could not be synchronized with the inherited contact email.",
		],
		[
			/^TRAEFIK_CONFIGURATION_FAILED$/,
			"SERVICE_UNAVAILABLE",
			"Check the Traefik configuration and restart status.",
		],
		[
			/ROLLBACK_FAILED/,
			"SERVICE_UNAVAILABLE",
			"Dashboard rollback failed. Check Traefik before retrying.",
		],
		[
			/DASHBOARD_PERSIST_FAILED/,
			"SERVICE_UNAVAILABLE",
			"Could not save dashboard settings. Check the database and retry.",
		],
		[
			/TRAEFIK_LOCK|TRAEFIK_CONFIG_STALE/,
			"CONFLICT",
			"Another dashboard configuration change is in progress.",
		],
		[/SETTINGS_NOT_FOUND/, "NOT_FOUND", "Web server settings not found."],
		[
			/MIDDLEWARE_MISSING|MIDDLEWARE_DISABLED/,
			"PRECONDITION_FAILED",
			"The redirect-to-https file middleware is missing or disabled.",
		],
		[
			/ENTRYPOINT_NOT_ACTIVE|^Entrypoint |challenge entrypoint /,
			"PRECONDITION_FAILED",
			"A required Traefik entrypoint is missing or inactive.",
		],
		[
			/RUNTIME_VERIFICATION_UNAVAILABLE/,
			"SERVICE_UNAVAILABLE",
			"The Traefik runtime API is unavailable. Check the internal API and retry.",
		],
		[
			/TRAEFIK_CONVERGENCE_TIMEOUT/,
			"TIMEOUT",
			"Traefik did not load the dashboard routes in time. Check the file provider and retry.",
		],
		[
			/TRAEFIK_REJECTED/,
			"PRECONDITION_FAILED",
			"Traefik rejected the dashboard route. Check the router and service configuration.",
		],
		[
			/DNS|CHALLENGE_TARGET/,
			"PRECONDITION_FAILED",
			"Check the DNS resolver and challenge zone configuration.",
		],
		[
			/^ACME_|^CUSTOM_RESOLVER|Certificate resolver |Let's Encrypt/,
			"PRECONDITION_FAILED",
			"Check the ACME provider, resolver and contact email.",
		],
		[
			/CERTIFICATE_OWNERSHIP_CONFLICT/,
			"CONFLICT",
			"The certificate belongs to another target.",
		],
		[
			/INVALID_HOSTNAME|CERTIFICATE_|CONFIGURATION|YAML|ROUTER_|SERVICE_/,
			"BAD_REQUEST",
			"Invalid dashboard hostname, certificate or routing configuration.",
		],
	];
	for (const [pattern, code, message] of diagnostics) {
		if (pattern.test(reason)) return new TRPCError({ code, message });
	}
	return new TRPCError({
		code: "INTERNAL_SERVER_ERROR",
		message: "Could not save dashboard settings.",
	});
}

export const settingsRouter = createTRPCRouter({
	getWebServerSettings: protectedProcedure.query(async () => {
		if (isManagedCloud()) {
			return null;
		}
		// Explicit allow-list projection: never returns sshPrivateKey,
		// monitoring token or other future secret columns.
		return toWebServerSettingsDto(await getWebServerSettings());
	}),
	/**
	 * Addresses this machine can be reached at, so the user can declare its LAN
	 * address (e.g. 192.168.1.122) instead of the public IP when the instance runs
	 * on a private network. Private addresses are offered first.
	 */
	getWebServerIpCandidates: instanceAdminProcedure.query(async () => {
		if (isManagedCloud()) {
			return { current: null, addresses: [] };
		}
		const [settings, candidates] = await Promise.all([
			getWebServerSettings(),
			getServerIpCandidates(),
		]);
		return {
			current: settings?.serverIp ?? null,
			addresses: sortIpCandidates(candidates),
		};
	}),
	getAcmeEmailStatus: protectedProcedure
		.input(
			z.object({ serverId: z.string().trim().min(1).optional() }).optional(),
		)
		.query(async ({ input, ctx }) => {
			const target = input?.serverId ?? null;
			await authorizeAcmeTarget(
				target,
				ctx.session.activeOrganizationId,
				ctx,
				"read",
			);
			const { resolveAcmeEmail } = await import(
				"@notploy/server/services/acme-config"
			);
			return resolveAcmeEmail(
				target,
				undefined,
				ctx.session.activeOrganizationId,
			).catch((error) => {
				throw dashboardError(error);
			});
		}),
	updateAcmeEmail: protectedProcedure
		.input(
			z.object({
				letsEncryptEmail: z.string().trim().email(),
				serverId: z.string().trim().min(1).optional(),
			}),
		)
		.mutation(async ({ input, ctx }) => {
			const target = input.serverId ?? null;
			await authorizeAcmeTarget(target, ctx.session.activeOrganizationId, ctx);
			const { reconcileAcmeEmail } = await import(
				"@notploy/server/services/acme-reconcile"
			);
			const status = await reconcileAcmeEmail(
				input.letsEncryptEmail,
				target,
			).catch((error) => {
				throw dashboardError(error);
			});
			await audit(ctx, {
				action: "update",
				resourceType: "settings",
				resourceName: "acme-email",
			});
			return status;
		}),
	getControlPlaneRuntime: instanceAdminProcedure.query(async () => {
		if (isManagedCloud()) {
			return null;
		}
		// Authenticated administrative diagnostics. Use the same canonical Web
		// Server resolution as settings, ACME and TLS planning, and expose only
		// sanitized runtime diagnostics (never raw errors or secrets).
		const resolution = await getWebServerSettingsResolution();
		const settings = resolution.settings;
		const runtime = getControlPlaneRuntimeStatus();

		return {
			bindAddress: process.env.HOST || "0.0.0.0",
			httpPort: Number.parseInt(process.env.PORT || "3000", 10),
			uptimeSeconds: Math.floor(process.uptime()),
			version: packageInfo.version,
			serverIp: settings?.serverIp ?? null,
			host: settings?.host ?? null,
			https: settings?.https ?? false,
			certificateType: settings?.certificateType ?? "none",
			customCertResolver: settings?.customCertResolver ?? null,
			letsEncryptEmail: settings?.letsEncryptEmail ?? null,
			webServerResolution: {
				state: resolution.state,
				rowId: resolution.rowId,
				rowCount: resolution.rowIds.length,
				policy: resolution.policy,
				conflict: resolution.conflict,
			},
			runtime,
		};
	}),
	reloadServer: instanceAdminProcedure.mutation(async ({ ctx }) => {
		if (IS_CLOUD) {
			return true;
		}
		await reloadDockerResource("notploy", undefined, packageInfo.version);
		await audit(ctx, {
			action: "reload",
			resourceType: "settings",
			resourceName: "notploy",
		});
		return true;
	}),
	cleanAllDeploymentQueue: instanceAdminProcedure.mutation(async ({ ctx }) => {
		if (IS_CLOUD) {
			return true;
		}
		const result = cleanAllDeploymentQueue();
		await audit(ctx, {
			action: "update",
			resourceType: "settings",
			resourceName: "clean-deployment-queue",
		});
		return result;
	}),
	reloadTraefik: protectedProcedure
		.input(apiServerSchema)
		.mutation(async ({ input, ctx }) => {
			await authorizeServerTarget(ctx, input?.serverId);
			// Run in background so the request returns immediately; avoids proxy timeouts.
			void reloadDockerResource("notploy-traefik", input?.serverId).catch(
				(err) => {
					console.error("reloadTraefik background:", err);
				},
			);
			await audit(ctx, {
				action: "reload",
				resourceType: "settings",
				resourceName: "notploy-traefik",
			});
			return true;
		}),
	toggleDashboard: protectedProcedure
		.input(apiEnableDashboard)
		.mutation(async ({ input, ctx }) => {
			await authorizeServerTarget(ctx, input.serverId);
			const ports = await readPorts("notploy-traefik", input.serverId);
			const env = await readEnvironmentVariables(
				"notploy-traefik",
				input.serverId,
			);
			const preparedEnv = prepareEnvironmentVariables(env);
			let newPorts = ports;
			// If receive true, add 8080 to ports
			if (input.enableDashboard) {
				// Check if port 8080 is already in use before enabling dashboard
				const portCheck = await checkPortInUse(8080, input.serverId);
				if (portCheck.isInUse) {
					const conflictInfo = portCheck.conflictingContainer
						? ` by ${portCheck.conflictingContainer}`
						: "";
					throw new TRPCError({
						code: "CONFLICT",
						message: `Port 8080 is already in use${conflictInfo}. Please stop the conflicting service or use a different port for the Traefik dashboard.`,
					});
				}
				newPorts.push({
					targetPort: 8080,
					publishedPort: 8080,
					protocol: "tcp",
				});
			} else {
				newPorts = ports.filter((port) => port.targetPort !== 8080);
			}

			// Run in background so the request returns immediately; client polls /api/health.
			// Avoids proxy timeouts (520) while Traefik is recreated.
			void writeTraefikSetup({
				env: preparedEnv,
				additionalPorts: newPorts,
				serverId: input.serverId,
			}).catch((err) => {
				console.error("toggleDashboard background writeTraefikSetup:", err);
			});
			await audit(ctx, {
				action: "update",
				resourceType: "settings",
				resourceName: "toggle-dashboard",
			});
			return true;
		}),
	cleanUnusedImages: protectedProcedure
		.input(apiServerSchema)
		.mutation(async ({ input, ctx }) => {
			await authorizeServerTarget(ctx, input?.serverId);
			await cleanupImages(input?.serverId);
			await audit(ctx, {
				action: "delete",
				resourceType: "settings",
				resourceName: "clean-unused-images",
			});
			return true;
		}),
	cleanUnusedVolumes: protectedProcedure
		.input(apiServerSchema)
		.mutation(async ({ input, ctx }) => {
			await authorizeServerTarget(ctx, input?.serverId);
			await cleanupVolumes(input?.serverId);
			await audit(ctx, {
				action: "delete",
				resourceType: "settings",
				resourceName: "clean-unused-volumes",
			});
			return true;
		}),
	cleanStoppedContainers: protectedProcedure
		.input(apiServerSchema)
		.mutation(async ({ input, ctx }) => {
			await authorizeServerTarget(ctx, input?.serverId);
			await cleanupContainers(input?.serverId);
			await audit(ctx, {
				action: "delete",
				resourceType: "settings",
				resourceName: "clean-stopped-containers",
			});
			return true;
		}),
	cleanDockerBuilder: protectedProcedure
		.input(apiServerSchema)
		.mutation(async ({ input, ctx }) => {
			await authorizeServerTarget(ctx, input?.serverId);
			await cleanupBuilders(input?.serverId);
			await audit(ctx, {
				action: "delete",
				resourceType: "settings",
				resourceName: "clean-docker-builder",
			});
		}),
	cleanDockerPrune: protectedProcedure
		.input(apiServerSchema)
		.mutation(async ({ input, ctx }) => {
			await authorizeServerTarget(ctx, input?.serverId);
			await cleanupSystem(input?.serverId);
			await cleanupBuilders(input?.serverId);
			await audit(ctx, {
				action: "delete",
				resourceType: "settings",
				resourceName: "clean-docker-prune",
			});
			return true;
		}),
	cleanAll: protectedProcedure
		.input(apiServerSchema)
		.mutation(async ({ input, ctx }) => {
			await authorizeServerTarget(ctx, input?.serverId);
			// Execute cleanup in background and return immediately to avoid gateway timeouts
			const result = await cleanupAllBackground(input?.serverId);
			await audit(ctx, {
				action: "delete",
				resourceType: "settings",
				resourceName: "clean-all",
			});
			return result;
		}),
	cleanMonitoring: instanceAdminProcedure.mutation(async ({ ctx }) => {
		if (isManagedCloud()) {
			return true;
		}
		const { MONITORING_PATH } = paths();
		await recreateDirectory(MONITORING_PATH);
		await audit(ctx, {
			action: "delete",
			resourceType: "settings",
			resourceName: "clean-monitoring",
		});
		return true;
	}),
	getDockerDiskUsage: instanceAdminProcedure.query(async () => {
		if (isManagedCloud()) {
			return [];
		}
		return getDockerDiskUsage();
	}),
	saveSSHPrivateKey: instanceAdminProcedure
		.input(apiSaveSSHKey)
		.mutation(async ({ input, ctx }) => {
			if (IS_CLOUD) {
				return true;
			}
			await updateWebServerSettings({
				sshPrivateKey: input.sshPrivateKey,
			});
			await audit(ctx, {
				action: "update",
				resourceType: "settings",
				resourceName: "ssh-private-key",
			});
			return true;
		}),
	assignDomainServer: instanceAdminProcedure
		.input(apiAssignDomain)
		.mutation(async ({ input, ctx }) => {
			if (isManagedCloud()) {
				return true;
			}
			const settings = await assignDashboardDomain(
				input,
				ctx.session.activeOrganizationId,
			).catch((error) => {
				throw dashboardError(error);
			});

			// Register the control-plane hostname in the organization's Notploy
			// Internal DNS so names like `console.notploy.lan` resolve inside the
			// LAN, the same way application domains do.
			const organizationId = ctx.session?.activeOrganizationId;
			const internalDns =
				settings.host && organizationId
					? await syncDomainToInternalDns({
							host: settings.host,
							organizationId,
						}).catch(() => ({
							status: "no-provider" as const,
						}))
					: null;

			await audit(ctx, {
				action: "update",
				resourceType: "settings",
				resourceName: "assign-domain-server",
			});
			return {
				host: settings.host,
				https: settings.https,
				certificateType: settings.certificateType,
				internalDns,
			};
		}),
	cleanSSHPrivateKey: instanceAdminProcedure.mutation(async ({ ctx }) => {
		if (IS_CLOUD) {
			return true;
		}
		await updateWebServerSettings({
			sshPrivateKey: null,
		});
		await audit(ctx, {
			action: "delete",
			resourceType: "settings",
			resourceName: "ssh-private-key",
		});
		return true;
	}),
	updateDockerCleanup: protectedProcedure
		.input(apiUpdateDockerCleanup)
		.mutation(async ({ input, ctx }) => {
			// Authorization and server ownership MUST be verified before any
			// database write, SSH command or Docker effect.
			await authorizeServerTarget(ctx, input.serverId);
			if (input.serverId) {
				await updateServerById(input.serverId, {
					enableDockerCleanup: input.enableDockerCleanup,
				});

				const server = await findServerById(input.serverId);

				if (server.enableDockerCleanup) {
					const server = await findServerById(input.serverId);
					if (server.serverStatus === "inactive") {
						throw new TRPCError({
							code: "NOT_FOUND",
							message: "Server is inactive",
						});
					}
					if (isExternalJobsEnabled()) {
						await schedule({
							cronSchedule: CLEANUP_CRON_JOB,
							serverId: input.serverId,
							type: "server",
						});
					} else {
						scheduleJob(server.serverId, CLEANUP_CRON_JOB, async () => {
							console.log(
								`Docker Cleanup ${new Date().toLocaleString()}] Running...`,
							);

							await cleanupAll(server.serverId);

							await sendDockerCleanupNotifications(server.organizationId);
						});
					}
				} else {
					if (isExternalJobsEnabled()) {
						await removeJob({
							cronSchedule: CLEANUP_CRON_JOB,
							serverId: input.serverId,
							type: "server",
						});
					} else {
						const currentJob = scheduledJobs[server.serverId];
						currentJob?.cancel();
					}
				}
			} else if (!IS_CLOUD) {
				const settingsUpdated = await updateWebServerSettings({
					enableDockerCleanup: input.enableDockerCleanup,
				});

				if (settingsUpdated?.enableDockerCleanup) {
					scheduleJob("docker-cleanup", CLEANUP_CRON_JOB, async () => {
						console.log(
							`Docker Cleanup ${new Date().toLocaleString()}] Running...`,
						);

						await cleanupAll();

						await sendDockerCleanupNotifications(
							ctx.session.activeOrganizationId,
						);
					});
				} else {
					const currentJob = scheduledJobs["docker-cleanup"];
					currentJob?.cancel();
				}
			}

			await audit(ctx, {
				action: "update",
				resourceType: "settings",
				resourceName: "docker-cleanup",
			});
			return true;
		}),

	updateRemoteServersOnly: instanceAdminProcedure
		.input(z.object({ remoteServersOnly: z.boolean() }))
		.mutation(async ({ input, ctx }) => {
			if (IS_CLOUD) {
				throw new TRPCError({
					code: "BAD_REQUEST",
					message: "This feature is only available for self-hosted instances",
				});
			}

			await updateWebServerSettings({
				remoteServersOnly: input.remoteServersOnly,
			});

			await audit(ctx, {
				action: "update",
				resourceType: "settings",
				resourceName: "remote-servers-only",
			});
			return true;
		}),

	updateBuildsConcurrency: instanceAdminProcedure
		.input(apiUpdateWebServerBuildsConcurrency)
		.mutation(async ({ input, ctx }) => {
			if (IS_CLOUD) {
				throw new TRPCError({
					code: "BAD_REQUEST",
					message: "This feature is only available for self-hosted instances",
				});
			}

			await updateWebServerSettings({
				buildsConcurrency: input.buildsConcurrency,
			});

			await audit(ctx, {
				action: "update",
				resourceType: "settings",
				resourceName: "builds-concurrency",
			});
			return true;
		}),

	updateEnforceSSO: instanceAdminProcedure
		.input(z.object({ enforceSSO: z.boolean() }))
		.mutation(async ({ input, ctx }) => {
			if (IS_CLOUD) {
				throw new TRPCError({
					code: "BAD_REQUEST",
					message: "This feature is only available for self-hosted instances",
				});
			}

			await updateWebServerSettings({
				enforceSSO: input.enforceSSO,
			});

			await audit(ctx, {
				action: "update",
				resourceType: "settings",
				resourceName: "enforce-sso",
			});
			return true;
		}),

	readTraefikConfig: instanceAdminProcedure.query(() => {
		if (IS_CLOUD) {
			return true;
		}
		const traefikConfig = readMainConfig();
		return traefikConfig;
	}),

	updateTraefikConfig: instanceAdminProcedure
		.input(apiTraefikConfig)
		.mutation(async ({ input, ctx }) => {
			if (IS_CLOUD) {
				return true;
			}
			writeMainConfig(input.traefikConfig);
			await audit(ctx, {
				action: "update",
				resourceType: "settings",
				resourceName: "traefik-config",
			});
			return true;
		}),

	readWebServerTraefikConfig: instanceAdminProcedure.query(() => {
		if (IS_CLOUD) {
			return true;
		}
		const traefikConfig = readConfig("notploy");
		return traefikConfig;
	}),
	updateWebServerTraefikConfig: instanceAdminProcedure
		.input(apiTraefikConfig)
		.mutation(async ({ input, ctx }) => {
			if (IS_CLOUD) {
				return true;
			}
			await writeConfig("notploy", input.traefikConfig);
			await audit(ctx, {
				action: "update",
				resourceType: "settings",
				resourceName: "web-server-traefik-config",
			});
			return true;
		}),

	readMiddlewareTraefikConfig: instanceAdminProcedure.query(() => {
		if (IS_CLOUD) {
			return true;
		}
		const traefikConfig = readConfig("middlewares");
		return traefikConfig;
	}),

	updateMiddlewareTraefikConfig: instanceAdminProcedure
		.input(apiTraefikConfig)
		.mutation(async ({ input, ctx }) => {
			if (IS_CLOUD) {
				return true;
			}
			await writeConfig("middlewares", input.traefikConfig);
			await audit(ctx, {
				action: "update",
				resourceType: "settings",
				resourceName: "middleware-traefik-config",
			});
			return true;
		}),
	/**
	 * Backward-compatible shape kept for the existing SDK, CLI and desktop
	 * clients. Self-only and instance-administrator-only: Cloud must not expose
	 * self-hosted update management, and ordinary members must not poll it.
	 */
	getUpdateData: protectedProcedure.mutation(async ({ ctx }) => {
		if (isManagedCloud()) {
			throw new TRPCError({
				code: "PRECONDITION_FAILED",
				message:
					"UPDATE_SELF_ONLY: Update management is only available on Notploy Self installations.",
			});
		}
		await assertInstanceAdmin(ctx);
		return await getUpdateData(packageInfo.version);
	}),
	/**
	 * Full update status: running/latest version, release metadata and whether
	 * the release is actually installable (its assets are published).
	 * Compatibility adapter over the Update Manager service.
	 */
	getUpdateStatus: protectedProcedure.query(async ({ ctx }) => {
		if (isManagedCloud()) {
			throw new TRPCError({
				code: "PRECONDITION_FAILED",
				message:
					"UPDATE_SELF_ONLY: Update management is only available on Notploy Self installations.",
			});
		}
		await assertInstanceAdmin(ctx);
		return await getUpdateStatus(packageInfo.version);
	}),
	/**
	 * Compatibility adapter for the legacy install endpoint. It now creates a
	 * persistent Update Manager operation through the same planning, pinning,
	 * channel and acknowledgment rules as `updates.start`.
	 */
	updateServer: instanceAdminProcedure.mutation(async ({ ctx }) => {
		if (isManagedCloud()) {
			throw new TRPCError({
				code: "PRECONDITION_FAILED",
				message:
					"UPDATE_SELF_ONLY: Update management is only available on Notploy Self installations.",
			});
		}
		const overview = await getUpdatesOverview({
			packageVersion: packageInfo.version,
		});
		if (!overview.updateAvailable || !overview.latestEligible) {
			const blocker = overview.latestEligible?.eligibility.blockers[0];
			if (blocker === "UPDATE_VERSION_PINNED") {
				throw new TRPCError({
					code: "PRECONDITION_FAILED",
					message:
						"UPDATE_VERSION_PINNED: Unpin the version before installing an update.",
				});
			}
			if (blocker === "UPDATE_CHANNEL_MISMATCH") {
				throw new TRPCError({
					code: "PRECONDITION_FAILED",
					message:
						"UPDATE_CHANNEL_MISMATCH: The selected release is not allowed by the configured channel.",
				});
			}
			throw new TRPCError({
				code: "PRECONDITION_FAILED",
				message: blocker
					? `${blocker}: No installable update is available for this installation.`
					: "No installable update is available right now.",
			});
		}

		try {
			await startUpdateOperation({
				packageVersion: packageInfo.version,
				targetTag: overview.latestEligible.tag,
				requestedBy: ctx.user.id,
				acknowledgePrerelease: overview.latestEligible.prerelease,
			});
		} catch (error) {
			if (isUpdateManagerError(error)) {
				throw new TRPCError({
					code: "PRECONDITION_FAILED",
					message: `${error.code}: ${error.message}`,
				});
			}
			const detail = error instanceof Error ? error.message : String(error);
			throw new TRPCError({
				code: "INTERNAL_SERVER_ERROR",
				message: `Update failed: ${detail}`,
			});
		}

		await audit(ctx, {
			action: "update",
			resourceType: "settings",
			resourceName: "notploy-version",
		});

		return true;
	}),

	getNotployVersion: protectedProcedure.query(() => {
		// Authoritative release identity when a release tag is present, otherwise
		// the running package version. Never removes prerelease identifiers.
		const envTag =
			process.env.RELEASE_TAG?.trim() || process.env.NOTPLOY_VERSION?.trim();
		const parsed = envTag ? parseReleaseTag(envTag) : null;
		if (parsed) return parsed.version;
		return normalizeVersion(packageInfo.version) ?? packageInfo.version;
	}),
	getReleaseTag: protectedProcedure.query(() => {
		return getNotployImageTag();
	}),
	readDirectories: protectedProcedure
		.input(apiServerSchema)
		.query(async ({ ctx, input }) => {
			try {
				await checkPermission(ctx, { traefikFiles: ["read"] });
				const { MAIN_TRAEFIK_PATH } = paths(!!input?.serverId);
				const result = await readDirectory(MAIN_TRAEFIK_PATH, input?.serverId);
				return result || [];
			} catch (error) {
				throw error;
			}
		}),
	getTraefikOverview: protectedProcedure
		.input(apiServerSchema)
		.query(async ({ ctx, input }) => {
			await checkPermission(ctx, { traefikFiles: ["read"] });
			const serverId = input?.serverId;

			if (serverId) {
				const accessibleServerIds = await getAccessibleServerIds({
					userId: ctx.session.userId,
					activeOrganizationId: ctx.session.activeOrganizationId,
				});
				if (!accessibleServerIds.has(serverId)) {
					throw new TRPCError({ code: "UNAUTHORIZED" });
				}
			}

			return await getTraefikRuntimeOverview(serverId);
		}),
	updateTraefikFile: protectedProcedure
		.input(apiModifyTraefikConfig)
		.mutation(async ({ input, ctx }) => {
			await checkPermission(ctx, { traefikFiles: ["write"] });

			if (input.serverId) {
				const server = await findServerById(input.serverId);

				if (server.organizationId !== ctx.session?.activeOrganizationId) {
					throw new TRPCError({ code: "UNAUTHORIZED" });
				}
			}

			// writeTraefikConfigInPath rejects any path outside the Traefik
			// dynamic directory; surface that as a validation error.
			try {
				await writeTraefikConfigInPath(
					input.path,
					input.traefikConfig,
					input?.serverId,
				);
			} catch (error) {
				throw new TRPCError({
					code: "BAD_REQUEST",
					message: (error as Error).message,
				});
			}
			await audit(ctx, {
				action: "update",
				resourceType: "settings",
				resourceName: "traefik-file",
			});
			return true;
		}),

	readTraefikFile: protectedProcedure
		.input(apiReadTraefikConfig)
		.query(async ({ input, ctx }) => {
			await checkPermission(ctx, { traefikFiles: ["read"] });

			if (input.serverId) {
				const server = await findServerById(input.serverId);

				if (server.organizationId !== ctx.session?.activeOrganizationId) {
					throw new TRPCError({ code: "UNAUTHORIZED" });
				}
			}

			try {
				return await readConfigInPath(input.path, input.serverId);
			} catch (error) {
				throw new TRPCError({
					code: "BAD_REQUEST",
					message: (error as Error).message,
				});
			}
		}),
	getIp: protectedProcedure.query(async () => {
		if (isManagedCloud()) {
			return "";
		}
		const settings = await getWebServerSettings();
		return settings?.serverIp || "";
	}),
	updateServerIp: instanceAdminProcedure
		.input(
			z.object({
				serverIp: z.string().trim().refine(isValidIpAddress, {
					message:
						"Enter a valid IPv4 or IPv6 address, e.g. 192.168.1.122 or 2001:db8::10",
				}),
			}),
		)
		.mutation(async ({ input, ctx }) => {
			if (isManagedCloud()) {
				return true;
			}
			const settings = await updateWebServerSettings({
				serverIp: input.serverIp,
			});
			await audit(ctx, {
				action: "update",
				resourceType: "settings",
				resourceName: "server-ip",
			});
			return toWebServerSettingsDto(settings);
		}),

	getOpenApiDocument: protectedProcedure.query(
		async ({ ctx }): Promise<unknown> => {
			const protocol = ctx.req.headers["x-forwarded-proto"];
			const url = `${protocol}://${ctx.req.headers.host}/api`;
			const openApiDocument = generateOpenApiDocument(appRouter, {
				title: "tRPC OpenAPI",
				version: packageInfo.version,
				baseUrl: url,
				docsUrl: `${url}/settings.getOpenApiDocument`,
				tags: [
					"admin",
					"docker",
					"compose",
					"registry",
					"cluster",
					"user",
					"domain",
					"destination",
					"backup",
					"deployment",
					"mounts",
					"certificates",
					"settings",
					"security",
					"redirects",
					"port",
					"project",
					"application",
					"mysql",
					"postgres",
					"redis",
					"mongo",
					"libsql",
					"mariadb",
					"sshRouter",
					"gitProvider",
					"bitbucket",
					"ai",
					"github",
					"gitlab",
					"gitea",
					"tag",
					"patch",
					"server",
					"volumeBackups",
					"environment",
					"auditLog",
					"customRole",
					"whitelabeling",
					"sso",
					"organization",
					"previewDeployment",
				],
			});

			openApiDocument.info = {
				title: "Notploy API",
				description: "Endpoints for notploy",
				version: packageInfo.version,
			};

			// Add security schemes configuration
			openApiDocument.components = {
				...openApiDocument.components,
				securitySchemes: {
					apiKey: {
						type: "apiKey",
						in: "header",
						name: "x-api-key",
						description: "API key authentication",
					},
				},
			};

			// Apply security globally to all endpoints
			openApiDocument.security = [
				{
					apiKey: [],
				},
			];
			return openApiDocument;
		},
	),
	readTraefikEnv: protectedProcedure
		.input(apiServerSchema)
		.query(async ({ input, ctx }) => {
			await authorizeServerTarget(ctx, input?.serverId);
			const envVars = await readEnvironmentVariables(
				"notploy-traefik",
				input?.serverId,
			);
			return envVars;
		}),

	writeTraefikEnv: protectedProcedure
		.input(z.object({ env: z.string(), serverId: z.string().optional() }))
		.mutation(async ({ input, ctx }) => {
			await authorizeServerTarget(ctx, input?.serverId);
			const envs = prepareEnvironmentVariables(input.env);
			const ports = await readPorts("notploy-traefik", input?.serverId);

			// Run in background so the request returns immediately; client polls /api/health.
			void writeTraefikSetup({
				env: envs,
				additionalPorts: ports,
				serverId: input.serverId,
			}).catch((err) => {
				console.error("writeTraefikEnv background writeTraefikSetup:", err);
			});
			await audit(ctx, {
				action: "update",
				resourceType: "settings",
				resourceName: "traefik-env",
			});
			return true;
		}),
	haveTraefikDashboardPortEnabled: protectedProcedure
		.input(apiServerSchema)
		.query(async ({ input, ctx }) => {
			await authorizeServerTarget(ctx, input?.serverId);
			const ports = await readPorts("notploy-traefik", input?.serverId);
			return ports.some((port) => port.targetPort === 8080);
		}),

	readStatsLogs: protectedProcedure
		.meta({
			openapi: {
				path: "/read-stats-logs",
				method: "POST",
				override: true,
				enabled: false,
			},
		})
		.input(apiReadStatsLogs)
		.query(async ({ input }) => {
			if (IS_CLOUD) {
				return {
					data: [],
					totalCount: 0,
				};
			}
			const rawConfig = await readMonitoringConfig(
				!!input.dateRange?.start && !!input.dateRange?.end,
			);

			const parsedConfig = parseRawConfig(
				rawConfig as string,
				input.page,
				input.sort,
				input.search,
				input.status,
				input.dateRange,
			);

			return parsedConfig;
		}),
	readStats: instanceAdminProcedure
		.meta({
			openapi: {
				path: "/read-stats",
				method: "POST",
				override: true,
				enabled: false,
			},
		})
		.input(
			z
				.object({
					dateRange: z
						.object({
							start: z.string().optional(),
							end: z.string().optional(),
						})
						.optional(),
				})
				.optional(),
		)
		.query(async ({ input }) => {
			if (IS_CLOUD) {
				return [];
			}
			const rawConfig = await readMonitoringConfig(
				!!input?.dateRange?.start || !!input?.dateRange?.end,
			);
			const processedLogs = processLogs(rawConfig as string, input?.dateRange);
			return processedLogs || [];
		}),
	haveActivateRequests: protectedProcedure.query(async () => {
		if (IS_CLOUD) {
			return true;
		}
		const config = readMainConfig();

		if (!config) return false;
		const parsedConfig = parse(config) as {
			accessLog?: {
				filePath: string;
			};
		};

		return !!parsedConfig?.accessLog?.filePath;
	}),
	toggleRequests: instanceAdminProcedure
		.input(
			z.object({
				enable: z.boolean(),
			}),
		)
		.mutation(async ({ input, ctx }) => {
			if (IS_CLOUD) {
				return true;
			}
			const mainConfig = readMainConfig();
			if (!mainConfig) return false;

			const currentConfig = parse(mainConfig) as {
				accessLog?: {
					filePath: string;
				};
			};

			if (input.enable) {
				const config = {
					accessLog: {
						filePath: "/etc/notploy/traefik/dynamic/access.log",
						format: "json",
						bufferingSize: 100,
					},
				};
				currentConfig.accessLog = config.accessLog;
			} else {
				currentConfig.accessLog = undefined;
			}

			writeMainConfig(stringify(currentConfig));
			await audit(ctx, {
				action: "update",
				resourceType: "settings",
				resourceName: "toggle-requests",
			});
			return true;
		}),
	isCloud: publicProcedure.query(async () => {
		return IS_CLOUD;
	}),
	getProduct: publicProcedure.query(async () => {
		return INSTANCE_PRODUCT;
	}),
	isUserSubscribed: protectedProcedure.query(async ({ ctx }) => {
		const haveServers = await db.query.server.findMany({
			where: eq(server.organizationId, ctx.session?.activeOrganizationId || ""),
		});
		const haveProjects = await db.query.projects.findMany({
			where: eq(
				projects.organizationId,
				ctx.session?.activeOrganizationId || "",
			),
		});
		return haveServers.length > 0 || haveProjects.length > 0;
	}),
	health: publicProcedure.query(async () => {
		try {
			await db.execute(sql`SELECT 1`);
			return { status: "ok" };
		} catch (error) {
			console.error("Database connection error:", error);
			throw error;
		}
	}),
	checkInfrastructureHealth: instanceAdminProcedure.query(async () => {
		// Managed Cloud does not run this control plane, so there is nothing to
		// probe there. The Console runs the self-hosted stack (`isManagedCloud()`
		// is false for it) and must therefore probe for real: returning a
		// hardcoded "healthy" would turn a collection failure into a green state
		// on the operator homepage.
		if (isManagedCloud()) {
			return {
				postgres: { status: "healthy" as const },
				traefik: { status: "healthy" as const },
			};
		}

		const [postgres, traefik] = await Promise.all([
			checkPostgresHealth(),
			checkTraefikHealth(),
		]);

		return { postgres, traefik };
	}),
	setupGPU: protectedProcedure
		.input(
			z.object({
				serverId: z.string().optional(),
			}),
		)
		.mutation(async ({ input, ctx }) => {
			await authorizeServerTarget(ctx, input.serverId);
			if (IS_CLOUD && !input.serverId) {
				throw new Error("Select a server to enable the GPU Setup");
			}

			try {
				await setupGPUSupport(input.serverId);
				await audit(ctx, {
					action: "update",
					resourceType: "settings",
					resourceName: "setup-gpu",
				});
				return { success: true };
			} catch (error) {
				console.error("GPU Setup Error:", error);
				throw error;
			}
		}),
	checkGPUStatus: protectedProcedure
		.input(
			z.object({
				serverId: z.string().optional(),
			}),
		)
		.query(async ({ input, ctx }) => {
			await authorizeServerTarget(ctx, input?.serverId);
			if (IS_CLOUD && !input.serverId) {
				return {
					driverInstalled: false,
					driverVersion: undefined,
					gpuModel: undefined,
					runtimeInstalled: false,
					runtimeConfigured: false,
					cudaSupport: undefined,
					cudaVersion: undefined,
					memoryInfo: undefined,
					availableGPUs: 0,
					swarmEnabled: false,
					gpuResources: 0,
				};
			}

			try {
				return await checkGPUStatus(input.serverId || "");
			} catch (error) {
				const message =
					error instanceof Error ? error.message : "Failed to check GPU status";
				throw new TRPCError({
					code: "BAD_REQUEST",
					message,
				});
			}
		}),
	updateTraefikPorts: protectedProcedure
		.input(
			z.object({
				serverId: z.string().optional(),
				additionalPorts: z.array(
					z.object({
						targetPort: z.number(),
						publishedPort: z.number(),
						protocol: z.enum(["tcp", "udp", "sctp"]),
					}),
				),
			}),
		)
		.mutation(async ({ input, ctx }) => {
			try {
				await authorizeServerTarget(ctx, input?.serverId);
				if (IS_CLOUD && !input.serverId) {
					throw new TRPCError({
						code: "UNAUTHORIZED",
						message: "Please set a serverId to update Traefik ports",
					});
				}
				const env = await readEnvironmentVariables(
					"notploy-traefik",
					input?.serverId,
				);

				for (const port of input.additionalPorts) {
					const portCheck = await checkPortInUse(
						port.publishedPort,
						input.serverId,
					);
					if (portCheck.isInUse) {
						throw new TRPCError({
							code: "CONFLICT",
							message: `Port ${port.targetPort} is already in use by ${portCheck.conflictingContainer}`,
						});
					}
				}
				const preparedEnv = prepareEnvironmentVariables(env);

				// Run in background so the request returns immediately; client polls /api/health.
				void writeTraefikSetup({
					env: preparedEnv,
					additionalPorts: input.additionalPorts,
					serverId: input.serverId,
				}).catch((err) => {
					console.error(
						"updateTraefikPorts background writeTraefikSetup:",
						err,
					);
				});
				await audit(ctx, {
					action: "update",
					resourceType: "settings",
					resourceName: "traefik-ports",
				});
				return true;
			} catch (error) {
				throw new TRPCError({
					code: "BAD_REQUEST",
					message:
						error instanceof Error
							? error.message
							: "Error updating Traefik ports",
					cause: error,
				});
			}
		}),
	getTraefikPorts: protectedProcedure
		.input(apiServerSchema)
		.query(async ({ input, ctx }) => {
			await authorizeServerTarget(ctx, input?.serverId);
			const ports = await readPorts("notploy-traefik", input?.serverId);
			return ports;
		}),
	updateLogCleanup: instanceAdminProcedure
		.input(
			z.object({
				cronExpression: z.string().nullable(),
			}),
		)
		.mutation(async ({ input, ctx }) => {
			if (IS_CLOUD) {
				return true;
			}
			let result: boolean;
			if (input.cronExpression) {
				result = await startLogCleanup(input.cronExpression);
			} else {
				result = await stopLogCleanup();
			}
			await audit(ctx, {
				action: "update",
				resourceType: "settings",
				resourceName: "log-cleanup",
			});
			return result;
		}),

	getLogCleanupStatus: instanceAdminProcedure.query(async () => {
		return getLogCleanupStatus();
	}),

	getNotployCloudIps: instanceAdminProcedure.query(async () => {
		if (!IS_CLOUD) {
			return [];
		}
		const ips = process.env.NOTPLOY_CLOUD_IPS?.split(",");
		return ips;
	}),
});
