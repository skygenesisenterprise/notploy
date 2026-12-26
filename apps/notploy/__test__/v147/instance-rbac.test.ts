import crypto from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/server/api/root", () => ({}));
vi.mock("@notploy/server/lib/auth", () => ({}));
vi.mock("@notploy/server/db", async (importOriginal) => await importOriginal());

const mocks = vi.hoisted(() => ({
	execRemote: vi.fn(),
	execLocal: vi.fn(),
	writeRemote: vi.fn(),
}));

vi.mock("@notploy/server/utils/process/execAsync", async (importOriginal) => {
	const actual = await importOriginal<any>();
	return {
		...actual,
		execAsyncRemote: mocks.execRemote,
		execAsync: mocks.execLocal,
		writeFileRemote: mocks.writeRemote,
	};
});

import { db } from "@notploy/server/db";
import {
	member,
	organization,
	organizationRole,
	projects,
	server,
	user,
	webServerSettings,
} from "@notploy/server/db/schema";
import { settingsRouter } from "@/server/api/routers/settings";
import { getWebServerSettings } from "@notploy/server/services/web-server-settings";

const suite = process.env.NOTPLOY_TEST_DATABASE_URL ? describe : describe.skip;
const configPath = process.env.NOTPLOY_CONFIG_PATH!;

const localTraefikFile = () => path.join(configPath, "traefik", "traefik.yml");

const writeLocalTraefik = () => {
	mkdirSync(path.join(configPath, "traefik"), { recursive: true });
	mkdirSync(path.join(configPath, "traefik", "dynamic"), { recursive: true });
	writeFileSync(
		localTraefikFile(),
		`entryPoints:
  web:
    address: ":80"
  websecure:
    address: ":443"
certificatesResolvers:
  letsencrypt:
    acme:
      storage: /acme/acme.json
      httpChallenge:
        entryPoint: web
`,
	);
};

const callerContext = (
	userId: string,
	organizationId: string,
	role: string,
	isInstanceAdmin = false,
) =>
	({
		user: {
			id: userId,
			email: `${userId}@example.org`,
			role,
			isInstanceAdmin,
			ownerId: userId,
		},
		session: {
			id: `session-${userId}`,
			userId,
			activeOrganizationId: organizationId,
		},
		db,
		req: {} as never,
		res: {} as never,
	}) as never;

const IDS = {
	instanceAdmin: "rbac-instance-admin",
	orgAOwner: "rbac-org-a-owner",
	orgAAdmin: "rbac-org-a-admin",
	orgAMember: "rbac-org-a-member",
	orgACustom: "rbac-org-a-custom",
	orgBOwner: "rbac-org-b-owner",
	orgBAdmin: "rbac-org-b-admin",
	orgBMember: "rbac-org-b-member",
	orgA: "rbac-org-a",
	orgB: "rbac-org-b",
	serverA: "rbac-server-a",
	serverB: "rbac-server-b",
	sshSecret: "fictional-ssh-private-key-secret-value",
	monitoringSecret: "fictional-monitoring-token-secret-value",
};

