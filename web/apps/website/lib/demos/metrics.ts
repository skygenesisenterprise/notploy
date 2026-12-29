import type {
	EnvironmentId,
	MonitoringDataset,
	MonitoringPoint,
	MonitoringRange,
} from "./types";
import { getServersForEnvironment } from "./servers";
import { getServicesForEnvironment } from "./services";

const RANGE_CONFIG: Record<MonitoringRange, { points: number; minutes: number; step: number }> = {
	"1h": { points: 24, minutes: 60, step: 60 / 24 },
	"6h": { points: 24, minutes: 360, step: 360 / 24 },
	"24h": { points: 24, minutes: 1440, step: 1440 / 24 },
};

const RANGE_SEED: Record<MonitoringRange, number> = {
	"1h": 11,
	"6h": 23,
	"24h": 47,
};

const ENV_OFFSET: Record<EnvironmentId, number> = {
	production: 0,
	staging: -9,
	development: -14,
};

function mulberry32(seed: number) {
	let value = seed;
	return () => {
		value |= 0;
		value = (value + 0x6d2b79f5) | 0;
		let t = Math.imul(value ^ (value >>> 15), 1 | value);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

function labelFor(minutesAgo: number, range: MonitoringRange): string {
	if (minutesAgo === 0) return "now";
	if (range === "24h") {
		const hours = Math.round(minutesAgo / 60);
		return `${hours}h`;
	}
	if (range === "6h") return `${Math.round(minutesAgo)}m`;
	return `${Math.round(minutesAgo)}m`;
}

export const MONITORING_RANGES: MonitoringRange[] = ["1h", "6h", "24h"];

/** Deterministic dataset. The same inputs always return the same points. */
export function getMonitoringDataset(
	environmentId: EnvironmentId,
	range: MonitoringRange,
): MonitoringDataset {
	const config = RANGE_CONFIG[range];
	const seed = RANGE_SEED[range] + Math.abs(ENV_OFFSET[environmentId]) * 13;
	const random = mulberry32(seed);
	const offset = ENV_OFFSET[environmentId];
	const points: MonitoringPoint[] = [];
	let cpu = 24 + offset;
	let memory = 38 + offset * 0.4;
	let networkIn = 38;
	let networkOut = 22;

	for (let index = 0; index < config.points; index++) {
		const minutesAgo = Math.round((config.points - 1 - index) * config.step);
		const wave = Math.sin(index * 0.55) * 5;
		const burst = random() < 0.12 ? 12 + random() * 14 : 0;
		cpu = Math.max(3, Math.min(94, cpu * 0.72 + (24 + offset) * 0.28 + (random() - 0.5) * 7 + wave + burst * 0.5));
		memory = Math.max(
			12,
			Math.min(88, memory + (random() - 0.48) * 2.4 + (index % 7 === 0 ? 1.8 : 0)),
		);
		networkIn = Math.max(4, Math.min(95, networkIn * 0.7 + 34 * 0.3 + (random() - 0.5) * 12 + burst));
		networkOut = Math.max(2, Math.min(78, networkOut * 0.7 + 21 * 0.3 + (random() - 0.5) * 8 + burst * 0.5));
		points.push({
			label: labelFor(minutesAgo, range),
			cpu: Math.round(cpu * 10) / 10,
			memory: Math.round(memory * 10) / 10,
			networkIn: Math.round(networkIn * 10) / 10,
			networkOut: Math.round(networkOut * 10) / 10,
		});
	}

	const servers = getServersForEnvironment(environmentId);
	const services = getServicesForEnvironment(environmentId);
	const storageUsed = servers.reduce((total, server) => total + server.storageUsed, 0);
	const storageTotal = servers.reduce((total, server) => total + server.storageTotal, 0);

	return {
		range,
		points,
		storageUsed,
		storageTotal,
		runningContainers: services.filter((service) => service.status === "running").length,
		serviceHealth: {
			running: services.filter((service) => service.status === "running").length,
			total: services.length,
		},
	};
}
