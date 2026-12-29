import type { DemoServer, EnvironmentId } from "./types";

export const DEMO_SERVERS: DemoServer[] = [
	{
		id: "production-01",
		name: "production-01",
		role: "Notploy server",
		environmentId: "production",
		status: "connected",
		cpu: 38,
		memoryUsed: 6.2,
		memoryTotal: 16,
		storageUsed: 94,
		storageTotal: 240,
		docker: "Running · v27",
		host: "example host · production",
	},
	{
		id: "production-02",
		name: "production-02",
		role: "Remote server",
		environmentId: "production",
		status: "connected",
		cpu: 52,
		memoryUsed: 9.8,
		memoryTotal: 16,
		storageUsed: 71,
		storageTotal: 240,
		docker: "Running · v27",
		host: "example host · production",
	},
	{
		id: "staging-01",
		name: "staging-01",
		role: "Remote server",
		environmentId: "staging",
		status: "connected",
		cpu: 14,
		memoryUsed: 2.1,
		memoryTotal: 8,
		storageUsed: 32,
		storageTotal: 120,
		docker: "Running · v27",
		host: "example host · staging",
	},
	{
		id: "development-01",
		name: "development-01",
		role: "Remote server",
		environmentId: "development",
		status: "connected",
		cpu: 9,
		memoryUsed: 1.4,
		memoryTotal: 8,
		storageUsed: 18,
		storageTotal: 120,
		docker: "Running · v27",
		host: "example host · development",
	},
];

export function getServersForEnvironment(environmentId: EnvironmentId): DemoServer[] {
	return DEMO_SERVERS.filter((server) => server.environmentId === environmentId);
}

export function serverUsagePercent(server: DemoServer) {
	return {
		cpu: Math.round(server.cpu),
		memory: Math.round((server.memoryUsed / server.memoryTotal) * 100),
		storage: Math.round((server.storageUsed / server.storageTotal) * 100),
	};
}