beforeEach(async () => {
	vi.clearAllMocks();
	vi.stubEnv("NOTPLOY_HTTP01", "verified");
	vi.stubEnv("NOTPLOY_REMOTE_ACME_INHERITANCE", "");
	vi.stubEnv("NOTPLOY_INSTANCE_ADMIN_EMAILS", "");
	vi.stubEnv("NOTPLOY_INSTANCE_ADMIN_IDS", "");
	writeLocalTraefik();
	mocks.execRemote.mockResolvedValue({ stdout: "", stderr: "" });
	mocks.writeRemote.mockResolvedValue(undefined);
	mocks.execLocal.mockImplementation(async (command: string) => {
		if (String(command).includes("sha256sum")) {
			return {
				stdout: `${crypto
					.createHash("sha256")
					.update(readFileSync(localTraefikFile()))
					.digest("hex")}  /etc/traefik/traefik.yml`,
				stderr: "",
			};
		}
		if (String(command).includes('RESOURCE_NAME="notploy-traefik"')) {
			return { stdout: "standalone\n", stderr: "" };
		}
		return { stdout: "", stderr: "" };
	});

	await db.delete(organizationRole);
	await db.delete(projects);
	await db.delete(server);
	await db.delete(member);
	await db.delete(organization);
	await db.delete(user);
	await db.delete(webServerSettings);

	// Instance administrator is deliberately only a standard member of
	// organization A: global privileges must not depend on the org role.
	await db.insert(user).values([
		{ id: IDS.instanceAdmin, email: `${IDS.instanceAdmin}@example.org`, emailVerified: true, isInstanceAdmin: true, updatedAt: new Date() },
		{ id: IDS.orgAOwner, email: `${IDS.orgAOwner}@example.org`, emailVerified: true, updatedAt: new Date() },
		{ id: IDS.orgAAdmin, email: `${IDS.orgAAdmin}@example.org`, emailVerified: true, updatedAt: new Date() },
		{ id: IDS.orgAMember, email: `${IDS.orgAMember}@example.org`, emailVerified: true, updatedAt: new Date() },
		{ id: IDS.orgACustom, email: `${IDS.orgACustom}@example.org`, emailVerified: true, updatedAt: new Date() },
		{ id: IDS.orgBOwner, email: `${IDS.orgBOwner}@example.org`, emailVerified: true, updatedAt: new Date() },
		{ id: IDS.orgBAdmin, email: `${IDS.orgBAdmin}@example.org`, emailVerified: true, updatedAt: new Date() },
		{ id: IDS.orgBMember, email: `${IDS.orgBMember}@example.org`, emailVerified: true, updatedAt: new Date() },
	]);
	await db.insert(organization).values([
		{ id: IDS.orgA, name: "Org A", slug: "rbac-org-a", createdAt: new Date("2026-01-01T00:00:00Z"), ownerId: IDS.orgAOwner },
		{ id: IDS.orgB, name: "Org B", slug: "rbac-org-b", createdAt: new Date("2026-02-01T00:00:00Z"), ownerId: IDS.orgBOwner },
	]);
	await db.insert(member).values([
		{ id: "m-inst", organizationId: IDS.orgA, userId: IDS.instanceAdmin, role: "member", createdAt: new Date() },
		{ id: "m-a-owner", organizationId: IDS.orgA, userId: IDS.orgAOwner, role: "owner", createdAt: new Date() },
		{ id: "m-a-admin", organizationId: IDS.orgA, userId: IDS.orgAAdmin, role: "admin", createdAt: new Date() },
		{ id: "m-a-member", organizationId: IDS.orgA, userId: IDS.orgAMember, role: "member", createdAt: new Date() },
		{ id: "m-a-custom", organizationId: IDS.orgA, userId: IDS.orgACustom, role: "superadmin", createdAt: new Date() },
		{ id: "m-b-owner", organizationId: IDS.orgB, userId: IDS.orgBOwner, role: "owner", createdAt: new Date() },
		{ id: "m-b-admin", organizationId: IDS.orgB, userId: IDS.orgBAdmin, role: "admin", createdAt: new Date() },
		{ id: "m-b-member", organizationId: IDS.orgB, userId: IDS.orgBMember, role: "member", createdAt: new Date() },
	]);
	// A custom role with broad organization permissions must never escalate to
	// instance-level privileges.
	await db.insert(organizationRole).values({
		id: "role-a-superadmin",
		organizationId: IDS.orgA,
		role: "superadmin",
		permission: JSON.stringify({
			project: ["create", "update", "delete"],
			server: ["read", "create", "delete", "terminal"],
			traefikFiles: ["read", "write"],
		}),
	});
	await db.insert(server).values([
		{ serverId: IDS.serverA, name: "server-a", ipAddress: "203.0.113.10", port: 22, enableDockerCleanup: true, createdAt: new Date().toISOString(), organizationId: IDS.orgA },
		{ serverId: IDS.serverB, name: "server-b", ipAddress: "203.0.113.20", port: 22, enableDockerCleanup: true, createdAt: new Date().toISOString(), organizationId: IDS.orgB },
	]);
	await db.insert(webServerSettings).values({
		id: "rbac-web-server",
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
});

afterEach(() => {
	vi.unstubAllEnvs();
});

suite("v1.4.7 instance RBAC and organization isolation", () => {
	it("grants global settings only to the instance administrator, regardless of org role or active organization", async () => {
		const instanceAdmin = settingsRouter.createCaller(
			callerContext(IDS.instanceAdmin, IDS.orgA, "member", true),
		);
		await expect(
			instanceAdmin.updateAcmeEmail({ letsEncryptEmail: "ops@example.org" }),
		).resolves.toMatchObject({ state: "configured", email: "ops@example.org" });
		expect((await getWebServerSettings())?.letsEncryptEmail).toBe(
			"ops@example.org",
		);
		await expect(
			instanceAdmin.updateServerIp({ serverIp: "198.51.100.10" }),
		).resolves.toMatchObject({ serverIp: "198.51.100.10" });
		await expect(
			instanceAdmin.updateBuildsConcurrency({ buildsConcurrency: 3 }),
		).resolves.toBe(true);
		// Switching active organization does not change instance privileges.
		await expect(
			settingsRouter
				.createCaller(callerContext(IDS.instanceAdmin, IDS.orgB, "member", true))
				.updateServerIp({ serverIp: "198.51.100.11" }),
		).resolves.toMatchObject({ serverIp: "198.51.100.11" });

		for (const [userId, role, org] of [
			[IDS.orgAOwner, "owner", IDS.orgA],
			[IDS.orgAAdmin, "admin", IDS.orgA],
			[IDS.orgAMember, "member", IDS.orgA],
			[IDS.orgACustom, "superadmin", IDS.orgA],
			[IDS.orgBOwner, "owner", IDS.orgB],
			[IDS.orgBAdmin, "admin", IDS.orgB],
			[IDS.orgBMember, "member", IDS.orgB],
		] as const) {
			const caller = settingsRouter.createCaller(
				callerContext(userId, org, role),
			);
			await expect(
				caller.updateAcmeEmail({ letsEncryptEmail: "forged@example.org" }),
			).rejects.toMatchObject({ code: "FORBIDDEN" });
			await expect(
				caller.updateServerIp({ serverIp: "203.0.113.250" }),
			).rejects.toMatchObject({ code: "FORBIDDEN" });
			await expect(
				caller.updateBuildsConcurrency({ buildsConcurrency: 99 }),
			).rejects.toMatchObject({ code: "FORBIDDEN" });
		}
		// Refused requests caused no mutation.
		const persisted = await getWebServerSettings();
		expect(persisted?.letsEncryptEmail).toBe("ops@example.org");
		expect(persisted?.serverIp).toBe("198.51.100.11");
		expect(persisted?.buildsConcurrency).toBe(3);
	});

	it("never exposes Web Server secrets in read, mutation or diagnostic responses", async () => {
		const memberCaller = settingsRouter.createCaller(
			callerContext(IDS.orgAMember, IDS.orgA, "member"),
		);
		const dto = await memberCaller.getWebServerSettings();
		const serialized = JSON.stringify(dto);
		expect(serialized).not.toContain(IDS.sshSecret);
		expect(serialized).not.toContain(IDS.monitoringSecret);
		expect(dto).toMatchObject({
			sshKeyConfigured: true,
			monitoringTokenConfigured: true,
		});
		expect(
			(dto?.metricsConfig as { server?: { token?: string } } | null)?.server
				?.token,
		).toBe("");

		const instanceAdmin = settingsRouter.createCaller(
			callerContext(IDS.instanceAdmin, IDS.orgA, "member", true),
		);
		const updated = await instanceAdmin.updateServerIp({
			serverIp: "198.51.100.20",
		});
		expect(JSON.stringify(updated)).not.toContain(IDS.sshSecret);
		expect(JSON.stringify(updated)).not.toContain(IDS.monitoringSecret);
		const diagnostics = await instanceAdmin.getControlPlaneRuntime();
		expect(JSON.stringify(diagnostics)).not.toContain(IDS.sshSecret);
		expect(JSON.stringify(diagnostics)).not.toContain(IDS.monitoringSecret);
	});

	it("authorizes remote server operations by organization and rejects before any mutation", async () => {
		const orgBAdmin = settingsRouter.createCaller(
			callerContext(IDS.orgBAdmin, IDS.orgB, "admin"),
		);
		// Organization B admin cannot act on organization A's server.
		await expect(
			orgBAdmin.updateDockerCleanup({
				serverId: IDS.serverA,
				enableDockerCleanup: false,
			}),
		).rejects.toMatchObject({ code: "FORBIDDEN" });
		const serverAAfter = await db.query.server.findFirst({
			where: eq(server.serverId, IDS.serverA),
		});
		expect(serverAAfter?.enableDockerCleanup).toBe(true);

		// Organization admin can manage its own remote server.
		await expect(
			orgBAdmin.updateDockerCleanup({
				serverId: IDS.serverB,
				enableDockerCleanup: false,
			}),
		).resolves.toBe(true);
		const serverBAfter = await db.query.server.findFirst({
			where: eq(server.serverId, IDS.serverB),
		});
		expect(serverBAfter?.enableDockerCleanup).toBe(false);

		// Local instance operations still require instance-level access.
		await expect(
			orgBAdmin.updateDockerCleanup({ enableDockerCleanup: false }),
		).rejects.toMatchObject({ code: "FORBIDDEN" });
		expect((await getWebServerSettings())?.enableDockerCleanup).toBe(true);
	});

	it("rejects custom roles attempting instance-level escalation", async () => {
		const custom = settingsRouter.createCaller(
			callerContext(IDS.orgACustom, IDS.orgA, "superadmin"),
		);
		await expect(
			custom.updateAcmeEmail({ letsEncryptEmail: "escalated@example.org" }),
		).rejects.toMatchObject({ code: "FORBIDDEN" });
		await expect(
			custom.updateTraefikConfig({ traefikConfig: "entryPoints: {}\n" }),
		).rejects.toMatchObject({ code: "FORBIDDEN" });
		await expect(custom.getControlPlaneRuntime()).rejects.toMatchObject({
			code: "FORBIDDEN",
		});
	});
});
