import { describe, expect, it } from "vitest";
import {
	buildAttentionModel,
	buildCapacityModel,
	buildInfrastructureModel,
} from "@/components/dashboard/home/home-insights";
import type {
	DeploymentFeedLike,
	MonitoringDatasetLike,
	OperationalEventFeedLike,
	ServerLike,
	WorkloadLike,
} from "@/components/dashboard/home/types";

const settled = { isLoading: false, isError: false };
const failedSource = { isLoading: false, isError: true };
const loadingSource = { isLoading: true, isError: false };

const point = (overrides: Partial<MonitoringDatasetLike["data"] extends infer D ? (D extends Array<infer P> ? P : never) : never> = {}) => ({
	cpu: "50",
	cpuCores: 4,
	memUsedGB: "4",
	memTotal: "8",
	diskUsed: "40",
	totalDisk: "100",
	os: "linux",
	distro: "Debian",
	timestamp: "2026-12-29T10:00:00.000Z",
	...overrides,
});

const monitoring: MonitoringDatasetLike[] = [
	{
		serverId: "s-1",
		name: "alpha",
		data: [point({ cpu: "100", cpuCores: 2, memUsedGB: "6", memTotal: "8" })],
		error: null,
	},
	{
		serverId: "s-2",
		name: "beta",
		data: [point({ cpu: "0", cpuCores: 6, memUsedGB: "2", memTotal: "32", diskUsed: "60", totalDisk: "50" })],
		error: null,
	},
	{
		serverId: "s-3",
		name: "gamma",
		data: null,
		error: "connection refused",
	},
];

describe("buildCapacityModel", () => {
	it("weights CPU by cores and sums memory and storage", () => {
		const capacity = buildCapacityModel({
			monitoring,
			monitoringState: settled,
			canReadMonitoring: true,
		});
		expect(capacity.state).toBe("available");
		// (100*2 + 0*6) / 8 = 25
		expect(capacity.resources.find((r) => r.id === "cpu")?.percentage).toBe(25);
		// (6 + 2) / (8 + 32) = 20%
		expect(capacity.resources.find((r) => r.id === "memory")?.percentage).toBe(20);
		// (100*40/100 + 50*60/100) / 150 = 70/150 = 46.7
		expect(capacity.resources.find((r) => r.id === "storage")?.percentage).toBe(46.7);
		expect(capacity.reportingServers).toBe(2);
		expect(capacity.totalServers).toBe(3);
		expect(capacity.message).toContain("Metrics available for 2 of 3 servers");
	});

	it("does not count an offline server as zero consumption", () => {
		const offlineOnly = buildCapacityModel({
			monitoring: [monitoring[2]!],
			monitoringState: settled,
			canReadMonitoring: true,
		});
		expect(offlineOnly.reportingServers).toBe(0);
		expect(offlineOnly.resources.every((r) => r.percentage === null)).toBe(true);
	});

	it("reports a missing permission as restricted and a loading source as loading", () => {
		expect(
			buildCapacityModel({
				monitoring: undefined,
				monitoringState: settled,
				canReadMonitoring: false,
			}).state,
		).toBe("restricted");
		expect(
			buildCapacityModel({
				monitoring: undefined,
				monitoringState: loadingSource,
				canReadMonitoring: true,
			}).state,
		).toBe("loading");
		expect(
			buildCapacityModel({
				monitoring: undefined,
				monitoringState: failedSource,
				canReadMonitoring: true,
			}).state,
		).toBe("unavailable");
	});

	it("explains when monitoring is not configured", () => {
		const capacity = buildCapacityModel({
			monitoring: [
				{
					serverId: "s-1",
					name: "alpha",
					data: null,
					error: "Monitoring is not configured for this server.",
				},
			],
			monitoringState: settled,
			canReadMonitoring: true,
		});
		expect(capacity.reportingServers).toBe(0);
		expect(capacity.message).toContain("not configured");
	});
});

