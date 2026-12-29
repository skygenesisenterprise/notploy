import type { DemoLogEntry, EnvironmentId, LogLevel } from "./types";
import { getServicesForEnvironment } from "./services";

const TEMPLATES: Record<string, { level: LogLevel; message: string }[]> = {
	"aether-web": [
		{ level: "INFO", message: "Application starting" },
		{ level: "INFO", message: "Connecting to PostgreSQL" },
		{ level: "INFO", message: "Database connection established" },
		{ level: "INFO", message: "Valkey connection established" },
		{ level: "INFO", message: "HTTP server listening on port 3000" },
		{ level: "DEBUG", message: "GET / 200 42ms" },
		{ level: "INFO", message: "GET /health 200 OK" },
		{ level: "DEBUG", message: "GET /api/workspaces 200 67ms" },
		{ level: "WARN", message: "Slow response on /api/documents · 820ms" },
		{ level: "INFO", message: "GET /api/documents 200 118ms" },
		{ level: "INFO", message: "Health check passed" },
		{ level: "INFO", message: "GET /api/notifications 200 54ms" },
	],
	"aether-api": [
		{ level: "INFO", message: "API server starting" },
		{ level: "INFO", message: "Database connection established" },
		{ level: "DEBUG", message: "GET /health 200 OK" },
		{ level: "INFO", message: "POST /api/notifications 202 Accepted" },
		{ level: "DEBUG", message: "Publishing job to aether-queue" },
		{ level: "WARN", message: "Request queue depth is 14" },
		{ level: "INFO", message: "GET /api/workspaces 200 31ms" },
		{ level: "INFO", message: "Worker acknowledged message" },
	],
	"aether-worker": [
		{ level: "INFO", message: "Worker starting" },
		{ level: "INFO", message: "Connected to RabbitMQ" },
		{ level: "INFO", message: "Consuming queue aether.jobs" },
		{ level: "DEBUG", message: "Processing job notification.send" },
		{ level: "INFO", message: "Job notification.send completed" },
		{ level: "WARN", message: "Retrying job import.documents after timeout" },
		{ level: "INFO", message: "Job import.documents completed" },
	],
	"aether-postgres": [
		{ level: "INFO", message: "PostgreSQL 17 ready to accept connections" },
		{ level: "DEBUG", message: "checkpoint starting: time" },
		{ level: "INFO", message: "Database backup completed" },
		{ level: "DEBUG", message: "connection authorized: user=app database=app" },
		{ level: "WARN", message: "long-running query detected (412ms)" },
		{ level: "INFO", message: "checkpoint complete" },
	],
	"aether-cache": [
		{ level: "INFO", message: "Valkey 8 ready to accept connections" },
		{ level: "DEBUG", message: "cache hit ratio 94%" },
		{ level: "INFO", message: "RDB snapshot completed" },
		{ level: "DEBUG", message: "client connected" },
		{ level: "WARN", message: "maxmemory threshold at 60%" },
	],
	"aether-proxy": [
		{ level: "INFO", message: "Traefik configuration loaded" },
		{ level: "INFO", message: "TLS certificate available for app.example.com" },
		{ level: "DEBUG", message: "router aether-web matched" },
		{ level: "INFO", message: "GET https://app.example.com/ 200" },
		{ level: "WARN", message: "upstream response time 810ms" },
		{ level: "INFO", message: "GET https://api.example.com/health 200" },
	],
};

const DEFAULT_TEMPLATE = [
	{ level: "INFO" as LogLevel, message: "Service is running" },
	{ level: "DEBUG" as LogLevel, message: "Health check passed" },
	{ level: "INFO" as LogLevel, message: "Waiting for new events" },
];

export function getLogTemplate(serviceId: string) {
	return TEMPLATES[serviceId.replace(/^(stg|dev)-/, "")] ?? DEFAULT_TEMPLATE;
}

export function createInitialLogs(serviceId: string): DemoLogEntry[] {
	const template = getLogTemplate(serviceId);
	return template.slice(0, 8).map((entry, index) => ({
		id: `${serviceId}-init-${index}`,
		timestamp: `12:04:${String(10 + index * 3).padStart(2, "0")}`,
		level: entry.level,
		serviceId,
		message: entry.message,
	}));
}

export function nextLogEntry(serviceId: string, index: number): DemoLogEntry {
	const template = getLogTemplate(serviceId);
	const entry = template[index % template.length];
	const seconds = (index * 3 + 40) % 60;
	const minutes = 4 + Math.floor((index * 3 + 40) / 60);
	return {
		id: `${serviceId}-stream-${index}`,
		timestamp: `12:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`,
		level: entry.level,
		serviceId,
		message: entry.message,
	};
}

export const LOG_LEVELS: LogLevel[] = ["INFO", "DEBUG", "WARN", "ERROR"];

export function filterLogs(
	logs: DemoLogEntry[],
	filters: { levels: LogLevel[]; query: string },
): DemoLogEntry[] {
	const query = filters.query.trim().toLowerCase();
	return logs.filter((entry) => {
		if (filters.levels.length > 0 && !filters.levels.includes(entry.level)) return false;
		if (query.length > 0 && !entry.message.toLowerCase().includes(query)) return false;
		return true;
	});
}

export function formatLogs(logs: DemoLogEntry[]): string {
	return logs
		.map((entry) => `${entry.timestamp} [${entry.level}] ${entry.message}`)
		.join("\n");
}

export function getLogServices(environmentId: EnvironmentId) {
	return getServicesForEnvironment(environmentId)
		.filter((service) => service.type !== "storage")
		.map((service) => ({ id: service.id, name: service.name }));
}
