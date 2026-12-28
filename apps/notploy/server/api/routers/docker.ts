import {
	containerKill,
	containerRemove,
	containerRestart,
	containerStart,
	containerStop,
	deleteContainerFile,
	getAccessibleServerIds,
	getConfig,
	getContainers,
	getContainersByAppLabel,
	getContainersByAppNameMatch,
	getDockerEvents,
	getRemoteDocker,
	getServerHealth as getServerHealthData,
	getServiceContainersByAppName,
	getStackContainersByAppName,
	IS_CLOUD,
	isInstanceAdmin,
	listContainerFiles,
	readContainerFile,
	uploadFileToContainer,
	writeContainerFile,
} from "@notploy/server";
import { db } from "@notploy/server/db";
import { checkPermission } from "@notploy/server/services/permission";
import { TRPCError } from "@trpc/server";
import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import { audit } from "@/server/api/utils/audit";
import { server } from "@/server/db/schema";
import { uploadFileToContainerSchema } from "@/utils/schema";
import {
	assertDockerServerTarget,
	assertOrgServerTarget,
	assertOwnedAppName,
	assertOwnedContainer,
} from "../utils/docker-authorization";
import {
	createTRPCRouter,
	instanceAdminProcedure,
	protectedProcedure,
	withPermission,
} from "../trpc";

export const containerIdRegex = /^[a-zA-Z0-9.\-_]+$/;

// Control-plane containers that are not organization services in the database.
const CONTROL_PLANE_CONTAINER_NAMES = new Set([
	"notploy",
	"notploy-client",
	"notploy-api",
	"notploy-postgres",
	"notploy-traefik",
]);

const containerPathSchema = z
	.string()
	.min(1)
	.max(4096)
	.refine(
		(path) => path.startsWith("/") && !path.includes("\0"),
		"Path must be absolute.",
	);