describe("buildInfrastructureModel", () => {
	const servers: ServerLike[] = [
		{ serverId: "s-1", name: "alpha", serverStatus: "active", serverType: "deploy", totalSum: 3 },
		{ serverId: "s-3", name: "gamma", serverStatus: "inactive", totalSum: 0 },
	];

	it("joins the latest sample per server and leaves unreported metrics null", () => {
		const infrastructure = buildInfrastructureModel({
			servers,
			serversState: settled,
			canReadServers: true,
			monitoring,
			monitoringState: settled,
			canReadMonitoring: true,
		});
		expect(infrastructure.state).toBe("available");
		expect(infrastructure.rows).toHaveLength(2);
		const alpha = infrastructure.rows[0]!;
		expect(alpha).toMatchObject({
			name: "alpha",
			status: "active",
			services: 3,
			cpu: 100,
			memory: 75,
			storage: 40,
			os: "Debian · linux",
		});
		const gamma = infrastructure.rows[1]!;
		expect(gamma.cpu).toBeNull();
		expect(gamma.memory).toBeNull();
		expect(gamma.sampleError).toBe("connection refused");
	});

	it("keeps metrics null when monitoring is not readable", () => {
		const infrastructure = buildInfrastructureModel({
			servers,
			serversState: settled,
			canReadServers: true,
			monitoring,
			monitoringState: settled,
			canReadMonitoring: false,
		});
		expect(infrastructure.rows.every((row) => row.cpu === null)).toBe(true);
	});

	it("reports restricted and failed server sources without rows", () => {
		expect(
			buildInfrastructureModel({
				servers: [],
				serversState: settled,
				canReadServers: false,
				monitoring: undefined,
				monitoringState: settled,
				canReadMonitoring: false,
			}).state,
		).toBe("restricted");
		expect(
			buildInfrastructureModel({
				servers: [],
				serversState: failedSource,
				canReadServers: true,
				monitoring: undefined,
				monitoringState: settled,
				canReadMonitoring: false,
			}).state,
		).toBe("unavailable");
	});
});

describe("buildAttentionModel", () => {
	const capacity = buildCapacityModel({
		monitoring: undefined,
		monitoringState: settled,
		canReadMonitoring: false,
	});

	const services: WorkloadLike[] = [
		{
			id: "app-1",
			status: "error",
			type: "application",
			name: "api",
			projectId: "p-1",
			projectName: "core",
			environmentId: "e-1",
			environmentName: "production",
		},
		{ id: "app-2", status: "done", name: "web" },
		{ id: "app-3", status: null, name: "stopped" },
	];

	const activity: DeploymentFeedLike = {
		recent: [],
		failed: [
			{
				deploymentId: "d-1",
				status: "error",
				createdAt: "2026-12-29T10:00:00.000Z",
				application: {
					applicationId: "app-1",
					name: "api",
					environment: {
						environmentId: "e-1",
						name: "production",
						project: { projectId: "p-1", name: "core" },
					},
				},
			},
			{
				deploymentId: "d-2",
				status: "error",
				createdAt: "2026-12-29T10:00:00.000Z",
				application: {
					applicationId: "app-9",
					name: "worker",
					environment: {
						environmentId: "e-1",
						name: "production",
						project: { projectId: "p-1", name: "core" },
					},
				},
			},
		],
	};

	const events: OperationalEventFeedLike = {
		actionRequired: [
			{
				eventId: "ev-1",
				title: "Backup destination unreachable",
				message: "The destination rejected the last upload.",
				severity: "warning",
				resourceHref: "/settings/destinations",
				lastSeenAt: "2026-12-29T09:00:00.000Z",
			},
		],
		recent: [],
	};

	it("lists verified conditions and avoids duplicating a failed service deployment", () => {
		const attention = buildAttentionModel({
			services,
			servicesState: settled,
			canReadServices: true,
			activity,
			activityState: settled,
			canReadDeployments: true,
			events,
			eventsState: settled,
			capacity,
		});
		expect(attention.state).toBe("available");
		expect(attention.items.map((item) => item.id)).toEqual([
			"service-application-app-1",
			"deployment-d-2",
			"event-ev-1",
		]);
		expect(attention.total).toBe(3);
	});

	it("does not flag intentionally idle services", () => {
		const attention = buildAttentionModel({
			services: [{ id: "app-3", status: null, name: "stopped" }],
			servicesState: settled,
			canReadServices: true,
			activity: { recent: [], failed: [] },
			activityState: settled,
			canReadDeployments: true,
			events: { actionRequired: [], recent: [] },
			eventsState: settled,
			capacity,
		});
		expect(attention.items).toEqual([]);
	});

	it("reports restricted when no source is readable", () => {
		const attention = buildAttentionModel({
			services: [],
			servicesState: settled,
			canReadServices: false,
			activity: undefined,
			activityState: settled,
			canReadDeployments: false,
			events: undefined,
			eventsState: failedSource,
			capacity,
		});
		expect(attention.state).toBe("restricted");
	});

	it("flags measured saturation from the monitoring aggregate", () => {
		const saturated = buildCapacityModel({
			monitoring: [
				{
					serverId: "s-1",
					name: "alpha",
					data: [point({ cpu: "91", cpuCores: 4 })],
					error: null,
				},
			],
			monitoringState: settled,
			canReadMonitoring: true,
		});
		const attention = buildAttentionModel({
			services: [],
			servicesState: settled,
			canReadServices: true,
			activity: { recent: [], failed: [] },
			activityState: settled,
			canReadDeployments: true,
			events: { actionRequired: [], recent: [] },
			eventsState: settled,
			capacity: saturated,
		});
		expect(attention.items.some((item) => item.id === "saturation-cpu")).toBe(true);
	});
});
