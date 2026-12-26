import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	findCompose: vi.fn(),
	findDeployment: vi.fn(),
	updateSet: vi.fn(),
	updateReturning: vi.fn(async () => [{ domainId: "d1" }]),
	updateWhere: vi.fn(),
	loadLocal: vi.fn(),
	loadRemote: vi.fn(),
	overview: vi.fn(),
	listContainers: vi.fn(async () => [] as any[]),
	createLabels: vi.fn((_app: string, _domain: any, entrypoint: string) => [
		`label.${entrypoint}=ok`,
	]),
}));

vi.mock("@notploy/server/db", () => ({
	db: {
		query: {
			compose: { findFirst: mocks.findCompose },
			deployments: { findFirst: mocks.findDeployment },
			domains: { findMany: vi.fn(async () => []) },
		},
		update: () => ({
			set: (value: unknown) => {
				mocks.updateSet(value);
				return {
					where: mocks.updateWhere,
				};
			},
		}),
	},
	domains: { domainId: "domainId", enabled: "enabled", domainType: "domainType" },
	deployments: { composeId: "composeId", createdAt: "createdAt" },
}));

vi.mock("@notploy/server/utils/servers/remote-docker", () => ({
	getRemoteDocker: vi.fn(async () => ({
		listContainers: mocks.listContainers,
	})),
}));

vi.mock("@notploy/server/utils/docker/domain", () => ({
	createDomainLabels: mocks.createLabels,
	loadDockerCompose: mocks.loadLocal,
	loadDockerComposeRemote: mocks.loadRemote,
}));

vi.mock("@notploy/server/services/traefik-runtime", () => ({
	getTraefikRuntimeOverview: mocks.overview,
}));

import { confirmComposeDomainTlsDeployment } from "@notploy/server/services/compose-tls-confirm";

const domain = {
	domainId: "d1",
	host: "app.example.com",
	enabled: true,
	https: true,
	serviceName: "web",
	uniqueConfigKey: 4,
	customEntrypoint: null,
	tlsPlan: {
		strategy: "traefik-http-01",
		organizationId: "org",
		serverId: null,
		hostname: "app.example.com",
		redeployRequired: true,
	},
};

const composeRow = (overrides: Record<string, unknown> = {}) => ({
	composeId: "c1",
	appName: "np-app",
	composeType: "docker-compose",
	composeStatus: "done",
	serverId: null,
	isolatedDeployment: false,
	suffix: "",
	domains: [domain],
	...overrides,
});

const deployedSpec = () => ({
	services: {
		web: {
			labels: [
				"label.web=ok",
				"label.websecure=ok",
				"traefik.docker.network=notploy-network",
			],
			networks: { "notploy-network": {} },
		},
	},
});

beforeEach(() => {
	vi.clearAllMocks();
	mocks.findCompose.mockResolvedValue(composeRow());
	mocks.findDeployment.mockResolvedValue({ deploymentId: "dep-1", status: "done" });
	mocks.loadLocal.mockResolvedValue(deployedSpec());
	mocks.overview.mockResolvedValue({ runtimeAvailable: false, routers: [] });
	mocks.updateWhere.mockImplementation(() => ({
		returning: mocks.updateReturning,
	}));
	mocks.updateReturning.mockResolvedValue([{ domainId: "d1" }]);
	mocks.listContainers.mockResolvedValue([]);
});

