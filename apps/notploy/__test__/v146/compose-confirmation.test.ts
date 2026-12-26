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
	getRemoteDocker: vi.fn(),
	listContainers: vi.fn(async () => [] as any[]),
	listServices: vi.fn(async () => [] as any[]),
	listTasks: vi.fn(async () => [] as any[]),
	listNetworks: vi.fn(async () => [] as any[]),
	createLabels: vi.fn((app: string, domain: any, entrypoint: string) => {
		const router = `traefik.http.routers.${app}-${domain.uniqueConfigKey}-${entrypoint}`;
		const service = `traefik.http.services.${app}-${domain.uniqueConfigKey}-${entrypoint}`;
		const labels = [
			`${router}.rule=Host(\`${domain.host}\`)`,
			`${router}.entrypoints=${entrypoint}`,
			`${service}.loadbalancer.server.port=${domain.port}`,
			`${router}.service=${app}-${domain.uniqueConfigKey}-${entrypoint}`,
		];
		if (
			domain.certificateType === "letsencrypt" &&
			entrypoint === "websecure"
		)
			labels.push(`${router}.tls.certresolver=letsencrypt`);
		return labels;
	}),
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
				return { where: mocks.updateWhere };
			},
		}),
	},
	domains: {
		domainId: "domainId",
		enabled: "enabled",
		domainType: "domainType",
		host: "host",
		https: "https",
		serviceName: "serviceName",
		port: "port",
		customEntrypoint: "customEntrypoint",
		tlsPlan: "tlsPlan",
	},
	deployments: {
		composeId: "composeId",
		createdAt: "createdAt",
		deploymentId: "deploymentId",
	},
}));

