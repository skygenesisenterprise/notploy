import { describe, expect, it } from "vitest";
import { tlsRelevantChanged } from "@notploy/server/services/domain";
import { apiCreateDomain, apiUpdateDomain } from "@notploy/server/db/schema/domain";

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
	it("invalidates preview changes and strips client-supplied TLS ownership", () => {
		expect(tlsRelevantChanged({ ...base, previewDeploymentId: "first" }, { previewDeploymentId: "second" })).toBe(true);
		const payload = { ...base, domainId: "route", applicationId:"app", serverId:"other", organizationId:"other", certificateId:"other", customCertResolver:"" };
		for (const result of [apiCreateDomain.parse(payload), apiUpdateDomain.parse(payload)]) {
			for(const key of ["tlsPlan", "serverId", "organizationId", "certificateId"]) expect(result).not.toHaveProperty(key);
		}
		expect(apiUpdateDomain.parse(payload)).not.toHaveProperty("applicationId");
	});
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

	it("replans when target ownership changes or letsencrypt plan is missing", () => {
		expect(tlsRelevantChanged({ ...base, applicationId: "a1" } as any, { applicationId: "a2" } as any)).toBe(true);
		expect(tlsRelevantChanged({ ...base, composeId: "c1" } as any, { composeId: "c2" } as any)).toBe(true);
		expect(tlsRelevantChanged({ ...base, tlsPlan: null } as any, { https: true, certificateType: "letsencrypt" } as any)).toBe(true);
	});
});