export const dockerRouter = createTRPCRouter({
	getEngineInfo: withPermission("docker", "read")
		.input(z.object({ serverId: z.string().optional() }))
		.query(async ({ input, ctx }) => {
			await assertDockerServerTarget(ctx, input.serverId);

			const docker = await getRemoteDocker(input.serverId);
			const [info, version, containers, images, networks, volumes] =
				await Promise.all([
					docker.info(),
					docker.version(),
					docker.listContainers({ all: true }),
					docker.listImages(),
					docker.listNetworks(),
					docker.listVolumes(),
				]);
			const running = containers.filter(
				(container) => container.State === "running",
			).length;
			const paused = containers.filter(
				(container) => container.State === "paused",
			).length;

			return {
				engine: {
					version: version.Version,
					apiVersion: version.ApiVersion,
					minimumApiVersion: version.MinAPIVersion,
					hostname: info.Name,
					operatingSystem: info.OperatingSystem,
					osType: info.OSType,
					architecture: info.Architecture,
					kernelVersion: info.KernelVersion,
					dockerRootDir: info.DockerRootDir,
					storageDriver: info.Driver,
					loggingDriver: info.LoggingDriver,
					cgroupDriver: info.CgroupDriver,
					defaultRuntime: info.DefaultRuntime,
					runtimes: info.Runtimes ? Object.keys(info.Runtimes) : [],
					securityOptions: info.SecurityOptions ?? [],
					liveRestoreEnabled: info.LiveRestoreEnabled,
					experimentalBuild: info.ExperimentalBuild,
				},
				capacity: {
					containers: containers.length,
					running,
					paused,
					stopped: containers.length - running - paused,
					images: images.length,
					networks: networks.length,
					volumes: volumes.Volumes?.length,
				},
				swarm: {
					state: info.Swarm?.LocalNodeState,
					isManager: info.Swarm?.ControlAvailable,
				},
				checkedAt: new Date().toISOString(),
			};
		}),

	getContainers: withPermission("docker", "read")
		.input(
			z.object({
				serverId: z.string().optional(),
			}),
		)
		.query(async ({ input, ctx }) => {
			await assertDockerServerTarget(ctx, input.serverId);
			return await getContainers(input.serverId);
		}),

	// The Web Server actions need the control-plane containers themselves, not
	// organization-owned services. Only instance administrators can reach this.
	getControlPlaneContainers: instanceAdminProcedure.query(async () => {
		const containers = await getContainers();
		const isControlPlaneContainer = (container: (typeof containers)[number]) => {
			const name = container.name.toLowerCase();
			const labels = (container.labels ?? {}) as Record<string, string | undefined>;
			const swarmService = (labels["com.docker.swarm.service.name"] ?? "").toLowerCase();
			const composeService = (labels["com.docker.compose.service"] ?? "").toLowerCase();
			const composeProject = (labels["com.docker.compose.project"] ?? "").toLowerCase();
			// Internal gateway error page sidecar: never offered in terminal or logs.
			if (
				name.includes("gateway-errors") ||
				swarmService.includes("gateway-errors") ||
				composeService.includes("gateway-errors") ||
				labels["notploy.gateway-errors"] === "true"
			) {
				return false;
			}
			const controlPlaneNames = [
				"notploy",
				"notploy-client",
				"notploy-api",
				"notploy-postgres",
			];
			if (controlPlaneNames.includes(name)) return true;
			if (/^notploy(-client|-api|-postgres)?\.\d+\./.test(name)) return true;
			if (controlPlaneNames.includes(swarmService)) return true;
			return (
				composeProject === "notploy" &&
				["notploy", "client", "api", "postgres"].includes(composeService)
			);
		};

		return containers
			.filter(isControlPlaneContainer)
			.map((container) => ({
				containerId: container.containerId,
				name: container.name,
				state: container.state,
				status: container.status,
			}))
			.sort((a, b) => {
				const rank = (name: string) => {
					const value = name.toLowerCase();
					if (value.includes("client") || value === "notploy") return 0;
					if (value.includes("api")) return 1;
					if (value.includes("postgres")) return 2;
					return 3;
				};
				return rank(a.name) - rank(b.name);
			});
	}),

	getFleetContainers: withPermission("docker", "read").query(
		async ({ ctx }) => {
			const accessibleIds = await getAccessibleServerIds(ctx.session);
			const configuredServers = await db.query.server.findMany({
				columns: {
					serverId: true,
					name: true,
					sshKeyId: true,
				},
				where: eq(server.organizationId, ctx.session.activeOrganizationId),
				orderBy: desc(server.createdAt),
			});
			// The local Notploy instance Docker engine is global: only an
			// instance administrator may enumerate it in the fleet view.
			const canReadLocalEngine =
				!IS_CLOUD &&
				(await isInstanceAdmin({
					id: ctx.user.id,
					viaApiKey: Boolean(ctx.apiKey),
				}));
			const targets = [
				...(canReadLocalEngine
					? [{ serverId: null, name: "Notploy instance", local: true }]
					: []),
				...configuredServers
					.filter((item) => accessibleIds.has(item.serverId) && item.sshKeyId)
					.map((item) => ({
						serverId: item.serverId,
						name: item.name,
						local: false,
					})),
			];

			return Promise.all(
				targets.map(async (target) => {
					try {
						const containers = await getContainers(target.serverId);
						return { ...target, containers, error: null };
					} catch (error) {
						return {
							...target,
							containers: [],
							error:
								error instanceof Error
									? error.message
									: "Could not connect to the Docker Engine.",
						};
					}
				}),
			);
		},
	),

	// Host-level diagnostics, so this requires docker.read AND server.read.
	getServerHealth: protectedProcedure
		.input(
			z.object({
				serverId: z.string().optional(),
				sinceHours: z.number().int().min(1).max(168).optional(),
			}),
		)
		.query(async ({ input, ctx }) => {
			await checkPermission(ctx, { docker: ["read"], server: ["read"] });
			if (input.serverId) {
				await assertOrgServerTarget(ctx, input.serverId);
			} else {
				await assertDockerServerTarget(ctx);
			}
			return await getServerHealthData(
				ctx.session.activeOrganizationId,
				input.serverId,
				input.sinceHours,
			);
		}),

	restartContainer: withPermission("docker", "read")
		.input(
			z.object({
				containerId: z
					.string()
					.min(1)
					.regex(containerIdRegex, "Invalid container id."),
				serverId: z.string().optional(),
			}),
		)
		.mutation(async ({ input, ctx }) => {
			await assertOwnedContainer(ctx, input.containerId, input.serverId);
			await containerRestart(input.containerId, input.serverId);
			await audit(ctx, {
				action: "start",
				resourceType: "docker",
				resourceId: input.containerId,
				resourceName: input.containerId,
			});
		}),

	startContainer: withPermission("docker", "read")
		.input(
			z.object({
				containerId: z
					.string()
					.min(1)
					.regex(containerIdRegex, "Invalid container id."),
				serverId: z.string().optional(),
			}),
		)
		.mutation(async ({ input, ctx }) => {
			await assertOwnedContainer(ctx, input.containerId, input.serverId);
			await containerStart(input.containerId, input.serverId);
			await audit(ctx, {
				action: "start",
				resourceType: "docker",
				resourceId: input.containerId,
				resourceName: input.containerId,
			});
		}),

	stopContainer: withPermission("docker", "read")
		.input(
			z.object({
				containerId: z
					.string()
					.min(1)
					.regex(containerIdRegex, "Invalid container id."),
				serverId: z.string().optional(),
			}),
		)
		.mutation(async ({ input, ctx }) => {
			await assertOwnedContainer(ctx, input.containerId, input.serverId);
			await containerStop(input.containerId, input.serverId);
			await audit(ctx, {
				action: "stop",
				resourceType: "docker",
				resourceId: input.containerId,
				resourceName: input.containerId,
			});
		}),

	killContainer: withPermission("docker", "read")
		.input(
			z.object({
				containerId: z
					.string()
					.min(1)
					.regex(containerIdRegex, "Invalid container id."),
				serverId: z.string().optional(),
			}),
		)
		.mutation(async ({ input, ctx }) => {
			await assertOwnedContainer(ctx, input.containerId, input.serverId);
			await containerKill(input.containerId, input.serverId);
			await audit(ctx, {
				action: "stop",
				resourceType: "docker",
				resourceId: input.containerId,
				resourceName: input.containerId,
			});
		}),

	removeContainer: withPermission("docker", "read")
		.input(
			z.object({
				containerId: z
					.string()
					.min(1)
					.regex(containerIdRegex, "Invalid container id."),
				serverId: z.string().optional(),
			}),
		)
		.mutation(async ({ input, ctx }) => {
			await assertOwnedContainer(ctx, input.containerId, input.serverId);
			await containerRemove(input.containerId, input.serverId);
			await audit(ctx, {
				action: "delete",
				resourceType: "docker",
				resourceId: input.containerId,
				resourceName: input.containerId,
			});
		}),

	getConfig: withPermission("docker", "read")
		.input(
			z.object({
				containerId: z
					.string()
					.min(1)
					.regex(containerIdRegex, "Invalid container id."),
				serverId: z.string().optional(),
			}),
		)
		.query(async ({ input, ctx }) => {
			await assertOwnedContainer(ctx, input.containerId, input.serverId);
			return await getConfig(input.containerId, input.serverId);
		}),

	getContainersByAppNameMatch: withPermission("service", "read")
		.input(
			z.object({
				appType: z.enum(["stack", "docker-compose"]).optional(),
				appName: z.string().min(1).regex(containerIdRegex, "Invalid app name."),
				serverId: z.string().optional(),
			}),
		)
		.query(async ({ input, ctx }) => {
			if (CONTROL_PLANE_CONTAINER_NAMES.has(input.appName.toLowerCase())) {
				await assertDockerServerTarget(ctx, input.serverId);
			} else {
				await assertOwnedAppName(ctx, input.appName, input.serverId);
			}
			return await getContainersByAppNameMatch(
				input.appName,
				input.appType,
				input.serverId,
			);
		}),

	getContainersByAppLabel: withPermission("docker", "read")
		.input(
			z.object({
				appName: z.string().min(1).regex(containerIdRegex, "Invalid app name."),
				serverId: z.string().optional(),
				type: z.enum(["standalone", "swarm"]),
			}),
		)
		.query(async ({ input, ctx }) => {
			if (CONTROL_PLANE_CONTAINER_NAMES.has(input.appName.toLowerCase())) {
				await assertDockerServerTarget(ctx, input.serverId);
			} else {
				await assertOwnedAppName(ctx, input.appName, input.serverId);
			}
			return await getContainersByAppLabel(
				input.appName,
				input.type,
				input.serverId,
			);
		}),

	getStackContainersByAppName: withPermission("docker", "read")
		.input(
			z.object({
				appName: z.string().min(1).regex(containerIdRegex, "Invalid app name."),
				serverId: z.string().optional(),
			}),
		)
		.query(async ({ input, ctx }) => {
			await assertOwnedAppName(ctx, input.appName, input.serverId);
			return await getStackContainersByAppName(input.appName, input.serverId);
		}),

	getServiceContainersByAppName: withPermission("docker", "read")
		.input(
			z.object({
				appName: z.string().min(1).regex(containerIdRegex, "Invalid app name."),
				serverId: z.string().optional(),
			}),
		)
		.query(async ({ input, ctx }) => {
			await assertOwnedAppName(ctx, input.appName, input.serverId);
			return await getServiceContainersByAppName(input.appName, input.serverId);
		}),

	uploadFileToContainer: withPermission("docker", "read")
		.input(uploadFileToContainerSchema)
		.mutation(async ({ input, ctx }) => {
			await assertOwnedContainer(ctx, input.containerId, input.serverId);

			const file = input.file;
			if (!(file instanceof File)) {
				throw new TRPCError({
					code: "BAD_REQUEST",
					message: "Invalid file provided",
				});
			}

			// Convert File to Buffer
			const arrayBuffer = await file.arrayBuffer();
			const fileBuffer = Buffer.from(arrayBuffer);

			await uploadFileToContainer(
				input.containerId,
				fileBuffer,
				file.name,
				input.destinationPath,
				input.serverId || null,
			);

			return { success: true, message: "File uploaded successfully" };
		}),

	listContainerFiles: withPermission("docker", "read")
		.input(
			z.object({
				containerId: z
					.string()
					.min(1)
					.regex(containerIdRegex, "Invalid container id."),
				path: containerPathSchema,
				serverId: z.string().optional(),
			}),
		)
		.query(async ({ input, ctx }) => {
			await assertOwnedContainer(ctx, input.containerId, input.serverId);
			return await listContainerFiles(
				input.containerId,
				input.path,
				input.serverId,
			);
		}),

	readContainerFile: withPermission("docker", "read")
		.input(
			z.object({
				containerId: z
					.string()
					.min(1)
					.regex(containerIdRegex, "Invalid container id."),
				path: containerPathSchema,
				serverId: z.string().optional(),
			}),
		)
		.query(async ({ input, ctx }) => {
			await assertOwnedContainer(ctx, input.containerId, input.serverId);
			return await readContainerFile(
				input.containerId,
				input.path,
				input.serverId,
			);
		}),

	writeContainerFile: withPermission("docker", "read")
		.input(
			z.object({
				containerId: z
					.string()
					.min(1)
					.regex(containerIdRegex, "Invalid container id."),
				path: containerPathSchema,
				content: z.string(),
				serverId: z.string().optional(),
			}),
		)
		.mutation(async ({ input, ctx }) => {
			await assertOwnedContainer(ctx, input.containerId, input.serverId);
			await writeContainerFile(
				input.containerId,
				input.path,
				input.content,
				input.serverId,
			);
			await audit(ctx, {
				action: "update",
				resourceType: "docker",
				resourceId: input.containerId,
				resourceName: `${input.containerId}:${input.path}`,
			});
		}),

	deleteContainerFile: withPermission("docker", "read")
		.input(
			z.object({
				containerId: z
					.string()
					.min(1)
					.regex(containerIdRegex, "Invalid container id."),
				path: containerPathSchema.refine(
					(path) => path !== "/",
					"Cannot delete the container root.",
				),
				serverId: z.string().optional(),
			}),
		)
		.mutation(async ({ input, ctx }) => {
			await assertOwnedContainer(ctx, input.containerId, input.serverId);
			await deleteContainerFile(input.containerId, input.path, input.serverId);
			await audit(ctx, {
				action: "delete",
				resourceType: "docker",
				resourceId: input.containerId,
				resourceName: `${input.containerId}:${input.path}`,
			});
		}),

	getEvents: withPermission("docker", "read")
		.input(
			z.object({
				serverId: z.string().optional(),
				minutes: z.number().min(1).max(1440).default(15),
			}),
		)
		.query(async ({ input, ctx }) => {
			await assertDockerServerTarget(ctx, input.serverId);
			return await getDockerEvents(input.serverId, input.minutes);
		}),
});
