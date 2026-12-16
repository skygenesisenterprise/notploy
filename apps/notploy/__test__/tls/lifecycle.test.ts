import forge from "node-forge";
import {
	emptyLifecycle,
	isVerificationDue,
	nextSchedule,
	normalizeLifecycle,
	verificationIntervalMs,
} from "@notploy/server/utils/tls/lifecycle";
import { evaluateCertificateTrust } from "@notploy/server/utils/tls/runtime-probe";
import { describe, expect, it } from "vitest";

describe("certificate lifecycle scheduling", () => {
	it("maps legacy checkpoints without losing retry data", () => {
		const lifecycle = normalizeLifecycle({ next: 5000, failures: 2, code: "ACME_RATE_LIMITED", status: "FAILED" });
		expect(lifecycle.next).toBe(5000);
		expect(lifecycle.failureCount).toBe(2);
		expect(lifecycle.failureCode).toBe("ACME_RATE_LIMITED");
	});

	it("schedules verification independently from renewal", () => {
		const now = 1_000_000;
		const lifecycle = normalizeLifecycle({
			status: "OPERATIONAL",
			lastVerifiedAt: now - verificationIntervalMs() - 1,
			nextVerificationAt: now - 1,
			nextRenewalAt: now + 30 * 86400000,
		});
		expect(isVerificationDue(lifecycle, now)).toBe(true);
		if (lifecycle.nextVerificationAt) lifecycle.nextVerificationAt = now + 60000;
		expect(nextSchedule(lifecycle, now).next).toBe(now + 60000);
	});

	it("re-evaluates runtime status after a failure or stale verification", () => {
		const now = 1_000_000;
		expect(isVerificationDue(emptyLifecycle(), now)).toBe(true);
		expect(isVerificationDue(normalizeLifecycle({ status: "DEGRADED", lastVerifiedAt: now, nextVerificationAt: now - 1 }), now)).toBe(true);
		const healthy = normalizeLifecycle({ status: "OPERATIONAL", lastVerifiedAt: now - 1000, nextVerificationAt: now + 100000 });
		expect(isVerificationDue(healthy, now)).toBe(false);
	});
});

describe("certificate trust separation", () => {
	it("never marks staging trust as trusted", () => {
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
		const result = evaluateCertificateTrust({
			chainPem: forge.pki.certificateToPem(cert),
			hostname: "example.com",
			notBefore: cert.validity.notBefore.toISOString(),
			notAfter: cert.validity.notAfter.toISOString(),
			trustPolicy: "acme-staging",
		});
		expect(result.trusted).toBe(false);
		expect(result.stagingAccepted).toBe(true);
	});
});
