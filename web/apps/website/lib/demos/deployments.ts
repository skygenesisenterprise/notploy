import type { DemoDeployment, DeploymentStatus, EnvironmentId } from "./types";

export const DEPLOYMENT_STEPS = [
	"Receiving Git event",
	"Fetching repository",
	"Preparing build environment",
	"Building container image",
	"Publishing image",
	"Updating application containers",
	"Running health checks",
	"Updating routing",
	"Deployment completed",
] as const;

export const DEMO_DEPLOYMENTS: DemoDeployment[] = [
	{
		id: "dep-1042",
		serviceId: "aether-web",
		serviceName: "aether-web",
		commit: "2f4c1a9",
		branch: "main",
		environmentId: "production",
		status: "successful",
		duration: "1m 12s",
		buildMethod: "Nixpacks",
		createdAt: "Today · 12:04",
		author: "Sky Genesis Enterprise",
	},
	{
		id: "dep-1041",
		serviceId: "aether-api",
		serviceName: "aether-api",
		commit: "7b91c44",
		branch: "main",
		environmentId: "production",
		status: "successful",
		duration: "48s",
		buildMethod: "Dockerfile",
		createdAt: "Today · 12:04",
		author: "Sky Genesis Enterprise",
	},
	{
		id: "dep-1040",
		serviceId: "aether-worker",
		serviceName: "aether-worker",
		commit: "8c02d31",
		branch: "main",
		environmentId: "production",
		status: "building",
		duration: "running",
		buildMethod: "Dockerfile",
		createdAt: "Today · 12:12",
		author: "Sky Genesis Enterprise",
	},
	{
		id: "dep-1039",
		serviceId: "stg-aether-api",
		serviceName: "aether-api",
		commit: "1e77b90",
		branch: "feat/notifications",
		environmentId: "staging",
		status: "successful",
		duration: "56s",
		buildMethod: "Dockerfile",
		createdAt: "Today · 11:38",
		author: "Sky Genesis Enterprise",
	},
	{
		id: "dep-1038",
		serviceId: "stg-aether-web",
		serviceName: "aether-web",
		commit: "9a1f0c2",
		branch: "feat/notifications",
		environmentId: "staging",
		status: "successful",
		duration: "1m 04s",
		buildMethod: "Nixpacks",
		createdAt: "Today · 11:38",
		author: "Sky Genesis Enterprise",
	},
	{
		id: "dep-1037",
		serviceId: "dev-aether-api",
		serviceName: "aether-api",
		commit: "d41a3e7",
		branch: "feat/notifications",
		environmentId: "development",
		status: "running",
		duration: "36s",
		buildMethod: "Dockerfile",
		createdAt: "Today · 09:20",
		author: "Sky Genesis Enterprise",
	},
];

export function getDeploymentsForEnvironment(environmentId: EnvironmentId): DemoDeployment[] {
	return DEMO_DEPLOYMENTS.filter((deployment) => deployment.environmentId === environmentId);
}

export function deploymentStatusLabel(status: DeploymentStatus): string {
	switch (status) {
		case "queued":
			return "Queued";
		case "building":
			return "Building";
		case "deploying":
			return "Deploying";
		case "running":
			return "Running";
		case "successful":
			return "Successful";
		case "failed":
			return "Failed";
	}
}
