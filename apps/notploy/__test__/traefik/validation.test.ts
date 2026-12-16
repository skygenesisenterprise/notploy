import {
	assertValidTraefikConfig,
	parseAndValidateTraefikYaml,
	validateTraefikConfig,
} from "@notploy/server/utils/traefik/validation";
import { describe, expect, it } from "vitest";

describe("Traefik dynamic configuration validation", () => {
	it("accepts cross-file service and middleware references", () => {
		// The file provider loads many files from one directory; a router may
		// legitimately reference a service declared in a different file.
		const result = validateTraefikConfig({
			http: {
				routers: {
					"app-router-1": {
						rule: "Host(`app.example.com`)",
						service: "app-service@file",
						middlewares: ["security@file"],
						entryPoints: ["websecure"],
					},
				},
			},
		});
		expect(result.ok).toBe(true);
		expect(result.errors).toEqual([]);
	});

	it("accepts administrator-owned middleware plugins", () => {
		expect(
			validateTraefikConfig({
				http: {
					middlewares: {
						custom: { plugin: { myPlugin: { enabled: true } } },
					},
				},
			}).ok,
		).toBe(true);
	});

	it("rejects structurally invalid routers and services", () => {
		const result = validateTraefikConfig({
			http: {
				routers: { broken: { service: "svc" } },
				services: { svc: {} },
			},
		});
		expect(result.ok).toBe(false);
		expect(result.errors.map((e) => e.code)).toContain("ROUTER_RULE_MISSING");
		expect(result.errors.map((e) => e.code)).toContain("SERVICE_KIND_MISSING");
	});

	it("rejects multiple service kinds and invalid TLS versions", () => {
		const result = validateTraefikConfig({
			http: {
				services: {
					svc: {
						loadBalancer: { servers: [{ url: "http://127.0.0.1:3000" }] },
						weighted: { services: [] },
					},
				},
			},
			tls: { options: { default: { minVersion: "TLSv1.0" } } },
		});
		expect(result.errors.map((e) => e.code)).toEqual(
			expect.arrayContaining(["SERVICE_KIND_AMBIGUOUS", "TLS_VERSION_INVALID"]),
		);
	});

	it("reports YAML parse errors with a stable code", () => {
		const result = parseAndValidateTraefikYaml("http:\n  routers: [oops");
		expect(result.ok).toBe(false);
		expect(result.errors[0]?.code).toBe("YAML_PARSE_ERROR");
	});

	it("throws a readable error from assertValidTraefikConfig", () => {
		expect(() => assertValidTraefikConfig([])).toThrow(/TRAEFIK_CONFIG_INVALID/);
	});
});
