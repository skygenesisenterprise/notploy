import forge from "node-forge";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	probe: vi.fn(),
	context: vi.fn(),
}));

vi.mock("@notploy/server/utils/tls/runtime-probe", () => ({
	probeTlsEndpoint: mocks.probe,
}));

vi.mock("@notploy/server/services/tls-verification", () => ({
	buildTlsVerificationContext: mocks.context,
}));

import {
	clearCertificateRuntimeCache,
	invalidateCertificateRuntimeCache,
	observeCertificateRuntime,
	resolveProbeHostnames,
} from "@notploy/server/services/certificate-runtime";

let serial = 1;
const createLeaf = (hosts: string[]) => {
	const keys = forge.pki.rsa.generateKeyPair(2048);
	const cert = forge.pki.createCertificate();
	cert.publicKey = keys.publicKey;
	cert.serialNumber = (serial++).toString(16).padStart(4, "0");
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

const probeResult = (overrides: Record<string, unknown> = {}) => ({
	hostname: "app.example.com",
	port: 443,
	state: "OPERATIONAL",
	ok: true,
	checkedAt: new Date().toISOString(),
	address: "127.0.0.1",
	networkContext: "private",
	trustPolicy: "public-ca",
	protocol: "TLSv1.3",
	cipher: "TLS_AES_256_GCM_SHA384",
	certificate: {
		fingerprint: "fp",
		defaultCertificate: false,
		notAfter: new Date(Date.now() + 86_400_000).toISOString(),
	},
	trust: {
		trusted: true,
		hostnameValid: true,
		validityValid: true,
		chainValid: true,
		stagingAccepted: false,
	},
	fingerprintMatched: true,
	issues: [],
	latencyMs: 1,
	...overrides,
});

beforeEach(() => {
	vi.clearAllMocks();
	clearCertificateRuntimeCache();
	mocks.context.mockImplementation(async (params: any) => ({
		hostname: params.hostname,
		organizationId: params.organizationId,
		serverId: params.serverId ?? null,
		networkContext: "private",
		trustPolicy: "public-ca",
		authorizedIngressAddresses: ["127.0.0.1"],
		originAddresses: params.originAddresses ?? [],
	}));
	mocks.probe.mockImplementation(async (options: any) =>
		probeResult({ hostname: options.hostname, address: options.hostname === "api.example.com" ? "127.0.0.2" : "127.0.0.1" }),
	);
});

afterEach(() => {
	clearCertificateRuntimeCache();
	vi.unstubAllEnvs();
});

describe("wildcard and multi-domain runtime verification (v1.4.6)", () => {
	it("never invents hostnames for a wildcard-only certificate", () => {
		const cert = createLeaf(["*.example.com"]);
		expect(resolveProbeHostnames(cert)).toEqual([]);
		expect(resolveProbeHostnames(cert, ["app.example.com"])).toEqual(["app.example.com"]);
		expect(
			resolveProbeHostnames(cert, ["app.example.com", "not-covered.other.com"]),
		).toEqual(["app.example.com"]);
	});

	it("probes managed concrete hostnames covered by the wildcard", async () => {
		const cert = createLeaf(["*.example.com"]);
		const observation = await observeCertificateRuntime({
			certificateId: "cert-wild",
			organizationId: "org-1",
			certificateData: cert,
			hostnames: ["app.example.com", "api.example.com"],
		});
		expect(observation.status).toBe("VERIFIED");
		expect(observation.hostnames).toEqual(["api.example.com", "app.example.com"]);
		expect(observation.results?.map((entry) => entry.hostname).sort()).toEqual([
			"api.example.com",
			"app.example.com",
		]);
		expect(mocks.probe).toHaveBeenCalledTimes(2);
	});

	it("reports PARTIALLY_VERIFIED when one managed SAN route serves an invalid certificate", async () => {
		const cert = createLeaf(["app.example.com", "api.example.com"]);
		mocks.probe.mockImplementation(async (options: any) =>
			options.hostname === "api.example.com"
				? probeResult({
						hostname: options.hostname,
						ok: false,
						state: "DEGRADED",
						issues: ["CERTIFICATE_HOSTNAME_MISMATCH"],
						trust: {
							trusted: false,
							hostnameValid: false,
							validityValid: true,
							chainValid: true,
							stagingAccepted: false,
						},
					})
				: probeResult({ hostname: options.hostname }),
		);
		const observation = await observeCertificateRuntime({
			certificateId: "cert-multi",
			organizationId: "org-1",
			certificateData: cert,
		});
		expect(observation.status).toBe("PARTIALLY_VERIFIED");
		expect(observation.verified).toBe(false);
		expect(observation.issueCode).toBe("CERTIFICATE_HOSTNAME_MISMATCH");
		expect(observation.results).toHaveLength(2);
		expect(
			observation.results?.filter((entry) => entry.status === "FAILED"),
		).toHaveLength(1);
	});

	it("fails wildcard-only verification without a concrete managed hostname", async () => {
		const cert = createLeaf(["*.example.com"]);
		const observation = await observeCertificateRuntime({
			certificateId: "cert-wild-2",
			organizationId: "org-1",
			certificateData: cert,
		});
		expect(observation.status).toBe("UNVERIFIED");
		expect(observation.issueCode).toBe("WILDCARD_PROBE_HOST_REQUIRED");
		expect(mocks.probe).not.toHaveBeenCalled();
	});
});

describe("runtime verification cache consistency (v1.4.6)", () => {
	it("includes the certificate fingerprint so a replacement is never validated by an old observation", async () => {
		const first = createLeaf(["app.example.com"]);
		const second = createLeaf(["app.example.com"]);
		const params = {
			certificateId: "cert-1",
			organizationId: "org-1",
			certificateData: first,
		};
		await observeCertificateRuntime(params);
		await observeCertificateRuntime(params); // cache hit
		expect(mocks.probe).toHaveBeenCalledTimes(1);
		await observeCertificateRuntime({ ...params, certificateData: second });
		expect(mocks.probe).toHaveBeenCalledTimes(2);
	});

	it("invalidates by certificate id and on trust/origin policy change", async () => {
		const cert = createLeaf(["app.example.com"]);
		const params = {
			certificateId: "cert-2",
			organizationId: "org-1",
			certificateData: cert,
		};
		await observeCertificateRuntime(params);
		await observeCertificateRuntime({ ...params, originAddresses: ["10.0.0.1"] });
		expect(mocks.probe).toHaveBeenCalledTimes(2);
		await observeCertificateRuntime({ ...params, originAddresses: ["10.0.0.2"] });
		expect(mocks.probe).toHaveBeenCalledTimes(3);
		invalidateCertificateRuntimeCache("cert-2");
		await observeCertificateRuntime({ ...params, originAddresses: ["10.0.0.2"] });
		expect(mocks.probe).toHaveBeenCalledTimes(4);
	});

	it("deduplicates concurrent probes for the same certificate observation", async () => {
		const cert = createLeaf(["app.example.com"]);
		let release!: () => void;
		const gate = new Promise<void>((resolve) => {
			release = resolve;
		});
		mocks.probe.mockImplementation(async (options: any) => {
			await gate;
			return probeResult({ hostname: options.hostname });
		});
		const params = {
			certificateId: "cert-3",
			organizationId: "org-1",
			certificateData: cert,
		};
		const first = observeCertificateRuntime(params);
		const second = observeCertificateRuntime(params);
		release();
		const [a, b] = await Promise.all([first, second]);
		expect(a.status).toBe("VERIFIED");
		expect(b.status).toBe("VERIFIED");
		expect(mocks.probe).toHaveBeenCalledTimes(1);
	});
});
