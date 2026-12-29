export type EnvironmentId = "production" | "staging" | "development";

export interface DemoEnvironment {
	id: EnvironmentId;
	label: string;
	short: string;
}

export type ServiceStatus = "running" | "building" | "deploying" | "stopped" | "failed";

export type ServiceType =
	| "application"
	| "compose"
	| "database"
	| "worker"
	| "proxy"
	| "storage";

export interface DemoService {
	id: string;
	name: string;
	type: ServiceType;
	technology: string;
	runtime: string;
	environmentId: EnvironmentId;
	serverId: string;
	status: ServiceStatus;
	domain?: string;
	port?: number;
	image: string;
	cpu: number;
	memory: number;
	lastDeployment: string;
	description: string;
}

export type ServerStatus = "connected" | "degraded";

export interface DemoServer {
	id: string;
	name: string;
	role: string;
	environmentId: EnvironmentId;
	status: ServerStatus;
	cpu: number;
	memoryUsed: number;
	memoryTotal: number;
	storageUsed: number;
	storageTotal: number;
	docker: string;
	host: string;
}

export type DeploymentStatus =
	| "queued"
	| "building"
	| "deploying"
	| "running"
	| "successful"
	| "failed";

export interface DemoDeployment {
	id: string;
	serviceId: string;
	serviceName: string;
	commit: string;
	branch: string;
	environmentId: EnvironmentId;
	status: DeploymentStatus;
	duration: string;
	buildMethod: string;
	createdAt: string;
	author: string;
}

export type LogLevel = "INFO" | "DEBUG" | "WARN" | "ERROR";

export interface DemoLogEntry {
	id: string;
	timestamp: string;
	level: LogLevel;
	serviceId: string;
	message: string;
}

export type MonitoringRange = "1h" | "6h" | "24h";

export interface MonitoringPoint {
	label: string;
	cpu: number;
	memory: number;
	networkIn: number;
	networkOut: number;
}

export interface MonitoringDataset {
	range: MonitoringRange;
	points: MonitoringPoint[];
	storageUsed: number;
	storageTotal: number;
	runningContainers: number;
	serviceHealth: { running: number; total: number };
}
