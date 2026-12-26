import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../../..");
const integrationDir = path.join(
	repoRoot,
	"apps/notploy/__test__/integration/v146",
);

const mocks = vi.hoisted(() => ({
	inventory: [] as any[],
	errors: [] as any[],
	config: {
		certificatesResolvers: {
			letsencrypt: {
				acme: {
					storage: "/acme/acme.json",
					httpChallenge: { entryPoint: "web" },
				},
			},
		},
	} as any,
}));

vi.mock("@notploy/server/services/traefik-runtime", () => ({
	getStaticConfig: vi.fn(async () => ({ config: mocks.config, raw: "", parseError: false })),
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
	failedHttpAuthorization: vi.fn(async () => false),
}));

import { assessTraefikCertificate } from "@notploy/server/services/certificate-assessment";
import { routerTls, selectChallenge } from "@notploy/server/utils/tls/strategy";

const baseContext = {
	hostname: "app.example.com",
	valid: true,
	registrableDomain: "example.com",
	publicCertificateEligible: true,
	publicDns: { status: "NOERROR" as const, addresses: ["8.8.8.8"] },
	privateDns: { status: "NOERROR" as const, addresses: ["8.8.8.8"] },
	detectedContext: "public" as const,
	publicDnsSource: "PUBLIC" as const,
	privateDnsSource: "SYSTEM" as const,
	publicDnsConfidence: "verified" as const,
	privateDnsConfidence: "unverified" as const,
};

const entry = (overrides: Record<string, unknown> = {}) => ({
	id: "acme:letsencrypt:01",
	source: "acme",
	resolver: "letsencrypt",
	storePath: "/acme/acme.json",
	subject: "CN=app.example.com",
	issuer: "Pebble",
	commonName: "app.example.com",
	sans: ["app.example.com"],
	notBefore: new Date(Date.now() - 86_400_000).toISOString(),
	notAfter: new Date(Date.now() + 86_400_000).toISOString(),
	fingerprint: "abc",
	domains: ["app.example.com"],
	usedByRouters: [],
	status: "valid",
	daysUntilExpiration: 60,
	managedCertificateId: null,
	...overrides,
});

beforeEach(() => {
	vi.clearAllMocks();
	mocks.inventory = [];
	mocks.errors = [];
});

describe("certificate ownership is separate from validity (v1.4.6)", () => {
	it("keeps Traefik ownership for an expired stored certificate", async () => {
		mocks.inventory = [
			entry({
				status: "expired",
				notAfter: new Date(Date.now() - 1000).toISOString(),
			}),
		];
		const assessment = await assessTraefikCertificate({
			serverId: null,
			hostname: "app.example.com",
		});
		expect(assessment).toMatchObject({
			ownership: "traefik-acme",
			presence: "present",
			validity: "expired",
			installation: "unknown",
			runtimePresentation: "unverified",
			renewalCapability: "traefik-http-01",
		});
		expect(assessment.recoveryRequirements).toContain("RENEW_CERTIFICATE");
		expect(assessment.recoveryRequirements).toContain("VERIFY_RUNTIME");
	});

	it("keeps ownership for an invalid stored certificate", async () => {
		mocks.inventory = [
			entry({ status: "unknown", invalidReason: "ACME_CERTIFICATE_UNPARSABLE" }),
		];
		const assessment = await assessTraefikCertificate({
			serverId: null,
			hostname: "app.example.com",
		});
		expect(assessment.ownership).toBe("traefik-acme");
		expect(assessment.validity).toBe("invalid");
		expect(assessment.recoveryRequirements).toContain("REINSTALL_OR_RENEW_CERTIFICATE");
	});

	it("reports valid certificate stored but not loaded as unverified, not healthy", async () => {
		mocks.inventory = [entry()];
		const assessment = await assessTraefikCertificate({
			serverId: null,
			hostname: "app.example.com",
			runtimePresentation: "failed",
		});
		expect(assessment.ownership).toBe("traefik-acme");
		expect(assessment.validity).toBe("valid");
		expect(assessment.runtimePresentation).toBe("failed");
		expect(assessment.installation).toBe("not-installed");
		expect(assessment.recoveryRequirements).toContain("VERIFY_RUNTIME");
	});

	it("reports no ownership without a Traefik inventory entry", async () => {
		const assessment = await assessTraefikCertificate({
			serverId: null,
			hostname: "app.example.com",
		});
		expect(assessment.ownership).toBe("none");
		expect(assessment.presence).toBe("absent");
		expect(assessment.recoveryRequirements).toContain("VERIFY_RUNTIME");
	});

	it("keeps the Traefik resolver for existing Traefik-owned plans", () => {
		const host = "app.example.com";
		expect(
			routerTls({
				host,
				certificateType: "letsencrypt",
				tlsPlan: {
					strategy: "existing-certificate",
					renewalOwner: "traefik-acme",
					hostname: host,
					organizationId: "org",
					serverId: null,
				},
			}),
		).toEqual({ certResolver: "letsencrypt" });
		expect(
			routerTls({
				host,
				certificateType: "letsencrypt",
				tlsPlan: {
					strategy: "existing-certificate",
					renewalOwner: "manual",
					hostname: host,
					organizationId: "org",
					serverId: null,
				},
			}),
		).toEqual({});
	});
});

