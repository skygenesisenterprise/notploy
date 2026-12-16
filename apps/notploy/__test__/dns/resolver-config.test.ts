import {
	parseResolverServers,
	classifyResolverSetting,
	publicResolver,
} from "@notploy/server/utils/dns/resolution";
import { afterEach, describe, expect, it } from "vitest";

const previousPublicDns = process.env.NOTPLOY_PUBLIC_DNS;
afterEach(() => {
	if (previousPublicDns === undefined) delete process.env.NOTPLOY_PUBLIC_DNS;
	else process.env.NOTPLOY_PUBLIC_DNS = previousPublicDns;
});

describe("adaptive DNS resolver configuration", () => {
	it("accepts IP lists and rejects names or junk without falling back silently", () => {
		expect(parseResolverServers("1.1.1.1, 8.8.8.8")).toEqual(["1.1.1.1", "8.8.8.8"]);
		expect(parseResolverServers("2606:4700:4700::1111")).toEqual(["2606:4700:4700::1111"]);
		expect(parseResolverServers("dns.example.com")).toBeNull();
		expect(parseResolverServers("1.1.1.1,not-an-ip")).toBeNull();
		expect(parseResolverServers("")).toBeNull();
		expect(parseResolverServers(undefined)).toBeNull();
	});

	it("classifies unconfigured, valid and invalid settings", () => {
		expect(classifyResolverSetting("public", undefined).status).toBe("unconfigured");
		expect(classifyResolverSetting("public", "1.1.1.1").status).toBe("valid");
		expect(classifyResolverSetting("public", "example.com").status).toBe("invalid");
		expect(classifyResolverSetting("upstream", "127.0.0.1").status).toBe("invalid");
	});

	it("fails closed when the configured public resolver is invalid", () => {
		process.env.NOTPLOY_PUBLIC_DNS = "dns.example.com";
		expect(() => publicResolver()).toThrow(/PUBLIC_DNS_RESOLVER_INVALID/);
		process.env.NOTPLOY_PUBLIC_DNS = "1.1.1.1";
		expect(() => publicResolver()).not.toThrow();
		delete process.env.NOTPLOY_PUBLIC_DNS;
		expect(() => publicResolver()).toThrow(/PUBLIC_DNS_RESOLVER_REQUIRED/);
	});

	it("validates ACME and HTTP-01 controls", () => {
		expect(classifyResolverSetting("acme", "true").status).toBe("valid");
		expect(classifyResolverSetting("acme", "yes").status).toBe("invalid");
		expect(classifyResolverSetting("http01", "verified").status).toBe("valid");
		expect(classifyResolverSetting("http01", "disabled").status).toBe("valid");
		expect(classifyResolverSetting("http01", "maybe").status).toBe("invalid");
		expect(classifyResolverSetting("dns01Hosts", "*.example.com, app.example.com").status).toBe("valid");
		expect(classifyResolverSetting("dns01Hosts", "bad host").status).toBe("invalid");
	});
});