vi.mock("@notploy/server/utils/servers/remote-docker", () => ({
	getRemoteDocker: mocks.getRemoteDocker,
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
	certificateType: "letsencrypt",
	port: 3000,
	serviceName: "web",
	uniqueConfigKey: 4,
	customEntrypoint: null,
	tlsPlan: {
		strategy: "traefik-http-01",
		organizationId: "org",
		serverId: null,
		hostname: "app.example.com",
		renewalOwner: "traefik-acme",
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

const expectedLabels = () => [
	...mocks.createLabels("np-app", domain, "web"),
	...mocks.createLabels("np-app", domain, "websecure"),
	"traefik.enable=true",
	"traefik.docker.network=notploy-network",
];

const container = (overrides: Record<string, any> = {}) => ({
	State: "running",
	Labels: Object.fromEntries(
		expectedLabels().map((label) => {
			const index = label.indexOf("=");
			return [label.slice(0, index), label.slice(index + 1)];
		}),
	),
	NetworkSettings: { Networks: { "notploy-network": {} } },
	...overrides,
});

const withContainer = (patch: Record<string, string | null>) => {
	const base = container();
	const labels: Record<string, string> = {
		...base.Labels,
		"com.docker.compose.project": "np-app",
		"com.docker.compose.service": "web",
	};
	for (const [key, value] of Object.entries(patch)) {
		if (value === null) delete labels[key];
		else labels[key] = value;
	}
	return { ...base, Labels: labels };
};

const swarmService = (overrides: Record<string, any> = {}) => ({
	ID: "svc-1",
	Spec: {
		Name: "np-app_web",
		Labels: {
			"com.docker.stack.namespace": "np-app",
			"traefik.enable": "true",
			"traefik.swarm.network": "notploy-network",
			...Object.fromEntries(
				expectedLabels()
					.filter((label) => !label.startsWith("traefik.docker.network="))
					.map((label) => {
						const index = label.indexOf("=");
						return [label.slice(0, index), label.slice(index + 1)];
					}),
			),
		},
		TaskTemplate: { Networks: [{ Target: "net-1" }] },
	},
	UpdateStatus: { State: "completed" },
	ServiceStatus: { RunningTasks: 1, DesiredTasks: 1 },
	...overrides,
});

beforeEach(() => {
	vi.clearAllMocks();
	mocks.findCompose.mockResolvedValue(composeRow());
	mocks.findDeployment.mockResolvedValue({
		deploymentId: "dep-1",
		status: "done",
		createdAt: "2026-01-01T00:00:00.000Z",
	});
	mocks.getRemoteDocker.mockResolvedValue({
		listContainers: mocks.listContainers,
		listServices: mocks.listServices,
		listTasks: mocks.listTasks,
		listNetworks: mocks.listNetworks,
	});
	mocks.overview.mockResolvedValue({ runtimeAvailable: false, routers: [] });
	mocks.updateWhere.mockImplementation(() => ({
		returning: mocks.updateReturning,
	}));
	mocks.updateReturning.mockResolvedValue([{ domainId: "d1" }]);
	mocks.listContainers.mockResolvedValue([
		withContainer({
			"com.docker.compose.project": "np-app",
			"com.docker.compose.service": "web",
		}),
	]);
	mocks.listServices.mockResolvedValue([swarmService()]);
	mocks.listTasks.mockResolvedValue([
		{ DesiredState: "running", Status: { State: "running" } },
	]);
	mocks.listNetworks.mockResolvedValue([
		{ Id: "net-1", Name: "notploy-network" },
	]);
});

describe("Compose redeployRequired confirmation (v1.4.6)", () => {
	it("clears redeployRequired only after running container labels, service and network match locally", async () => {
		const result = await confirmComposeDomainTlsDeployment("c1");
		expect(result.confirmed).toEqual(["d1"]);
		expect(result.pending).toEqual([]);
		expect(mocks.updateSet).toHaveBeenCalledWith({
			tlsPlan: expect.objectContaining({ redeployRequired: false }),
		});
		// The generated Compose file is never treated as runtime proof.
		expect(mocks.loadLocal).not.toHaveBeenCalled();
		expect(mocks.getRemoteDocker).toHaveBeenCalledWith(undefined);
	});

	it("uses the authorized remote Docker client for remote Compose deployments", async () => {
		mocks.findCompose.mockResolvedValue(composeRow({ serverId: "remote-1" }));
		const result = await confirmComposeDomainTlsDeployment("c1");
		expect(result.confirmed).toEqual(["d1"]);
		expect(mocks.getRemoteDocker).toHaveBeenCalledWith("remote-1");
		expect(mocks.loadRemote).not.toHaveBeenCalled();
	});

	it("confirms Swarm deployments from the service specification, network attachment and running tasks", async () => {
		mocks.findCompose.mockResolvedValue(
			composeRow({ composeType: "stack", appName: "np-app" }),
		);
		const service = swarmService();
		service.Spec.Labels["traefik.swarm.network"] = "notploy-network";
		mocks.listServices.mockResolvedValue([service]);
		const result = await confirmComposeDomainTlsDeployment("c1");
		expect(result.confirmed).toEqual(["d1"]);
		expect(mocks.listServices).toHaveBeenCalled();
		expect(mocks.listContainers).not.toHaveBeenCalled();
	});

	it("rejects a Swarm service that is still updating or has non-running tasks", async () => {
		mocks.findCompose.mockResolvedValue(composeRow({ composeType: "stack" }));
		mocks.listServices.mockResolvedValue([
			swarmService({ UpdateStatus: { State: "updating" } }),
		]);
		expect((await confirmComposeDomainTlsDeployment("c1")).pending).toEqual(["d1"]);
		expect(mocks.updateSet).not.toHaveBeenCalled();

		mocks.listServices.mockResolvedValue([swarmService()]);
		mocks.listTasks.mockResolvedValue([
			{ DesiredState: "running", Status: { State: "starting" } },
		]);
		expect((await confirmComposeDomainTlsDeployment("c1")).pending).toEqual(["d1"]);
		expect(mocks.updateSet).not.toHaveBeenCalled();
	});

	it("rejects a running container with stale labels even if the generated Compose file is correct", async () => {
		mocks.loadLocal.mockResolvedValue({
			services: { web: { labels: expectedLabels() } },
		});
		mocks.listContainers.mockResolvedValue([
			withContainer({
				"com.docker.compose.project": "np-app",
				"com.docker.compose.service": "web",
				"traefik.http.routers.np-app-4-websecure.tls.certresolver": "old",
			}),
		]);
		const result = await confirmComposeDomainTlsDeployment("c1");
		expect(result.pending).toEqual(["d1"]);
		expect(result.diagnostics.d1?.code).toBe("RUNTIME_ROUTER_LABELS_STALE");
		expect(mocks.updateSet).not.toHaveBeenCalled();
	});

	it("rejects a rolling replacement with an obsolete running container", async () => {
		mocks.listContainers.mockResolvedValue([
			container({ Labels: { "com.docker.compose.service": "other" } }),
			withContainer({
				"com.docker.compose.project": "np-app",
				"com.docker.compose.service": "web",
				"traefik.http.routers.np-app-4-websecure.tls.certresolver": "stale",
			}),
		]);
		const result = await confirmComposeDomainTlsDeployment("c1");
		expect(result.pending).toEqual(["d1"]);
		expect(mocks.updateSet).not.toHaveBeenCalled();
	});

	it("rejects an incorrect Docker network attachment", async () => {
		mocks.listContainers.mockResolvedValue([
			withContainer({
				"com.docker.compose.project": "np-app",
				"com.docker.compose.service": "web",
			}),
		]);
		const base = container();
		mocks.listContainers.mockResolvedValue([
			{
				...base,
				Labels: {
					...base.Labels,
					"com.docker.compose.project": "np-app",
					"com.docker.compose.service": "web",
				},
				NetworkSettings: { Networks: { "other-network": {} } },
			},
		]);
		const result = await confirmComposeDomainTlsDeployment("c1");
		expect(result.pending).toEqual(["d1"]);
		expect(result.diagnostics.d1?.code).toBe("RUNTIME_NETWORK_NOT_ATTACHED");
		expect(mocks.updateSet).not.toHaveBeenCalled();
	});

	it("rejects an incorrect application port or certificate resolver label", async () => {
		const wrongPort = expectedLabels().map((label) =>
			label.includes("loadbalancer.server.port=3000")
				? label.replace("=3000", "=8080")
				: label,
		);
		mocks.listContainers.mockResolvedValue([
			{
				...container(),
				Labels: {
					...Object.fromEntries(
						wrongPort.map((label) => {
							const index = label.indexOf("=");
							return [label.slice(0, index), label.slice(index + 1)];
						}),
					),
					"com.docker.compose.project": "np-app",
					"com.docker.compose.service": "web",
				},
			},
		]);
		expect((await confirmComposeDomainTlsDeployment("c1")).pending).toEqual(["d1"]);
		expect(mocks.updateSet).not.toHaveBeenCalled();
	});

	it("keeps redeployRequired when the Docker runtime is unavailable or inconclusive", async () => {
		mocks.getRemoteDocker.mockRejectedValue(new Error("docker down"));
		const unavailable = await confirmComposeDomainTlsDeployment("c1");
		expect(unavailable.pending).toEqual(["d1"]);
		expect(unavailable.diagnostics.d1?.code).toBe("RUNTIME_DOCKER_UNAVAILABLE");
		expect(mocks.updateSet).not.toHaveBeenCalled();

		mocks.getRemoteDocker.mockResolvedValue({
			listContainers: mocks.listContainers,
			listServices: mocks.listServices,
			listTasks: mocks.listTasks,
			listNetworks: mocks.listNetworks,
		});
		mocks.listContainers.mockResolvedValue([]);
		const missing = await confirmComposeDomainTlsDeployment("c1");
		expect(missing.pending).toEqual(["d1"]);
		expect(missing.diagnostics.d1?.code).toBe("RUNTIME_SERVICE_NOT_RUNNING");
		expect(mocks.updateSet).not.toHaveBeenCalled();
	});

	it("recovers on the next confirmation once the runtime becomes available", async () => {
		mocks.listContainers.mockResolvedValueOnce([]);
		const first = await confirmComposeDomainTlsDeployment("c1");
		expect(first.pending).toEqual(["d1"]);
		const second = await confirmComposeDomainTlsDeployment("c1");
		expect(second.confirmed).toEqual(["d1"]);
	});

	it("requires an enabled matching runtime router when the Traefik API is available", async () => {
		mocks.overview.mockResolvedValue({ runtimeAvailable: true, routers: [] });
		const missing = await confirmComposeDomainTlsDeployment("c1");
		expect(missing.pending).toEqual(["d1"]);
		expect(missing.diagnostics.d1?.code).toBe("RUNTIME_ROUTER_MISSING");

		mocks.overview.mockResolvedValue({
			runtimeAvailable: true,
			routers: [
				{
					name: "np-app-4-websecure@docker",
					status: "disabled",
					service: "np-app-4-websecure@docker",
				},
			],
		});
		const disabled = await confirmComposeDomainTlsDeployment("c1");
		expect(disabled.pending).toEqual(["d1"]);
		expect(disabled.diagnostics.d1?.code).toBe(
			"RUNTIME_ROUTER_DISABLED_OR_MISMATCHED",
		);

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

	it("keeps redeployRequired when the deployment generation is not done, failed or cancelled", async () => {
		for (const status of ["running", "error", "cancelled"]) {
			mocks.findCompose.mockResolvedValue(composeRow({ composeStatus: status }));
			const result = await confirmComposeDomainTlsDeployment("c1");
			expect(result.pending).toEqual(["d1"]);
			expect(mocks.updateSet).not.toHaveBeenCalled();
		}
		mocks.findCompose.mockResolvedValue(composeRow());
		mocks.findDeployment.mockResolvedValue({
			deploymentId: "dep-1",
			status: "error",
			createdAt: "2026-01-01T00:00:00.000Z",
		});
		const failed = await confirmComposeDomainTlsDeployment("c1");
		expect(failed.pending).toEqual(["d1"]);
		expect(mocks.updateSet).not.toHaveBeenCalled();
	});

	it("rejects a stale deployment confirmation attempt", async () => {
		const stale = await confirmComposeDomainTlsDeployment("c1", {
			deploymentId: "dep-old",
		});
		expect(stale).toMatchObject({ confirmed: [], pending: ["d1"] });
		expect(stale.diagnostics.d1?.code).toBe(
			"DEPLOYMENT_GENERATION_NOT_CURRENT",
		);
		expect(mocks.updateSet).not.toHaveBeenCalled();
	});

	it("rejects confirmation when a newer deployment starts during verification", async () => {
		mocks.findDeployment
			.mockResolvedValueOnce({
				deploymentId: "dep-1",
				status: "done",
				createdAt: "2026-01-01T00:00:00.000Z",
			})
			.mockResolvedValueOnce({
				deploymentId: "dep-2",
				status: "done",
				createdAt: "2026-01-01T00:00:00.000Z",
			});
		const result = await confirmComposeDomainTlsDeployment("c1", {
			deploymentId: "dep-1",
		});
		expect(result.pending).toEqual(["d1"]);
		expect(result.diagnostics.d1?.code).toBe("DEPLOYMENT_GENERATION_CHANGED");
		expect(mocks.updateSet).not.toHaveBeenCalled();
	});

	it("preserves pending state when the plan, domain fields or certificate changed concurrently", async () => {
		mocks.updateReturning.mockResolvedValue([]);
		const result = await confirmComposeDomainTlsDeployment("c1");
		expect(result.pending).toEqual(["d1"]);
		expect(result.diagnostics.d1?.code).toBe(
			"CONCURRENT_CHANGE_OR_STALE_GENERATION",
		);
	});
});
