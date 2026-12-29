"use client";

import dynamic from "next/dynamic";
import type { ComponentType } from "react";

const loading = () => (
	<div className="rounded-xl border border-border bg-card p-6 text-sm text-muted-foreground">
		Loading interactive demonstration…
	</div>
);

const DEMOS: Record<string, ComponentType> = {
	applications: dynamic(
		() => import("./demos/ApplicationDemos").then((module) => module.ApplicationsDemo),
		{ loading },
	),
	"docker-compose": dynamic(
		() => import("./demos/ApplicationDemos").then((module) => module.DockerComposeDemo),
		{ loading },
	),
	databases: dynamic(
		() => import("./demos/ApplicationDemos").then((module) => module.DatabasesDemo),
		{ loading },
	),
	deployments: dynamic(
		() => import("./demos/ApplicationDemos").then((module) => module.DeploymentsDemo),
		{ loading },
	),
	environments: dynamic(
		() => import("./demos/ApplicationDemos").then((module) => module.EnvironmentsDemo),
		{ loading },
	),
	servers: dynamic(
		() => import("./demos/InfrastructureDemos").then((module) => module.ServersDemo),
		{ loading },
	),
	"docker-swarm": dynamic(
		() => import("./demos/InfrastructureDemos").then((module) => module.SwarmDemo),
		{ loading },
	),
	containers: dynamic(
		() => import("./demos/InfrastructureDemos").then((module) => module.ContainersDemo),
		{ loading },
	),
	registries: dynamic(
		() => import("./demos/InfrastructureDemos").then((module) => module.RegistriesDemo),
		{ loading },
	),
	storage: dynamic(
		() => import("./demos/InfrastructureDemos").then((module) => module.StorageDemo),
		{ loading },
	),
	domains: dynamic(
		() => import("./demos/NetworkSecurityDemos").then((module) => module.DomainsDemo),
		{ loading },
	),
	ssl: dynamic(
		() => import("./demos/NetworkSecurityDemos").then((module) => module.CertificateDemo),
		{ loading },
	),
	"reverse-proxy": dynamic(
		() => import("./demos/NetworkSecurityDemos").then((module) => module.ReverseProxyDemo),
		{ loading },
	),
	networks: dynamic(
		() => import("./demos/NetworkSecurityDemos").then((module) => module.NetworksDemo),
		{ loading },
	),
	"access-control": dynamic(
		() => import("./demos/NetworkSecurityDemos").then((module) => module.PermissionsDemo),
		{ loading },
	),
	secrets: dynamic(
		() => import("./demos/NetworkSecurityDemos").then((module) => module.SecretsDemo),
		{ loading },
	),
	monitoring: dynamic(
		() => import("./demos/OperationsDemos").then((module) => module.MonitoringDemo),
		{ loading },
	),
	logs: dynamic(
		() => import("./demos/OperationsDemos").then((module) => module.LogsDemo),
		{ loading },
	),
	backups: dynamic(
		() => import("./demos/OperationsDemos").then((module) => module.BackupsDemo),
		{ loading },
	),
	notifications: dynamic(
		() => import("./demos/OperationsDemos").then((module) => module.NotificationsDemo),
		{ loading },
	),
	schedules: dynamic(
		() => import("./demos/OperationsDemos").then((module) => module.SchedulesDemo),
		{ loading },
	),
	"deployment-history": dynamic(
		() => import("./demos/OperationsDemos").then((module) => module.DeploymentHistoryDemo),
		{ loading },
	),
};

export function ProductDemo({ demoId }: { demoId: string }) {
	const Component = DEMOS[demoId];
	if (!Component) return null;
	return <Component />;
}