describe("Compose redeployRequired confirmation (v1.4.6)", () => {
	it("clears redeployRequired only after labels, service and network match locally", async () => {
		const result = await confirmComposeDomainTlsDeployment("c1");
		expect(result).toEqual({ confirmed: ["d1"], pending: [] });
		expect(mocks.updateSet).toHaveBeenCalledWith({
			tlsPlan: expect.objectContaining({ redeployRequired: false }),
		});
		expect(mocks.loadLocal).toHaveBeenCalled();
	});

	it("uses the remote reader for remote Compose deployments", async () => {
		mocks.findCompose.mockResolvedValue(composeRow({ serverId: "remote-1" }));
		mocks.loadRemote.mockResolvedValue(deployedSpec());
		const result = await confirmComposeDomainTlsDeployment("c1");
		expect(result.confirmed).toEqual(["d1"]);
		expect(mocks.loadRemote).toHaveBeenCalled();
		expect(mocks.loadLocal).not.toHaveBeenCalled();
	});

	it("keeps redeployRequired when labels or network do not match", async () => {
		mocks.loadLocal.mockResolvedValue({
			services: {
				web: {
					labels: ["label.web=ok"],
					networks: { "notploy-network": {} },
				},
			},
		});
		const result = await confirmComposeDomainTlsDeployment("c1");
		expect(result).toEqual({ confirmed: [], pending: ["d1"] });
		expect(mocks.updateSet).not.toHaveBeenCalled();
	});

	it("keeps redeployRequired when the deployment generation is not done", async () => {
		mocks.findCompose.mockResolvedValue(composeRow({ composeStatus: "running" }));
		const result = await confirmComposeDomainTlsDeployment("c1");
		expect(result.pending).toEqual(["d1"]);
		expect(mocks.updateSet).not.toHaveBeenCalled();
	});

	it("keeps redeployRequired after a failed deployment", async () => {
		mocks.findCompose.mockResolvedValue(composeRow({ composeStatus: "error" }));
		mocks.findDeployment.mockResolvedValue({ deploymentId: "dep-1", status: "error" });
		const result = await confirmComposeDomainTlsDeployment("c1");
		expect(result).toEqual({ confirmed: [], pending: ["d1"] });
		expect(mocks.updateSet).not.toHaveBeenCalled();
	});

	it("does not confirm when neither the deployed file nor Docker runtime is verifiable", async () => {
		mocks.loadLocal.mockResolvedValue(null);
		mocks.listContainers.mockResolvedValue([]);
		const result = await confirmComposeDomainTlsDeployment("c1");
		expect(result).toEqual({ confirmed: [], pending: ["d1"] });
		expect(mocks.updateSet).not.toHaveBeenCalled();
	});

	it("rejects a stale deployment generation and a newer running deployment", async () => {
		// Latest completed deployment is dep-1, an older dep-old caller must not
		// clear a newer pending configuration.
		const stale = await confirmComposeDomainTlsDeployment("c1", { deploymentId: "dep-old" });
		expect(stale).toEqual({ confirmed: [], pending: ["d1"] });
		expect(mocks.updateSet).not.toHaveBeenCalled();

		// A newer running deployment blocks confirmation from any older completion.
		mocks.findDeployment.mockResolvedValue({ deploymentId: "dep-new", status: "running" });
		const newer = await confirmComposeDomainTlsDeployment("c1");
		expect(newer.pending).toEqual(["d1"]);
		expect(mocks.updateSet).not.toHaveBeenCalled();
	});

	it("preserves pending state when the plan changed concurrently", async () => {
		mocks.updateReturning.mockResolvedValue([]);
		const result = await confirmComposeDomainTlsDeployment("c1");
		expect(result).toEqual({ confirmed: [], pending: ["d1"] });
	});

	it("falls back to Docker runtime labels when the Compose file is unreadable", async () => {
		mocks.loadLocal.mockResolvedValue(null);
		mocks.listContainers.mockResolvedValue([
			{
				Labels: {
					"traefik.docker.network": "notploy-network",
					"label.web": "ok",
					"label.websecure": "ok",
					"com.docker.compose.service": "web",
				},
				NetworkSettings: { Networks: { "notploy-network": {} } },
			},
		]);
		const result = await confirmComposeDomainTlsDeployment("c1");
		expect(result.confirmed).toEqual(["d1"]);
	});

	it("requires the runtime router when Traefik runtime is available", async () => {
		mocks.overview.mockResolvedValue({ runtimeAvailable: true, routers: [] });
		expect((await confirmComposeDomainTlsDeployment("c1")).pending).toEqual(["d1"]);

		mocks.overview.mockResolvedValue({
			runtimeAvailable: true,
			routers: [
				{
					name: "np-app-4-websecure@docker",
					status: "enabled",
					service: "np-app-4-websecure@docker",
				},
			],
		});
		expect((await confirmComposeDomainTlsDeployment("c1")).confirmed).toEqual([
			"d1",
		]);
	});
});
