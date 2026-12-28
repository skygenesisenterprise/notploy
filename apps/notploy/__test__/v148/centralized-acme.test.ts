import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
	serverRow: null as null | {
		serverId: string;
		organizationId: string;
		ipAddress: string;
		ingressMode: string;
		ingressServerId: string | null;
		privateRoutingAddress: string | null;
		networkTransport: string;
	},
	localSettingsEmail: "ops@example.org" as string | null,
	remoteStaticEmail: null as string | null,
}));

vi.mock("@notploy/server/db", () => ({
	db: {
		query: {
			compose: {
				findFirst: async () => ({
					serverId: "remote-1",
					composeType: "docker-compose",
					environment: { project: { organizationId: "org-1" } },
				}),
			},
			webServerSettings: {
				findFirst: async () =>
					state.localSettingsEmail
						? { id: "ws-1", letsEncryptEmail: state.localSettingsEmail }
						: null,
				findMany: async () =>
					state.localSettingsEmail
						? [{ id: "ws-1", letsEncryptEmail: state.localSettingsEmail }]
						: [],
			},
			server: {
				findFirst: async ({ where }: any) => {
					if (typeof where !== "function") return state.serverRow;
					let id: string | null = null;
					where(
						{ serverId: {} },
						{
							eq: (_c: any, value: string) => {
								id = value;
								return true;
							},
						},
					);
					return state.serverRow && id === state.serverRow.serverId
						? state.serverRow
						: null;
				},
			},
			certificates: {
				findMany: vi.fn(async () => []),
				findFirst: vi.fn(async () => null),
			},
			domains: { findMany: vi.fn(async () => []), findFirst: vi.fn() },
			forwardAuthSettings: { findMany: vi.fn(async () => []) },
			organization: { findMany: vi.fn(), findFirst: vi.fn() },
		},
		update: vi.fn(),
	},
	certificates: { organizationId: "organizationId" },
	domains: { enabled: "enabled", domainId: "domainId" },
	forwardAuthSettings: { forwardAuthSettingsId: "id" },
	organization: { id: "id" },
	server: { serverId: "serverId", organizationId: "organizationId" },
	webServerSettings: { id: "id" },
}));

vi.mock("@notploy/server/services/traefik-runtime", () => ({
	getStaticConfig: vi.fn(async (serverId: string | null | undefined) => {
		if (serverId) {
			return {
				config: {
					certificatesResolvers: {
						letsencrypt: {
							acme: {
								...(state.remoteStaticEmail
									? { email: state.remoteStaticEmail }
									: {}),
								storage: "/acme/acme.json",
								httpChallenge: { entryPoint: "web" },
							},
						},
					},
				},
				raw: "remote-static",
				parseError: false,
			};
		}
		return {
			config: {
				certificatesResolvers: {
					letsencrypt: {
						acme: {
							email: state.localSettingsEmail ?? undefined,
							storage: "/acme/acme.json",
							httpChallenge: { entryPoint: "web" },
						},
					},
				},
			},
			raw: "local-static",
			parseError: false,
		};
	}),
	validateTraefikRoutingConfig: vi.fn(async () => ({ ok: true, issues: [] })),
	failedHttpAuthorization: vi.fn(async () => false),
}));

vi.mock("@notploy/server/services/dns-challenge", () => ({
	challengeTarget: vi.fn(async () => ({
		name: "_acme-challenge.app.example.com",
		zone: "example.com",
		ns: ["ns.example.com"],
	})),
	hasDnsChallengeProvider: vi.fn(async () => false),
}));

vi.mock("@notploy/server/services/certificate-assessment", () => ({
	assessTraefikCertificate: vi.fn(async () => ({
		presence: "absent",
		ownership: "none",
		validity: "none",
		renewalCapability: "none",
		issues: [],
		notBefore: null,
		notAfter: null,
	})),
}));

