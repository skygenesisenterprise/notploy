import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
	servers: new Map<
		string,
		{
			serverId: string;
			organizationId: string;
			ipAddress: string | null;
			ingressMode?: string | null;
			ingressServerId?: string | null;
			privateRoutingAddress?: string | null;
			networkTransport?: string | null;
		}
	>(),
}));

vi.mock("@notploy/server/db", () => ({
	db: {
		query: {
			server: {
				findFirst: async ({
					where,
				}: {
					where: (table: any, helpers: { eq: (a: any, b: any) => any }) => any;
				}) => {
					// The where callback compares a marker column with the serverId.
					let foundId: string | null = null;
					where(
						{
							serverId: {
								__column: "serverId",
							},
						},
						{
							eq: (_column: any, value: string) => {
								foundId = value;
								return true;
							},
						},
					);
					return foundId ? (state.servers.get(foundId) ?? null) : null;
				},
			},
		},
	},
}));

import {
	IngressError,
	isCentralizedIngress,
	isUsablePrivateRoutingAddress,
	resolveIngressTarget,
} from "@notploy/server/services/ingress";
import { selectAvailablePort } from "@notploy/server/services/port-allocation";
import { buildCentralizedComposeConfig } from "@notploy/server/utils/traefik/centralized";

const org = "org-1";

const register = (
	serverId: string,
	patch: Partial<{
		organizationId: string;
		ipAddress: string | null;
		ingressMode: string | null;
		ingressServerId: string | null;
		privateRoutingAddress: string | null;
		networkTransport: string | null;
	}> = {},
) => {
	state.servers.set(serverId, {
		serverId,
		organizationId: patch.organizationId ?? org,
		ipAddress: patch.ipAddress ?? "10.10.10.20",
		ingressMode: patch.ingressMode ?? "distributed",
		ingressServerId: patch.ingressServerId ?? null,
		privateRoutingAddress: patch.privateRoutingAddress ?? null,
		networkTransport: patch.networkTransport ?? "private-network",
	});
};

beforeEach(() => {
	state.servers.clear();
});

describe("Ingress resolution (v1.4.8)", () => {
	it("resolves a local workload to the local instance", async () => {
		const target = await resolveIngressTarget({
			organizationId: org,
			workloadServerId: null,
		});
		expect(target).toMatchObject({
			workloadServerId: null,
			ingressServerId: null,
			ingressMode: "distributed",
			tlsOwnerServerId: null,
			transport: "local-docker",
		});
		expect(isCentralizedIngress(target)).toBe(false);
	});

	it("preserves distributed remote behaviour by default", async () => {
		register("remote-1");
		const target = await resolveIngressTarget({
			organizationId: org,
			workloadServerId: "remote-1",
		});
		expect(target).toMatchObject({
			workloadServerId: "remote-1",
			ingressServerId: "remote-1",
			ingressMode: "distributed",
			tlsOwnerServerId: "remote-1",
		});
		expect(isCentralizedIngress(target)).toBe(false);
	});

	it("selects the primary instance as ingress for centralized remote workloads", async () => {
		register("remote-1", {
			ingressMode: "centralized",
			ipAddress: "10.10.10.20",
			privateRoutingAddress: "10.10.10.20",
		});
		const target = await resolveIngressTarget({
			organizationId: org,
			workloadServerId: "remote-1",
		});
		expect(target).toMatchObject({
			workloadServerId: "remote-1",
			ingressServerId: null,
			ingressMode: "centralized",
			tlsOwnerServerId: null,
			transport: "private-network",
			privateRoutingAddress: "10.10.10.20",
		});
		expect(isCentralizedIngress(target)).toBe(true);
	});

	it("rejects loopback, unspecified and link-local private routing addresses", async () => {
		expect(isUsablePrivateRoutingAddress("10.10.10.20")).toBe(true);
		expect(isUsablePrivateRoutingAddress("192.168.1.5")).toBe(true);
		expect(isUsablePrivateRoutingAddress("127.0.0.1")).toBe(false);
		expect(isUsablePrivateRoutingAddress("0.0.0.0")).toBe(false);
		expect(isUsablePrivateRoutingAddress("::1")).toBe(false);
		expect(isUsablePrivateRoutingAddress("localhost")).toBe(false);
		expect(isUsablePrivateRoutingAddress("169.254.1.2")).toBe(false);
		expect(isUsablePrivateRoutingAddress("not-an-ip")).toBe(false);
	});

	it("rejects a cross-organization ingress server", async () => {
		register("remote-1", {
			ingressMode: "centralized",
			ingressServerId: "foreign-ingress",
		});
		register("foreign-ingress", { organizationId: "org-other" });
		await expect(
			resolveIngressTarget({
				organizationId: org,
				workloadServerId: "remote-1",
			}),
		).rejects.toMatchObject({
			code: "INGRESS_SERVER_ORGANIZATION_MISMATCH",
		});
	});

	it("requires an ingress server for dedicated mode", async () => {
		register("remote-1", { ingressMode: "dedicated" });
		await expect(
			resolveIngressTarget({
				organizationId: org,
				workloadServerId: "remote-1",
			}),
		).rejects.toBeInstanceOf(IngressError);
	});

	it("treats centralized ingress on the workload server itself as distributed", async () => {
		register("remote-1", {
			ingressMode: "centralized",
			ingressServerId: "remote-1",
		});
		const target = await resolveIngressTarget({
			organizationId: org,
			workloadServerId: "remote-1",
		});
		expect(target.ingressMode).toBe("distributed");
		expect(target.ingressServerId).toBe("remote-1");
		expect(isCentralizedIngress(target)).toBe(false);
	});
});

