import { deploymentTarget, relativeTime } from "./home-activity";
import { metricState } from "./home-state";
import type {
	DeploymentFeedLike,
	HomeAttentionItem,
	HomeAttentionModel,
	HomeCapacityModel,
	HomeCapacityResource,
	HomeInfrastructureModel,
	HomeInfrastructureRow,
	MetricState,
	MonitoringDatasetLike,
	MonitoringPointLike,
	OperationalEventFeedLike,
	ServerLike,
	SourceState,
	WorkloadLike,
} from "./types";

/**
 * Pure builders behind the Home operational panels: resource usage,
 * infrastructure overview and attention. They never invent a value: a server
 * that did not report is left out of the aggregate (and counted in the
 * coverage line), and an unreadable source is reported as such.
 */

const numeric = (value: string | number | null | undefined): number | null => {
	if (value === null || value === undefined || value === "") return null;
	const parsed =
		typeof value === "number" ? value : Number.parseFloat(String(value));
	return Number.isFinite(parsed) ? parsed : null;
};

const percentage = (used: number | null, total: number | null): number | null => {
	if (used === null || total === null || total <= 0) return null;
	return Math.min(100, Math.max(0, (used / total) * 100));
};

const round = (value: number, digits = 1): number => {
	const factor = 10 ** digits;
	return Math.round(value * factor) / factor;
};

const latestPoint = (
	dataset: MonitoringDatasetLike,
): MonitoringPointLike | null => {
	const points = dataset.data;
	if (!points || points.length === 0) return null;
	return points[points.length - 1] ?? null;
};

const NOT_CONFIGURED_PATTERN = /not configured/i;

/** At least one monitored server answered "monitoring is not configured". */
export const monitoringConfigured = (
	monitoring: MonitoringDatasetLike[] | undefined,
): boolean => {
	if (!monitoring || monitoring.length === 0) return false;
	return monitoring.some(
		(dataset) =>
			latestPoint(dataset) !== null &&
			!(dataset.error && NOT_CONFIGURED_PATTERN.test(dataset.error)),
	);
};

