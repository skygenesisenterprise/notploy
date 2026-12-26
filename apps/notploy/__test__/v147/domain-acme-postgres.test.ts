import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@notploy/server/db", async (importOriginal) => await importOriginal());

const mocks = vi.hoisted(() => ({
	remoteConfig: `entryPoints:
  web:
    address: ":80"
  websecure:
    address: ":443"
certificatesResolvers:
  letsencrypt:
    acme:
      email: remote@example.org
      storage: /acme/acme.json
      httpChallenge:
        entryPoint: web
`,
	execRemote: vi.fn(),
	execLocal: vi.fn(),
}));

vi.mock("@notploy/server/utils/process/execAsync", async (importOriginal) => {
	const actual = await importOriginal<any>();
	return {
		...actual,
		execAsyncRemote: mocks.execRemote,
		execAsync: mocks.execLocal,
	};
});

vi.mock("@notploy/server/utils/dns/resolution", async (importOriginal) => {
	const actual = await importOriginal<any>();
	return {
		...actual,
		networkContext: vi.fn(async (hostname: string) => ({
			hostname,
			valid: true,
			registrableDomain: "example.com",
			publicCertificateEligible: true,
			publicDns: { status: "NOERROR", addresses: ["93.184.216.34"] },
			privateDns: { status: "NOERROR", addresses: ["93.184.216.34"] },
			detectedContext: "public",
			publicDnsSource: "PUBLIC",
			privateDnsSource: "SYSTEM",
			publicDnsConfidence: "verified",
			privateDnsConfidence: "unverified",
		})),
	};
});

import { db } from "@notploy/server/db";
import {
	compose,
	domains,
	environments,
	member,
	organization,
	projects,
	server,
	user,
	webServerSettings,
} from "@notploy/server/db/schema";
import { domainRouter } from "@/server/api/routers/domain";

const suite = process.env.NOTPLOY_TEST_DATABASE_URL ? describe : describe.skip;

const USER_ID = "v147-user";
const ORG_ID = "v147-org";
const PROJECT_ID = "v147-project";
const ENV_ID = "v147-env";
const LOCAL_COMPOSE = "v147-compose-local";
const REMOTE_COMPOSE = "v147-compose-remote";
const REMOTE_SERVER = "v147-remote-server";

const configPath = process.env.NOTPLOY_CONFIG_PATH!;

const writeLocalTraefik = () => {
	mkdirSync(path.join(configPath, "traefik"), { recursive: true });
	writeFileSync(
		path.join(configPath, "traefik", "traefik.yml"),
		`entryPoints:
  web:
    address: ":80"
  websecure:
    address: ":443"
certificatesResolvers:
  letsencrypt:
    acme:
      email: ops@example.org
      storage: /acme/acme.json
      httpChallenge:
        entryPoint: web
`,
	);
};

const caller = () =>
	domainRouter.createCaller({
		user: {
			id: USER_ID,
			email: "admin@example.org",
			role: "owner",
			ownerId: ORG_ID,
		},
		session: {
			id: "v147-session",
			userId: USER_ID,
			activeOrganizationId: ORG_ID,
		},
		db,
		req: {} as never,
		res: {} as never,
	} as never);

