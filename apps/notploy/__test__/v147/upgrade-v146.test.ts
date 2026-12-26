import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	rows: {} as Record<string, any>,
	webSettings: null as any,
	updates: [] as Array<{ table: string; value: any }>,
	challengeTarget: vi.fn(async () => ({
		name: "_acme-challenge.private.example.com",
		zone: "example.com",
		ns: ["ns.example.com"],
	})),
	hasProvider: vi.fn(async () => true),
	manageDomain: vi.fn(async () => undefined),
	deletes: vi.fn(),
}));

vi.mock("drizzle-orm", () => ({
	eq: (column: string, value: unknown) => ({ column, value }),
	and: (...conditions: unknown[]) => ({ conditions }),
	sql: (strings: TemplateStringsArray, ...values: unknown[]) => ({
		strings,
		values,
	}),
}));

vi.mock("@notploy/server/db", () => ({
	db: {
		query: {
			domains: {
				findMany: async () => Object.values(mocks.rows),
				findFirst: async (args: any) =>
					Object.values(mocks.rows).find(
						(row) => row.domainId === args?.where?.value,
					) ?? null,
			},
			compose: {
				findFirst: async () => ({
					serverId: null,
					environment: { project: { organizationId: "org-1" } },
				}),
			},
			applications: {
				findFirst: async () => ({
					serverId: null,
					environment: { project: { organizationId: "org-1" } },
				}),
			},
			server: {
				findFirst: async () => ({ organizationId: "org-1" }),
			},
			webServerSettings: {
				findFirst: async () => mocks.webSettings,
				findMany: async () => (mocks.webSettings ? [mocks.webSettings] : []),
			},
			forwardAuthSettings: { findMany: async () => [] },
			organization: {
				findMany: async () => [{ id: "org-1" }],
				findFirst: async () => ({ id: "org-1" }),
			},
			certificates: {
				findMany: async () => [],
				findFirst: async () => null,
			},
			previewDeployments: { findFirst: vi.fn() },
		},
		update: (table: any) => ({
			set: (value: any) => ({
				where: async (where: any) => {
					mocks.updates.push({ table: table.__name, value });
					if (table.__name === "domains") {
						const row = Object.values(mocks.rows).find(
							(candidate) => candidate.domainId === where.value,
						);
						if (row) row.tlsPlan = value.tlsPlan;
					}
					return [{}];
				},
			}),
		}),
		delete: mocks.deletes,
	},
	domains: {
		__name: "domains",
		domainId: "domainId",
		enabled: "enabled",
		domainType: "domainType",
		host: "host",
		https: "https",
		tlsPlan: "tlsPlan",
	},
	certificates: {
		__name: "certificates",
		certificateId: "certificateId",
		organizationId: "organizationId",
		certificatePath: "certificatePath",
	},
	forwardAuthSettings: {
		__name: "forwardAuthSettings",
		forwardAuthSettingsId: "forwardAuthSettingsId",
	},
	organization: { id: "id" },
	server: { serverId: "serverId", organizationId: "organizationId" },
	webServerSettings: { __name: "webServerSettings", id: "id" },
}));

vi.mock("@notploy/server/services/traefik-runtime", () => ({
	getStaticConfig: vi.fn(async () => ({
		config: {
			certificatesResolvers: {
				letsencrypt: {
					acme: {
						email: "ops@example.org",
						storage: "/acme/acme.json",
						httpChallenge: { entryPoint: "web" },
					},
				},
			},
		},
		raw: "",
		parseError: false,
	})),
	validateTraefikRoutingConfig: vi.fn(async () => ({ ok: true, issues: [] })),
	failedHttpAuthorization: vi.fn(async () => false),
	getTraefikAcmeResolvers: vi.fn(() => []),
	readAcmeCertificates: vi.fn(async () => ({ certificates: [], errors: [] })),
}));

vi.mock("@notploy/server/services/certificate-runtime", () => ({
	clearCertificateRuntimeCache: vi.fn(),
}));

vi.mock("@notploy/server/services/dns-challenge", () => ({
	challengeTarget: mocks.challengeTarget,
	hasDnsChallengeProvider: mocks.hasProvider,
}));

vi.mock("@notploy/server/services/certificate-assessment", () => ({
	assessTraefikCertificate: vi.fn(async () => ({
		presence: "absent",
		ownership: "none",
		validity: "none",
		renewalCapability: "none",
		issues: [],
		notBefore: null,
		notAfter: null,
	})),
}));

vi.mock("@notploy/server/services/web-server-settings", () => ({
	getWebServerSettings: vi.fn(async () => mocks.webSettings),
	recoverDashboardAssignment: vi.fn(async () => undefined),
}));

vi.mock("@notploy/server/services/domain", () => ({
	findDomainById: vi.fn(async (id: string) =>
		Object.values(mocks.rows).find((row) => row.domainId === id),
	),
}));

vi.mock("@notploy/server/services/application", () => ({
	findApplicationById: vi.fn(async (id: string) => ({
		applicationId: id,
		appName: `app-${id}`,
		serverId: null,
	})),
}));

vi.mock("@notploy/server/services/preview-deployment", () => ({
	findPreviewDeploymentById: vi.fn(),
}));

