import tls from "node:tls";
import forge from "node-forge";
import { probeTlsEndpoint, type TlsVerificationContext } from "@notploy/server/utils/tls/runtime-probe";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const createCa = () => {
	const keys = forge.pki.rsa.generateKeyPair(2048);
	const cert = forge.pki.createCertificate();
	cert.publicKey = keys.publicKey;
	cert.serialNumber = "02";
	cert.validity.notBefore = new Date(Date.now() - 60_000);
	cert.validity.notAfter = new Date(Date.now() + 86_400_000);
	const attrs = [{ name: "commonName", value: "Notploy Test Private CA" }];
	cert.setSubject(attrs);
	cert.setIssuer(attrs);
	cert.setExtensions([
		{ name: "basicConstraints", cA: true },
		{ name: "keyUsage", keyCertSign: true, cRLSign: true, digitalSignature: true },
	]);
	cert.sign(keys.privateKey, forge.md.sha256.create());
	return { keys, cert, pem: forge.pki.certificateToPem(cert) };
};

const createLeaf = (
	hostname: string,
	issuer?: { keys: forge.pki.rsa.KeyPair; cert: forge.pki.Certificate },
) => {
	const keys = forge.pki.rsa.generateKeyPair(2048);
	const cert = forge.pki.createCertificate();
	cert.publicKey = keys.publicKey;
	cert.serialNumber = "03";
	cert.validity.notBefore = new Date(Date.now() - 60_000);
	cert.validity.notAfter = new Date(Date.now() + 86_400_000);
	const subject = [{ name: "commonName", value: hostname }];
	const issuerAttrs = [{ name: "commonName", value: hostname }];
	cert.setSubject(subject);
	cert.setIssuer(issuer ? [{ name: "commonName", value: "Notploy Test Private CA" }] : issuerAttrs);
	cert.setExtensions([
		{ name: "subjectAltName", altNames: [{ type: 2, value: hostname }] },
	]);
	cert.sign(issuer ? issuer.keys.privateKey : keys.privateKey, forge.md.sha256.create());
	return {
		certPem: forge.pki.certificateToPem(cert),
		keyPem: forge.pki.privateKeyToPem(keys.privateKey),
	};
};

describe("authorized private TLS verification", () => {
	let ca: ReturnType<typeof createCa>;
	let leaf: ReturnType<typeof createLeaf>;
	let selfSigned: ReturnType<typeof createLeaf>;
	let server: tls.Server;
	let port: number;

	beforeAll(async () => {
		ca = createCa();
		leaf = createLeaf("localhost", ca);
		selfSigned = createLeaf("localhost");
		server = tls.createServer(
			{ key: leaf.keyPem, cert: leaf.certPem },
			(socket) => socket.end(),
		);
		await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
		port = (server.address() as { port: number }).port;
	});

	afterAll(async () => {
		await new Promise<void>((resolve) => server.close(() => resolve()));
	});

	const context = (overrides: Partial<TlsVerificationContext> = {}): TlsVerificationContext => ({
		hostname: "localhost",
		organizationId: "org-1",
		serverId: null,
		networkContext: "private",
		trustPolicy: "custom-ca",
		authorizedIngressAddresses: ["127.0.0.1"],
		customCaPem: ca.pem,
		...overrides,
	});

	it("accepts a custom-CA certificate over an authorized private ingress address", async () => {
		const result = await probeTlsEndpoint({
			hostname: "localhost",
			port,
			verificationContext: context(),
		});
		expect(result.ok).toBe(true);
		expect(result.state).toBe("OPERATIONAL");
		expect(result.address).toBe("127.0.0.1");
		expect(result.networkContext).toBe("private");
		expect(result.trust.trusted).toBe(true);
		expect(result.trust.hostnameValid).toBe(true);
		expect(result.trust.chainValid).toBe(true);
		expect(result.certificate?.trusted).toBe(true);
	});

	it("rejects an unauthorized private endpoint even when DNS resolves it", async () => {
		const result = await probeTlsEndpoint({
			hostname: "localhost",
			port,
			verificationContext: context({ authorizedIngressAddresses: ["10.9.9.9"] }),
		});
		expect(result.ok).toBe(false);
		expect(result.issues).toContain("NO_AUTHORIZED_INGRESS_ENDPOINT");
		expect(result.certificate).toBeNull();
	});

	it("never treats a staging certificate as publicly trusted", async () => {
		const stagingServer = tls.createServer(
			{ key: selfSigned.keyPem, cert: selfSigned.certPem },
			(socket) => socket.end(),
		);
		await new Promise<void>((resolve) => stagingServer.listen(0, "127.0.0.1", resolve));
		const stagingPort = (stagingServer.address() as { port: number }).port;
		try {
			const result = await probeTlsEndpoint({
				hostname: "localhost",
				port: stagingPort,
				verificationContext: context({ trustPolicy: "acme-staging", customCaPem: undefined }),
			});
			expect(result.trust.trusted).toBe(false);
			expect(result.certificate?.trusted).toBe(false);
			expect(result.trust.stagingAccepted).toBe(true);
			expect(result.trustPolicy).toBe("acme-staging");
		} finally {
			await new Promise<void>((resolve) => stagingServer.close(() => resolve()));
		}
	});

	it("reports a self-signed certificate as untrusted under public-ca", async () => {
		const untrustedServer = tls.createServer(
			{ key: selfSigned.keyPem, cert: selfSigned.certPem },
			(socket) => socket.end(),
		);
		await new Promise<void>((resolve) => untrustedServer.listen(0, "127.0.0.1", resolve));
		const untrustedPort = (untrustedServer.address() as { port: number }).port;
		try {
			const result = await probeTlsEndpoint({
				hostname: "localhost",
				port: untrustedPort,
				verificationContext: context({ trustPolicy: "public-ca", customCaPem: undefined }),
			});
			expect(result.ok).toBe(false);
			expect(result.trust.trusted).toBe(false);
			expect(result.trust.chainValid).toBe(true);
			expect(result.issues).toContain("CERTIFICATE_NOT_TRUSTED");
		} finally {
			await new Promise<void>((resolve) => untrustedServer.close(() => resolve()));
		}
	});

	it("verifies the expected certificate fingerprint", async () => {
		const result = await probeTlsEndpoint({
			hostname: "localhost",
			port,
			verificationContext: context(),
			expectedCertificatePem: selfSigned.certPem,
		});
		expect(result.ok).toBe(false);
		expect(result.fingerprintMatched).toBe(false);
		expect(result.issues).toContain("CERTIFICATE_FINGERPRINT_MISMATCH");
	});
});