vi.mock("@notploy/server/utils/dns/resolution", async (load) => {
	const actual = await load<any>();
	return {
		...actual,
		networkContext: vi.fn(async (hostname: string) => ({
			hostname,
			valid: true,
			registrableDomain: "example.com",
			publicCertificateEligible: true,
			publicDns: { status: "NOERROR", addresses: ["93.184.216.34"] },
			privateDns: { status: "NOERROR", addresses: ["93.184.216.34"] },
			detectedContext: "public",
			publicDnsSource: "PUBLIC",
			privateDnsSource: "SYSTEM",
			publicDnsConfidence: "verified",
			privateDnsConfidence: "unverified",
		})),
	};
});

import { planDomain, planTls } from "@notploy/server/services/tls-plan";
import { getStaticConfig } from "@notploy/server/services/traefik-runtime";
import { tlsOwner } from "@notploy/server/utils/tls/strategy";

const route = {
	host: "app.example.com",
	https: true,
	certificateType: "letsencrypt" as const,
	customCertResolver: null,
	customEntrypoint: null,
};

const remoteTarget = { organizationId: "org-1", serverId: "remote-1" };

beforeEach(() => {
	vi.clearAllMocks();
	vi.stubEnv("NOTPLOY_HTTP01", "verified");
	vi.stubEnv("NOTPLOY_REMOTE_ACME_INHERITANCE", "");
	state.localSettingsEmail = "ops@example.org";
	state.remoteStaticEmail = null;
	state.serverRow = {
		serverId: "remote-1",
		organizationId: "org-1",
		ipAddress: "10.10.10.20",
		ingressMode: "centralized",
		ingressServerId: null,
		privateRoutingAddress: "10.10.10.20",
		networkTransport: "private-network",
	};
});

afterEach(() => {
	vi.unstubAllEnvs();
});

describe("Centralized ingress ACME resolution (v1.4.8)", () => {
	it("binds a private Compose without remote ACME to the main instance and reuses it", async () => {
		state.serverRow!.ingressMode = "distributed";
		const input = { ...route, composeId: "compose-1" };
		const plan = await planDomain(input);
		expect(plan).toMatchObject({ serverId: "remote-1", ingressServerId: null });
		expect(tlsOwner(plan!)).toBeNull();
		state.remoteStaticEmail = "remote@example.org";
		expect(await planDomain(input)).toEqual(plan);
		expect(getStaticConfig).not.toHaveBeenCalledWith("remote-1");
	});

	it("never automatically publishes a Compose port on a public interface", async () => {
		state.serverRow!.ingressMode = "distributed";
		state.serverRow!.privateRoutingAddress = "8.8.8.8";
		await expect(planDomain({ ...route, composeId: "compose-1" }))
			.rejects.toMatchObject({ code: "REMOTE_PRIVATE_ADDRESS_INVALID" });
	});

	it("plans TLS from the primary ingress even when the remote has no ACME email", async () => {
		const plan = await planTls(route, remoteTarget);
		expect(plan).toMatchObject({
			strategy: "traefik-http-01",
			renewalOwner: "traefik-acme",
			organizationId: "org-1",
			serverId: "remote-1",
			ingressServerId: null,
			hostname: "app.example.com",
		});
	});

	it("still fails when the centralized ingress itself has no ACME email", async () => {
		state.localSettingsEmail = null;
		await expect(planTls(route, remoteTarget)).rejects.toMatchObject({
			code: "ACME_EMAIL_NOT_CONFIGURED",
		});
	});

	it("keeps distributed remote ACME isolation unchanged", async () => {
		state.serverRow = {
			...state.serverRow!,
			ingressMode: "distributed",
		};
		state.remoteStaticEmail = null;
		await expect(planTls(route, remoteTarget)).rejects.toMatchObject({
			code: "ACME_EMAIL_NOT_CONFIGURED",
			scope: "remote",
		});
	});

	it("uses a distributed remote server's own Traefik email", async () => {
		state.serverRow = {
			...state.serverRow!,
			ingressMode: "distributed",
		};
		state.remoteStaticEmail = "remote@example.org";
		const plan = await planTls(route, remoteTarget);
		expect(plan).toMatchObject({
			strategy: "traefik-http-01",
			serverId: "remote-1",
		});
		expect(plan?.ingressServerId).toBeUndefined();
	});
});