vi.mock("@notploy/server/utils/dns/resolution", async (load) => {
	const actual = await load<any>();
	return {
		...actual,
		networkContext: vi.fn(async (hostname: string) => ({
			hostname,
			valid: true,
			registrableDomain: "example.com",
			publicCertificateEligible: true,
			publicDns: { status: "NXDOMAIN", addresses: [] },
			privateDns: { status: "NOERROR", addresses: ["10.0.0.7"] },
			detectedContext: "private",
			publicDnsSource: "PUBLIC",
			privateDnsSource: "PRIVATE",
			publicDnsConfidence: "verified",
			privateDnsConfidence: "verified",
		})),
	};
});

vi.mock("@notploy/server/utils/traefik/lock", () => ({
	withTraefikLock: vi.fn(
		async (
			_key: unknown,
			callback: (lock: { assertOwned: () => Promise<void> }) => Promise<unknown>,
		) => callback({ assertOwned: async () => undefined }),
	),
}));

vi.mock("@notploy/server/services/acme-config", () => ({
	requireAcmeEmail: vi.fn(async () => "ops@example.org"),
	resolveAcmeEmail: vi.fn(async () => ({
		state: "configured",
		email: "ops@example.org",
		source: "database",
		databaseEmail: "ops@example.org",
		traefikEmail: "ops@example.org",
		sources: ["instance-settings:ws-1", "traefik-static:local"],
	})),
}));

vi.mock("@notploy/server/utils/traefik/web-server", () => ({
	updateServerTraefik: vi.fn(async () => undefined),
}));

vi.mock("@notploy/server/utils/traefik/forward-auth", () => ({
	manageForwardAuthDomain: vi.fn(async () => undefined),
}));

vi.mock("@notploy/server/utils/tls/certificate", async (load) => {
	const actual = await load<any>();
	return { ...actual, verifyChain: vi.fn(() => true) };
});

import { reconcileTlsPlans } from "@notploy/server/services/tls-plan";

beforeEach(() => {
	vi.clearAllMocks();
	mocks.updates.length = 0;
	mocks.webSettings = {
		id: "ws-1",
		host: "panel.example.com",
		https: false,
		certificateType: "none",
		letsEncryptEmail: "ops@example.org",
		tlsPlan: null,
	};
	mocks.rows = {
		"valid-native": {
			domainId: "valid-native",
			host: "valid.example.com",
			https: true,
			certificateType: "letsencrypt",
			customCertResolver: null,
			customEntrypoint: null,
			enabled: true,
			domainType: "application",
			applicationId: "app-valid",
			composeId: null,
			previewDeploymentId: null,
			tlsPlan: {
				strategy: "native-dns-01",
				organizationId: "org-1",
				serverId: null,
				hostname: "valid.example.com",
				renewalOwner: "native-acme",
				certificateId: "cert-valid",
				certificatePath: "native-valid",
			},
		},
		"custom-route": {
			domainId: "custom-route",
			host: "custom.example.com",
			https: true,
			certificateType: "custom",
			customCertResolver: "corp",
			customEntrypoint: null,
			enabled: true,
			domainType: "application",
			applicationId: "app-custom",
			composeId: null,
			previewDeploymentId: null,
			tlsPlan: null,
		},
		"blocked-compose": {
			domainId: "blocked-compose",
			host: "private.example.com",
			https: true,
			certificateType: "letsencrypt",
			customCertResolver: null,
			customEntrypoint: null,
			enabled: true,
			domainType: "compose",
			applicationId: null,
			composeId: "comp-1",
			previewDeploymentId: null,
			tlsPlan: {
				strategy: "native-dns-01",
				organizationId: "org-1",
				serverId: null,
				hostname: "private.example.com",
				renewalOwner: "native-acme",
				recoveryBlockedCode: "DNS_CHALLENGE_PROVIDER_REQUIRED",
			},
		},
	};
});

describe("v1.4.6 to v1.4.7 upgrade reconciliation", () => {

	it("preserves valid native and custom routes, then recovers the blocked waiting route", async () => {
		const plans = await reconcileTlsPlans();

		expect(mocks.deletes).not.toHaveBeenCalled();
		expect(mocks.rows["valid-native"].tlsPlan).toMatchObject({
			strategy: "native-dns-01",
			certificateId: "cert-valid",
		});
		expect(mocks.rows["custom-route"]).toMatchObject({
			certificateType: "custom",
			customCertResolver: "corp",
			tlsPlan: null,
		});
		expect(mocks.rows["blocked-compose"].tlsPlan).toMatchObject({
			strategy: "native-dns-01",
			renewalOwner: "native-acme",
			redeployRequired: true,
		});
		expect(
			mocks.rows["blocked-compose"].tlsPlan.recoveryBlockedCode ?? null,
		).toBeNull();
		expect(mocks.challengeTarget).toHaveBeenCalledTimes(1);
		expect(plans.some((plan: any) => plan.hostname === "valid.example.com")).toBe(
			true,
		);
		expect(
			plans.some((plan: any) => plan.hostname === "private.example.com"),
		).toBe(true);
		expect(mocks.manageDomain).not.toHaveBeenCalled();

		// Repeated reconciliation is idempotent and creates no duplicate request.
		await reconcileTlsPlans();
		expect(mocks.challengeTarget).toHaveBeenCalledTimes(1);
		expect(mocks.deletes).not.toHaveBeenCalled();
	});
});
