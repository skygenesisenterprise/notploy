import {
	createServer,
	defaultCommand,
	deleteServer,
	findServerById,
	findServersByUserId,
	findUserById,
	generateSSHKey,
	getAccessibleServerIds,
	getPublicIpWithFallback,
	getServicesByServerId,
	haveActiveServices,
	IS_CLOUD,
	isManagedCloud,
	provisionSshKey,
	redactServerSshKey,
	removeDeploymentsByServerId,
	removeSshKeyWithPassword,
	SshError,
	serverAudit,
	serverSetup,
	serverValidate,
	setupMonitoring,
	updateServerById,
	verifySshKeyConnection,
} from "@notploy/server";
import { db } from "@notploy/server/db";
import { isInstanceAdmin } from "@notploy/server/services/instance-admin";
import { findMemberByUserId } from "@notploy/server/services/permission";
import { getWebServerSettings } from "@notploy/server/services/web-server-settings";
import { TRPCError } from "@trpc/server";
import { observable } from "@trpc/server/observable";
import { and, desc, eq, getTableColumns, isNotNull, or, sql } from "drizzle-orm";
import { z } from "zod";
import { updateServersBasedOnQuantity } from "@/pages/api/stripe/webhook";
import {
	createTRPCRouter,
	protectedProcedure,
	withPermission,
} from "@/server/api/trpc";
import { audit } from "@/server/api/utils/audit";
import {
	apiCreateServer,
	apiFindOneServer,
	apiRemoveServer,
	apiUpdateServer,
	apiUpdateServerBuildsConcurrency,
	apiUpdateServerMonitoring,
	applications,
	compose,
	ingressPendingCleanup,
	ingressRouteManifest,
	mariadb,
	mongo,
	mysql,
	organization,
	postgres,
	redis,
	server,
	serverPortAllocation,
	sshKeys,
} from "@/server/db/schema";
import { applyDockerCleanupSchedule } from "@/server/utils/docker-cleanup";

export interface ServerMetrics {
	cpu: string;
	cpuModel: string;
	cpuCores: number;
	cpuPhysicalCores: number;
	cpuSpeed: number;
	os: string;
	distro: string;
	kernel: string;
	arch: string;
	memUsed: string;
	memUsedGB: string;
	memTotal: string;
	uptime: number;
	diskUsed: string;
	totalDisk: string;
	networkIn: string;
	networkOut: string;
	timestamp: string;
}

// The monitoring page reads this on every load, inside a tRPC batch that also
// carries the Docker stats. A monitoring host that accepts the connection but
// never answers must fail fast instead of holding the whole page.
const METRICS_REQUEST_TIMEOUT_MS = 5_000;

async function fetchServerMetrics(input: {
	url: string;
	token: string;
	dataPoints: string;
}): Promise<ServerMetrics[]> {
	const url = new URL(input.url);
	url.searchParams.append("limit", input.dataPoints);
	let response: Response;
	try {
		response = await fetch(url.toString(), {
			headers: {
				Authorization: `Bearer ${input.token}`,
			},
			signal: AbortSignal.timeout(METRICS_REQUEST_TIMEOUT_MS),
		});
	} catch (error) {
		if (
			error instanceof Error &&
			(error.name === "TimeoutError" || error.name === "AbortError")
		) {
			throw new Error(
				`The monitoring endpoint ${url.host} did not answer within ${METRICS_REQUEST_TIMEOUT_MS / 1000} seconds.`,
			);
		}
		throw error;
	}
	if (!response.ok) {
		throw new Error(
			`Error ${response.status}: ${response.statusText}. Ensure the container is running and this service is included in the monitoring configuration.`,
		);
	}

	const data = await response.json();
	if (!Array.isArray(data) || data.length === 0) {
		throw new Error(
			[
				"No monitoring data available. This could be because:",
				"",
				"1. You don't have setup the monitoring service, you can do in web server section.",
				"2. If you already have setup the monitoring service, wait a few minutes and refresh the page.",
			].join("\n"),
		);
	}
	return data as ServerMetrics[];
}

/**
 * Maps an SSH-layer failure into an actionable, secrets-free tRPC error. The
 * `SshError` message is already categorized and safe to display; anything else
 * is reported generically so raw host/credential details never leak.
 */
const toServerOnboardingError = (
	error: unknown,
	phase: "provision" | "verify",
): TRPCError => {
	if (error instanceof SshError) {
		return new TRPCError({
			code: "BAD_REQUEST",
			message: error.message,
			cause: error,
		});
	}
	return new TRPCError({
		code: "BAD_REQUEST",
		message:
			phase === "provision"
				? "Could not connect to the server or install Notploy's SSH key. Check the address, port, credentials, and that this account has root or passwordless sudo access."
				: "Notploy's SSH key was installed but could not be verified. Ensure public key authentication is enabled for this account.",
		cause: error,
	});
};

