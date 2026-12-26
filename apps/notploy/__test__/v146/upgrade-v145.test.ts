import forge from "node-forge";
import { beforeEach, describe, expect, it, vi } from "vitest";

const createLeaf = (hosts: string[]) => {
	const keys = forge.pki.rsa.generateKeyPair(2048);
	const cert = forge.pki.createCertificate();
	cert.publicKey = keys.publicKey;
	cert.serialNumber = "0A1B";
	cert.validity.notBefore = new Date(Date.now() - 60_000);
	cert.validity.notAfter = new Date(Date.now() + 86_400_000);
	const attrs = [{ name: "commonName", value: hosts[0]! }];
	cert.setSubject(attrs);
	cert.setIssuer(attrs);
	cert.setExtensions([
		{
			name: "subjectAltName",
			altNames: hosts.map((value) => ({ type: 2, value })),
		},
	]);
	cert.sign(keys.privateKey, forge.md.sha256.create());
	return forge.pki.certificateToPem(cert);
};

const mocks = vi.hoisted(() => ({
	rows: {} as Record<string, any>,
	organizations: [{ id: "org-1" }] as Array<{ id: string }>,
	webSettings: null as any,
	inventory: [] as any[],
	errors: [] as any[],
	failedHttp: [] as string[],
	certificates: [] as any[],
	manualCertificates: new Map<string, any>(),
	updates: [] as Array<{ table: string; value: any; where: any }>,
	manageDomain: vi.fn(async (..._args: any[]) => undefined),
	updateServerTraefik: vi.fn(async (..._args: any[]) => undefined),
	manageForwardAuthDomain: vi.fn(async (..._args: any[]) => undefined),
	challengeTarget: vi.fn(async (..._args: any[]) => ({}) as any),
	hasDnsChallengeProvider: vi.fn(async () => true),
	networkContext: vi.fn(),
	deletes: vi.fn(),
	appFindFirst: vi.fn(),
	composeFindFirst: vi.fn(),
}));

vi.mock("drizzle-orm", () => ({
	eq: (column: string, value: unknown) => ({ column, value }),
	and: (...conditions: unknown[]) => ({ conditions }),
	sql: (strings: TemplateStringsArray, ...values: unknown[]) => ({
		strings,
		values,
	}),
	desc: (column: string) => ({ column, direction: "desc" }),
}));

vi.mock("@notploy/server/db", () => ({
	db: {
		query: {
			domains: {
				findMany: async () => Object.values(mocks.rows),
				findFirst: async (args: any) => {
					const id = args?.where?.value;
					return Object.values(mocks.rows).find((row) => row.domainId === id);
				},
			},
			certificates: {
				findMany: async () => mocks.certificates,
				findFirst: async (args: any) =>
					mocks.manualCertificates.get(args?.where?.value) ?? null,
			},
			organization: {
				findMany: async () => mocks.organizations,
				findFirst: async (args: any) =>
					mocks.organizations.find((row) => row.id === args?.where?.value) ??
					null,
			},
			server: {
				findFirst: async () => ({ organizationId: "org-1", ipAddress: "203.0.0.10" }),
			},
			webServerSettings: {
				findFirst: async () => mocks.webSettings,
				findMany: async () => (mocks.webSettings ? [mocks.webSettings] : []),
			},
			forwardAuthSettings: { findMany: async () => [] },
			applications: { findFirst: mocks.appFindFirst },
			compose: { findFirst: mocks.composeFindFirst },
			previewDeployments: { findFirst: vi.fn() },
		},
		update: (table: any) => ({
			set: (value: any) => ({
				where: async (where: any) => {
					mocks.updates.push({ table: table.__name, value, where });
					if (table.__name === "domains") {
						const row = Object.values(mocks.rows).find(
							(candidate) => candidate.domainId === where.value,
						);
						if (row) row.tlsPlan = value.tlsPlan;
					}
					if (table.__name === "webServerSettings" && mocks.webSettings) {
						Object.assign(mocks.webSettings, value);
					}
					return [{}];
				},
			}),
		}),
		insert: () => ({
			values: () => ({ returning: async () => [{}] }),
		}),
		delete: mocks.deletes,
	},
	certificates: { certificateId: "certificateId" },
	domains: {
		__name: "domains",
		domainId: "domainId",
		enabled: "enabled",
		tlsPlan: "tlsPlan",
		domainType: "domainType",
		host: "host",
	},
	forwardAuthSettings: {
		__name: "forwardAuthSettings",
		forwardAuthSettingsId: "forwardAuthSettingsId",
	},
	organization: { id: "id" },
	server: { serverId: "serverId", organizationId: "organizationId" },
	webServerSettings: { __name: "webServerSettings", id: "id" },
}));