describe("Private port allocation selection", () => {
	it("picks a free port in range and stabilizes with the seed", () => {
		expect(
			selectAvailablePort({ used: [], start: 32000, end: 32002, seed: 0 }),
		).toBe(32000);
		expect(
			selectAvailablePort({
				used: [32000, 32002],
				start: 32000,
				end: 32002,
				seed: 0,
			}),
		).toBe(32001);
		expect(
			selectAvailablePort({
				used: [32000, 32001, 32002],
				start: 32000,
				end: 32002,
			}),
		).toBeNull();
	});
});

describe("Centralized Compose route generation", () => {
	const baseDomains = [
		{
			domainId: "d1",
			uniqueConfigKey: 1,
			host: "templates.example.com",
			port: 3000,
			serviceName: "web",
			path: "/",
			https: true,
			enabled: true,
			certificateType: "letsencrypt",
			customCertResolver: null,
			customEntrypoint: null,
			stripPath: false,
			internalPath: "/",
			middlewares: [] as string[],
			tlsPlan: {
				strategy: "traefik-http-01" as const,
				organizationId: org,
				serverId: "remote-1",
				hostname: "templates.example.com",
				renewalOwner: "traefik-acme" as const,
			},
		},
	];

	it("brackets a private IPv6 workload address in the upstream URL", () => {
		const config = buildCentralizedComposeConfig({
			appName: "np-app",
			domains: baseDomains,
			privateAddress: "fd00::20",
			allocations: { "web:3000": 32001 },
		});
		expect(config.http?.services?.["np-app-service-1"]).toMatchObject({
			loadBalancer: { servers: [{ url: "http://[fd00::20]:32001" }] },
		});
	});

	it("routes HTTP to HTTPS and points the service at the private upstream", () => {
		const config = buildCentralizedComposeConfig({
			appName: "np-app",
			domains: baseDomains,
			privateAddress: "10.0.0.20",
			allocations: { "web:3000": 32001 },
		});
		expect(config.http?.routers?.["np-app-1-web"]).toMatchObject({
			rule: "Host(`templates.example.com`)",
			entryPoints: ["web"],
			middlewares: ["redirect-to-https"],
			service: "np-app-service-1",
		});
		expect(config.http?.routers?.["np-app-1-websecure"]).toMatchObject({
			entryPoints: ["websecure"],
			tls: { certResolver: "letsencrypt" },
		});
		expect(
			(config.http?.services?.["np-app-service-1"] as any)?.loadBalancer
				?.servers[0].url,
		).toBe("http://10.0.0.20:32001");
	});

	it("preserves path rewriting, custom middlewares and skips disabled domains", () => {
		const config = buildCentralizedComposeConfig({
			appName: "np-app",
			domains: [
				{
					...baseDomains[0]!,
					path: "/api",
					stripPath: true,
					internalPath: "/v1",
					middlewares: ["rate-limit@file"],
				},
				{
					...baseDomains[0]!,
					domainId: "d2",
					uniqueConfigKey: 2,
					host: "disabled.example.com",
					enabled: false,
				},
			],
			privateAddress: "10.0.0.20",
			allocations: { "web:3000": 32001 },
		});
		const router = config.http?.routers?.["np-app-1-websecure"];
		expect(router?.rule).toBe(
			"Host(`templates.example.com`) && PathPrefix(`/api`)",
		);
		expect(router?.middlewares).toEqual([
			"notploy-gateway-errors",
			"stripprefix-np-app-1",
			"addprefix-np-app-1",
			"rate-limit@file",
		]);
		expect(config.http?.middlewares?.["stripprefix-np-app-1"]).toEqual({
			stripPrefix: { prefixes: ["/api"] },
		});
		expect(config.http?.routers?.["np-app-2-web"]).toBeUndefined();
	});

	it("supports multiple services using identical container ports", () => {
		const config = buildCentralizedComposeConfig({
			appName: "np-multi",
			domains: [
				{ ...baseDomains[0]!, domainId: "a", uniqueConfigKey: 3, host: "a.example.com" },
				{
					...baseDomains[0]!,
					domainId: "b",
					uniqueConfigKey: 4,
					host: "b.example.com",
					serviceName: "api",
				},
			],
			privateAddress: "10.0.0.20",
			allocations: { "web:3000": 32001, "api:3000": 32002 },
		});
		expect(
			(config.http?.services?.["np-multi-service-3"] as any)?.loadBalancer
				?.servers[0].url,
		).toBe("http://10.0.0.20:32001");
		expect(
			(config.http?.services?.["np-multi-service-4"] as any)?.loadBalancer
				?.servers[0].url,
		).toBe("http://10.0.0.20:32002");
	});
});
