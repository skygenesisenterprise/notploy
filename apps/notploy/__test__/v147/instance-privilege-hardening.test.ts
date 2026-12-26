import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * PostgreSQL + tRPC regression suite for the v1.4.7 RBAC hardening:
 * 1. profile mass assignment (isInstanceAdmin, role, paid features, ...),
 * 2. identity changes / operator email allow-list escalation,
 * 3. one-shot administrative bootstrap and durability of revocation,
 * 4. local/remote Docker global operations and container ownership,
 * 5. global monitoring secret leakage,
 * 6. organization / CI-CD API key isolation from instance privileges.
 */
vi.mock("@/server/api/root", () => ({}));
vi.mock("@notploy/server/db", async (importOriginal) => await importOriginal());

const mocks = vi.hoisted(() => ({
	execLocal: vi.fn(),
	execRemote: vi.fn(),
}));

vi.mock("@notploy/server/utils/process/execAsync", async (importOriginal) => {
	const actual = await importOriginal<any>();
	return {
		...actual,
		execAsync: mocks.execLocal,
		execAsyncRemote: mocks.execRemote,
	};
});

const mocksDocker = vi.hoisted(() => ({
	getRemoteDocker: vi.fn(),
}));

vi.mock("@notploy/server/utils/servers/remote-docker", () => ({
	getRemoteDocker: mocksDocker.getRemoteDocker,
}));

import { db } from "@notploy/server/db";
import {
	apiUpdateUser,
	apikey,
	applications,
	auditLog,
	environments,
	instanceAdminBootstrap,
	member,
	organization,
	projects,
	server,
	user,
	webServerSettings,
} from "@notploy/server/db/schema";
import { buildApiKeyAuthContext } from "@notploy/server/lib/auth";
import {
	ensureInstanceAdminBootstrap,
	isInstanceAdmin,
} from "@notploy/server/services/instance-admin";
import { updateUser } from "@notploy/server/services/user";
import { dockerRouter } from "@/server/api/routers/docker";
import { dockerImageRouter } from "@/server/api/routers/docker-image";
import { dockerVolumeRouter } from "@/server/api/routers/docker-volume";
import { serverRouter } from "@/server/api/routers/server";
import { settingsRouter } from "@/server/api/routers/settings";
import { userRouter } from "@/server/api/routers/user";
import { matchesOwnedAppName } from "@/server/api/utils/docker-authorization";

const suite = process.env.NOTPLOY_TEST_DATABASE_URL ? describe : describe.skip;

const IDS = {
	instanceAdmin: "hardening-instance-admin",
	orgAOwner: "hardening-org-a-owner",
	orgAAdmin: "hardening-org-a-admin",
	orgAMember: "hardening-org-a-member",
	orgBOwner: "hardening-org-b-owner",
	orgA: "hardening-org-a",
	orgB: "hardening-org-b",
	serverA: "hardening-server-a",
	serverB: "hardening-server-b",
	projectA: "hardening-project-a",
	envA: "hardening-env-a",
	appA: "hardening-app-a",
	projectB: "hardening-project-b",
	envB: "hardening-env-b",
	appB: "hardening-app-b",
	apiKey: "hardening-api-key",
	sshSecret: "hardening-ssh-private-key-secret",
	monitoringSecret: "hardening-monitoring-token-secret",
};

const callerContext = (
	userId: string,
	organizationId: string,
	role: "owner" | "admin" | "member",
	isInstanceAdminFlag = false,
	apiKey?: unknown,
) =>
	({
		user: {
			id: userId,
			email: `${userId}@example.org`,
			role,
			isInstanceAdmin: isInstanceAdminFlag,
			viaApiKey: Boolean(apiKey),
			ownerId: userId,
		},
		session: {
			id: `session-${userId}`,
			userId,
			activeOrganizationId: organizationId,
		},
		apiKey,
		db,
		req: {} as never,
		res: {} as never,
	}) as never;

const dockerInspectResult = (name: string, labels: Record<string, string>) =>
	JSON.stringify({
		Name: `/${name}`,
		Config: { Hostname: name, Labels: labels },
	});

