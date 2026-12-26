import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { domainRouter } from "@/server/api/routers/domain";

const mocks = vi.hoisted(() => ({
	permission: vi.fn(),
	audit: vi.fn(),
	syncInternal: vi.fn(),
	webSettings: vi.fn(),
	composeFind: vi.fn(),
	appFind: vi.fn(),
	serverFind: vi.fn(),
	certFindMany: vi.fn(),
	getStaticConfig: vi.fn(),
	validateRouting: vi.fn(),
	failedHttp: vi.fn(),
	networkContext: vi.fn(),
	insertValues: vi.fn(),
	remoteConfig: vi.fn(),
}));

vi.mock("@/server/api/root", () => ({}));
vi.mock("@notploy/server/lib/auth", () => ({}));
vi.mock("@/server/queues/queueSetup", () => ({}));
vi.mock("@/server/api/utils/audit", () => ({ audit: mocks.audit }));
vi.mock("@notploy/server/services/permission", () => ({
	checkServicePermissionAndAccess: mocks.permission,
}));
vi.mock("@notploy/server/utils/process/execAsync", () => ({
	execAsync: vi.fn(async () => ({ stdout: "", stderr: "" })),
	execAsyncRemote: vi.fn(async () => ({ stdout: mocks.remoteConfig(), stderr: "" })),
	writeFileRemote: vi.fn(),
}));
vi.mock("@notploy/server/db", async (load) => {
	const actual = await load<any>();
	return {
		...actual,
		db: {
			query: {
				webServerSettings: { findFirst: mocks.webSettings },
				applications: { findFirst: mocks.appFind },
				compose: { findFirst: mocks.composeFind },
				server: { findFirst: mocks.serverFind },
				certificates: { findMany: mocks.certFindMany },
				previewDeployments: { findFirst: vi.fn() },
				forwardAuthSettings: { findMany: vi.fn() },
				domains: { findMany: vi.fn(async () => []) },
				organization: { findFirst: vi.fn(), findMany: vi.fn() },
				member: { findMany: vi.fn(async () => []) },
			},
			transaction: async (callback: (tx: any) => Promise<unknown>) =>
				callback({
					insert: () => ({
						values: (value: any) => ({
							returning: async () => {
								mocks.insertValues(value);
								return [{ domainId: "domain-1", ...value }];
							},
						}),
					}),
				}),
			update: vi.fn(),
			select: vi.fn(),
			execute: vi.fn(),
		},
	};
});
vi.mock("@notploy/server/services/traefik-runtime", async (load) => {
	const actual = await load<any>();
	return {
		...actual,
		validateTraefikRoutingConfig: mocks.validateRouting,
		failedHttpAuthorization: mocks.failedHttp,
		readAcmeCertificates: vi.fn(async () => ({
			certificates: [],
			errors: [],
		})),
		getTraefikAcmeResolvers: vi.fn(() => []),
	};
});
vi.mock("@notploy/server/utils/dns/resolution", async (load) => {
	const actual = await load<any>();
	return { ...actual, networkContext: mocks.networkContext };
});
vi.mock("@notploy/server", async (load) => {
	const actual = await load<any>();
	return { ...actual, syncDomainToInternalDns: mocks.syncInternal };
});

const caller = () =>
	domainRouter.createCaller({
		session: { activeOrganizationId: "org" },
		user: { role: "admin" },
	} as never);

const configYaml = (email?: string) =>
	`certificatesResolvers:\n  letsencrypt:\n    acme:\n${
		email ? `      email: ${email}\n` : ""
	}      httpChallenge:\n        entryPoint: web\n`;

let configRoot: string;

beforeEach(() => {
	vi.resetAllMocks();
	configRoot = mkdtempSync(join(tmpdir(), "np-domain-create-"));
	vi.stubEnv("NOTPLOY_CONFIG_PATH", configRoot);
	mkdirSync(join(configRoot, "traefik"));
	writeFileSync(join(configRoot, "traefik", "traefik.yml"), configYaml());
	vi.stubEnv("NOTPLOY_PUBLIC_DNS", "8.8.8.8");
	vi.stubEnv("NOTPLOY_HTTP01", "verified");
	mocks.webSettings.mockResolvedValue({ letsEncryptEmail: "ops@example.org" });
	mocks.remoteConfig.mockReturnValue(configYaml("remote@example.org"));
	mocks.validateRouting.mockResolvedValue({ ok: true, issues: [] });
	mocks.failedHttp.mockResolvedValue(false);
	mocks.certFindMany.mockResolvedValue([]);
	mocks.serverFind.mockResolvedValue({ organizationId: "org" });
	mocks.syncInternal.mockResolvedValue({ status: "no-provider" });
	mocks.networkContext.mockResolvedValue({
		hostname: "app.example.com",
		valid: true,
		registrableDomain: "example.com",
		publicCertificateEligible: true,
		publicDns: {
			status: "NOERROR",
			addresses: ["8.8.8.8"],
			source: "PUBLIC",
			confidence: "verified",
		},
		privateDns: {
			status: "NOERROR",
			addresses: ["8.8.8.8"],
			source: "SYSTEM",
			confidence: "unverified",
		},
		detectedContext: "public",
		publicDnsSource: "PUBLIC",
		privateDnsSource: "SYSTEM",
		publicDnsConfidence: "verified",
		privateDnsConfidence: "unverified",
	});
});

afterEach(() => {
	vi.unstubAllEnvs();
	rmSync(configRoot, { recursive: true, force: true });
});

const input = {
	host: "app.example.com",
	composeId: "compose-1",
	https: true,
	certificateType: "letsencrypt" as const,
	serviceName: "web",
	domainType: "compose" as const,
};

describe("Compose domain creation tRPC procedure (v1.4.6)", () => {
	it("creates a local Compose domain with the stored instance ACME email", async () => {
		mocks.composeFind.mockResolvedValue({
			serverId: null,
			environment: { project: { organizationId: "org" } },
		});
		const result = await caller().create(input);
		expect(result.tlsPlan).toMatchObject({
			strategy: "traefik-http-01",
			organizationId: "org",
			serverId: null,
		});
		expect(mocks.webSettings).toHaveBeenCalled();
		expect(mocks.permission).toHaveBeenCalledWith(expect.anything(), "compose-1", {
			domain: ["create"],
		});
	});

	it("creates a remote Compose domain using the remote Traefik email", async () => {
		mocks.composeFind.mockResolvedValue({
			serverId: "remote-1",
			environment: { project: { organizationId: "org" } },
		});
		const result = await caller().create(input);
		expect(result.tlsPlan).toMatchObject({
			strategy: "traefik-http-01",
			organizationId: "org",
			serverId: "remote-1",
		});
		expect(mocks.webSettings).not.toHaveBeenCalled();
	});

	it("does not return HTTP 412 (ACME email missing) when the instance email is configured", async () => {
		mocks.composeFind.mockResolvedValue({
			serverId: null,
			environment: { project: { organizationId: "org" } },
		});
		await expect(caller().create(input)).resolves.toMatchObject({
			host: "app.example.com",
		});
	});
});
