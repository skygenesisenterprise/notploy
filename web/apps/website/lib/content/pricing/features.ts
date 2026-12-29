import type { FeatureAvailability, PlanId, PricingFeatureCategory } from "./types";

const ALL_INCLUDED: Record<PlanId, FeatureAvailability> = {
	"self-hosted": "included",
	cloud: "included",
	enterprise: "included",
};

const PLANNED_ALL: Record<PlanId, FeatureAvailability> = {
	"self-hosted": "planned",
	cloud: "planned",
	enterprise: "planned",
};

function included(
	id: string,
	label: string,
	description?: string,
	href?: string,
	availability: Record<PlanId, FeatureAvailability> = ALL_INCLUDED,
) {
	return { id, label, description, href, availability };
}

export const pricingFeatures: readonly PricingFeatureCategory[] = [
	{
		id: "application-platform",
		title: "Application Platform",
		features: [
			included("applications", "Applications", "Deploy applications from Git repositories and container images."),
			included("projects", "Projects", "Group related applications and resources in one workspace."),
			included("environments", "Environments", "Organise development, staging and production deployments."),
			included("docker-compose", "Docker Compose", "Deploy multi-service stacks from a Compose file."),
			included("git-deployments", "Git deployments", "Connect a repository and deploy on changes."),
			included("container-images", "Container images", "Deploy prebuilt images from supported registries."),
			included("templates", "Templates", "Start from ready-to-deploy application templates."),
			included("rollbacks", "Rollbacks", "Return an application to a previous deployment."),
		],
	},
	{
		id: "infrastructure",
		title: "Infrastructure",
		features: [
			included("local-servers", "Local servers", "Manage the server hosting the Notploy installation."),
			included("remote-servers", "Remote servers", "Connect and manage remote Docker hosts."),
			included("docker-swarm", "Docker Swarm", "Manage supported distributed container workloads."),
			included("container-management", "Container management", "Inspect and manage containerised services."),
			included("registries", "Container registries", "Connect private and public container registries."),
			included("storage-volumes", "Storage volumes", "Manage persistent volume configuration."),
			included("resource-management", "Resource management", "Review server and container resource usage."),
		],
	},
	{
		id: "databases",
		title: "Databases",
		features: [
			included("database-deployment", "Database deployment", "Deploy supported database services alongside applications."),
			included("database-management", "Database management", "Configure and inspect database services from Notploy."),
			included("persistent-storage", "Persistent storage", "Attach persistent storage to database services."),
			included("backup-configuration", "Backup configuration", "Configure supported backup workflows."),
			included("restoration", "Restoration", "Restore data from a configured backup."),
		],
	},
	{
		id: "networking",
		title: "Networking",
		features: [
			included("custom-domains", "Custom domains", "Connect a domain name you control to an application."),
			included("free-subdomains", "Free subdomains", "Planned .notploy.app subdomain service.", undefined, PLANNED_ALL),
			included("ssl-certificates", "SSL certificates", "Configure HTTPS with automatic TLS certificates."),
			included("traefik-routing", "Traefik routing", "Route application traffic through Traefik."),
			included("docker-networks", "Docker networks", "Organise connectivity between services."),
		],
	},
	{
		id: "observability",
		title: "Observability",
		features: [
			included("application-logs", "Application logs", "Read logs from deployed applications."),
			included("deployment-logs", "Deployment logs", "Inspect build and deployment output."),
			included("resource-monitoring", "Resource monitoring", "Review application health and resource usage."),
			included("notifications", "Notifications", "Receive deployment and operational notifications."),
		],
	},
	{
		id: "security",
		title: "Security",
		features: [
			included("user-management", "User management", "Manage access to the Notploy workspace."),
			included("rbac", "Role-based access control", "Control permissions for workspace users."),
			included("secrets-management", "Secrets management", "Store sensitive application configuration."),
			included("audit-logs", "Audit logs", "Review recorded workspace operations.", undefined, {
				"self-hosted": "included",
				cloud: "planned",
				enterprise: "included",
			}),
			included("single-sign-on", "Single sign-on", "Identity provider integration.", undefined, {
				"self-hosted": "optional",
				cloud: "planned",
				enterprise: "by-agreement",
			}),
		],
	},
	{
		id: "developer-tools",
		title: "Developer tools",
		features: [
			included("api", "API", "Manage resources through the HTTP API."),
			included("cli", "CLI", "Manage deployments from the terminal."),
			included("github-actions", "GitHub Actions", "Run deployment steps from a workflow."),
			included("github-app", "GitHub App", "Connect GitHub repositories to Notploy."),
			included("vscode-extension", "VS Code extension", "Manage supported actions from the editor."),
			included("webhooks", "Webhooks", "Trigger deployments from repository events."),
		],
	},
	{
		id: "support",
		title: "Support",
		features: [
			included("documentation", "Documentation", "Read the official Notploy documentation.", undefined, {
				"self-hosted": "included",
				cloud: "included",
				enterprise: "included",
			}),
			included("community-support", "Community support", "Use GitHub and Discord community channels.", undefined, {
				"self-hosted": "included",
				cloud: "included",
				enterprise: "included",
			}),
			included("technical-support", "Technical support", "Support terms depend on the deployment model.", undefined, {
				"self-hosted": "managed-by-you",
				cloud: "planned",
				enterprise: "by-agreement",
			}),
			included("priority-support", "Priority support", "Priority assistance for business requirements.", undefined, {
				"self-hosted": "not-included",
				cloud: "planned",
				enterprise: "by-agreement",
			}),
			included("deployment-assistance", "Deployment assistance", "Help with installation or deployment design.", undefined, {
				"self-hosted": "optional",
				cloud: "planned",
				enterprise: "by-agreement",
			}),
			included("service-level-agreement", "Service-level agreement", "Contractual service commitments where agreed.", undefined, {
				"self-hosted": "not-included",
				cloud: "planned",
				enterprise: "by-agreement",
			}),
		],
	},
];