describe("adaptive HTTP-01 provisioning without mandatory DNS provider (v1.4.6)", () => {
	it("selects a controlled HTTP-01 attempt on a public VPS when capability is unknown", () => {
		expect(
			selectChallenge(
				{ ...baseContext, publicDnsSource: "SYSTEM", publicDnsConfidence: "unverified" },
				"unknown",
				false,
			),
		).toBe("traefik-http-01");
		expect(selectChallenge(baseContext, "unknown", true)).toBe("traefik-http-01");
		expect(selectChallenge(baseContext, "compatible", true)).toBe("traefik-http-01");
	});

	it("uses HTTP-01 for hybrid public/private answers unless HTTP-01 is unavailable", () => {
		expect(
			selectChallenge(
				{
					...baseContext,
					detectedContext: "hybrid",
					privateDns: { status: "NOERROR", addresses: ["10.0.0.5"] },
				},
				"unknown",
				true,
			),
		).toBe("traefik-http-01");
		expect(
			selectChallenge(
				{
					...baseContext,
					detectedContext: "hybrid",
					privateDns: { status: "NOERROR", addresses: ["10.0.0.5"] },
				},
				"unavailable",
				true,
			),
		).toBe("native-dns-01");
	});

	it("uses DNS-01 for private-only, wildcard and explicitly unavailable HTTP-01", () => {
		const privateOnly = {
			...baseContext,
			publicDns: { status: "NOERROR" as const, addresses: ["10.0.0.5"] },
			privateDns: { status: "NOERROR" as const, addresses: ["10.0.0.5"] },
			detectedContext: "private" as const,
		};
		expect(selectChallenge(privateOnly, "compatible", true)).toBe("native-dns-01");
		expect(
			selectChallenge({ ...baseContext, hostname: "*.example.com" }, "compatible", true),
		).toBe("native-dns-01");
		expect(selectChallenge(baseContext, "unavailable", true)).toBe("native-dns-01");
	});
});

describe("integration environment files are version-controlled and safe (v1.4.6)", () => {
	it("includes traefik.yml in git and uses only the isolated Pebble directory", () => {
		expect(fs.existsSync(path.join(integrationDir, "traefik.yml"))).toBe(true);
		const traefik = fs.readFileSync(path.join(integrationDir, "traefik.yml"), "utf8");
		expect(traefik).toContain("caServer: https://pebble:14000/dir");
		expect(traefik).not.toContain("acme-v02.api.letsencrypt.org");
		expect(traefik).toContain("exposedByDefault: false");
		expect(traefik).toContain("com.docker.compose.project");
		expect(traefik).toContain("network: v146-integration");
		expect(traefik).toContain("httpChallenge");
		expect(traefik).toContain("storage: /acme/acme.json");
		let ignored = false;
		try {
			execFileSync(
				"git",
				["check-ignore", "apps/notploy/__test__/integration/v146/traefik.yml"],
				{ cwd: repoRoot, stdio: "pipe" },
			);
			ignored = true;
		} catch {
			ignored = false;
		}
		expect(ignored).toBe(false);
	});

	it("detects a missing integration Traefik configuration in run.sh", () => {
		const run = fs.readFileSync(path.join(integrationDir, "run.sh"), "utf8");
		expect(run).toMatch(/if \[ ! -f traefik\.yml \]; then/);
		expect(run).toContain("FAIL integration-config: traefik.yml is missing");
	});

	it("never contacts production Let's Encrypt endpoints from the integration script", () => {
		for (const file of ["run.sh", "verify.mjs", "docker-compose.yml", "traefik.yml"]) {
			const content = fs.readFileSync(path.join(integrationDir, file), "utf8");
			expect(content).not.toContain("acme-v02.api.letsencrypt.org");
		}
	});
});
