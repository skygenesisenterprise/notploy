import crypto from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { createTRPCClient, httpLink } from "@trpc/client";
import { createHTTPServer } from "@trpc/server/adapters/standalone";
import superjson from "superjson";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@notploy/server/db", async (importOriginal) => await importOriginal());

const REMOTE_WITH_EMAIL = `entryPoints:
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
`;
const REMOTE_WITHOUT_EMAIL = `entryPoints:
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
`;

const mocks = vi.hoisted(() => ({
	remoteConfig: "",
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

const MOCK_NETWORK = {
	status: "NOERROR" as const,
	addresses: ["93.184.216.34"],
};

// This suite validates the real PostgreSQL + tRPC domain/ACME path. External
// network operations (public IP detection, DNS resolver probes, DNS views,
// TLS handshakes) are not under test and can block for seconds on restricted
// CI runners. Keep them deterministic and local so the scenario cannot time
// out because of unrelated network latency.
vi.mock("@notploy/server/wss/utils", async (importOriginal) => {
	const actual = await importOriginal<any>();
	return {
		...actual,
		getPublicIpWithFallback: vi.fn(async () => "93.184.216.34"),
	};
});

vi.mock("@notploy/server/services/tls-verification", async (importOriginal) => {
	const actual = await importOriginal<any>();
	return {
		...actual,
		buildTlsVerificationContext: vi.fn(async () => {
			throw new Error("NO_AUTHORIZED_ENDPOINT_IN_TEST");
		}),
	};
});

vi.mock("@notploy/server/utils/tls/runtime-probe", async (importOriginal) => {
	const actual = await importOriginal<any>();
	return {
		...actual,
		probeTlsEndpoint: vi.fn(async (options: { hostname?: string; port?: number }) => ({
			hostname: options?.hostname ?? "",
			port: options?.port ?? 443,
			state: "FAILED",
			ok: false,
			checkedAt: new Date().toISOString(),
			address: null,
			protocol: null,
			cipher: null,
			certificate: null,
			trust: null,
			fingerprintMatched: null,
			issues: [],
			latencyMs: 0,
		})),
	};
});

vi.mock("@notploy/server/services/traefik-runtime", async (importOriginal) => {
	const actual = await importOriginal<any>();
	return {
		...actual,
		getTraefikRuntimeOverview: vi.fn(async () => ({
			status: "unavailable",
			version: null,
			message: "test runtime unavailable",
			entryPoints: [],
			routers: [],
			services: [],
			middlewares: [],
			issues: [],
			acmeResolvers: [],
			certificates: [],
			certificateErrors: [],
			configFileCount: 0,
			configFileLimitReached: false,
			configParseErrors: 0,
			runtimeAvailable: false,
			checkedAt: new Date().toISOString(),
		})),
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
			publicDns: MOCK_NETWORK,
			privateDns: MOCK_NETWORK,
			detectedContext: "public",
			publicDnsSource: "PUBLIC",
			privateDnsSource: "SYSTEM",
			publicDnsConfidence: "verified",
			privateDnsConfidence: "unverified",
		})),
		diagnoseDomainResolution: vi.fn(async (hostname: string) => ({
			hostname,
			public: MOCK_NETWORK,
			private: MOCK_NETWORK,
			publicSource: "PUBLIC",
			privateSource: "SYSTEM",
			detectedContext: "public",
		})),
		diagnoseDnsResolvers: vi.fn(async () => [
			{ name: "public", configured: false, status: "unconfigured" },
			{ name: "private", configured: false, status: "unconfigured" },
			{ name: "upstream", configured: false, status: "unconfigured" },
			{ name: "acme", configured: false, status: "valid", detail: "Let's Encrypt production" },
			{ name: "http01", configured: true, status: "valid" },
			{ name: "dns01Hosts", configured: false, status: "valid" },
		]),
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
	serverPortAllocation,
	user,
	webServerSettings,
} from "@notploy/server/db/schema";
import { domainRouter } from "@/server/api/routers/domain";
import { createTRPCRouter } from "@/server/api/trpc";
import { resolveAcmeEmail } from "@notploy/server/services/acme-config";
import { getWebServerSettings } from "@notploy/server/services/web-server-settings";

const suite = process.env.NOTPLOY_TEST_DATABASE_URL ? describe : describe.skip;

const USER_ID = "v147-user";
const ORG_ID = "v147-org";
const PROJECT_ID = "v147-project";
const ENV_ID = "v147-env";
const LOCAL_COMPOSE = "v147-compose-local";
const REMOTE_COMPOSE = "v147-compose-remote";
const REMOTE_SERVER = "v147-remote-server";

const configPath = process.env.NOTPLOY_CONFIG_PATH!;

const writeLocalTraefik = (email?: string | null) => {
	mkdirSync(path.join(configPath, "traefik"), { recursive: true });
	mkdirSync(path.join(configPath, "traefik", "dynamic"), { recursive: true });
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
${email ? `      email: ${email}\n` : ""}      storage: /acme/acme.json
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
	vi.clearAllMocks();
	vi.stubEnv("NOTPLOY_HTTP01", "verified");
	vi.stubEnv("NOTPLOY_REMOTE_ACME_INHERITANCE", "");
	mocks.remoteConfig = REMOTE_WITH_EMAIL;
	// Scenario A fixture: Traefik has no ACME email configured. The effective
	// email must come from PostgreSQL, not from a static fallback.
	writeLocalTraefik();
	mocks.writeRemote.mockImplementation(
		async (_serverId: string, _file: string, content: string) => {
			mocks.remoteConfig = content;
		},
	);
	mocks.execRemote.mockImplementation(async (_serverId: string, command: string) => {
		if (command.includes("sha256sum")) {
			return {
				stdout: `${crypto.createHash("sha256").update(mocks.remoteConfig).digest("hex")}  /etc/traefik/traefik.yml`,
				stderr: "",
			};
		}
		if (command.includes("traefik.yml")) {
			return { stdout: mocks.remoteConfig, stderr: "" };
		}
		return { stdout: "", stderr: "" };
	});
	mocks.execLocal.mockResolvedValue({ stdout: "", stderr: "" });

	// Isolated throwaway database: reset the fixture tables between scenarios.
	await db.delete(serverPortAllocation);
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
		privateRoutingAddress: "10.10.10.20",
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

afterEach(() => {
	vi.unstubAllEnvs();
});

suite("v1.4.7 real tRPC + PostgreSQL domain/ACME integration", () => {
	it("creates and updates local and remote Compose domains without HTTP 412", async () => {
		const api = caller();

		// Scenario A: payload without an email (null / empty) must resolve from DB.
		const created = await api.create({
			host: "app.example.com",
			composeId: LOCAL_COMPOSE,
			domainType: "compose",
			https: true,
			certificateType: "letsencrypt",
			port: 3000,
			serviceName: "web",
			letsEncryptEmail: null,
		} as never);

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
			letsEncryptEmail: "",
		} as never);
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

		// The workload hosts the service; the primary owns routing and TLS.
		mocks.remoteConfig = REMOTE_WITHOUT_EMAIL;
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
			ingressServerId: null,
			organizationId: ORG_ID,
			redeployRequired: true,
		});
		expect(
			mocks.execRemote.mock.calls.some(
				([serverId, command]) =>
					serverId === REMOTE_SERVER &&
					String(command).includes("traefik.yml"),
			),
		).toBe(false);
		expect(mocks.writeRemote).not.toHaveBeenCalled();

		const persistedRemote = await db.query.domains.findFirst({
			where: eq(domains.domainId, remote.domainId),
		});
		expect(persistedRemote).toMatchObject({
			composeId: REMOTE_COMPOSE,
			serviceName: "web",
			port: 8080,
		});
		expect(persistedRemote?.tlsPlan).toMatchObject({
			hostname: "remote-app.example.com",
			serverId: REMOTE_SERVER,
			ingressServerId: null,
			redeployRequired: true,
		});
		const changed = await api.update({
			domainId: remote.domainId,
			host: remote.host,
			serviceName: "api",
			port: 9000,
		});
		expect(changed).toMatchObject({
			composeId: REMOTE_COMPOSE,
			serviceName: "api",
			port: 9000,
			tlsPlan: { serverId: REMOTE_SERVER, ingressServerId: null, redeployRequired: true },
		});

		// Example emails never leak into persisted plans or API responses.
		expect(JSON.stringify({ created, updated, remote })).not.toContain(
			"ops@example.org",
		);
	});

	it("Scenario B: conflicting rows use the documented canonical priority with an explicit diagnostic", async () => {
		await db.delete(webServerSettings);
		await db.insert(webServerSettings).values([
			{
				id: "ws-one",
				letsEncryptEmail: "one@example.org",
				serverIp: "10.10.10.164",
				createdAt: new Date("2026-01-01T00:00:00Z"),
				updatedAt: new Date("2026-01-01T00:00:00Z"),
			},
			{
				id: "ws-two",
				letsEncryptEmail: "two@example.org",
				serverIp: "10.10.10.164",
				createdAt: new Date("2026-01-02T00:00:00Z"),
				updatedAt: new Date("2026-02-01T00:00:00Z"),
			},
		]);
		writeLocalTraefik("two@example.org");
		const api = caller();
		const created = await api.create({
			host: "canonical.example.com",
			composeId: LOCAL_COMPOSE,
			domainType: "compose",
			https: true,
			certificateType: "letsencrypt",
			port: 3000,
			serviceName: "web",
		});
		expect(created.tlsPlan).toMatchObject({
			strategy: "traefik-http-01",
			hostname: "canonical.example.com",
		});

		const resolved = await resolveAcmeEmail(null);
		expect(resolved).toMatchObject({
			state: "conflicting",
			email: "two@example.org",
		});
		expect(resolved.message).toContain("Multiple Web Server configurations");

		// Pointing Traefik at the older conflicting row must be an explicit
		// conflict, not a silent fallback to the first valid row.
		writeLocalTraefik("one@example.org");
		await expect(
			api.update({
				domainId: created.domainId,
				host: "canonical-updated.example.com",
			}),
		).rejects.toMatchObject({
			code: "CONFLICT",
		});

		const diagnose = await api.diagnoseDomain({ domainId: created.domainId });
		expect(diagnose.acmeConfig).toMatchObject({
			state: "conflicting",
			source: "database",
		});
		expect(diagnose.acmeConfig?.message).toContain("Multiple Web Server configurations");
	});

	it("Scenario C: no email anywhere returns HTTP 412-equivalent with a usable diagnostic", async () => {
		await db.delete(webServerSettings);
		await db.insert(webServerSettings).values({
			id: "ws-empty-only",
			letsEncryptEmail: "",
			serverIp: "10.10.10.164",
		});
		writeLocalTraefik();
		let message = "";
		try {
			await caller().create({
				host: "missing-email.example.com",
				composeId: LOCAL_COMPOSE,
				domainType: "compose",
				https: true,
				certificateType: "letsencrypt",
				port: 3000,
				serviceName: "web",
			});
		} catch (error) {
			message = error instanceof Error ? error.message : String(error);
			expect(error).toMatchObject({ code: "PRECONDITION_FAILED" });
		}
		expect(message).toContain("ACME contact email is not configured");
		expect(message).toContain("target=local");
		expect(message).toContain("state=missing");
		expect(message).toContain("instance-settings:ws-empty-only");
	});

	it("Scenario C (real HTTP tRPC transport): returns HTTP 412 with diagnostic", async () => {
		await db.delete(webServerSettings);
		await db.insert(webServerSettings).values({
			id: "ws-http-empty",
			letsEncryptEmail: "",
			serverIp: "10.10.10.164",
		});
		writeLocalTraefik();
		const httpRouter = createTRPCRouter({ domain: domainRouter });
		const server = createHTTPServer({
			router: httpRouter,
			createContext: () =>
				({
					user: {
						id: USER_ID,
						email: "admin@example.org",
						role: "owner",
						ownerId: ORG_ID,
					},
					session: {
						id: "v147-session-http",
						userId: USER_ID,
						activeOrganizationId: ORG_ID,
					},
					db,
					req: {} as never,
					res: {} as never,
				}) as never,
		});
		await new Promise<void>((resolve, reject) => {
			server.once("error", reject);
			server.listen(0, "127.0.0.1", () => resolve());
		});
		try {
			const port = (server.address() as AddressInfo).port;
			const client: any = createTRPCClient<any>({
				links: [
					httpLink({
						url: `http://127.0.0.1:${port}`,
						transformer: superjson,
					}),
				],
			});
			let caught: any;
			try {
				await client.domain.create.mutate({
					host: "http-412.example.com",
					composeId: LOCAL_COMPOSE,
					domainType: "compose",
					https: true,
					certificateType: "letsencrypt",
					port: 3000,
					serviceName: "web",
				});
			} catch (error) {
				caught = error;
			}
			expect(caught).toBeTruthy();
			expect(caught?.data?.httpStatus).toBe(412);
			expect(caught?.data?.code).toBe("PRECONDITION_FAILED");
			expect(String(caught?.message ?? caught)).toContain(
				"ACME contact email is not configured",
			);
		} finally {
			await new Promise<void>((resolve) => server.close(() => resolve()));
		}
	});

	it("Scenario D: distributed Swarm stays isolated, inherits only explicitly, and never inherits when unavailable", async () => {
		await db.update(compose).set({ composeType: "stack" })
			.where(eq(compose.composeId, REMOTE_COMPOSE));
		const api = caller();
		// Remote Traefik has no email and inheritance is disabled by default.
		mocks.remoteConfig = REMOTE_WITHOUT_EMAIL;
		await expect(
			api.create({
				host: "remote-isolated.example.com",
				composeId: REMOTE_COMPOSE,
				domainType: "compose",
				https: true,
				certificateType: "letsencrypt",
				port: 8080,
				serviceName: "web",
			}),
		).rejects.toMatchObject({
			code: "PRECONDITION_FAILED",
			message: expect.stringContaining(`target=${REMOTE_SERVER}`),
		});

		// Explicit inheritance resolves the instance email for the remote server.
		vi.stubEnv("NOTPLOY_REMOTE_ACME_INHERITANCE", "instance");
		const inherited = await resolveAcmeEmail(
			REMOTE_SERVER,
			undefined,
			ORG_ID,
		);
		expect(inherited).toMatchObject({
			state: "configured",
			email: "ops@example.org",
			scope: "remote",
			provenance: "inherited-instance",
			inheritedFrom: "instance",
		});

		// When the remote Traefik configuration cannot actually be updated,
		// creation must fail with an explicit unsynchronized diagnostic.
		mocks.remoteConfig = REMOTE_WITHOUT_EMAIL;
		mocks.writeRemote.mockRejectedValueOnce(new Error("REMOTE_WRITE_FAILED"));
		await expect(
			api.create({
				host: "remote-unsynced.example.com",
				composeId: REMOTE_COMPOSE,
				domainType: "compose",
				https: true,
				certificateType: "letsencrypt",
				port: 8080,
				serviceName: "web",
			}),
		).rejects.toMatchObject({
			code: "PRECONDITION_FAILED",
			message: expect.stringContaining("remote Traefik ACME configuration"),
		});

		// Unreadable remote server: inheritance fails closed.
		mocks.execRemote.mockRejectedValue(new Error("SSH_UNREACHABLE"));
		const unavailable = await resolveAcmeEmail(
			REMOTE_SERVER,
			undefined,
			ORG_ID,
		);
		expect(unavailable.state).toBe("missing");
		expect(unavailable.sources).toContain("remote-policy:inheritance-unavailable");

		// Cross-organization isolation: same ACME mechanism, server owned by
		// another organization must not be used as local or inheritable.
		await db.insert(organization).values({
			id: "other-org",
			name: "other org",
			slug: "other-org",
			createdAt: new Date(),
			ownerId: USER_ID,
		});
		await db
			.update(server)
			.set({ organizationId: "other-org" })
			.where(eq(server.serverId, REMOTE_SERVER));
		const foreign = await resolveAcmeEmail(
			REMOTE_SERVER,
			undefined,
			ORG_ID,
		);
		expect(foreign.sources).toContain(
			`server:${REMOTE_SERVER}:organization-mismatch`,
		);
		expect(foreign.email).toBeNull();
	});

	it("Scenario E: legacy dashboard configuration is recovered without deleting data or inventing a plan", async () => {
		await db.delete(webServerSettings);
		await db.insert(webServerSettings).values({
			id: "legacy-dashboard",
			host: "panel.example.test",
			serverIp: "10.0.0.9",
			https: true,
			certificateType: "letsencrypt",
			letsEncryptEmail: "ops@example.org",
			tlsPlan: null,
		});
		writeLocalTraefik("ops@example.org");
		const recovered = await getWebServerSettings();
		expect(recovered).toMatchObject({
			id: "legacy-dashboard",
			host: "panel.example.test",
			serverIp: "10.0.0.9",
			https: true,
			certificateType: "letsencrypt",
			letsEncryptEmail: "ops@example.org",
		});
		// Missing legacy plan stays missing until reconciliation; the row is
		// recovered in place and no historical record is removed.
		expect((recovered as { tlsPlan?: unknown })?.tlsPlan ?? null).toBeNull();
		const rows = await db.query.webServerSettings.findMany();
		expect(rows.map((row) => row.id)).toContain("legacy-dashboard");
		await expect(resolveAcmeEmail(null)).resolves.toMatchObject({
			state: "configured",
			targetServerId: null,
		});
	});
});
