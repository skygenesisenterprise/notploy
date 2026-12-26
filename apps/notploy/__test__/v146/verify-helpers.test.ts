import { describe, expect, it } from "vitest";
import {
	assertBackendResponse,
	assertCertificateObservation,
	assertStoredCertificate,
	compareStored,
	EXPECTED_HOST,
	EXPECTED_MARKER,
} from "../integration/v146/verify.mjs";

const now = Date.parse("2026-12-26T00:00:00Z");
const validObservation = {
	authorized: true,
	subject: { CN: EXPECTED_HOST },
	issuer: { O: "Pebble Test CA", CN: "Pebble Root" },
	san: `DNS:${EXPECTED_HOST}`,
	validFrom: new Date(now - 86_400_000).toUTCString(),
	validTo: new Date(now + 86_400_000).toUTCString(),
	fingerprint256: "abcdef",
	issuerPresent: true,
};
const validStored = {
	serial: "01",
	fingerprint: "abcdef",
	validFrom: new Date(now - 86_400_000).toISOString(),
	validTo: new Date(now + 86_400_000).toISOString(),
	defaultCertificate: false,
	chainLength: 2,
	count: 1,
};

describe("integration verifier rejects false positives", () => {
	it("accepts only HTTP 200 with the exact backend marker", () => {
		expect(
			assertBackendResponse({ status: 200, body: `${EXPECTED_MARKER}\n`, location: null }),
		).toBe(true);
		for (const status of [403, 404, 500, 502, 301, 0]) {
			expect(() =>
				assertBackendResponse({ status, body: EXPECTED_MARKER, location: "/elsewhere" }),
			).toThrow();
		}
		expect(() =>
			assertBackendResponse({ status: 200, body: "other backend", location: null }),
		).toThrow();
		expect(() =>
			assertBackendResponse({ status: 200, body: "", location: null }),
		).toThrow();
	});

	it("rejects default, expired, mismatched, untrusted and chainless certificates", () => {
		expect(assertCertificateObservation(validObservation, { now, stored: validStored })).toBe(true);
		expect(() =>
			assertCertificateObservation(
				{ ...validObservation, subject: { CN: "TRAEFIK DEFAULT CERT" } },
				{ now, stored: validStored },
			),
		).toThrow("TRAEFIK_DEFAULT_CERT");
		expect(() =>
			assertCertificateObservation(
				{ ...validObservation, authorized: false },
				{ now, stored: validStored },
			),
		).toThrow("TLS_NOT_AUTHORIZED");
		expect(() =>
			assertCertificateObservation(
				{ ...validObservation, san: "DNS:other.example.com" },
				{ now, stored: validStored },
			),
		).toThrow("Hostname missing from SAN");
		expect(() =>
			assertCertificateObservation(
				{ ...validObservation, validTo: new Date(now - 1000).toUTCString() },
				{ now, stored: validStored },
			),
		).toThrow("VALIDITY");
		expect(() =>
			assertCertificateObservation(
				{ ...validObservation, issuerPresent: false },
				{ now, stored: validStored },
			),
		).toThrow("CHAIN");
		expect(() =>
			assertCertificateObservation(validObservation, {
				now,
				stored: { ...validStored, fingerprint: "different" },
			}),
		).toThrow("FINGERPRINT_MISMATCH");
	});

	it("rejects persistence and restart reuse false positives", () => {
		expect(assertStoredCertificate(validStored, now)).toBe(true);
		expect(() => assertStoredCertificate(null, now)).toThrow();
		expect(() =>
			assertStoredCertificate({ ...validStored, defaultCertificate: true }, now),
		).toThrow("default");
		expect(() =>
			assertStoredCertificate({ ...validStored, validTo: new Date(now - 1).toISOString() }, now),
		).toThrow("validity");
		expect(compareStored(validStored, { ...validStored })).toBe(true);
		expect(() =>
			compareStored(validStored, { ...validStored, fingerprint: "new" }),
		).toThrow("REISSUED");
		expect(() =>
			compareStored(validStored, { ...validStored, count: 2 }),
		).toThrow("INVENTORY_CHANGED");
	});
});
