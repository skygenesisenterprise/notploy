import tls from "node:tls";
import forge from "node-forge";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

const dbMock = vi.hoisted(() => ({
	findFirst: vi.fn(),
}));
vi.mock("@notploy/server/db", () => ({
	db: {
		query: {
			webServerSettings: { findFirst: dbMock.findFirst },
		},
	},
}));
vi.mock("@notploy/server/utils/process/execAsync", () => ({
	execAsync: vi.fn(),
	execAsyncRemote: vi.fn(async () => ({
		stdout: "certificatesResolvers:\n  letsencrypt:\n    acme:\n      email: remote@example.org\n",
		stderr: "",
	})),
	writeFileRemote: vi.fn(),
}));

import { resolveAcmeEmail } from "@notploy/server/services/acme-config";
import {
	describeDnsResolution,
	dnsStatus,
} from "@notploy/server/utils/dns/resolution";
import { selectChallenge } from "@notploy/server/utils/tls/strategy";
import { probeTlsEndpoint } from "@notploy/server/utils/tls/runtime-probe";

const createLeaf = (hostname: string) => {
	const keys = forge.pki.rsa.generateKeyPair(2048);
	const cert = forge.pki.createCertificate();
	cert.publicKey = keys.publicKey;
	cert.serialNumber = "04";
	cert.validity.notBefore = new Date(Date.now() - 60_000);
	cert.validity.notAfter = new Date(Date.now() + 86_400_000);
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

describe("ACME email resolution (v1.4.6)", () => {
	let root: string | undefined;
	afterEach(() => {
		vi.unstubAllEnvs();
		dbMock.findFirst.mockReset();
		if (root) rmSync(root, { recursive: true, force: true });
		root = undefined;
	});

	const writeStatic = (email?: string) => {
		root = mkdtempSync(join(tmpdir(), "np-v146-"));
		vi.stubEnv("NOTPLOY_CONFIG_PATH", root);
		mkdirSync(join(root, "traefik"));
		writeFileSync(
			join(root, "traefik", "traefik.yml"),
			email
				? `certificatesResolvers:\n  letsencrypt:\n    acme:\n      email: ${email}\n`
				: "certificatesResolvers:\n  letsencrypt:\n    acme:\n      storage: /data/acme.json\n",
		);
	};

	it("reuses the stored instance email when the frontend sends null or empty", async () => {
		writeStatic();
		dbMock.findFirst.mockResolvedValue({
			letsEncryptEmail: "ops@example.org",
		});
		for (const provided of [undefined, null, "", "   "]) {
			const resolved = await resolveAcmeEmail(null, provided);
			expect(resolved).toMatchObject({
				state: "configured",
				email: "ops@example.org",
				source: "database",
			});
		}
	});

	it("keeps remote servers isolated from the instance database", async () => {
		const resolved = await resolveAcmeEmail("remote-server", undefined);
		expect(dbMock.findFirst).not.toHaveBeenCalled();
		expect(resolved).toMatchObject({
			state: "configured",
			email: "remote@example.org",
			source: "traefik",
			databaseEmail: null,
		});
	});

	it("reports a valid explicit value with the highest precedence", async () => {
		writeStatic("traefik@example.org");
		dbMock.findFirst.mockResolvedValue({ letsEncryptEmail: "db@example.org" });
		const resolved = await resolveAcmeEmail(null, "explicit@example.org");
		expect(resolved.email).toBe("explicit@example.org");
	});
});

describe("DNS diagnostics (v1.4.6)", () => {
	it("keeps transport errors distinct from DNS protocol answers", () => {
		expect(dnsStatus({ code: "ECONNREFUSED" })).toBe("NETWORK_ERROR");
		expect(dnsStatus({ code: "ECONNRESET" })).toBe("NETWORK_ERROR");
		expect(dnsStatus({ code: "EREFUSED" })).toBe("REFUSED");
		expect(dnsStatus({ code: "ENOTFOUND" })).toBe("NXDOMAIN");
		expect(dnsStatus({ code: "EAI_AGAIN" })).toBe("TIMEOUT");
		expect(dnsStatus({ code: "SOMETHING_NEW" })).toBe("UNKNOWN");
		expect(dnsStatus({})).toBe("UNKNOWN");
	});

	it("describes each DNS view with actionable detail", () => {
		expect(
			describeDnsResolution({ status: "NOERROR", addresses: ["10.0.0.2"] }),
		).toContain("10.0.0.2");
		expect(describeDnsResolution({ status: "REFUSED", addresses: [] })).toContain(
			"refused",
		);
		expect(
			describeDnsResolution(
				{ status: "NOERROR", addresses: ["10.0.1.5"] },
				"system",
			),
		).toContain("system resolver");
	});

	it("never selects HTTP-01 when no address resolved", () => {
		const view = {
			hostname: "app.example.com",
			valid: true,
			registrableDomain: "example.com",
			publicCertificateEligible: true,
			publicDns: { status: "NETWORK_ERROR" as const, addresses: [] },
			privateDns: { status: "NETWORK_ERROR" as const, addresses: [] },
			detectedContext: "unknown" as const,
		};
		expect(selectChallenge(view, "compatible", false)).toBe("native-dns-01");
	});
});

describe("direct-origin TLS verification (v1.4.6)", () => {
	let server: tls.Server | undefined;
	afterEach(async () => {
		if (server) {
			await new Promise<void>((resolve) => server!.close(() => resolve()));
			server = undefined;
		}
	});

	it("probes the authorized origin when public DNS points elsewhere", async () => {
		const leaf = createLeaf("localhost");
		server = tls.createServer(
			{ key: leaf.keyPem, cert: leaf.certPem },
			(socket) => socket.end(),
		);
		await new Promise<void>((resolve) =>
			server!.listen(0, "127.0.0.1", resolve),
		);
		const port = (server.address() as { port: number }).port;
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
				// The public DNS answer (127.0.0.1) is not the authorized ingress
				// address, as when a CDN masks the origin.
				authorizedIngressAddresses: ["10.9.9.9"],
				originAddresses: ["127.0.0.1"],
			},
		});
		// Diagnostic handshakes are never reported as trusted/operational, but the
		// origin certificate is inspected instead of returning NO_AUTHORIZED_INGRESS_ENDPOINT.
		expect(result.certificate).not.toBeNull();
		expect(result.certificate?.defaultCertificate).toBe(false);
		expect(result.ok).toBe(false);
		expect(result.issues).not.toContain("NO_AUTHORIZED_INGRESS_ENDPOINT");
	});
});
