import forge from "node-forge";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	rows: [] as any[],
	observe: vi.fn(),
}));

vi.mock("@notploy/server/db", () => ({
	db: {
		select: () => ({
			from: () => ({
				leftJoin: () => ({
					where: async () => mocks.rows,
				}),
			}),
		}),
	},
}));

vi.mock("@notploy/server/services/certificate-runtime", async (load) => {
	const actual = await load<any>();
	return {
		...actual,
		observeCertificateRuntime: mocks.observe,
	};
});

import {
	findCertificatesByOrganization,
	toPublicCertificate,
} from "@notploy/server/services/certificate";
import {
	maxVerificationAgeMs,
	type CertificateRuntimeObservation,
} from "@notploy/server/services/certificate-runtime";

const createLeaf = (hostname: string) => {
	const keys = forge.pki.rsa.generateKeyPair(2048);
	const cert = forge.pki.createCertificate();
	cert.publicKey = keys.publicKey;
	cert.serialNumber = "0A1B";
	cert.validity.notBefore = new Date(Date.now() - 60_000);
	cert.validity.notAfter = new Date(Date.now() + 60 * 86_400_000);
	const attrs = [{ name: "commonName", value: hostname }];
	cert.setSubject(attrs);
	cert.setIssuer(attrs);
	cert.setExtensions([
		{ name: "subjectAltName", altNames: [{ type: 2, value: hostname }] },
	]);
	cert.sign(keys.privateKey, forge.md.sha256.create());
	return {
		certPem: forge.pki.certificateToPem(cert),
		keyPem: forge.pki.privateKeyToPem(keys.privateKey),
	};
};

const verified = (checkedAt = Date.now()): CertificateRuntimeObservation => ({
	status: "VERIFIED",
	verified: true,
	checkedAt: new Date(checkedAt).toISOString(),
	expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
	stale: false,
	endpoint: "127.0.0.1",
	networkContext: "private",
	trustPolicy: "public-ca",
	fingerprint: "abc",
	presentedFingerprint: "abc",
	trust: {
		trusted: true,
		hostnameValid: true,
		validityValid: true,
		chainValid: true,
		stagingAccepted: false,
	},
	issueCode: null,
	issues: [],
	remediation: null,
	source: "runtime-probe",
});

const rowFor = (certPem: string) => {
	const notBefore = new Date(Date.now() - 60_000);
	const notAfter = new Date(Date.now() + 60 * 86_400_000);
	return {
		certificateId: "cert-1",
		name: "managed",
		certificateData: certPem,
		certificatePath: "native-abc",
		autoRenew: true,
		organizationId: "org-1",
		serverId: null,
		notBefore,
		notAfter,
		issuer: "example",
		commonName: "app.example.com",
		subjectAltNames: ["app.example.com"],
		createdAt: new Date(),
		updatedAt: new Date(),
		serverName: null,
		serverIpAddress: null,
	};
};

describe("certificate inventory runtime gating (v1.4.6)", () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it("never reports ACTIVE from metadata alone; requires fresh runtime verification", () => {
		const { certPem } = createLeaf("app.example.com");
		const certificate = rowFor(certPem) as any;
		const unverified = toPublicCertificate(certificate);
		expect(unverified.status).toBe("unverified");
		expect(unverified.metadataStatus).toBe("active");
		expect(unverified.runtime.verified).toBe(false);

		const failed = toPublicCertificate(certificate, {
			...verified(),
			status: "FAILED",
			verified: false,
			issueCode: "TRAEFIK_DEFAULT_CERT",
			remediation: "fix",
		});
		expect(failed.status).toBe("unverified");
		expect(failed.runtimeIssue).toBe("TRAEFIK_DEFAULT_CERT");

		const ok = toPublicCertificate(certificate, verified());
		expect(ok.status).toBe("active");
		expect(ok.fingerprintSha256).toBeTruthy();
		expect(ok.serialNumber).toBeTruthy();
		expect(ok.signatureAlgorithm).toMatch(/rsa/i);
		expect(ok.subject).toContain("CN=app.example.com");
	});

	it("never reports ACTIVE for a partially verified certificate", () => {
		const { certPem } = createLeaf("app.example.com");
		const certificate = rowFor(certPem) as any;
		const partial = toPublicCertificate(certificate, {
			...verified(),
			status: "PARTIALLY_VERIFIED",
			verified: false,
			issueCode: "CERTIFICATE_HOSTNAME_MISMATCH",
			remediation: "fix the route",
		});
		expect(partial.status).toBe("unverified");
		expect(partial.runtime.status).toBe("PARTIALLY_VERIFIED");
	});

	it("treats stale verification results as not active", () => {
		const { certPem } = createLeaf("app.example.com");
		const certificate = rowFor(certPem) as any;
		const stale = verified(Date.now() - maxVerificationAgeMs() - 1000);
		expect(toPublicCertificate(certificate, stale).status).toBe("unverified");
	});

	it("gates the organization inventory on the runtime probe result", async () => {
		const { certPem } = createLeaf("app.example.com");
		mocks.rows = [rowFor(certPem)];
		mocks.observe.mockResolvedValueOnce({
			...verified(),
			status: "FAILED",
			verified: false,
			issueCode: "TRAEFIK_DEFAULT_CERT",
		});
		const unverified = await findCertificatesByOrganization("org-1");
		expect(unverified[0]?.status).toBe("unverified");
		expect(unverified[0]?.runtimeIssue).toBe("TRAEFIK_DEFAULT_CERT");

		mocks.observe.mockResolvedValueOnce(verified());
		const active = await findCertificatesByOrganization("org-1");
		expect(active[0]?.status).toBe("active");
		expect(mocks.observe).toHaveBeenCalledWith(
			expect.objectContaining({
				certificateId: "cert-1",
				organizationId: "org-1",
			}),
		);
	});
});
