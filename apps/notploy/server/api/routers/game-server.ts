import {
	acceptGameServerEula,
	checkPortInUse,
	createGameServer,
	createGameServerPort,
	deployGameServer,
	findEnvironmentById,
	findGameServerById,
	findProjectById,
	findGameServerPorts,
	getGameServerStats,
	getWebServerSettings,
	IS_CLOUD,
	listGameTemplates,
	removeDeploymentsByGameServerId,
	removeGameServer,
	removeGameServerPort,
	restartGameServer,
	sendGameServerCommand,
	startGameServer,
	stopGameServer,
	updateGameServer,
	updateGameServerPort,
	validateDeploymentTarget,
	writeGameServerEnvFile,
} from "@notploy/server";
import {
	addNewService,
	checkServiceAccess,
	checkServicePermissionAndAccess,
} from "@notploy/server/services/permission";
import { assertServiceMoveAllowed } from "@notploy/server/services/service-move";
import { TRPCError } from "@trpc/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { createTRPCRouter, protectedProcedure } from "@/server/api/trpc";
import { audit } from "@/server/api/utils/audit";
import { withQuotaAudit } from "@/server/api/utils/quota";
import { db } from "@/server/db";
import {
	apiCreateGameServer,
	apiCreateGameServerPort,
	apiDeleteGameServer,
	apiDeleteGameServerPort,
	apiDeployGameServer,
	apiFindGameServer,
	apiGameServerCommand,
	apiUpdateGameServer,
	apiUpdateGameServerPort,
	gameServers as gameServersTable,
} from "@/server/db/schema";
import { getContainerLogs } from "@notploy/server/services/docker";

/**
 * Asserts that the caller can read this game server and that the service
 * belongs to the session's active organization. Project access already covers
 * the service, but cross-organization reads must still be impossible.
 */
const findAccessibleGameServer = async (
	ctx: { user: { id: string }; session: { activeOrganizationId: string } },
	gameServerId: string,
	action: "read" | "delete" = "read",
) => {
	await checkServiceAccess(ctx, gameServerId, action);
	const gameServer = await findGameServerById(gameServerId);
	if (
		gameServer.environment.project.organizationId !==
		ctx.session.activeOrganizationId
	) {
		throw new TRPCError({
			code: "UNAUTHORIZED",
			message: "You are not authorized to access this game server",
		});
	}
	return gameServer;
};