beforeEach(async () => {
	vi.stubEnv("NOTPLOY_HTTP01", "verified");
	writeLocalTraefik();
	mocks.execRemote.mockImplementation(async (_serverId: string, command: string) => {
		if (command.includes("traefik.yml")) {
			return { stdout: mocks.remoteConfig, stderr: "" };
		}
		return { stdout: "", stderr: "" };
	});
	mocks.execLocal.mockResolvedValue({ stdout: "", stderr: "" });

	// Isolated throwaway database: reset the fixture tables between scenarios.
	await db.delete(domains);
	await db.delete(compose);
	await db.delete(environments);
	await db.delete(projects);
	await db.delete(server);
	await db.delete(member);
	await db.delete(organization);
	await db.delete(user);
	await db.delete(webServerSettings);

	await db.insert(user).values({
		id: USER_ID,
		email: "admin@example.org",
		emailVerified: true,
		updatedAt: new Date(),
	});
	await db.insert(organization).values({
		id: ORG_ID,
		name: "v147 org",
		slug: "v147-org",
		createdAt: new Date(),
		ownerId: USER_ID,
	});
	await db.insert(member).values({
		id: "v147-member",
		organizationId: ORG_ID,
		userId: USER_ID,
		role: "owner",
		createdAt: new Date(),
	});
	await db.insert(projects).values({
		projectId: PROJECT_ID,
		name: "v147 project",
		organizationId: ORG_ID,
	});
	await db.insert(environments).values({
		environmentId: ENV_ID,
		name: "production",
		projectId: PROJECT_ID,
		isDefault: true,
	});
	await db.insert(server).values({
		serverId: REMOTE_SERVER,
		name: "remote-v147",
		ipAddress: "203.0.113.50",
		port: 22,
		createdAt: new Date().toISOString(),
		organizationId: ORG_ID,
	});
	await db.insert(compose).values({
		composeId: LOCAL_COMPOSE,
		name: "local-compose",
		environmentId: ENV_ID,
		serverId: null,
	});
	await db.insert(compose).values({
		composeId: REMOTE_COMPOSE,
		name: "remote-compose",
		environmentId: ENV_ID,
		serverId: REMOTE_SERVER,
	});
	// Multiple Web Server rows include a legacy empty record. ACME resolution
	// must find the valid persisted configuration through the real DB query.
	await db.insert(webServerSettings).values([
		{ id: "v147-ws-empty", letsEncryptEmail: "", serverIp: "10.10.10.164" },
		{ id: "v147-ws-valid", letsEncryptEmail: "ops@example.org", serverIp: "10.10.10.164" },
	]);
});

suite("v1.4.7 real tRPC + PostgreSQL domain/ACME integration", () => {
	it("creates and updates local and remote Compose domains without HTTP 412", async () => {
		const api = caller();

		const created = await api.create({
			host: "app.example.com",
			composeId: LOCAL_COMPOSE,
			domainType: "compose",
			https: true,
			certificateType: "letsencrypt",
			port: 3000,
			serviceName: "web",
		});

		expect(created.tlsPlan).toMatchObject({
			strategy: "traefik-http-01",
			hostname: "app.example.com",
			serverId: null,
			organizationId: ORG_ID,
			renewalOwner: "traefik-acme",
			redeployRequired: true,
		});

		const persisted = await db.query.domains.findFirst({
			where: eq(domains.domainId, created.domainId),
		});
		expect(persisted?.tlsPlan).toMatchObject({
			strategy: "traefik-http-01",
			hostname: "app.example.com",
			serverId: null,
			redeployRequired: true,
		});

		const updated = await api.update({
			domainId: created.domainId,
			host: "app-updated.example.com",
		});
		expect(updated.tlsPlan).toMatchObject({
			strategy: "traefik-http-01",
			hostname: "app-updated.example.com",
			serverId: null,
			redeployRequired: true,
		});

		// Simulate an API restart: a new caller reads persisted state from DB.
		const restarted = caller();
		const afterRestart = await restarted.one({ domainId: created.domainId });
		expect(afterRestart).toMatchObject({
			host: "app-updated.example.com",
			tlsPlan: expect.objectContaining({
				strategy: "traefik-http-01",
				hostname: "app-updated.example.com",
				redeployRequired: true,
			}),
		});

		// Remote Compose target: effective ACME config comes from the remote
		// Traefik static configuration, not from the Control Plane instance.
		const remote = await api.create({
			host: "remote-app.example.com",
			composeId: REMOTE_COMPOSE,
			domainType: "compose",
			https: true,
			certificateType: "letsencrypt",
			port: 8080,
			serviceName: "web",
		});
		expect(remote.tlsPlan).toMatchObject({
			strategy: "traefik-http-01",
			hostname: "remote-app.example.com",
			serverId: REMOTE_SERVER,
			organizationId: ORG_ID,
			redeployRequired: true,
		});
		expect(
			mocks.execRemote.mock.calls.some(
				([serverId, command]) =>
					serverId === REMOTE_SERVER &&
					String(command).includes("traefik.yml"),
			),
		).toBe(true);

		const persistedRemote = await db.query.domains.findFirst({
			where: eq(domains.domainId, remote.domainId),
		});
		expect(persistedRemote?.tlsPlan).toMatchObject({
			hostname: "remote-app.example.com",
			serverId: REMOTE_SERVER,
			redeployRequired: true,
		});

		// Example emails never leak into persisted plans or API responses.
		expect(JSON.stringify({ created, updated, remote })).not.toContain(
			"ops@example.org",
		);
	});
});
