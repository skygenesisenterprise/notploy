import forge from "node-forge";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	challengeTarget: vi.fn(),
	hasDnsChallengeProvider: vi.fn(),
	assessTraefikCertificate: vi.fn(),
	certificates: [] as any[],
}));

vi.mock("@notploy/server/db", () => ({
	db: {
		query: {
			webServerSettings: {
				findFirst: vi.fn(async () => null),
				findMany: vi.fn(async () => []),
			},
			server: { findFirst: vi.fn(async () => null) },
			certificates: {
				findMany: vi.fn(async () => mocks.certificates),
				findFirst: vi.fn(async () => null),
			},
			domains: { findMany: vi.fn(async () => []), findFirst: vi.fn() },
			forwardAuthSettings: { findMany: vi.fn(async () => []) },
			organization: { findMany: vi.fn(), findFirst: vi.fn() },
		},
		update: vi.fn(),
	},
	certificates: { organizationId: "organizationId" },
	domains: { enabled: "enabled", domainId: "domainId" },
	forwardAuthSettings: { forwardAuthSettingsId: "id" },
	organization: { id: "id" },
	server: { serverId: "serverId", organizationId: "organizationId" },
	webServerSettings: { id: "id" },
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
}));

vi.mock("@notploy/server/services/dns-challenge", () => ({
	challengeTarget: mocks.challengeTarget,
	hasDnsChallengeProvider: mocks.hasDnsChallengeProvider,
}));

vi.mock("@notploy/server/services/certificate-assessment", () => ({
	assessTraefikCertificate: mocks.assessTraefikCertificate,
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

vi.mock("@notploy/server/utils/tls/certificate", async (load) => {
	const actual = await load<any>();
	return { ...actual, verifyChain: vi.fn(() => true) };
});

import { planTls } from "@notploy/server/services/tls-plan";
import { shouldBypassBackoffForProvider } from "@notploy/server/services/native-acme";
import { retryPolicy } from "@notploy/server/utils/tls/order";

const leaf = (hostname: string) => {
	const keys = forge.pki.rsa.generateKeyPair(2048);
	const cert = forge.pki.createCertificate();
	cert.publicKey = keys.publicKey;
	cert.serialNumber = "0B01";
	cert.validity.notBefore = new Date(Date.now() - 60_000);
	cert.validity.notAfter = new Date(Date.now() + 86_400_000);
	const attrs = [{ name: "commonName", value: hostname }];
	cert.setSubject(attrs);
	cert.setIssuer(attrs);
	cert.setExtensions([
		{ name: "subjectAltName", altNames: [{ type: 2, value: hostname }] },
	]);
	cert.sign(keys.privateKey, forge.md.sha256.create());
	return forge.pki.certificateToPem(cert);
};

const route = {
	host: "private.example.com",
	https: true,
	certificateType: "letsencrypt" as const,
	customCertResolver: null,
	customEntrypoint: null,
};

const target = { organizationId: "org-1", serverId: null };

beforeEach(() => {
	vi.clearAllMocks();
	vi.stubEnv("NOTPLOY_HTTP01", "disabled");
	mocks.certificates = [];
	mocks.challengeTarget.mockRejectedValue(
		new Error("DNS_CHALLENGE_PROVIDER_REQUIRED"),
	);
	mocks.hasDnsChallengeProvider.mockResolvedValue(false);
	mocks.assessTraefikCertificate.mockResolvedValue({
		presence: "absent",
		ownership: "none",
		validity: "none",
		renewalCapability: "none",
		issues: [],
		notBefore: null,
		notAfter: null,
	});
});

afterEach(() => {
	vi.unstubAllEnvs();
});

describe("DNS-01 waiting and recovery (v1.4.7)", () => {
	it("persists a blocked waiting plan when no authorized DNS provider exists", async () => {
		const plan = await planTls(route, target, "ops@example.org");
		expect(plan).toMatchObject({
			strategy: "native-dns-01",
			renewalOwner: "native-acme",
			organizationId: "org-1",
			hostname: "private.example.com",
			recoveryBlockedCode: "DNS_CHALLENGE_PROVIDER_REQUIRED",
		});
	});

	it("clears the waiting plan automatically once the DNS provider is configured", async () => {
		const blocked = await planTls(route, target, "ops@example.org");
		expect(blocked?.recoveryBlockedCode).toBe("DNS_CHALLENGE_PROVIDER_REQUIRED");
		mocks.challengeTarget.mockResolvedValue({
			name: "_acme-challenge.private.example.com",
			zone: "example.com",
			ns: ["ns.example.com"],
		});
		mocks.hasDnsChallengeProvider.mockResolvedValue(true);

		const recovered = await planTls(
			{ ...route, tlsPlan: blocked },
			target,
			"ops@example.org",
		);
		expect(recovered).toMatchObject({
			strategy: "native-dns-01",
			renewalOwner: "native-acme",
		});
		expect(recovered?.recoveryBlockedCode ?? null).toBeNull();
		expect(mocks.challengeTarget).toHaveBeenCalledTimes(2);
	});

	it("reuses a valid existing native certificate without creating a new challenge/order", async () => {
		mocks.certificates = [
			{
				certificateId: "cert-valid",
				serverId: null,
				certificatePath: "native-valid",
				certificateData: leaf("private.example.com"),
				notAfter: new Date(Date.now() + 60 * 86_400_000),
			},
		];
		const plan = await planTls(route, target, "ops@example.org");
		expect(plan).toMatchObject({
			strategy: "native-dns-01",
			renewalOwner: "native-acme",
			certificateId: "cert-valid",
			certificatePath: "native-valid",
		});
		expect(mocks.challengeTarget).not.toHaveBeenCalled();
	});

	it("bypasses the failure backoff only when the missing provider is now available", () => {
		expect(
			shouldBypassBackoffForProvider("DNS_CHALLENGE_PROVIDER_REQUIRED", false),
		).toBe(false);
		expect(
			shouldBypassBackoffForProvider("DNS_CHALLENGE_PROVIDER_REQUIRED", true),
		).toBe(true);
		expect(shouldBypassBackoffForProvider("ACME_RATE_LIMITED", true)).toBe(false);
		const failure = retryPolicy(
			new Error("DNS_CHALLENGE_PROVIDER_REQUIRED"),
			0,
			Date.now(),
		);
		expect(failure.code).toBe("DNS_CHALLENGE_PROVIDER_REQUIRED");
		expect(failure.next).toBeGreaterThan(Date.now() - 1000);
	});
});
