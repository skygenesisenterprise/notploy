import {
	buildTrustedOrigins,
	coerceTrustedOriginRequest,
	getEnvTrustedOrigins,
	getRequestTrustedOrigins,
	splitTrustedOriginList,
} from "@notploy/server/lib/trusted-origins";
import { describe, expect, it } from "vitest";

const baseEnv = { PORT: "3000" };

describe("splitTrustedOriginList", () => {
	it("splits on commas and whitespace and removes trailing slashes", () => {
		expect(
			splitTrustedOriginList(
				" http://localhost:3000/ , https://app.example.com\nhttp://192.168.1.20:3000/ ",
			),
		).toEqual([
			"http://localhost:3000",
			"https://app.example.com",
			"http://192.168.1.20:3000",
		]);
	});

	it("keeps wildcard patterns untouched", () => {
		expect(splitTrustedOriginList("https://*.example.com,*.example.org")).toEqual(
			["https://*.example.com", "*.example.org"],
		);
	});

	it("returns an empty list for an unset or empty value", () => {
		expect(splitTrustedOriginList()).toEqual([]);
		expect(splitTrustedOriginList("  ,  ")).toEqual([]);
	});
});

describe("getEnvTrustedOrigins", () => {
	it("reads BETTER_AUTH_TRUSTED_ORIGINS", () => {
		expect(
			getEnvTrustedOrigins({
				...baseEnv,
				BETTER_AUTH_TRUSTED_ORIGINS:
					"http://localhost:3000,http://192.168.1.20:3000",
			}),
		).toEqual(["http://localhost:3000", "http://192.168.1.20:3000"]);
	});
});

describe("getRequestTrustedOrigins", () => {
	const request = (headers: Record<string, string>) => ({
		headers: {
			get: (name: string) => headers[name.toLowerCase()] ?? null,
		},
	});

	it("trusts the origin and host the browser used, including the port", () => {
		const origins = getRequestTrustedOrigins(
			request({ origin: "http://192.168.1.20:3000", host: "192.168.1.20:3000" }),
			baseEnv,
		);

		expect(origins).toContain("http://192.168.1.20:3000");
		expect(origins).toContain("http://192.168.1.20");
		expect(origins).toContain("https://192.168.1.20:3000");
	});

	it("trusts the forwarded host behind a proxy", () => {
		const origins = getRequestTrustedOrigins(
			request({
				host: "api:4000",
				"x-forwarded-host": "notploy.example.com",
				"x-forwarded-proto": "https",
			}),
			baseEnv,
		);

		expect(origins).toContain("https://notploy.example.com");
		expect(origins).toContain("https://notploy.example.com:3000");
	});
});

describe("buildTrustedOrigins", () => {
	it("merges environment, stored, settings and request origins", () => {
		const origins = buildTrustedOrigins({
			env: {
				...baseEnv,
				BETTER_AUTH_URL: "https://notploy.example.com",
				BETTER_AUTH_TRUSTED_ORIGINS: "http://192.168.1.20:3000",
			},
			storedOrigins: ["https://sso.example.com/"],
			serverIp: "10.0.0.5",
			host: "notploy.example.com",
			https: true,
			request: {
				headers: {
					get: (name: string) =>
						name === "origin" ? "http://localhost:3000" : null,
				},
			},
			includeLocalDefaults: false,
		});

		expect(origins).toContain("https://notploy.example.com");
		expect(origins).toContain("http://192.168.1.20:3000");
		expect(origins).toContain("https://sso.example.com");
		expect(origins).toContain("http://10.0.0.5:3000");
		expect(origins).toContain("http://10.0.0.5");
		expect(origins).toContain("http://localhost:3000");
	});

	it("adds loopback defaults for self-hosted instances", () => {
		const origins = buildTrustedOrigins({ env: baseEnv });

		expect(origins).toContain("http://localhost:3000");
		expect(origins).toContain("http://127.0.0.1:3000");
		expect(origins).toContain("http://[::1]:3000");
	});

	it("does not add loopback defaults when they are disabled", () => {
		const origins = buildTrustedOrigins({
			env: baseEnv,
			includeLocalDefaults: false,
		});

		expect(origins).not.toContain("http://localhost:3000");
		expect(origins).not.toContain("http://127.0.0.1:3000");
	});
});

describe("coerceTrustedOriginRequest", () => {
	const request = {
		headers: new Headers({ origin: "http://localhost:3000" }),
	};

	it("accepts a Better Auth Request directly", () => {
		expect(coerceTrustedOriginRequest(request)).toBe(request);
	});

	it("accepts the { request } shape used by internal callers", () => {
		expect(coerceTrustedOriginRequest({ request })).toBe(request);
	});

	it("returns null when no request is available", () => {
		expect(coerceTrustedOriginRequest()).toBeNull();
		expect(coerceTrustedOriginRequest({})).toBeNull();
	});
});