export const serverRouter = createTRPCRouter({
	create: withPermission("server", "create")
		.input(apiCreateServer)
		.mutation(async ({ ctx, input }) => {
			try {
				const user = await findUserById(ctx.user.ownerId);
				const servers = await findServersByUserId(user.id);
				if (IS_CLOUD && servers.length >= user.serversQuantity) {
					throw new TRPCError({
						code: "BAD_REQUEST",
						message: "You cannot create more servers",
					});
				}
				const project = await createServer(
					input,
					ctx.session.activeOrganizationId,
				);
				try {
					await applyDockerCleanupSchedule(
						project.serverId,
						ctx.session.activeOrganizationId,
						input.enableDockerCleanup,
					);
				} catch (error) {
					console.error("Failed to schedule docker cleanup:", error);
				}
				await audit(ctx, {
					action: "create",
					resourceType: "server",
					resourceId: project.serverId,
					resourceName: project.name,
				});
				return project;
			} catch (error) {
				if (error instanceof TRPCError) {
					throw error;
				}
				throw new TRPCError({
					code: "BAD_REQUEST",
					message: "Error creating the server",
					cause: error,
				});
			}
		}),
	createWithPassword: withPermission("server", "create")
		.input(
			apiCreateServer.omit({ sshKeyId: true }).extend({
				sshPassword: z.string().min(1),
			}),
		)
		.mutation(async ({ ctx, input }) => {
			const { sshPassword, ...serverInput } = input;
			const user = await findUserById(ctx.user.ownerId);
			const servers = await findServersByUserId(user.id);
			if (IS_CLOUD && servers.length >= user.serversQuantity) {
				throw new TRPCError({
					code: "BAD_REQUEST",
					message: "You cannot create more servers",
				});
			}

			const keyPair = await generateSSHKey("ed25519");
			let publicKeyInstalled = false;
			let hostKeyFingerprint: string | undefined;

			const cleanupInstalledKey = async () => {
				if (!publicKeyInstalled) return;
				try {
					await removeSshKeyWithPassword({
						host: serverInput.ipAddress,
						port: serverInput.port,
						username: serverInput.username,
						password: sshPassword,
						publicKey: keyPair.publicKey,
					});
				} catch (cleanupError) {
					console.error(
						"Failed to remove automatically provisioned SSH key after server creation failed",
						cleanupError,
					);
				}
			};

			// 1. Reach the server, authenticate, and install Notploy's public key.
			// Connectivity, authentication, authorization and host-key failures are
			// distinguished so the error shown to the user is actionable.
			try {
				const { hostKey } = await provisionSshKey({
					host: serverInput.ipAddress,
					port: serverInput.port,
					username: serverInput.username,
					password: sshPassword,
					publicKey: keyPair.publicKey,
				});
				publicKeyInstalled = true;
				hostKeyFingerprint = hostKey?.sha256;
			} catch (error) {
				throw toServerOnboardingError(error, "provision");
			}

			// 2. Prove the generated key grants access through a second SSH
			// connection. A successful password session is not enough.
			try {
				await verifySshKeyConnection({
					host: serverInput.ipAddress,
					port: serverInput.port,
					username: serverInput.username,
					privateKey: keyPair.privateKey,
				});
			} catch (error) {
				await cleanupInstalledKey();
				throw toServerOnboardingError(error, "verify");
			}

			// 3. Persist the server and its key atomically. If persistence fails,
			// remove the installed key so onboarding leaves no orphaned state.
			let createdServer: typeof server.$inferSelect;
			try {
				const result = await db.transaction(async (tx) => {
					const [sshKey] = await tx
						.insert(sshKeys)
						.values({
							name: `${serverInput.name} managed key`,
							description:
								"Provisioned automatically when this server was connected.",
							privateKey: keyPair.privateKey,
							publicKey: keyPair.publicKey,
							organizationId: ctx.session.activeOrganizationId,
						})
						.returning({ sshKeyId: sshKeys.sshKeyId });
					if (!sshKey) {
						throw new Error("Failed to save the generated SSH key");
					}

					const [newServer] = await tx
						.insert(server)
						.values({
							...serverInput,
							sshKeyId: sshKey.sshKeyId,
							organizationId: ctx.session.activeOrganizationId,
							createdAt: new Date().toISOString(),
						})
						.returning();
					if (!newServer) {
						throw new Error("Failed to save the server");
					}
					return newServer;
				});
				createdServer = result;
			} catch (error) {
				await cleanupInstalledKey();
				throw new TRPCError({
					code: "INTERNAL_SERVER_ERROR",
					message: "Server was connected but could not be saved.",
					cause: error,
				});
			}

			try {
				await applyDockerCleanupSchedule(
					createdServer.serverId,
					ctx.session.activeOrganizationId,
					serverInput.enableDockerCleanup,
				);
			} catch (error) {
				console.error("Failed to schedule docker cleanup:", error);
			}
			await audit(ctx, {
				action: "create",
				resourceType: "server",
				resourceId: createdServer.serverId,
				resourceName: createdServer.name,
			});
			return { ...createdServer, hostKeyFingerprint };
		}),

	one: withPermission("server", "read")
		.input(apiFindOneServer)
		.query(async ({ input, ctx }) => {
			const server = await findServerById(input.serverId);
			if (server.organizationId !== ctx.session.activeOrganizationId) {
				throw new TRPCError({
					code: "UNAUTHORIZED",
					message: "You are not authorized to access this server",
				});
			}

			const accessibleIds = await getAccessibleServerIds(ctx.session);
			if (!accessibleIds.has(input.serverId)) {
				throw new TRPCError({
					code: "UNAUTHORIZED",
					message: "You are not authorized to access this server",
				});
			}

			return redactServerSshKey(server);
		}),
	getDefaultCommand: withPermission("server", "read")
		.input(apiFindOneServer)
		.query(async ({ input }) => {
			const server = await findServerById(input.serverId);
			const isBuildServer = server.serverType === "build";
			return defaultCommand(isBuildServer);
		}),
	getServices: withPermission("server", "read")
		.input(apiFindOneServer)
		.query(async ({ input, ctx }) => {
			const currentServer = await findServerById(input.serverId);
			if (currentServer.organizationId !== ctx.session.activeOrganizationId) {
				throw new TRPCError({
					code: "UNAUTHORIZED",
					message: "You are not authorized to access this server",
				});
			}

			const accessibleIds = await getAccessibleServerIds(ctx.session);
			if (!accessibleIds.has(input.serverId)) {
				throw new TRPCError({
					code: "UNAUTHORIZED",
					message: "You are not authorized to access this server",
				});
			}

			const services = await getServicesByServerId(input.serverId);

			const isPrivileged =
				ctx.user.role === "owner" || ctx.user.role === "admin";
			if (isPrivileged) {
				return services;
			}

			const { accessedServices } = await findMemberByUserId(
				ctx.user.id,
				ctx.session.activeOrganizationId,
			);
			return services.filter((service) =>
				accessedServices.includes(service.id),
			);
		}),
	all: withPermission("server", "read").query(async ({ ctx }) => {
		const accessibleIds = await getAccessibleServerIds(ctx.session);

		const result = await db
			.select({
				...getTableColumns(server),
				totalSum: sql<number>`cast(
					count(distinct ${applications.applicationId}) +
					count(distinct ${compose.composeId}) +
					count(distinct ${redis.redisId}) +
					count(distinct ${mariadb.mariadbId}) +
					count(distinct ${mongo.mongoId}) +
					count(distinct ${mysql.mysqlId}) +
					count(distinct ${postgres.postgresId})
					as integer
				)`,
			})
			.from(server)
			.leftJoin(applications, eq(applications.serverId, server.serverId))
			.leftJoin(compose, eq(compose.serverId, server.serverId))
			.leftJoin(redis, eq(redis.serverId, server.serverId))
			.leftJoin(mariadb, eq(mariadb.serverId, server.serverId))
			.leftJoin(mongo, eq(mongo.serverId, server.serverId))
			.leftJoin(mysql, eq(mysql.serverId, server.serverId))
			.leftJoin(postgres, eq(postgres.serverId, server.serverId))
			.where(eq(server.organizationId, ctx.session.activeOrganizationId))
			.orderBy(desc(server.createdAt))
			.groupBy(server.serverId);

		return result.filter((s) => accessibleIds.has(s.serverId));
	}),
	allForPermissions: withPermission("member", "update").query(
		async ({ ctx }) => {
			return await db.query.server.findMany({
				columns: {
					serverId: true,
					name: true,
					ipAddress: true,
					serverType: true,
				},
				orderBy: desc(server.createdAt),
				where: eq(server.organizationId, ctx.session.activeOrganizationId),
			});
		},
	),
	count: protectedProcedure.query(async ({ ctx }) => {
		const organizations = await db.query.organization.findMany({
			where: eq(organization.ownerId, ctx.user.id),
			with: {
				servers: true,
			},
		});

		const servers = organizations.flatMap((org) => org.servers);

		return servers.length ?? 0;
	}),
	withSSHKey: withPermission("server", "read").query(async ({ ctx }) => {
		const accessibleIds = await getAccessibleServerIds(ctx.session);

		const result = await db.query.server.findMany({
			orderBy: desc(server.createdAt),
			where: IS_CLOUD
				? and(
						isNotNull(server.sshKeyId),
						eq(server.organizationId, ctx.session.activeOrganizationId),
						eq(server.serverStatus, "active"),
						eq(server.serverType, "deploy"),
					)
				: and(
						isNotNull(server.sshKeyId),
						eq(server.organizationId, ctx.session.activeOrganizationId),
						eq(server.serverType, "deploy"),
					),
		});
		return result.filter((s) => accessibleIds.has(s.serverId));
	}),
	buildServers: withPermission("server", "read").query(async ({ ctx }) => {
		const accessibleIds = await getAccessibleServerIds(ctx.session);

		const result = await db.query.server.findMany({
			orderBy: desc(server.createdAt),
			where: IS_CLOUD
				? and(
						isNotNull(server.sshKeyId),
						eq(server.organizationId, ctx.session.activeOrganizationId),
						eq(server.serverStatus, "active"),
						eq(server.serverType, "build"),
					)
				: and(
						isNotNull(server.sshKeyId),
						eq(server.organizationId, ctx.session.activeOrganizationId),
						eq(server.serverType, "build"),
					),
		});
		return result.filter((s) => accessibleIds.has(s.serverId));
	}),
	getMonitoringWorkspaces: withPermission("monitoring", "read").query(
		async ({ ctx }) => {
			const accessibleIds = await getAccessibleServerIds(ctx.session);
			const servers = await db.query.server.findMany({
				columns: {
					serverId: true,
					name: true,
				},
				where: eq(server.organizationId, ctx.session.activeOrganizationId),
				orderBy: desc(server.createdAt),
			});

			return servers.filter((item) => accessibleIds.has(item.serverId));
		},
	),
	getWorkspaceMetrics: withPermission("monitoring", "read")
		.input(
			z.object({
				workspace: z.discriminatedUnion("type", [
					z.object({ type: z.literal("global") }),
					z.object({
						type: z.literal("server"),
						serverId: z.string().min(1),
					}),
				]),
				dataPoints: z.string(),
			}),
		)
		// Internal dashboard query: its union input cannot be projected into
		// OpenAPI parameters, so it stays tRPC-only (like git-provider health).
		.meta({
			openapi: { enabled: false, method: "GET", path: "/internal/hidden" },
		})
		.query(async ({ ctx, input }) => {
			const accessibleIds = await getAccessibleServerIds(ctx.session);
			const servers = await db.query.server.findMany({
				columns: {
					serverId: true,
					name: true,
					ipAddress: true,
					metricsConfig: true,
				},
				where: eq(server.organizationId, ctx.session.activeOrganizationId),
			});
			const accessibleServers = servers.filter((item) =>
				accessibleIds.has(item.serverId),
			);
			const workspace = input.workspace;
			const selectedServers =
				workspace.type === "global"
					? accessibleServers
					: accessibleServers.filter(
							(item) => item.serverId === workspace.serverId,
						);

			if (workspace.type === "server" && selectedServers.length === 0) {
				throw new TRPCError({
					code: "NOT_FOUND",
					message: "The selected monitoring server is unavailable.",
				});
			}

			const metricTargets = selectedServers.map((item) => ({
				serverId: item.serverId,
				name: item.name,
				ipAddress: item.ipAddress,
				metricsConfig: item.metricsConfig,
			}));

			if (workspace.type === "global") {
				// Local instance metrics use the global monitoring token; only an
				// instance administrator may query them.
				const canReadInstanceMetrics = await isInstanceAdmin({
					id: ctx.user.id,
					viaApiKey: Boolean(ctx.apiKey),
				});
				const webServerSettings = canReadInstanceMetrics
					? await getWebServerSettings()
					: null;
				if (webServerSettings) {
					metricTargets.unshift({
						serverId: "notploy-instance",
						name: "Notploy instance",
						ipAddress: webServerSettings.serverIp ?? "",
						metricsConfig: webServerSettings.metricsConfig,
					});
				}
			}

			return Promise.all(
				metricTargets.map(async (item) => {
					const port = item.metricsConfig?.server?.port;
					const token = item.metricsConfig?.server?.token;
					if (!port || !token) {
						return {
							serverId: item.serverId,
							name: item.name,
							data: null,
							error: "Monitoring is not configured for this server.",
						};
					}
					if (!item.ipAddress) {
						return {
							serverId: item.serverId,
							name: item.name,
							data: null,
							error: "No metrics IP address is configured for this server.",
						};
					}

					const hostname =
						item.ipAddress.includes(":") && !item.ipAddress.startsWith("[")
							? `[${item.ipAddress}]`
							: item.ipAddress;
					const url = `http://${hostname}:${port}/metrics`;

					try {
						const data = await fetchServerMetrics({
							url,
							token,
							dataPoints: input.dataPoints,
						});
						return {
							serverId: item.serverId,
							name: item.name,
							data,
							error: null,
						};
					} catch (error) {
						return {
							serverId: item.serverId,
							name: item.name,
							data: null,
							error:
								error instanceof Error
									? error.message
									: "Failed to fetch monitoring data.",
						};
					}
				}),
			);
		}),
	setup: withPermission("server", "create")
		.input(apiFindOneServer)
		.mutation(async ({ input, ctx }) => {
			try {
				const server = await findServerById(input.serverId);
				if (server.organizationId !== ctx.session.activeOrganizationId) {
					throw new TRPCError({
						code: "UNAUTHORIZED",
						message: "You are not authorized to setup this server",
					});
				}
				const currentServer = await serverSetup(input.serverId);
				await audit(ctx, {
					action: "update",
					resourceType: "server",
					resourceId: input.serverId,
					resourceName: server.name,
				});
				return currentServer;
			} catch (error) {
				throw error;
			}
		}),
	setupWithLogs: withPermission("server", "create")
		.meta({
			openapi: {
				path: "/deploy/server-with-logs",
				method: "POST",
				override: true,
				enabled: false,
			},
		})
		.input(apiFindOneServer)
		.subscription(async ({ input, ctx }) => {
			try {
				const server = await findServerById(input.serverId);
				if (server.organizationId !== ctx.session.activeOrganizationId) {
					throw new TRPCError({
						code: "UNAUTHORIZED",
						message: "You are not authorized to setup this server",
					});
				}
				return observable<string>((emit) => {
					// `serverSetup` records success/failure in the deployment and emits a
					// terminal marker. Complete the stream afterwards so the client can
					// release the subscription instead of holding it open forever.
					void serverSetup(input.serverId, (log) => {
						emit.next(log);
					})
						.catch((error) => {
							console.error("Server setup subscription failed", error);
						})
						.finally(() => {
							emit.complete();
						});
				});
			} catch (error) {
				throw error;
			}
		}),
	validate: withPermission("server", "read")
		.input(apiFindOneServer)
		.query(async ({ input, ctx }) => {
			try {
				const server = await findServerById(input.serverId);
				if (server.organizationId !== ctx.session.activeOrganizationId) {
					throw new TRPCError({
						code: "UNAUTHORIZED",
						message: "You are not authorized to validate this server",
					});
				}
				const response = await serverValidate(input.serverId);
				return response as unknown as {
					docker: {
						enabled: boolean;
						version: string;
					};
					rclone: {
						enabled: boolean;
						version: string;
					};
					nixpacks: {
						enabled: boolean;
						version: string;
					};
					buildpacks: {
						enabled: boolean;
						version: string;
					};
					railpack: {
						enabled: boolean;
						version: string;
					};
					isNotployNetworkInstalled: boolean;
					isSwarmInstalled: boolean;
					isMainDirectoryInstalled: boolean;
					privilegeMode: string;
					dockerGroupMember: boolean;
				};
			} catch (error) {
				throw new TRPCError({
					code: "BAD_REQUEST",
					message: error instanceof Error ? error?.message : `Error: ${error}`,
					cause: error as Error,
				});
			}
		}),

	security: withPermission("server", "read")
		.input(apiFindOneServer)
		.query(async ({ input, ctx }) => {
			try {
				const server = await findServerById(input.serverId);
				if (server.organizationId !== ctx.session.activeOrganizationId) {
					throw new TRPCError({
						code: "UNAUTHORIZED",
						message: "You are not authorized to validate this server",
					});
				}
				const response = await serverAudit(input.serverId);
				return response as unknown as {
					ufw: {
						installed: boolean;
						active: boolean;
						defaultIncoming: string;
					};
					ssh: {
						enabled: boolean;
						keyAuth: boolean;
						permitRootLogin: string;
						passwordAuth: string;
						usePam: string;
					};
					nonRootUser: {
						hasValidSudoUser: boolean;
					};
					unattendedUpgrades: {
						installed: boolean;
						active: boolean;
						updateEnabled: number;
						upgradeEnabled: number;
					};
					fail2ban: {
						installed: boolean;
						enabled: boolean;
						active: boolean;
						sshEnabled: string;
						sshMode: string;
					};
				};
			} catch (error) {
				throw new TRPCError({
					code: "BAD_REQUEST",
					message: error instanceof Error ? error?.message : `Error: ${error}`,
					cause: error as Error,
				});
			}
		}),
	setupMonitoring: withPermission("server", "create")
		.input(apiUpdateServerMonitoring)
		.mutation(async ({ input, ctx }) => {
			try {
				const server = await findServerById(input.serverId);
				if (server.organizationId !== ctx.session.activeOrganizationId) {
					throw new TRPCError({
						code: "UNAUTHORIZED",
						message: "You are not authorized to setup this server",
					});
				}

				await updateServerById(input.serverId, {
					metricsConfig: {
						server: {
							type: "Remote",
							refreshRate: input.metricsConfig.server.refreshRate,
							retentionDays: input.metricsConfig.server.retentionDays,
							port: input.metricsConfig.server.port,
							token: input.metricsConfig.server.token,
							urlCallback: input.metricsConfig.server.urlCallback,
							cronJob: input.metricsConfig.server.cronJob,
							thresholds: {
								cpu: input.metricsConfig.server.thresholds.cpu,
								memory: input.metricsConfig.server.thresholds.memory,
							},
						},
						containers: {
							refreshRate: input.metricsConfig.containers.refreshRate,
							services: {
								include: input.metricsConfig.containers.services.include || [],
								exclude: input.metricsConfig.containers.services.exclude || [],
							},
						},
					},
				});
				const currentServer = await setupMonitoring(input.serverId);
				await audit(ctx, {
					action: "update",
					resourceType: "server",
					resourceId: input.serverId,
					resourceName: server.name,
				});
				return currentServer;
			} catch (error) {
				throw error;
			}
		}),
	remove: withPermission("server", "delete")
		.input(apiRemoveServer)
		.mutation(async ({ input, ctx }) => {
			try {
				const currentServer = await findServerById(input.serverId);
				if (currentServer.organizationId !== ctx.session.activeOrganizationId) {
					throw new TRPCError({
						code: "UNAUTHORIZED",
						message: "You are not authorized to delete this server",
					});
				}

				const activeServers = await haveActiveServices(input.serverId);

				if (activeServers) {
					throw new TRPCError({
						code: "BAD_REQUEST",
						message: "Server has active services, please delete them first",
					});
				}
				// Centralized ingress guards: never let a database cascade or
				// delete remove routes/port reservations that are still owned.
				const [reservedPorts, ingressOwners, ownedManifests, ingressCleanups] =
					await Promise.all([
						db
							.select({ id: serverPortAllocation.id })
							.from(serverPortAllocation)
							.where(eq(serverPortAllocation.serverId, input.serverId))
							.limit(1),
						db
							.select({ serverId: server.serverId })
							.from(server)
							.where(eq(server.ingressServerId, input.serverId))
							.limit(1),
						db
							.select({ id: ingressRouteManifest.id })
							.from(ingressRouteManifest)
							.where(
								and(
									eq(ingressRouteManifest.active, true),
									or(
										eq(ingressRouteManifest.ingressServerId, input.serverId),
										eq(ingressRouteManifest.workloadServerId, input.serverId),
									),
								),
							)
							.limit(1),
						db
							.select({ id: ingressPendingCleanup.id })
							.from(ingressPendingCleanup)
							.where(
								or(
									eq(ingressPendingCleanup.ingressServerId, input.serverId),
									eq(ingressPendingCleanup.workloadServerId, input.serverId),
								),
							)
							.limit(1),
					]);
				if (reservedPorts.length) {
					throw new TRPCError({
						code: "BAD_REQUEST",
						message:
							"This server still has reserved private ingress port allocations (active or pending cleanup). Remove its centralized workloads and complete ingress cleanup before deleting the server.",
					});
				}
				if (ingressOwners.length || ownedManifests.length || ingressCleanups.length) {
					throw new TRPCError({
						code: "BAD_REQUEST",
						message:
							"This server owns active centralized ingress routes or pending ingress cleanup. Withdraw or migrate those routes before deleting the server.",
					});
				}
				await audit(ctx, {
					action: "delete",
					resourceType: "server",
					resourceId: currentServer.serverId,
					resourceName: currentServer.name,
				});
				await removeDeploymentsByServerId(currentServer);
				await deleteServer(input.serverId);

				if (IS_CLOUD) {
					const admin = await findUserById(ctx.user.ownerId);

					await updateServersBasedOnQuantity(admin.id, admin.serversQuantity);
				}

				return redactServerSshKey(currentServer);
			} catch (error) {
				throw error;
			}
		}),
	update: withPermission("server", "create")
		.input(apiUpdateServer)
		.mutation(async ({ input, ctx }) => {
			try {
				const server = await findServerById(input.serverId);
				if (server.organizationId !== ctx.session.activeOrganizationId) {
					throw new TRPCError({
						code: "UNAUTHORIZED",
						message: "You are not authorized to update this server",
					});
				}

				if (server.serverStatus === "inactive") {
					throw new TRPCError({
						code: "NOT_FOUND",
						message: "Server is inactive",
					});
				}
				if (input.ingressMode === "dedicated") {
					throw new TRPCError({
						code: "BAD_REQUEST",
						message:
							"INGRESS_MODE_UNSUPPORTED: Dedicated ingress mode is not supported yet. Use centralized or distributed ingress.",
					});
				}
				if (
					input.networkTransport !== undefined &&
					input.networkTransport !== "private-network" &&
					input.networkTransport !== "local-docker"
				) {
					throw new TRPCError({
						code: "BAD_REQUEST",
						message:
							"INGRESS_TRANSPORT_UNSUPPORTED: Only private-network is supported for centralized ingress.",
					});
				}
				if (input.privateRoutingAddress) {
					const { isUsablePrivateRoutingAddress } = await import(
						"@notploy/server/services/ingress"
					);
					if (!isUsablePrivateRoutingAddress(input.privateRoutingAddress)) {
						throw new TRPCError({
							code: "BAD_REQUEST",
							message:
								"REMOTE_PRIVATE_ADDRESS_INVALID: Enter a concrete private IPv4 or IPv6 address that is not loopback or link-local.",
						});
					}
				}
				if (input.ingressServerId) {
					if (input.ingressServerId === input.serverId) {
						throw new TRPCError({
							code: "BAD_REQUEST",
							message:
								"An ingress server must differ from the workload server. Use distributed mode for local ingress.",
						});
					}
					const ingressServer = await findServerById(input.ingressServerId);
					if (
						ingressServer.organizationId !== ctx.session.activeOrganizationId
					) {
						throw new TRPCError({
							code: "UNAUTHORIZED",
							message: "You are not authorized to use this ingress server",
						});
					}
				}
				const rangeStart =
					input.portAllocationRangeStart ?? server.portAllocationRangeStart;
				const rangeEnd =
					input.portAllocationRangeEnd ?? server.portAllocationRangeEnd;
				if (rangeStart > rangeEnd) {
					throw new TRPCError({
						code: "BAD_REQUEST",
						message: "Port allocation range start must be below range end.",
					});
				}
				// Switching away from centralized ingress or changing the ingress
				// owner is only safe after all owned routes, reservations and pending
				// cleanups are gone. Block the unsafe transition explicitly.
				const modeDowngrade =
					server.ingressMode === "centralized" &&
					input.ingressMode === "distributed";
				const ingressOwnerChanged =
					input.ingressServerId !== undefined &&
					(input.ingressServerId ?? null) !== (server.ingressServerId ?? null);
				if (modeDowngrade || ingressOwnerChanged) {
					const [allocations, manifests, pendingCleanups] = await Promise.all([
						db
							.select({ id: serverPortAllocation.id })
							.from(serverPortAllocation)
							.where(eq(serverPortAllocation.serverId, input.serverId))
							.limit(1),
						db
							.select({ id: ingressRouteManifest.id })
							.from(ingressRouteManifest)
							.where(
								and(
									eq(ingressRouteManifest.active, true),
									or(
										eq(ingressRouteManifest.workloadServerId, input.serverId),
										eq(ingressRouteManifest.ingressServerId, input.serverId),
									),
								),
							)
							.limit(1),
						db
							.select({ id: ingressPendingCleanup.id })
							.from(ingressPendingCleanup)
							.where(
								or(
									eq(ingressPendingCleanup.workloadServerId, input.serverId),
									eq(ingressPendingCleanup.ingressServerId, input.serverId),
								),
							)
							.limit(1),
					]);
					if (
						allocations.length ||
						manifests.length ||
						pendingCleanups.length
					) {
						throw new TRPCError({
							code: "BAD_REQUEST",
							message:
								"INGRESS_MIGRATION_REQUIRED: This server still owns centralized routes, port allocations or pending ingress cleanup. Remove its centralized domains and redeploy (or complete cleanup) before changing ingress settings.",
						});
					}
				}
				const currentServer = await updateServerById(input.serverId, {
					...input,
				});

				await applyDockerCleanupSchedule(
					input.serverId,
					ctx.session.activeOrganizationId,
					input.enableDockerCleanup,
				);

				await audit(ctx, {
					action: "update",
					resourceType: "server",
					resourceId: input.serverId,
					resourceName: server.name,
				});
				return currentServer;
			} catch (error) {
				throw error;
			}
		}),
	testIngressConnectivity: withPermission("server", "read")
		.input(apiFindOneServer)
		.mutation(async ({ input, ctx }) => {
			const currentServer = await findServerById(input.serverId);
			if (currentServer.organizationId !== ctx.session.activeOrganizationId) {
				throw new TRPCError({
					code: "UNAUTHORIZED",
					message: "You are not authorized to access this server",
				});
			}
			const accessibleIds = await getAccessibleServerIds(ctx.session);
			if (!accessibleIds.has(input.serverId)) {
				throw new TRPCError({
					code: "UNAUTHORIZED",
					message: "You are not authorized to access this server",
				});
			}
			const { resolveIngressTarget, isUsablePrivateRoutingAddress } =
				await import("@notploy/server/services/ingress");
			type CheckStatus =
				| "passed"
				| "failed"
				| "pending"
				| "not_configured"
				| "not_applicable"
				| "unknown";
			const checks: Array<{
				id: string;
				label: string;
				status: CheckStatus;
				detail: string;
			}> = [];
			let target: Awaited<ReturnType<typeof resolveIngressTarget>> | null =
				null;
			try {
				target = await resolveIngressTarget({
					organizationId: ctx.session.activeOrganizationId,
					workloadServerId: input.serverId,
				});
				checks.push({
					id: "ingress_configuration",
					label: "Ingress configuration",
					status: "passed",
					detail: `mode=${target.ingressMode}`,
				});
			} catch (error) {
				checks.push({
					id: "ingress_configuration",
					label: "Ingress configuration",
					status: "failed",
					detail: error instanceof Error ? error.message : "unknown error",
				});
			}
			checks.push({
				id: "workload_server",
				label: "Workload server availability",
				status:
					currentServer.serverStatus === "active" ? "passed" : "failed",
				detail: `status=${currentServer.serverStatus}`,
			});
			const centralized =
				target !== null &&
				target.ingressMode !== "distributed" &&
				target.ingressServerId !== target.workloadServerId;
			if (target) {
				if (!centralized) {
					checks.push({
						id: "private_routing_address",
						label: "Private routing address",
						status: "not_applicable",
						detail: "Distributed ingress does not use a private workload endpoint.",
					});
				} else if (isUsablePrivateRoutingAddress(target.privateRoutingAddress)) {
					checks.push({
						id: "private_routing_address",
						label: "Private routing address",
						status: "passed",
						detail: String(target.privateRoutingAddress),
					});
				} else {
					checks.push({
						id: "private_routing_address",
						label: "Private routing address",
						status: "not_configured",
						detail: "Configure a private routing address for this server.",
					});
				}
				if (
					centralized &&
					isUsablePrivateRoutingAddress(target.privateRoutingAddress)
				) {
					let hostAddresses: string[] | null = null;
					try {
						const { execAsyncRemote } = await import(
							"@notploy/server/utils/process/execAsync"
						);
						const { stdout } = await execAsyncRemote(
							input.serverId,
							"ip -o addr show",
						);
						hostAddresses = (stdout ?? "")
							.split("\n")
							.flatMap((line) => {
								const match = line
									.trim()
									.match(
										/^\d+:\s+\S+\s+inet6?\s+([0-9a-fA-F:.]+)(?:\/\d+)?/,
									);
								return match?.[1] ? [match[1].toLowerCase()] : [];
							});
					} catch {
						hostAddresses = null;
					}
					const expectedAddress = String(
						target.privateRoutingAddress,
					).toLowerCase();
					checks.push({
						id: "private_address_ownership",
						label: "Private address ownership (workload server)",
						status:
							hostAddresses === null
								? "unknown"
								: hostAddresses.includes(expectedAddress)
									? "passed"
									: "failed",
						detail:
							hostAddresses === null
								? "Could not inspect the workload host interfaces."
								: hostAddresses.includes(expectedAddress)
									? `${expectedAddress} exists on the workload server.`
									: `${expectedAddress} was not found on the workload server interfaces.`,
					});
				}
				try {
					const { getRemoteDocker } = await import(
						"@notploy/server/utils/servers/remote-docker"
					);
					const docker = await getRemoteDocker(input.serverId);
					await Promise.race([
						docker.ping(),
						new Promise((_, reject) =>
							setTimeout(() => reject(new Error("timeout")), 4000),
						),
					]);
					checks.push({
						id: "docker",
						label: "Docker availability (workload server)",
						status: "passed",
						detail: "Docker answered.",
					});
				} catch (error) {
					checks.push({
						id: "docker",
						label: "Docker availability (workload server)",
						status: "failed",
						detail: error instanceof Error ? error.message : "unknown error",
					});
				}
				try {
					const { getTraefikRuntimeOverview } = await import(
						"@notploy/server/services/traefik-runtime"
					);
					const overview = await getTraefikRuntimeOverview(
						target.ingressServerId,
					);
					checks.push({
						id: "traefik",
						label: "Traefik provider availability (ingress server)",
						status:
							overview.status === "running"
								? "passed"
								: overview.status === "unavailable"
									? "unknown"
									: "failed",
						detail: overview.message ?? `status=${overview.status}`,
					});
				} catch (error) {
					checks.push({
						id: "traefik",
						label: "Traefik provider availability (ingress server)",
						status: "unknown",
						detail: error instanceof Error ? error.message : "unknown error",
					});
				}
				try {
					const { resolveAcmeEmail } = await import(
						"@notploy/server/services/acme-config"
					);
					const acme = await resolveAcmeEmail(
						target.tlsOwnerServerId,
						undefined,
						ctx.session.activeOrganizationId,
					);
					checks.push({
						id: "acme",
						label: "ACME configuration readiness (TLS owner)",
						status:
							acme.state === "configured"
								? "passed"
								: acme.state === "missing"
									? "not_configured"
									: "failed",
						detail: `state=${acme.state}`,
					});
				} catch (error) {
					checks.push({
						id: "acme",
						label: "ACME configuration readiness (TLS owner)",
						status: "failed",
						detail: error instanceof Error ? error.message : "unknown error",
					});
				}
				const allocations = await db
					.select({
						allocatedPort: serverPortAllocation.allocatedPort,
						pendingCleanup: serverPortAllocation.pendingCleanup,
					})
					.from(serverPortAllocation)
					.where(eq(serverPortAllocation.serverId, input.serverId));
				const rangeStart = currentServer.portAllocationRangeStart ?? 32000;
				const rangeEnd = currentServer.portAllocationRangeEnd ?? 32999;
				const capacity = Math.max(0, rangeEnd - rangeStart + 1);
				checks.push({
					id: "port_allocation",
					label: "Port allocation availability",
					status:
						allocations.length >= capacity && capacity > 0
							? "failed"
							: "passed",
					detail: `${allocations.length} allocated of ${capacity} (${rangeStart}-${rangeEnd})`,
				});
				const activeAllocation = allocations.find(
					(allocation) => !allocation.pendingCleanup,
				);
				if (!centralized || !target.privateRoutingAddress) {
					checks.push({
						id: "private_route",
						label: "Private route reachability",
						status: "not_applicable",
						detail: "No centralized private endpoint to test.",
					});
				} else if (!activeAllocation) {
					checks.push({
						id: "private_route",
						label: "Private route reachability",
						status: "not_applicable",
						detail: "No workload endpoint has been allocated yet.",
					});
				} else {
					try {
						const address = target.privateRoutingAddress;
						const port = Number(activeAllocation.allocatedPort);
						if (!isUsablePrivateRoutingAddress(address)) {
							throw new Error("Invalid private routing address.");
						}
						if (target.ingressServerId) {
							const { execAsyncRemote } = await import(
								"@notploy/server/utils/process/execAsync"
							);
							await execAsyncRemote(
								target.ingressServerId,
								`timeout 3 bash -c 'cat < /dev/null > /dev/tcp/${address}/${port}'`,
							);
						} else {
							const net = await import("node:net");
							await new Promise<void>((resolve, reject) => {
								const socket = net.connect({ host: address, port });
								const timer = setTimeout(() => {
									socket.destroy();
									reject(new Error("timeout"));
								}, 3000);
								socket.once("connect", () => {
									clearTimeout(timer);
									socket.end();
									resolve();
								});
								socket.once("error", (socketError) => {
									clearTimeout(timer);
									reject(socketError);
								});
							});
						}
						checks.push({
							id: "private_route",
							label: "Private route reachability",
							status: "passed",
							detail: `${address}:${port} is reachable from the ingress.`,
						});
					} catch (error) {
						checks.push({
							id: "private_route",
							label: "Private route reachability (ingress connectivity)",
							status: "failed",
							detail: error instanceof Error ? error.message : "unknown error",
						});
					}
				}
				if (centralized && target.privateRoutingAddress) {
					if (!activeAllocation) {
						checks.push({
							id: "private_binding",
							label: "Private Docker port binding",
							status: "not_configured",
							detail: "No private port allocation exists yet.",
						});
					} else {
						try {
							const { getRemoteDocker } = await import(
								"@notploy/server/utils/servers/remote-docker"
							);
							const docker = await getRemoteDocker(input.serverId);
							const containers = (await docker.listContainers({
								all: true,
							})) as Array<{
								Ports?: Array<{ IP?: string; PublicPort?: number }>;
							}>;
							const port = Number(activeAllocation.allocatedPort);
							const address = target.privateRoutingAddress;
							let foundPrivate = false;
							let foundPublic = false;
							for (const container of containers ?? []) {
								for (const published of container.Ports ?? []) {
									if (published.PublicPort !== port) continue;
									if (published.IP === "0.0.0.0" || published.IP === "::") {
										foundPublic = true;
									}
									if (published.IP === address) foundPrivate = true;
								}
							}
							checks.push({
								id: "private_binding",
								label: "Private Docker port binding",
								status: foundPublic
									? "failed"
									: foundPrivate
										? "passed"
										: "unknown",
								detail: foundPublic
									? `Port ${port} is bound to a public interface.`
									: foundPrivate
										? `${address}:${port} is bound by Docker.`
										: `No container currently publishes ${address}:${port}. Deploy or redeploy the workload.`,
							});
						} catch {
							checks.push({
								id: "private_binding",
								label: "Private Docker port binding",
								status: "unknown",
								detail: "Could not inspect workload Docker bindings.",
							});
						}
					}
				}
			}
			// Notploy never inspects host firewall rules; isolation is explicitly
			// reported as unknown, never inferred from a private bind address.
			checks.push({
				id: "firewall_isolation",
				label: "Firewall isolation",
				status: "unknown",
				detail:
					"Not verified: Notploy does not inspect host firewall rules. Confirm that only the ingress host may reach the private backend port.",
			});
			return {
				serverId: input.serverId,
				ingress: target
					? {
							workloadServerId: target.workloadServerId,
							ingressServerId: target.ingressServerId,
							tlsOwnerServerId: target.tlsOwnerServerId,
							ingressMode: target.ingressMode,
							centralized,
							transport: target.transport,
							privateRoutingAddress: target.privateRoutingAddress,
						}
					: null,
				checks,
				checkedAt: new Date().toISOString(),
			};
		}),
	updateBuildsConcurrency: withPermission("server", "create")
		.input(apiUpdateServerBuildsConcurrency)
		.mutation(async ({ input, ctx }) => {
			const currentServer = await findServerById(input.serverId);
			if (currentServer.organizationId !== ctx.session.activeOrganizationId) {
				throw new TRPCError({
					code: "UNAUTHORIZED",
					message: "You are not authorized to update this server",
				});
			}
			return await updateServerById(input.serverId, {
				buildsConcurrency: input.buildsConcurrency,
			});
		}),
	publicIp: protectedProcedure.query(async () => {
		if (isManagedCloud()) {
			return "";
		}
		const ip = await getPublicIpWithFallback();
		return ip;
	}),
	getServerTime: protectedProcedure.query(() => {
		return {
			time: new Date(),
			timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
		};
	}),
	getServerMetrics: withPermission("monitoring", "read")
		.input(
			z.object({
				url: z.string(),
				token: z.string(),
				dataPoints: z.string(),
			}),
		)
		.query(async ({ input }) => {
			try {
				return await fetchServerMetrics(input);
			} catch (error) {
				throw error;
			}
		}),
});
