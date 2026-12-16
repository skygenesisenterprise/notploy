import forge from "node-forge";
import {
	certificateFingerprint,
	normalizeFingerprint,
	probeTlsEndpoint,
} from "@notploy/server/utils/tls/runtime-probe";
import { describe, expect, it } from "vitest";

const selfSignedPem = () => {
	const keys = forge.pki.rsa.generateKeyPair(2048);
	const cert = forge.pki.createCertificate();
	cert.publicKey = keys.publicKey;
	cert.serialNumber = "01";
	cert.validity.notBefore = new Date(Date.now() - 60_000);
	cert.validity.notAfter = new Date(Date.now() + 86_400_000);
	const attrs = [{ name: "commonName", value: "example.com" }];
	cert.setSubject(attrs);
	cert.setIssuer(attrs);
	cert.setExtensions([
		{ name: "subjectAltName", altNames: [{ type: 2, value: "example.com" }] },
	]);
	cert.sign(keys.privateKey, forge.md.sha256.create());
	return forge.pki.certificateToPem(cert);
};

describe("active TLS probe", () => {
	it("normalizes fingerprints from different notations", () => {
		expect(normalizeFingerprint("AA:BB:CC")).toBe("aabbcc");
		expect(normalizeFingerprint("0xAABBCC")).toBe("aabbcc");
	});

	it("computes a stable SHA-256 fingerprint of the leaf", () => {
		const pem = selfSignedPem();
		const fingerprint = certificateFingerprint(pem);
		expect(fingerprint).toMatch(/^[0-9a-f]{64}$/);
		expect(certificateFingerprint(pem)).toBe(fingerprint);
		expect(() => certificateFingerprint("not a certificate")).toThrow(/NO_CERTIFICATE/);
	});

	it("fails closed on invalid probe targets without opening a socket", async () => {
		for (const hostname of ["", "not a host", "127.0.0.1", "*.example.com"]) {
			const result = await probeTlsEndpoint({ hostname });
			expect(result.ok).toBe(false);
			expect(result.state).toBe("FAILED");
			expect(result.issues).toContain("INVALID_HOSTNAME");
		}
		const port = await probeTlsEndpoint({ hostname: "example.com", port: 0 });
		expect(port.issues).toContain("INVALID_PORT");
	});

	it("refuses private targets to prevent SSRF", async () => {
		// `localhost` resolves only to loopback, so the probe must stop before
		// opening a socket even if it is a syntactically valid hostname.
		const result = await probeTlsEndpoint({ hostname: "localhost" });
		expect(result.ok).toBe(false);
		expect(result.issues).toContain("NO_ELIGIBLE_ADDRESS");
		expect(result.certificate).toBeNull();
	});
});