vi.mock("@notploy/server/utils/dns/resolution", async (load) => {
	const actual = await load<any>();
	return { ...actual, networkContext: mocks.networkContext };
});

vi.mock("@notploy/server/services/traefik-runtime", () => ({
	getStaticConfig: vi.fn(async (serverId: string | null) => ({
		config: {
			certificatesResolvers: {
				letsencrypt: {
					acme: {
						email:
							serverId === "remote-1"
								? "remote@example.org"
								: "ops@example.org",
						storage: "/acme/acme.json",
						httpChallenge: { entryPoint: "web" },
					},
				},
			},
		},
		raw: "",
		parseError: false,
	})),
	getTraefikAcmeResolvers: vi.fn(() => [
		{
			name: "letsencrypt",
			storage: "/acme/acme.json",
			caServer: null,
			emailConfigured: true,
			challenge: "http",
		},
	]),
	readAcmeCertificates: vi.fn(async () => ({
		certificates: mocks.inventory,
		errors: mocks.errors,
	})),
	validateTraefikRoutingConfig: vi.fn(async () => ({ ok: true, issues: [] })),
	failedHttpAuthorization: vi.fn(async (host: string) =>
		mocks.failedHttp.includes(host),
	),
}));

vi.mock("@notploy/server/services/certificate-runtime", () => ({
	clearCertificateRuntimeCache: vi.fn(),
	invalidateCertificateRuntimeCache: vi.fn(),
}));

vi.mock("@notploy/server/services/dns-challenge", () => ({
	challengeTarget: mocks.challengeTarget,
	hasDnsChallengeProvider: mocks.hasDnsChallengeProvider,
}));

vi.mock("@notploy/server/services/web-server-settings", () => ({
	getWebServerSettings: vi.fn(async () => mocks.webSettings),
	recoverDashboardAssignment: vi.fn(async () => undefined),
}));

vi.mock("@notploy/server/services/domain", () => ({
	findDomainById: vi.fn(async (id: string) => Object.values(mocks.rows).find((row) => row.domainId === id)),
}));
vi.mock("@notploy/server/services/application", () => ({
	findApplicationById: vi.fn(async (id: string) => ({
		applicationId: id,
		appName: `app-${id}`,
		serverId: id === "app-remote" ? "remote-1" : null,
	})),
}));
vi.mock("@notploy/server/services/preview-deployment", () => ({
	findPreviewDeploymentById: vi.fn(),
}));
vi.mock("@notploy/server/utils/traefik/lock", () => ({
	withTraefikLock: vi.fn(async (_key: unknown, callback: (lock: any) => Promise<unknown>) =>
		callback({ assertOwned: async () => undefined }),
	),
}));
vi.mock("@notploy/server/utils/traefik/domain", () => ({
	manageDomain: mocks.manageDomain,
}));
vi.mock("@notploy/server/utils/traefik/web-server", () => ({
	updateServerTraefik: mocks.updateServerTraefik,
}));
vi.mock("@notploy/server/utils/traefik/forward-auth", () => ({
	manageForwardAuthDomain: mocks.manageForwardAuthDomain,
}));

import { reconcileTlsPlans } from "@notploy/server/services/tls-plan";

const publicContext = (hostname: string) => ({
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
});

const privateContext = (hostname: string) => ({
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
});