export const buildCapacityModel = ({
	monitoring,
	monitoringState,
	canReadMonitoring,
}: {
	monitoring: MonitoringDatasetLike[] | undefined;
	monitoringState: SourceState;
	canReadMonitoring: boolean;
}): HomeCapacityModel => {
	const note =
		"Latest sample reported by each monitored server. CPU is weighted by cores; memory and storage are summed. No value is extrapolated.";
	const state = metricState(monitoringState, canReadMonitoring);

	if (state !== "available" || !monitoring) {
		return {
			state,
			message:
				state === "restricted"
					? "The monitoring read permission is required to measure resource usage."
					: state === "loading"
						? "Loading the latest monitoring samples."
						: "The monitoring source could not be read.",
			resources: [],
			reportingServers: 0,
			totalServers: 0,
			sampledAt: null,
			note,
		};
	}

	const reporting = monitoring
		.map((dataset) => {
			const point = latestPoint(dataset);
			return point ? { dataset, point } : null;
		})
		.filter(
			(
				entry,
			): entry is { dataset: MonitoringDatasetLike; point: MonitoringPointLike } =>
				entry !== null,
		);

	const failed = monitoring.filter((dataset) => dataset.error).length;

	if (reporting.length === 0) {
		const notConfigured =
			monitoring.length > 0 &&
			monitoring.every(
				(dataset) => dataset.error && NOT_CONFIGURED_PATTERN.test(dataset.error),
			);
		return {
			state: "available",
			message: notConfigured
				? "Monitoring is not configured on this instance yet. Configure the monitoring agent on a server to see CPU, memory and storage usage."
				: monitoring.length === 0
					? "No server is registered with monitoring."
					: "No monitored server reported a metrics sample.",
			resources: [
				{ id: "cpu", label: "CPU", percentage: null, detail: "No sample" },
				{ id: "memory", label: "Memory", percentage: null, detail: "No sample" },
				{ id: "storage", label: "Storage", percentage: null, detail: "No sample" },
			],
			reportingServers: 0,
			totalServers: monitoring.length,
			sampledAt: null,
			note,
		};
	}

	let cpuWeighted = 0;
	let cpuCores = 0;
	let memoryUsed = 0;
	let memoryTotal = 0;
	let diskUsed = 0;
	let diskTotal = 0;
	const timestamps: string[] = [];

	for (const { point } of reporting) {
		const cores = Math.max(point.cpuCores ?? 0, 0);
		const cpu = numeric(point.cpu);
		if (cpu !== null && cores > 0) {
			cpuWeighted += cpu * cores;
			cpuCores += cores;
		}
		const usedMemory = numeric(point.memUsedGB);
		const totalMemory = numeric(point.memTotal);
		if (usedMemory !== null && totalMemory !== null) {
			memoryUsed += usedMemory;
			memoryTotal += totalMemory;
		}
		const usedPercent = numeric(point.diskUsed);
		const totalDisk = numeric(point.totalDisk);
		if (usedPercent !== null && totalDisk !== null) {
			diskUsed += (totalDisk * usedPercent) / 100;
			diskTotal += totalDisk;
		}
		if (Number.isFinite(new Date(point.timestamp).getTime())) {
			timestamps.push(point.timestamp);
		}
	}

	const cpuPercent = cpuCores > 0 ? cpuWeighted / cpuCores : null;
	const memoryPercent = percentage(memoryUsed, memoryTotal);
	const diskPercent = percentage(diskUsed, diskTotal);

	const resources: HomeCapacityResource[] = [
		{
			id: "cpu",
			label: "CPU",
			percentage: cpuPercent === null ? null : round(cpuPercent),
			detail:
				cpuPercent === null
					? "No CPU sample"
					: `${round(cpuCores, 0)} cores across ${reporting.length} server(s)`,
		},
		{
			id: "memory",
			label: "Memory",
			percentage: memoryPercent === null ? null : round(memoryPercent),
			detail:
				memoryPercent === null
					? "No memory sample"
					: `${round(memoryUsed, 1)} / ${round(memoryTotal, 1)} GB`,
		},
		{
			id: "storage",
			label: "Storage",
			percentage: diskPercent === null ? null : round(diskPercent),
			detail:
				diskPercent === null
					? "No storage sample"
					: `${round(diskUsed, 1)} / ${round(diskTotal, 1)} GB`,
		},
	];

	const sampledAt =
		timestamps
			.sort((left, right) => new Date(right).getTime() - new Date(left).getTime())[0] ??
		null;

	return {
		state: "available",
		message:
			failed > 0
				? `Metrics available for ${reporting.length} of ${monitoring.length} servers.`
				: undefined,
		resources,
		reportingServers: reporting.length,
		totalServers: monitoring.length,
		sampledAt,
		note,
	};
};

export const buildInfrastructureModel = ({
	servers,
	serversState,
	canReadServers,
	monitoring,
	monitoringState,
	canReadMonitoring,
}: {
	servers: ServerLike[];
	serversState: SourceState;
	canReadServers: boolean;
	monitoring: MonitoringDatasetLike[] | undefined;
	monitoringState: SourceState;
	canReadMonitoring: boolean;
}): HomeInfrastructureModel => {
	const note =
		"Server status is the administrative state Notploy records; it is not a reachability probe. Utilization comes from the latest monitoring sample.";
	const state = metricState(serversState, canReadServers);

	if (state !== "available") {
		return {
			state,
			message:
				state === "restricted"
					? "The server read permission is required to see the infrastructure."
					: state === "loading"
						? "Loading the server fleet."
						: "The server fleet could not be loaded.",
			rows: [],
			note,
		};
	}

	const monitoringByServer = new Map<string, MonitoringDatasetLike>();
	if (metricState(monitoringState, canReadMonitoring) === "available") {
		for (const dataset of monitoring ?? []) {
			monitoringByServer.set(dataset.serverId, dataset);
		}
	}

	const rows: HomeInfrastructureRow[] = servers.map((server, index) => {
		const serverId = server.serverId ?? `server-${index}`;
		const dataset = monitoringByServer.get(serverId);
		const point = dataset ? latestPoint(dataset) : null;
		return {
			serverId,
			name: server.name ?? serverId,
			status: server.serverStatus,
			serverType: server.serverType ?? null,
			services:
				typeof server.totalSum === "number" && Number.isFinite(server.totalSum)
					? server.totalSum
					: null,
			cpu: point ? numeric(point.cpu) : null,
			memory:
				point === null
					? null
					: percentage(numeric(point.memUsedGB), numeric(point.memTotal)),
			storage:
				point === null ? null : numeric(point.diskUsed) === null
					? null
					: Math.min(100, Math.max(0, numeric(point.diskUsed) ?? 0)),
			os: point
				? [point.distro, point.os].filter(Boolean).join(" · ") || null
				: null,
			sampledAt: point?.timestamp ?? null,
			sampleError: dataset?.error ?? null,
		};
	});

	return { state: "available", rows, note };
};

