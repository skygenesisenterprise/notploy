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
					let foundId: string | null = null;
					where(
						{ serverId: {} },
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
	resolveIngressTarget,
} from "@notploy/server/services/ingress";
import {
	buildCentralizedComposeConfig,
	centralizedComposeFileName,
	centralizedComposeIdentity,
	centralizedRouterName,
	centralizedServiceName,
	normalizeTraefikIdentity,
} from "@notploy/server/utils/traefik/centralized";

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

describe("Ingress hardening (v1.4.8 phase 2)", () => {
	it("rejects dedicated mode with a structured capability error", async () => {
		register("remote-1", {
			ingressMode: "dedicated",
			ingressServerId: "ingress-1",
		});
		register("ingress-1");
		await expect(
			resolveIngressTarget({ organizationId: org, workloadServerId: "remote-1" }),
		).rejects.toMatchObject({
			code: "INGRESS_MODE_UNSUPPORTED",
		});
	});

	it("requires a usable private routing address for centralized ingress", async () => {
		register("remote-1", {
			ingressMode: "centralized",
			ipAddress: "127.0.0.1",
			privateRoutingAddress: null,
		});
		await expect(
			resolveIngressTarget({ organizationId: org, workloadServerId: "remote-1" }),
		).rejects.toMatchObject({ code: "REMOTE_PRIVATE_ADDRESS_MISSING" });

		register("remote-1", {
			ingressMode: "centralized",
			ipAddress: "10.10.10.20",
			privateRoutingAddress: "localhost",
		});
		await expect(
			resolveIngressTarget({ organizationId: org, workloadServerId: "remote-1" }),
		).rejects.toMatchObject({ code: "REMOTE_PRIVATE_ADDRESS_INVALID" });
	});

	it("rejects unsupported centralized transports and unknown modes", async () => {
		register("remote-1", {
			ingressMode: "centralized",
			privateRoutingAddress: "10.10.10.20",
			networkTransport: "wireguard",
		});
		await expect(
			resolveIngressTarget({ organizationId: org, workloadServerId: "remote-1" }),
		).rejects.toMatchObject({ code: "INGRESS_TRANSPORT_UNSUPPORTED" });

		register("remote-1", {
			ingressMode: "bogus",
			privateRoutingAddress: "10.10.10.20",
		});
		await expect(
			resolveIngressTarget({ organizationId: org, workloadServerId: "remote-1" }),
		).rejects.toBeInstanceOf(IngressError);
	});

	it("returns explicit capability metadata for centralized topology", async () => {
		register("remote-1", {
			ingressMode: "centralized",
			privateRoutingAddress: "10.10.10.20",
		});
		const target = await resolveIngressTarget({
			organizationId: org,
			workloadServerId: "remote-1",
		});
		expect(target.capabilities).toEqual({
			publicRouting: true,
			tls: true,
			privateNetworking: true,
		});
	});
});

describe("Centralized route identity (v1.4.8 phase 2)", () => {
	it("generates deterministic exact identities and normalizes provider suffixes", () => {
		expect(centralizedServiceName("np-app", 7)).toBe("np-app-service-7");
		expect(centralizedRouterName("np-app", 7, "websecure")).toBe(
			"np-app-7-websecure",
		);
		expect(
			centralizedComposeIdentity({
				appName: "np-app",
				uniqueConfigKey: 7,
				https: true,
			}),
		).toEqual({
			serviceName: "np-app-service-7",
			routerName: "np-app-7-websecure",
			entrypoint: "websecure",
		});
		expect(normalizeTraefikIdentity("np-app-7-websecure@file")).toBe(
			"np-app-7-websecure",
		);
		expect(normalizeTraefikIdentity("np-app-service-7@docker")).toBe(
			"np-app-service-7",
		);
	});

	it("sanitizes file names and rejects unsafe host or path input", () => {
		expect(centralizedComposeFileName("../../etc/passwd")).toBe(
			"compose-etc_passwd",
		);
		expect(centralizedComposeFileName("my app")).toBe("compose-my_app");
		expect(() =>
			buildCentralizedComposeConfig({
				appName: "np-app",
				domains: [
					{
						uniqueConfigKey: 1,
						host: "bad`host",
						port: 3000,
						serviceName: "web",
						enabled: true,
					},
				],
				privateAddress: "10.0.0.2",
				allocations: { "web:3000": 32000 },
			}),
		).toThrow("INVALID_ROUTE_HOST");
		expect(() =>
			buildCentralizedComposeConfig({
				appName: "np-app",
				domains: [
					{
						uniqueConfigKey: 1,
						host: "app.example.com",
						path: "api",
						port: 3000,
						serviceName: "web",
						enabled: true,
					},
				],
				privateAddress: "10.0.0.2",
				allocations: { "web:3000": 32000 },
			}),
		).toThrow("INVALID_ROUTE_PATH");
	});

	it("associates each router with its own deterministic service", () => {
		const config = buildCentralizedComposeConfig({
			appName: "np-app",
			domains: [
				{
					uniqueConfigKey: 11,
					host: "app.example.com",
					port: 3000,
					serviceName: "web",
					enabled: true,
					https: true,
				},
			],
			privateAddress: "10.0.0.2",
			allocations: { "web:3000": 32010 },
		});
		const router = config.http?.routers?.["np-app-11-websecure"];
		expect(router?.service).toBe("np-app-service-11");
		expect(router?.service).not.toBe("np-app-11-websecure");
	});
});