const inventoryEntry = (hostname: string, overrides: Record<string, unknown> = {}) => ({
	id: `acme:letsencrypt:${hostname}`,
	source: "acme",
	resolver: "letsencrypt",
	storePath: "/acme/acme.json",
	subject: `CN=${hostname}`,
	issuer: "Pebble",
	commonName: hostname,
	sans: [hostname],
	notBefore: new Date(Date.now() - 86_400_000).toISOString(),
	notAfter: new Date(Date.now() + 86_400_000).toISOString(),
	fingerprint: "abc",
	domains: [hostname],
	usedByRouters: [],
	status: "valid",
	daysUntilExpiration: 60,
	managedCertificateId: null,
	...overrides,
});

const domainRow = (overrides: Record<string, unknown>) => ({
	enabled: true,
	https: true,
	certificateType: "letsencrypt",
	customCertResolver: null,
	customEntrypoint: null,
	tlsPlan: null,
	domainType: "application",
	host: "app.example.com",
	applicationId: "app-1",
	composeId: null,
	previewDeploymentId: null,
	serviceName: null,
	...overrides,
});

const setupDatabase = () => {
	// applications.findFirst returns a project organization and optional server.
	const appServer: Record<string, string | null> = {
		"app-1": null,
		"app-2": null,
		"app-remote": "remote-1",
	};
	mocks.appFindFirst.mockImplementation(async (args: any) => {
		const id =
			typeof args?.where === "function"
				? args.where(
						{ applicationId: "applicationId" },
						{ eq: (_column: unknown, value: string) => value },
					)
				: (args?.where?.value ?? "app-1");
		return {
			serverId: appServer[id] ?? null,
			environment: { project: { organizationId: "org-1" } },
		};
	});
	mocks.composeFindFirst.mockImplementation(async () => ({
		serverId: null,
		environment: { project: { organizationId: "org-1" } },
	}));
};

beforeEach(() => {
	vi.clearAllMocks();
	mocks.updates.length = 0;
	mocks.organizations = [{ id: "org-1" }];
	mocks.inventory = [];
	mocks.errors = [];
	mocks.failedHttp = [];
	mocks.certificates = [];
	mocks.manualCertificates.clear();
	const customCert = createLeaf(["custom.example.com"]);
	mocks.manualCertificates.set("corp", {
		certificateId: "cert-custom",
		certificatePath: "corp",
		certificateData: customCert,
		organizationId: "org-1",
		serverId: null,
	});
	mocks.rows = {
		"app-domain": domainRow({ domainId: "app-domain", host: "app.example.com" }),
		"compose-domain": domainRow({
			domainId: "compose-domain",
			host: "compose.example.com",
			domainType: "compose",
			applicationId: null,
			composeId: "comp-1",
			serviceName: "web",
		}),
		"custom-domain": domainRow({
			domainId: "custom-domain",
			host: "custom.example.com",
			certificateType: "custom",
			customCertResolver: "corp",
		}),
		"private-domain": domainRow({
			domainId: "private-domain",
			host: "private.example.com",
			applicationId: "app-2",
		}),
		"remote-domain": domainRow({
			domainId: "remote-domain",
			host: "remote.example.com",
			applicationId: "app-remote",
		}),
	};
	mocks.webSettings = {
		id: "ws-1",
		host: "panel.example.com",
		https: true,
		certificateType: "letsencrypt",
		customCertResolver: null,
		letsEncryptEmail: "ops@example.org",
		tlsPlan: null,
	};
	mocks.networkContext.mockImplementation(async (hostname: string) =>
		hostname === "private.example.com"
			? privateContext(hostname)
			: publicContext(hostname),
	);
	let privateAttempts = 0;
	mocks.challengeTarget.mockImplementation(async (_org: string, hostname: string) => {
		if (hostname === "private.example.com") {
			privateAttempts += 1;
			if (privateAttempts === 1)
				throw new Error("DNS_CHALLENGE_PROVIDER_REQUIRED");
		}
		return { name: `_acme-challenge.${hostname}`, zone: "example.com", ns: ["ns.example.com"] };
	});
	setupDatabase();
});