beforeEach(async () => {
	vi.clearAllMocks();
	vi.stubEnv("NOTPLOY_INSTANCE_ADMIN_EMAILS", "");
	vi.stubEnv("NOTPLOY_INSTANCE_ADMIN_IDS", "");
	vi.stubEnv("IS_CLOUD", "");

	mocks.execLocal.mockResolvedValue({ stdout: "", stderr: "" });
	mocks.execRemote.mockResolvedValue({ stdout: "", stderr: "" });
	mocksDocker.getRemoteDocker.mockResolvedValue({
		listContainers: vi.fn(async () => []),
		info: vi.fn(async () => ({ Name: "test-engine" })),
		version: vi.fn(async () => ({ Version: "27.0.0", ApiVersion: "1.47" })),
		listImages: vi.fn(async () => []),
		listNetworks: vi.fn(async () => []),
		listVolumes: vi.fn(async () => ({ Volumes: [] })),
	});

	await db.delete(auditLog);
	await db.delete(apikey);
	await db.delete(applications);
	await db.delete(environments);
	await db.delete(projects);
	await db.delete(server);
	await db.delete(member);
	await db.delete(organization);
	await db.delete(instanceAdminBootstrap);
	await db.delete(user);
	await db.delete(webServerSettings);

	await db.insert(user).values([
		{
			id: IDS.instanceAdmin,
			email: `${IDS.instanceAdmin}@example.org`,
			emailVerified: true,
			isInstanceAdmin: true,
			updatedAt: new Date(),
		},
		{
			id: IDS.orgAOwner,
			email: `${IDS.orgAOwner}@example.org`,
			emailVerified: true,
			isInstanceAdmin: false,
			updatedAt: new Date(),
		},
		{
			id: IDS.orgAAdmin,
			email: `${IDS.orgAAdmin}@example.org`,
			emailVerified: true,
			isInstanceAdmin: false,
			updatedAt: new Date(),
		},
		{
			id: IDS.orgAMember,
			email: `${IDS.orgAMember}@example.org`,
			emailVerified: true,
			isInstanceAdmin: false,
			updatedAt: new Date(),
		},
		{
			id: IDS.orgBOwner,
			email: `${IDS.orgBOwner}@example.org`,
			emailVerified: true,
			isInstanceAdmin: false,
			updatedAt: new Date(),
		},
	]);
	await db.insert(organization).values([
		{
			id: IDS.orgA,
			name: "Hardening Org A",
			slug: "hardening-org-a",
			createdAt: new Date("2026-01-01T00:00:00Z"),
			ownerId: IDS.orgAOwner,
		},
		{
			id: IDS.orgB,
			name: "Hardening Org B",
			slug: "hardening-org-b",
			createdAt: new Date("2026-02-01T00:00:00Z"),
			ownerId: IDS.orgBOwner,
		},
	]);
	await db.insert(member).values([
		{
			id: "h-m-inst",
			organizationId: IDS.orgA,
			userId: IDS.instanceAdmin,
			role: "member",
			canAccessToDocker: true,
			createdAt: new Date(),
		},
		{
			id: "h-m-a-owner",
			organizationId: IDS.orgA,
			userId: IDS.orgAOwner,
			role: "owner",
			createdAt: new Date(),
		},
		{
			id: "h-m-a-admin",
			organizationId: IDS.orgA,
			userId: IDS.orgAAdmin,
			role: "admin",
			createdAt: new Date(),
		},
		{
			id: "h-m-a-member",
			organizationId: IDS.orgA,
			userId: IDS.orgAMember,
			role: "member",
			canAccessToDocker: true,
			createdAt: new Date(),
		},
		{
			id: "h-m-b-owner",
			organizationId: IDS.orgB,
			userId: IDS.orgBOwner,
			role: "owner",
			createdAt: new Date(),
		},
	]);
	await db.insert(server).values([
		{
			serverId: IDS.serverA,
			name: "server-a",
			ipAddress: "203.0.113.10",
			port: 22,
			enableDockerCleanup: true,
			createdAt: new Date().toISOString(),
			organizationId: IDS.orgA,
		},
		{
			serverId: IDS.serverB,
			name: "server-b",
			ipAddress: "203.0.113.20",
			port: 22,
			enableDockerCleanup: true,
			createdAt: new Date().toISOString(),
			organizationId: IDS.orgB,
		},
	]);
	await db.insert(projects).values([
		{ projectId: IDS.projectA, name: "Project A", organizationId: IDS.orgA },
		{ projectId: IDS.projectB, name: "Project B", organizationId: IDS.orgB },
	]);
	await db.insert(environments).values([
		{
			environmentId: IDS.envA,
			name: "production",
			projectId: IDS.projectA,
			isDefault: true,
		},
		{
			environmentId: IDS.envB,
			name: "production",
			projectId: IDS.projectB,
			isDefault: true,
		},
	]);
	await db.insert(applications).values([
		{
			appName: IDS.appA,
			name: "app-a",
			environmentId: IDS.envA,
			serverId: IDS.serverA,
		},
		{
			appName: IDS.appB,
			name: "app-b",
			environmentId: IDS.envB,
			serverId: IDS.serverB,
		},
	]);
	await db.insert(webServerSettings).values({
		id: "hardening-web-server",
		letsEncryptEmail: "global@example.org",
		sshPrivateKey: IDS.sshSecret,
		serverIp: "10.0.0.1",
		metricsConfig: {
			server: {
				type: "Notploy",
				refreshRate: 60,
				port: 4500,
				token: IDS.monitoringSecret,
				urlCallback: "https://example.org/api/trpc/notification.receiveNotification",
				retentionDays: 2,
				cronJob: "0 0 * * *",
				thresholds: { cpu: 0, memory: 0 },
			},
			containers: { refreshRate: 60, services: { include: [], exclude: [] } },
		},
	});
	// Created by a persisted instance administrator, but the key itself must
	// remain organization-scoped.
	await db.insert(apikey).values({
		id: IDS.apiKey,
		name: "instance-admin-org-key",
		key: "hashed-hardening-key",
		referenceId: IDS.instanceAdmin,
		configId: "default",
		createdAt: new Date(),
		updatedAt: new Date(),
		metadata: JSON.stringify({ organizationId: IDS.orgA }),
	});
});

