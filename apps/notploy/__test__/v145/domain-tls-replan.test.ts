import { describe, expect, it } from "vitest";
import { tlsRelevantChanged } from "@notploy/server/services/domain";

const base: any = {
	host: "app.example.com",
	https: true,
	certificateType: "letsencrypt",
	customCertResolver: null,
	customEntrypoint: null,
	tlsPlan: { strategy: "traefik-http-01" },
	enabled: true,
};

describe("tlsRelevantChanged", () => {
	it("does not replan for unrelated port/path changes", () => {
		expect(tlsRelevantChanged(base, { port: 3001 } as any)).toBe(false);
		expect(tlsRelevantChanged(base, { path: "/api" } as any)).toBe(false);
		expect(tlsRelevantChanged(base, { serviceName: "web" } as any)).toBe(false);
	});

	it("does not replan when full form resubmits same TLS values", () => {
		expect(tlsRelevantChanged(base, {
			host: "app.example.com",
			https: true,
			certificateType: "letsencrypt",
			customCertResolver: null,
			customEntrypoint: null,
			port: 3000,
			path: "/",
		} as any)).toBe(false);
	});

	it("replans on hostname change (normalized)", () => {
		expect(tlsRelevantChanged(base, { host: "APP.example.com." } as any)).toBe(false);
		expect(tlsRelevantChanged(base, { host: "other.example.com" } as any)).toBe(true);
	});

	it("replans on https/cert type/resolver/entrypoint change", () => {
		expect(tlsRelevantChanged(base, { https: false } as any)).toBe(true);
		expect(tlsRelevantChanged(base, { certificateType: "custom" } as any)).toBe(true);
		expect(tlsRelevantChanged(base, { customCertResolver: "myres" } as any)).toBe(true);
		expect(tlsRelevantChanged(base, { customEntrypoint: "webalt" } as any)).toBe(true);
	});

	it("replans legacy enabled https domain without tls plan", () => {
		expect(tlsRelevantChanged({ ...base, tlsPlan: null }, { enabled: true } as any)).toBe(true);
		expect(tlsRelevantChanged({ ...base, tlsPlan: null, https: false }, { enabled: true } as any)).toBe(false);
	});
});