describe("v1.4.5 to v1.4.6 upgrade fixture (v1.4.6)", () => {
	it("preserves existing configuration, recovers legacy dashboard and persists plans without deletion", async () => {
		await reconcileTlsPlans();

		// Existing domains remain; nothing is deleted or recreated.
		expect(mocks.deletes).not.toHaveBeenCalled();

		// Existing custom certificate route is preserved untouched and never
		// migrated to Let's Encrypt.
		expect(
			mocks.manageDomain.mock.calls.filter(
				(call: any[]) => call[1]?.host === "custom.example.com",
			),
		).toHaveLength(0);
		expect(mocks.rows["custom-domain"]).toMatchObject({
			certificateType: "custom",
			customCertResolver: "corp",
			tlsPlan: null,
		});

		// Public app and remote domains get HTTP-01 plans (no DNS provider).
		expect(
			mocks.rows["app-domain"].tlsPlan,
		).toMatchObject({ strategy: "traefik-http-01", renewalOwner: "traefik-acme" });
		expect(
			mocks.rows["remote-domain"].tlsPlan,
		).toMatchObject({
			strategy: "traefik-http-01",
			serverId: "remote-1",
		});

		// Legacy dashboard without a TLS plan recovers its ACME email and plan.
		expect(mocks.webSettings.tlsPlan).toMatchObject({
			strategy: "traefik-http-01",
			organizationId: "org-1",
			hostname: "panel.example.com",
		});
		expect(mocks.updateServerTraefik).toHaveBeenCalledWith(
			expect.objectContaining({ host: "panel.example.com", https: true }),
			"panel.example.com",
		);

		// Compose plan is persisted with redeployRequired instead of a silent restart.
		expect(mocks.rows["compose-domain"].tlsPlan).toMatchObject({
			strategy: "traefik-http-01",
			redeployRequired: true,
		});
		expect(mocks.manageDomain).not.toHaveBeenCalledWith(
			expect.anything(),
			expect.objectContaining({ host: "compose.example.com" }),
		);

		// Missing DNS prerequisite stays configured in an explicit waiting state
		// instead of failing domain creation (v1.4.7).
		expect(mocks.rows["private-domain"].tlsPlan).toMatchObject({
			strategy: "native-dns-01",
			renewalOwner: "native-acme",
			recoveryBlockedCode: "DNS_CHALLENGE_PROVIDER_REQUIRED",
		});
		expect(mocks.rows["private-domain"].https).toBe(true);

		// Reconciling again resumes the private route once the prerequisite exists
		// and clears the waiting marker.
		await reconcileTlsPlans();
		expect(mocks.rows["private-domain"].tlsPlan).toMatchObject({
			strategy: "native-dns-01",
			renewalOwner: "native-acme",
		});
		expect(
			mocks.rows["private-domain"].tlsPlan?.recoveryBlockedCode ?? null,
		).toBeNull();

		// Repeated startup does not recreate existing routes or duplicate orders.
		const managedBefore = mocks.manageDomain.mock.calls.length;
		await reconcileTlsPlans();
		expect(mocks.manageDomain.mock.calls.length).toBeLessThanOrEqual(managedBefore + 1);
		expect(mocks.challengeTarget.mock.calls.filter((call: any[]) => call[1] === "private.example.com")).toHaveLength(2);
		expect(mocks.deletes).not.toHaveBeenCalled();
	});

	it("requires a persisted owner for the dashboard in multi-organization installs", async () => {
		mocks.organizations = [{ id: "org-1" }, { id: "org-2" }];
		await reconcileTlsPlans();
		expect(mocks.webSettings.tlsPlan).toBeNull();
		expect(mocks.updateServerTraefik).not.toHaveBeenCalledWith(
			expect.objectContaining({ host: "panel.example.com" }),
			"panel.example.com",
		);
		// Other existing domains still reconcile independently.
		expect(mocks.rows["app-domain"].tlsPlan).toBeTruthy();
		expect(mocks.deletes).not.toHaveBeenCalled();
	});

	it("transfers an expired Traefik-owned private certificate to native DNS-01 only when HTTP-01 is proven unusable", async () => {
		mocks.rows = {
			"private-domain": domainRow({
				domainId: "private-domain",
				host: "private.example.com",
				applicationId: "app-2",
			}),
		};
		mocks.inventory = [
			inventoryEntry("private.example.com", {
				status: "expired",
				notAfter: new Date(Date.now() - 86_400_000).toISOString(),
			}),
		];
		mocks.failedHttp = ["private.example.com"];
		mocks.challengeTarget.mockImplementation(async (_org: string, hostname: string) => ({
			name: `_acme-challenge.${hostname}`,
			zone: "example.com",
			ns: ["ns.example.com"],
		}));

		const plans = await reconcileTlsPlans();
		const transitioned = mocks.rows["private-domain"].tlsPlan;
		expect(transitioned).toMatchObject({
			strategy: "native-dns-01",
			renewalOwner: "native-acme",
			ownershipTransition: {
				from: "traefik-acme",
				to: "native-acme",
				previous: { renewalOwner: "traefik-acme" },
			},
		});
		expect(plans.some((plan: any) => plan.hostname === "private.example.com")).toBe(
			true,
		);
		// The old Traefik ACME storage is never deleted or rewritten.
		expect(mocks.deletes).not.toHaveBeenCalled();
		// Authorized provider access is verified before the transition commits.
		expect(
			mocks.challengeTarget.mock.calls.some(
				(call: any[]) => call[1] === "private.example.com",
			),
		).toBe(true);
	});

	it("keeps Traefik ownership when HTTP-01 is not proven unusable or the certificate is still valid", async () => {
		mocks.rows = {
			"private-domain": domainRow({
				domainId: "private-domain",
				host: "private.example.com",
				applicationId: "app-2",
			}),
		};
		mocks.inventory = [
			inventoryEntry("private.example.com", {
				status: "expired",
				notAfter: new Date(Date.now() - 86_400_000).toISOString(),
			}),
		];
		// No persistent HTTP-01 authorization failure evidence: a private DNS
		// context alone must not trigger an ownership transition.
		mocks.failedHttp = [];
		await reconcileTlsPlans();
		expect(mocks.rows["private-domain"].tlsPlan).toMatchObject({
			strategy: "existing-certificate",
			renewalOwner: "traefik-acme",
			recoveryBlockedCode: "HTTP01_STILL_VIABLE",
		});

		// A still-valid certificate keeps its current owner even when HTTP-01
		// is unavailable.
		mocks.inventory = [
			inventoryEntry("private.example.com", {
				status: "valid",
				notBefore: new Date(Date.now() - 86_400_000).toISOString(),
				notAfter: new Date(Date.now() + 60 * 86_400_000).toISOString(),
			}),
		];
		mocks.failedHttp = ["private.example.com"];
		await reconcileTlsPlans();
		expect(mocks.rows["private-domain"].tlsPlan).toMatchObject({
			strategy: "existing-certificate",
			renewalOwner: "traefik-acme",
			recoveryBlockedCode: "CERTIFICATE_STILL_VALID",
		});
	});

	it("blocks unknown ownership when the ACME store is unreadable instead of creating a competing order", async () => {
		mocks.rows = {
			"private-domain": domainRow({
				domainId: "private-domain",
				host: "private.example.com",
				applicationId: "app-2",
			}),
		};
		mocks.errors = [
			{ severity: "error", message: "acme.json is unreadable: not valid JSON" },
		];
		mocks.failedHttp = ["private.example.com"];
		await reconcileTlsPlans();
		expect(mocks.rows["private-domain"].tlsPlan).toMatchObject({
			strategy: "existing-certificate",
			renewalOwner: "traefik-acme",
			recoveryBlockedCode: "TRAEFIK_STORAGE_UNREADABLE",
		});
		expect(
			mocks.challengeTarget.mock.calls.some(
				(call: any[]) => call[1] === "private.example.com",
			),
		).toBe(false);
	});
});