export const gameServerRouter = createTRPCRouter({
	/**
	 * Templates power the guided "Create Game Server" flow. They only expose
	 * safe defaults (image, ports, memory) and never any secret.
	 */
	templates: protectedProcedure.query(async () => listGameTemplates()),

	create: protectedProcedure
		.input(apiCreateGameServer)
		.mutation(async ({ input, ctx }) => {
			const environment = await findEnvironmentById(input.environmentId);
			const project = await findProjectById(environment.projectId);

			await checkServiceAccess(ctx, project.projectId, "create");

			if (project.organizationId !== ctx.session.activeOrganizationId) {
				throw new TRPCError({
					code: "UNAUTHORIZED",
					message: "You are not authorized to access this project",
				});
			}

			const webServerSettings = await getWebServerSettings();
			if (
				(IS_CLOUD || webServerSettings?.remoteServersOnly) &&
				!input.serverId
			) {
				throw new TRPCError({
					code: "UNAUTHORIZED",
					message: "You need to use a server to create a game server",
				});
			}

			if (input.serverId) {
				await validateDeploymentTarget({
					serverId: input.serverId,
					session: ctx.session,
				});
			}

			const created = await withQuotaAudit(
				ctx,
				{ type: "service", name: input.name },
				() =>
					createGameServer(input, {
						acceptedByUserId: ctx.user.id,
					}),
			);

			await addNewService(ctx, created.gameServerId);

			await audit(ctx, {
				action: "create",
				resourceType: "service",
				resourceId: created.gameServerId,
				resourceName: created.appName,
				metadata: {
					serviceType: "game-server",
					gameType: created.gameType,
					variant: created.variant,
				},
			});

			return created;
		}),

	one: protectedProcedure
		.input(apiFindGameServer)
		.query(async ({ input, ctx }) => {
			return findAccessibleGameServer(ctx, input.gameServerId);
		}),

	update: protectedProcedure
		.input(apiUpdateGameServer)
		.mutation(async ({ input, ctx }) => {
			const { gameServerId, ...rest } = input;
			await checkServicePermissionAndAccess(ctx, gameServerId, {
				service: ["create"],
			});
			const gameServer = await findAccessibleGameServer(ctx, gameServerId);

			const updated = await withQuotaAudit(
				ctx,
				{ type: "service", id: gameServerId, name: gameServer.appName },
				() => updateGameServer(gameServerId, rest),
			);

			// Keep the persisted env file in sync with configuration changes.
			// A failure here must not lose the validated update; the next
			// deployment writes the file again.
			await writeGameServerEnvFile(gameServerId).catch(() => undefined);

			await audit(ctx, {
				action: "update",
				resourceType: "service",
				resourceId: gameServerId,
				resourceName: updated.appName,
			});

			return true;
		}),

	acceptEula: protectedProcedure
		.input(apiFindGameServer)
		.mutation(async ({ input, ctx }) => {
			await checkServicePermissionAndAccess(ctx, input.gameServerId, {
				service: ["create"],
			});
			const gameServer = await findAccessibleGameServer(
				ctx,
				input.gameServerId,
			);

			const updated = await acceptGameServerEula({
				gameServerId: input.gameServerId,
				userId: ctx.user.id,
			});

			await audit(ctx, {
				action: "update",
				resourceType: "service",
				resourceId: gameServer.gameServerId,
				resourceName: gameServer.appName,
				metadata: { eulaAccepted: true },
			});

			return updated;
		}),

	deploy: protectedProcedure
		.input(apiDeployGameServer)
		.mutation(async ({ input, ctx }) => {
			await checkServicePermissionAndAccess(ctx, input.gameServerId, {
				deployment: ["create"],
			});
			const gameServer = await findAccessibleGameServer(
				ctx,
				input.gameServerId,
			);

			await audit(ctx, {
				action: "deploy",
				resourceType: "service",
				resourceId: gameServer.gameServerId,
				resourceName: gameServer.appName,
			});

			return deployGameServer(input);
		}),

	start: protectedProcedure
		.input(apiFindGameServer)
		.mutation(async ({ input, ctx }) => {
			await checkServicePermissionAndAccess(ctx, input.gameServerId, {
				deployment: ["create"],
			});
			const gameServer = await findAccessibleGameServer(
				ctx,
				input.gameServerId,
			);

			await startGameServer(input.gameServerId);

			await audit(ctx, {
				action: "start",
				resourceType: "service",
				resourceId: gameServer.gameServerId,
				resourceName: gameServer.appName,
			});
			return true;
		}),

	stop: protectedProcedure
		.input(apiFindGameServer)
		.mutation(async ({ input, ctx }) => {
			await checkServicePermissionAndAccess(ctx, input.gameServerId, {
				deployment: ["create"],
			});
			const gameServer = await findAccessibleGameServer(
				ctx,
				input.gameServerId,
			);

			await stopGameServer(input.gameServerId);

			await audit(ctx, {
				action: "stop",
				resourceType: "service",
				resourceId: gameServer.gameServerId,
				resourceName: gameServer.appName,
			});
			return true;
		}),

	restart: protectedProcedure
		.input(apiFindGameServer)
		.mutation(async ({ input, ctx }) => {
			await checkServicePermissionAndAccess(ctx, input.gameServerId, {
				deployment: ["create"],
			});
			const gameServer = await findAccessibleGameServer(
				ctx,
				input.gameServerId,
			);

			await restartGameServer(input.gameServerId);

			await audit(ctx, {
				action: "reload",
				resourceType: "service",
				resourceId: gameServer.gameServerId,
				resourceName: gameServer.appName,
			});
			return true;
		}),

	remove: protectedProcedure
		.input(apiDeleteGameServer)
		.mutation(async ({ input, ctx }) => {
			const gameServer = await findAccessibleGameServer(
				ctx,
				input.gameServerId,
				"delete",
			);

			await audit(ctx, {
				action: "delete",
				resourceType: "service",
				resourceId: gameServer.gameServerId,
				resourceName: gameServer.appName,
				metadata: { deleteVolumes: input.deleteVolumes },
			});

			const cleanupOperations = [
				async () =>
					await removeGameServer(gameServer, input.deleteVolumes),
				async () => await removeDeploymentsByGameServerId(gameServer),
				async () =>
					await db
						.delete(gameServersTable)
						.where(eq(gameServersTable.gameServerId, input.gameServerId)),
			];

			for (const operation of cleanupOperations) {
				try {
					await operation();
				} catch (_) {
					// Cleanup is best-effort: a leftover container or log directory
					// must not prevent the database row from being removed.
				}
			}

			return gameServer;
		}),

	move: protectedProcedure
		.input(
			z.object({
				gameServerId: z.string().min(1),
				targetEnvironmentId: z.string().min(1),
			}),
		)
		.mutation(async ({ input, ctx }) => {
			await checkServicePermissionAndAccess(ctx, input.gameServerId, {
				service: ["create"],
			});

			await withQuotaAudit(ctx, { type: "service", id: input.gameServerId }, () =>
				assertServiceMoveAllowed({
					ctx,
					serviceType: "game-server",
					serviceId: input.gameServerId,
					targetEnvironmentId: input.targetEnvironmentId,
				}),
			);

			const updated = await db
				.update(gameServersTable)
				.set({ environmentId: input.targetEnvironmentId })
				.where(eq(gameServersTable.gameServerId, input.gameServerId))
				.returning()
				.then((rows) => rows[0]);

			if (!updated) {
				throw new TRPCError({
					code: "INTERNAL_SERVER_ERROR",
					message: "Failed to move the game server",
				});
			}

			await audit(ctx, {
				action: "move",
				resourceType: "service",
				resourceId: updated.gameServerId,
				resourceName: updated.appName,
			});

			return updated;
		}),

	ports: protectedProcedure
		.input(apiFindGameServer)
		.query(async ({ input, ctx }) => {
			await findAccessibleGameServer(ctx, input.gameServerId);
			return findGameServerPorts(input.gameServerId);
		}),

	allocatePort: protectedProcedure
		.input(apiCreateGameServerPort)
		.mutation(async ({ input, ctx }) => {
			await checkServicePermissionAndAccess(ctx, input.gameServerId, {
				service: ["create"],
			});
			const gameServer = await findAccessibleGameServer(
				ctx,
				input.gameServerId,
			);

			// Docker refuses to publish a host port that is already taken. Check
			// before persisting so the UI can explain the conflict instead of
			// failing later at deploy time.
			const portCheck = await checkPortInUse(
				input.publishedPort,
				gameServer.serverId ?? undefined,
			);
			if (portCheck.isInUse) {
				throw new TRPCError({
					code: "CONFLICT",
					message: `Port ${input.publishedPort}/${input.protocol} is already in use by ${portCheck.conflictingContainer}`,
				});
			}

			const port = await createGameServerPort(input);

			await audit(ctx, {
				action: "create",
				resourceType: "service",
				resourceId: gameServer.gameServerId,
				resourceName: gameServer.appName,
				metadata: {
					publishedPort: port.publishedPort,
					targetPort: port.targetPort,
					protocol: port.protocol,
				},
			});

			return port;
		}),

	updatePort: protectedProcedure
		.input(apiUpdateGameServerPort.extend({ gameServerId: z.string().min(1) }))
		.mutation(async ({ input, ctx }) => {
			await checkServicePermissionAndAccess(ctx, input.gameServerId, {
				service: ["create"],
			});
			const gameServer = await findAccessibleGameServer(
				ctx,
				input.gameServerId,
			);

			const portCheck = await checkPortInUse(
				input.publishedPort,
				gameServer.serverId ?? undefined,
			);
			if (portCheck.isInUse) {
				throw new TRPCError({
					code: "CONFLICT",
					message: `Port ${input.publishedPort}/${input.protocol} is already in use by ${portCheck.conflictingContainer}`,
				});
			}

			const port = await updateGameServerPort({
				...input,
				gameServerId: input.gameServerId,
			});

			await audit(ctx, {
				action: "update",
				resourceType: "service",
				resourceId: gameServer.gameServerId,
				resourceName: gameServer.appName,
				metadata: {
					portId: port.portId,
					publishedPort: port.publishedPort,
					targetPort: port.targetPort,
					protocol: port.protocol,
				},
			});

			return port;
		}),

	removePort: protectedProcedure
		.input(apiDeleteGameServerPort.extend({ gameServerId: z.string().min(1) }))
		.mutation(async ({ input, ctx }) => {
			await checkServicePermissionAndAccess(ctx, input.gameServerId, {
				service: ["create"],
			});
			const gameServer = await findAccessibleGameServer(
				ctx,
				input.gameServerId,
			);

			const port = await removeGameServerPort({
				gameServerId: input.gameServerId,
				portId: input.portId,
			});

			await audit(ctx, {
				action: "update",
				resourceType: "service",
				resourceId: gameServer.gameServerId,
				resourceName: gameServer.appName,
				metadata: { portId: port.portId, removed: true },
			});

			return port;
		}),

	readLogs: protectedProcedure
		.input(
			apiFindGameServer.extend({
				tail: z.number().int().min(1).max(10000).default(100),
				since: z
					.string()
					.regex(/^(all|\d+[smhd])$/, "Invalid since format")
					.default("all"),
				search: z
					.string()
					.regex(/^[a-zA-Z0-9 ._-]{0,500}$/)
					.optional(),
			}),
		)
		.query(async ({ input, ctx }) => {
			const gameServer = await findAccessibleGameServer(
				ctx,
				input.gameServerId,
			);
			return getContainerLogs(
				gameServer.appName,
				input.tail,
				input.since,
				input.search,
				gameServer.serverId,
			);
		}),

	command: protectedProcedure
		.input(apiGameServerCommand)
		.mutation(async ({ input, ctx }) => {
			await checkServicePermissionAndAccess(ctx, input.gameServerId, {
				deployment: ["create"],
			});
			const gameServer = await findAccessibleGameServer(
				ctx,
				input.gameServerId,
			);

			const result = await sendGameServerCommand({
				gameServerId: input.gameServerId,
				command: input.command,
			});

			// Command arguments can contain player names or operator actions;
			// only the fact that a command ran is persisted.
			await audit(ctx, {
				action: "update",
				resourceType: "service",
				resourceId: gameServer.gameServerId,
				resourceName: gameServer.appName,
				metadata: { consoleCommand: true },
			});

			return result;
		}),

	stats: protectedProcedure
		.input(apiFindGameServer)
		.query(async ({ input, ctx }) => {
			await findAccessibleGameServer(ctx, input.gameServerId);
			return getGameServerStats(input.gameServerId);
		}),
});