const ATTENTION_LIMIT = 6;

export const buildAttentionModel = ({
	services,
	servicesState,
	canReadServices,
	activity,
	activityState,
	canReadDeployments,
	events,
	eventsState,
	capacity,
	now,
}: {
	services: WorkloadLike[];
	servicesState: SourceState;
	canReadServices: boolean;
	activity: DeploymentFeedLike | undefined;
	activityState: SourceState;
	canReadDeployments: boolean;
	events: OperationalEventFeedLike | undefined;
	eventsState: SourceState;
	capacity: HomeCapacityModel;
	now?: number;
}): HomeAttentionModel => {
	void now;
	const items: HomeAttentionItem[] = [];
	const failedServiceIds = new Set<string>();

	if (metricState(servicesState, canReadServices) === "available") {
		for (const service of services) {
			if (service.status !== "error") continue;
			if (service.id) failedServiceIds.add(service.id);
			items.push({
				id: `service-${service.type ?? "service"}-${service.id ?? service.name}`,
				severity: "critical",
				title: `Service failed · ${service.name ?? "Workload"}`,
				description: [service.projectName, service.environmentName]
					.filter(Boolean)
					.join(" / "),
				resource: service.name,
				source: "Services",
				href:
					service.id && service.projectId && service.environmentId
						? `/project/${service.projectId}/environment/${service.environmentId}/services/${service.type}/${service.id}`
						: "/overview",
				meta: "last recorded state",
			});
		}
	}

	if (metricState(activityState, canReadDeployments) === "available") {
		for (const deployment of activity?.failed ?? []) {
			const target = deploymentTarget(deployment);
			if (!target) continue;
			const ownerId =
				deployment.application?.applicationId ?? deployment.compose?.composeId;
			if (ownerId && failedServiceIds.has(ownerId)) continue;
			items.push({
				id: `deployment-${deployment.deploymentId}`,
				severity: "warning",
				title: `Deployment failed · ${target.name}`,
				description: `${target.project} / ${target.environment}`,
				resource: target.name,
				source: "Deployments",
				href: target.href,
				meta: relativeTime(deployment.createdAt),
			});
		}
	}

	const eventsStateValue = metricState(eventsState);
	if (eventsStateValue === "available") {
		for (const event of events?.actionRequired ?? []) {
			items.push({
				id: `event-${event.eventId}`,
				severity:
					event.severity === "critical"
						? "critical"
						: event.severity === "warning"
							? "warning"
							: "info",
				title: event.title,
				description: event.message,
				source: "Operational events",
				href: event.resourceHref ?? undefined,
				meta: relativeTime(event.lastSeenAt),
			});
		}
	}

	if (capacity.state === "available") {
		for (const resource of capacity.resources) {
			if (resource.percentage === null || resource.percentage < 85) continue;
			items.push({
				id: `saturation-${resource.id}`,
				severity: "warning",
				title: `${resource.label} pressure across the fleet`,
				description: `${resource.percentage}% used in the latest monitoring sample`,
				source: "Monitoring",
				href: "/monitoring",
				meta: "latest sample",
			});
		}
	}

	const severityRank: Record<HomeAttentionItem["severity"], number> = {
		critical: 0,
		warning: 1,
		info: 2,
	};
	const sorted = items.sort(
		(left, right) => severityRank[left.severity] - severityRank[right.severity],
	);

	let state: MetricState = "available";
	const anyReadable =
		canReadServices || canReadDeployments || eventsStateValue === "available";
	if (!anyReadable) state = "restricted";
	else if (
		servicesState.isLoading ||
		(canReadDeployments && activityState.isLoading) ||
		eventsState.isLoading
	) {
		state = "loading";
	}

	return {
		state,
		items: sorted.slice(0, ATTENTION_LIMIT),
		total: sorted.length,
	};
};
