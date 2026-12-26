import tls from "node:tls";
import forge from "node-forge";
import { afterEach, describe, expect, it } from "vitest";
import {
	probeTlsEndpoint,
	selectAuthorizedAddress,
} from "@notploy/server/utils/tls/runtime-probe";

const createLeaf = (options: {
	commonName: string;
	sans?: string[];
	notBefore?: Date;
	notAfter?: Date;
}) => {
	const keys = forge.pki.rsa.generateKeyPair(2048);
	const cert = forge.pki.createCertificate();
	cert.publicKey = keys.publicKey;
	cert.serialNumber = "0C01";
	cert.validity.notBefore = options.notBefore ?? new Date(Date.now() - 60_000);
	cert.validity.notAfter = options.notAfter ?? new Date(Date.now() + 86_400_000);
	const attrs = [{ name: "commonName", value: options.commonName }];
	cert.setSubject(attrs);
	cert.setIssuer(attrs);
	const sans = options.sans ?? [options.commonName];
	cert.setExtensions([
		{
			name: "subjectAltName",
			altNames: sans
				.filter((name) => !/TRAEFIK DEFAULT CERT/i.test(name))
				.map((value) => ({ type: 2, value })),
		},
	]);
	cert.sign(keys.privateKey, forge.md.sha256.create());
	return {
		certPem: forge.pki.certificateToPem(cert),
		keyPem: forge.pki.privateKeyToPem(keys.privateKey),
	};
};

let server: tls.Server | undefined;

const startServer = async (leaf: { certPem: string; keyPem: string }) => {
	server = tls.createServer({ key: leaf.keyPem, cert: leaf.certPem }, (socket) =>
		socket.end(),
	);
	await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
	return (server.address() as { port: number }).port;
};

afterEach(async () => {
	if (server) {
		await new Promise<void>((resolve) => server!.close(() => resolve()));
		server = undefined;
	}
});

describe("Direct-origin TLS presentation (v1.4.7)", () => {
	it("detects a SAN/CN mismatch at the origin", async () => {
		const port = await startServer(createLeaf({ commonName: "other.example.com" }));
		const result = await probeTlsEndpoint({
			hostname: "localhost",
			port,
			diagnostic: true,
			verificationContext: {
				hostname: "localhost",
				organizationId: "org-1",
				serverId: null,
				networkContext: "private",
				trustPolicy: "public-ca",
				authorizedIngressAddresses: ["127.0.0.1"],
			},
		});
		expect(result.ok).toBe(false);
		expect(result.issues).toContain("CERTIFICATE_HOSTNAME_MISMATCH");
		expect(result.certificate?.hostnameValid).toBe(false);
		expect(result.certificate?.sans).toContain("other.example.com");
	});

	it("detects an expired origin certificate", async () => {
		const port = await startServer(
			createLeaf({
				commonName: "localhost",
				notBefore: new Date(Date.now() - 90 * 86_400_000),
				notAfter: new Date(Date.now() - 86_400_000),
			}),
		);
		const result = await probeTlsEndpoint({
			hostname: "localhost",
			port,
			diagnostic: true,
			verificationContext: {
				hostname: "localhost",
				organizationId: "org-1",
				serverId: null,
				networkContext: "private",
				trustPolicy: "public-ca",
				authorizedIngressAddresses: ["127.0.0.1"],
			},
		});
		expect(result.ok).toBe(false);
		expect(result.issues).toContain("CERTIFICATE_OUTSIDE_VALIDITY_WINDOW");
		expect(result.certificate?.notAfter).toBeTruthy();
	});

	it("flags the Traefik default certificate as non-operational", async () => {
		const port = await startServer(
			createLeaf({ commonName: "TRAEFIK DEFAULT CERT", sans: [] }),
		);
		const result = await probeTlsEndpoint({
			hostname: "localhost",
			port,
			diagnostic: true,
			verificationContext: {
				hostname: "localhost",
				organizationId: "org-1",
				serverId: null,
				networkContext: "private",
				trustPolicy: "public-ca",
				authorizedIngressAddresses: ["127.0.0.1"],
			},
		});
		expect(result.ok).toBe(false);
		expect(result.issues).toContain("TRAEFIK_DEFAULT_CERT");
		expect(result.certificate?.defaultCertificate).toBe(true);
		expect(result.state).toBe("FAILED");
	});

	it("probes the authorized origin even when public DNS points at a CDN", async () => {
		const port = await startServer(createLeaf({ commonName: "other.example.com" }));
		const result = await probeTlsEndpoint({
			hostname: "localhost",
			port,
			verificationContext: {
				hostname: "localhost",
				organizationId: "org-1",
				serverId: null,
				networkContext: "public",
				trustPolicy: "public-ca",
				// Public DNS points elsewhere (CDN), not the origin.
				authorizedIngressAddresses: ["10.9.9.9"],
				originAddresses: ["127.0.0.1"],
			},
		});
		expect(result.address).toBe("127.0.0.1");
		expect(result.ok).toBe(false);
		expect(result.certificate).not.toBeNull();
		expect(result.issues).toContain("CERTIFICATE_HOSTNAME_MISMATCH");
		expect(result.issues).not.toContain("NO_AUTHORIZED_INGRESS_ENDPOINT");
	});

	it("prefers an authorized origin over an earlier CDN address among several authorized addresses", () => {
		const selected = selectAuthorizedAddress(
			["10.9.9.9", "93.184.216.34"],
			{
				networkContext: "public",
				trustPolicy: "public-ca",
				authorized: ["10.9.9.9", "93.184.216.34"],
				origin: ["93.184.216.34"],
				diagnostic: false,
				organizationId: "org-1",
			},
			{ hostname: "example.com" },
		);
		expect(selected.address).toBe("93.184.216.34");
	});

	it("refuses blocked and unauthorized destinations", () => {
		const selected = selectAuthorizedAddress(
			["169.254.169.254"],
			{
				networkContext: "private",
				trustPolicy: "public-ca",
				authorized: ["169.254.169.254"],
				origin: [],
				diagnostic: false,
				organizationId: "org-1",
			},
			{ hostname: "example.com" },
		);
		expect(selected.address).toBe("");
	});
});