afterEach(() => {
	vi.unstubAllEnvs();
});

suite("v1.4.7 instance privilege hardening (PostgreSQL + tRPC)", () => {
	it("whitelists self-service profile fields and blocks mass assignment in schema and service", async () => {
		for (const payload of [
			{ isInstanceAdmin: true },
			{ role: "owner" },
			{ enablePaidFeatures: true },
			{ emailVerified: true },
			{ banned: false },
			{ twoFactorEnabled: false },
			{ stripeCustomerId: "cus_evil" },
		]) {
			expect(apiUpdateUser.safeParse(payload).success).toBe(false);
		}
		expect(
			apiUpdateUser.safeParse({ firstName: "Ada", email: "ada@example.org" })
				.success,
		).toBe(true);

		const caller = userRouter.createCaller(
			callerContext(IDS.orgAOwner, IDS.orgA, "owner"),
		);
		await expect(
			caller.update({
				email: `${IDS.orgAOwner}@example.org`,
				isInstanceAdmin: true,
			} as never),
		).rejects.toMatchObject({ code: "BAD_REQUEST" });

		await expect(
			updateUser(IDS.orgAOwner, {
				isInstanceAdmin: true,
			} as never),
		).rejects.toThrow(/cannot be modified through updateUser/);
		await expect(
			updateUser(IDS.orgAOwner, { enablePaidFeatures: true } as never),
		).rejects.toThrow(/cannot be modified through updateUser/);

		const row = await db.query.user.findFirst({
			where: eq(user.id, IDS.orgAOwner),
		});
		expect(row?.isInstanceAdmin).toBe(false);
		expect(row?.enablePaidFeatures).toBe(false);

		// Legitimate profile changes continue to work.
		await expect(
			caller.update({ firstName: "Ada", email: `${IDS.orgAOwner}@example.org` }),
		).resolves.toMatchObject({ firstName: "Ada" });
	});

	it("prevents identity changes and forged context emails from acquiring operator grants", async () => {
		vi.stubEnv("NOTPLOY_INSTANCE_ADMIN_EMAILS", "ops@example.org");

		const caller = userRouter.createCaller(
			callerContext(IDS.orgAOwner, IDS.orgA, "owner"),
		);
		await expect(caller.update({ email: "ops@example.org" })).rejects.toThrow(
			/reserved by the instance operator allow-list/,
		);
		const row = await db.query.user.findFirst({
			where: eq(user.id, IDS.orgAOwner),
		});
		expect(row?.email).toBe(`${IDS.orgAOwner}@example.org`);

		// A context-carried email or flag is never trusted: the persisted row is
		// checked authoritatively.
		expect(
			await isInstanceAdmin({
				id: IDS.orgAOwner,
				email: "ops@example.org",
				isInstanceAdmin: false,
			}),
		).toBe(false);
		expect(
			await isInstanceAdmin({ id: IDS.orgAOwner, isInstanceAdmin: true }),
		).toBe(false);

		await expect(
			settingsRouter
				.createCaller(
					callerContext(IDS.orgAOwner, IDS.orgA, "owner", false),
				)
				.updateServerIp({ serverIp: "198.51.100.99" }),
		).rejects.toMatchObject({ code: "FORBIDDEN" });
	});

	it("runs the administrative bootstrap once and never undoes voluntary revocation", async () => {
		await db.update(user).set({ isInstanceAdmin: false });

		expect(await ensureInstanceAdminBootstrap()).toBe(true);
		const marker = await db.query.instanceAdminBootstrap.findFirst();
		expect(marker?.id).toBe("singleton");
		expect(marker?.promotedUserId).toBe(IDS.orgAOwner);

		const promoted = await db.query.user.findFirst({
			where: eq(user.id, IDS.orgAOwner),
		});
		expect(promoted?.isInstanceAdmin).toBe(true);
		expect(await isInstanceAdmin({ id: IDS.orgAOwner })).toBe(true);

		// Voluntary revocation is durable across repeated bootstrap attempts and
		// authoritative authorization checks.
		await db
			.update(user)
			.set({ isInstanceAdmin: false })
			.where(eq(user.id, IDS.orgAOwner));
		expect(await ensureInstanceAdminBootstrap()).toBe(false);
		expect(await isInstanceAdmin({ id: IDS.orgAOwner })).toBe(false);
		await expect(
			settingsRouter
				.createCaller(callerContext(IDS.orgAOwner, IDS.orgA, "owner"))
				.updateServerIp({ serverIp: "198.51.100.77" }),
		).rejects.toMatchObject({ code: "FORBIDDEN" });

		// Explicit administrative recovery remains available via env grants.
		vi.stubEnv("NOTPLOY_INSTANCE_ADMIN_IDS", IDS.orgAOwner);
		expect(await isInstanceAdmin({ id: IDS.orgAOwner })).toBe(true);
		await expect(
			settingsRouter
				.createCaller(callerContext(IDS.orgAOwner, IDS.orgA, "owner"))
				.updateServerIp({ serverIp: "198.51.100.77" }),
		).resolves.toMatchObject({ serverIp: "198.51.100.77" });
	});

	it("reserves global Docker/local operations for instance admins and verifies container ownership", async () => {
		const orgOwner = callerContext(IDS.orgAOwner, IDS.orgA, "owner");
		const orgAdmin = callerContext(IDS.orgAAdmin, IDS.orgA, "admin");
		const orgMember = callerContext(IDS.orgAMember, IDS.orgA, "member");
		const instanceAdmin = callerContext(
			IDS.instanceAdmin,
			IDS.orgA,
			"member",
			true,
		);

		for (const caller of [orgOwner, orgAdmin, orgMember]) {
			await expect(
				dockerRouter.createCaller(caller).getContainers({}),
			).rejects.toMatchObject({ code: "FORBIDDEN" });
			await expect(
				dockerRouter.createCaller(caller).getEngineInfo({}),
			).rejects.toMatchObject({ code: "FORBIDDEN" });
			await expect(
				dockerRouter.createCaller(caller).getEvents({}),
			).rejects.toMatchObject({ code: "FORBIDDEN" });
			await expect(
				dockerImageRouter.createCaller(caller).getImages({}),
			).rejects.toMatchObject({ code: "FORBIDDEN" });
			await expect(
				dockerVolumeRouter.createCaller(caller).getVolumes({}),
			).rejects.toMatchObject({ code: "FORBIDDEN" });
			await expect(
				dockerRouter.createCaller(caller).getFleetContainers(),
			).resolves.toEqual([]);
		}
		expect(mocks.execLocal).not.toHaveBeenCalled();

		await expect(
			dockerRouter.createCaller(instanceAdmin).getContainers({}),
		).resolves.toEqual([]);

		// Cross-organization remote server is denied before any Docker call.
		await expect(
			dockerRouter
				.createCaller(orgOwner)
				.getContainers({ serverId: IDS.serverB }),
		).rejects.toMatchObject({ code: "FORBIDDEN" });
		expect(mocks.execRemote).not.toHaveBeenCalled();

		// Real application ownership is checked via docker inspect + DB appName.
		mocks.execLocal.mockImplementation(async (command: string) => {
			if (String(command).includes("docker inspect foreign-container")) {
				return {
					stdout: dockerInspectResult("notploy-traefik", {}),
					stderr: "",
				};
			}
			if (String(command).includes("docker inspect owned-container")) {
				return {
					stdout: dockerInspectResult(`${IDS.appA}-1`, {
						"com.docker.compose.project": IDS.appA,
					}),
					stderr: "",
				};
			}
			return { stdout: "", stderr: "" };
		});

		await expect(
			dockerRouter
				.createCaller(orgOwner)
				.getConfig({ containerId: "foreign-container" }),
		).rejects.toMatchObject({ code: "FORBIDDEN" });
		await expect(
			dockerRouter
				.createCaller(orgOwner)
				.restartContainer({ containerId: "foreign-container" }),
		).rejects.toMatchObject({ code: "FORBIDDEN" });
		await expect(
			dockerRouter
				.createCaller(orgOwner)
				.getContainersByAppLabel({
					appName: "notploy-traefik",
					type: "standalone",
				}),
		).rejects.toMatchObject({ code: "FORBIDDEN" });

		await expect(
			dockerRouter
				.createCaller(orgOwner)
				.getConfig({ containerId: "owned-container" }),
		).resolves.toMatchObject({ Name: `/${IDS.appA}-1` });
		await expect(
			dockerRouter
				.createCaller(orgOwner)
				.getContainersByAppLabel({
					appName: IDS.appA,
					type: "standalone",
				}),
		).resolves.toEqual([]);

		expect(matchesOwnedAppName(`${IDS.appA}-worker`, new Set([IDS.appA]))).toBe(
			true,
		);
		expect(matchesOwnedAppName(`${IDS.appA}10`, new Set([IDS.appA]))).toBe(
			false,
		);
	});

	it("never returns global monitoring tokens to organization callers", async () => {
		for (const caller of [
			callerContext(IDS.orgAOwner, IDS.orgA, "owner"),
			callerContext(IDS.orgAMember, IDS.orgA, "member"),
		]) {
			const metricsToken = await userRouter
				.createCaller(caller)
				.getMetricsToken();
			expect(JSON.stringify(metricsToken)).not.toContain(IDS.monitoringSecret);
			expect(metricsToken.monitoringTokenConfigured).toBe(true);
			expect(
				(metricsToken.metricsConfig as { server?: { token?: string } } | null)
					?.server?.token,
			).toBe("");

			const serverMetrics = await userRouter
				.createCaller(caller)
				.getServerMetrics();
			expect(JSON.stringify(serverMetrics)).not.toContain(IDS.monitoringSecret);
			expect(serverMetrics).not.toHaveProperty("isInstanceAdmin");
			expect(serverMetrics).not.toHaveProperty("stripeCustomerId");
		}

		const workspaceMetrics = await serverRouter
			.createCaller(callerContext(IDS.orgAOwner, IDS.orgA, "owner"))
			.getWorkspaceMetrics({
				workspace: { type: "global" },
				dataPoints: "10",
			});
		expect(JSON.stringify(workspaceMetrics)).not.toContain(IDS.monitoringSecret);
		expect(
			(workspaceMetrics as Array<{ serverId: string }>).some(
				(item) => item.serverId === "notploy-instance",
			),
		).toBe(false);
	});

	it("never lets an organization or CI-CD API key inherit its creator's instance privileges", async () => {
		const context = await buildApiKeyAuthContext(IDS.apiKey);
		expect(context.user).toMatchObject({
			id: IDS.instanceAdmin,
			isInstanceAdmin: false,
			viaApiKey: true,
		});
		expect(context.apiKey).toMatchObject({ id: IDS.apiKey });

		await expect(
			settingsRouter
				.createCaller({ ...(context as any), db, req: {}, res: {} })
				.updateServerIp({ serverIp: "198.51.100.200" }),
		).rejects.toMatchObject({ code: "FORBIDDEN" });

		await expect(
			dockerRouter
				.createCaller({ ...(context as any), db, req: {}, res: {} })
				.getContainers({}),
		).rejects.toMatchObject({ code: "FORBIDDEN" });

		await expect(
			userRouter
				.createCaller({ ...(context as any), db, req: {}, res: {} })
				.getMetricsToken(),
		).resolves.not.toHaveProperty("metricsConfig.server.token", IDS.monitoringSecret);

		const persisted = await getWebServerSettingsOrThrow();
		expect(persisted.serverIp).toBe("10.0.0.1");
	});
});

const getWebServerSettingsOrThrow = async () => {
	const settings = await db.query.webServerSettings.findFirst({
		where: eq(webServerSettings.id, "hardening-web-server"),
	});
	if (!settings) throw new Error("Missing test settings");
	return settings;
};
