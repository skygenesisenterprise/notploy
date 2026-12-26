import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	current: null as any,
	inserted: null as any,
	updated: null as any,
	planDomain: vi.fn(),
	domainTarget: vi.fn(),
	composeFind: vi.fn(),
	serverFind: vi.fn(),
	manageDomain: vi.fn(),
}));

vi.mock("@notploy/server/db", () => ({
	db: {
		query: {
			domains: { findFirst: async () => mocks.current },
			compose: { findFirst: mocks.composeFind },
			server: { findFirst: mocks.serverFind },
			certificates: { findFirst: vi.fn(), findMany: vi.fn(async () => []) },
			previewDeployments: { findFirst: vi.fn() },
			applications: { findFirst: vi.fn() },
		},
		transaction: async (callback: (tx: any) => Promise<unknown>) =>
			callback({
				insert: () => ({
					values: (value: any) => ({
						returning: async () => {
							mocks.inserted = value;
							return [{ domainId: "new-domain", ...value }];
						},
					}),
				}),
			}),
		update: () => ({
			set: (value: any) => {
				mocks.updated = value;
				return {
					where: () => ({
						returning: async () => [{ ...mocks.current, ...value }],
					}),
				};
			},
		}),
	},
	domains: {
		domainId: "domainId",
		__name: "domains",
	},
}));

vi.mock("@notploy/server/services/tls-plan", () => ({
	planDomain: mocks.planDomain,
	domainTarget: mocks.domainTarget,
}));

vi.mock("@notploy/server/utils/traefik/domain", () => ({
	manageDomain: mocks.manageDomain,
}));

vi.mock("@notploy/server/services/web-server-settings", () => ({
	getWebServerSettings: vi.fn(),
}));

vi.mock("@notploy/server/services/certificate-runtime", () => ({
	clearCertificateRuntimeCache: vi.fn(),
}));

vi.mock("@notploy/server/services/application", () => ({
	findApplicationById: vi.fn(),
}));

vi.mock("@notploy/server/services/cdn", () => ({
	detectCDNProvider: vi.fn(() => null),
}));

vi.mock("@notploy/server/utils/dns/resolution", async (load) => {
	const actual = await load<any>();
	return {
		...actual,
		networkContext: vi.fn(),
	};
});

import {
	createDomain,
	updateDomainById,
} from "@notploy/server/services/domain";

beforeEach(() => {
	vi.clearAllMocks();
	mocks.current = {
		domainId: "d1",
		host: "old.example.com",
		https: true,
		certificateType: "letsencrypt",
		customCertResolver: null,
		customEntrypoint: null,
		enabled: true,
		domainType: "compose",
		composeId: "c-remote",
		applicationId: null,
		previewDeploymentId: null,
		path: "/",
		port: 3000,
		serviceName: "web",
		uniqueConfigKey: 7,
		tlsPlan: {
			strategy: "traefik-http-01",
			organizationId: "org",
			serverId: "remote-1",
			hostname: "old.example.com",
			renewalOwner: "traefik-acme",
		},
	};
	mocks.planDomain.mockImplementation(async (route: any) => ({
		strategy: "traefik-http-01",
		organizationId: "org",
		serverId: route.composeId === "c-remote" ? "remote-1" : null,
		hostname: route.host,
		renewalOwner: "traefik-acme",
	}));
	mocks.domainTarget.mockResolvedValue({
		organizationId: "org",
		serverId: "remote-1",
	});
});

describe("Compose domain routing state (v1.4.7)", () => {
	it("marks a newly created Compose TLS plan as requiring redeploy", async () => {
		await createDomain({
			host: "new.example.com",
			composeId: "c-new",
			https: true,
			certificateType: "letsencrypt",
			domainType: "compose",
		} as any);

		expect(mocks.inserted?.tlsPlan).toMatchObject({
			strategy: "traefik-http-01",
			redeployRequired: true,
		});
	});

	it("marks a Compose domain update as requiring redeploy and keeps the remote target", async () => {
		mocks.domainTarget.mockImplementation(async (route: any) => ({
			organizationId: "org",
			serverId: route.composeId === "c-remote" ? "remote-1" : null,
		}));
		mocks.planDomain.mockImplementation(async (route: any) => {
			const target = await mocks.domainTarget(route);
			return {
				strategy: "traefik-http-01",
				organizationId: target.organizationId,
				serverId: target.serverId,
				hostname: route.host,
				renewalOwner: "traefik-acme",
			};
		});

		const updated = await updateDomainById("d1", { host: "updated.example.com" });

		expect(updated?.tlsPlan).toMatchObject({
			hostname: "updated.example.com",
			serverId: "remote-1",
			redeployRequired: true,
		});
		expect(mocks.manageDomain).not.toHaveBeenCalled();
	});

	it("marks a Compose domain toggle as requiring redeploy", async () => {
		const updated = await updateDomainById("d1", { enabled: false });
		expect(updated?.tlsPlan).toMatchObject({
			strategy: "traefik-http-01",
			serverId: "remote-1",
			redeployRequired: true,
		});
	});
});
