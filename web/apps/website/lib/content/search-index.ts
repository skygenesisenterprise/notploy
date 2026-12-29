import { companyPages, resourcePages, solutions } from "./pages";
import { links } from "./site";

export type SearchEntry = {
	title: string;
	href: string;
	description: string;
	group: "Platform" | "Solutions" | "Resources" | "Company" | "Documentation";
};

/**
 * Search entries prioritise the Notploy application platform: onboarding,
 * deployment, Compose, databases, servers, networking and developer tools.
 * Catalogue products from the previous infrastructure site are not listed.
 */
const platformEntries: SearchEntry[] = [
	{
		title: "Install Notploy",
		href: "/#install",
		description: "Install Notploy on a Linux server with one command",
		group: "Platform",
	},
	{
		title: "Platform overview",
		href: "/#platform",
		description: "Applications, containers, databases, infrastructure, networking and observability",
		group: "Platform",
	},
	{
		title: "Application deployment",
		href: "/#deploy",
		description: "Deploy applications from Git repositories and container images",
		group: "Platform",
	},
	{
		title: "Docker Compose",
		href: "/#deploy",
		description: "Deploy multi-service Docker Compose files and stacks",
		group: "Platform",
	},
	{
		title: "Databases",
		href: "/#databases",
		description: "PostgreSQL, MySQL, MariaDB, MongoDB and Redis with backups",
		group: "Platform",
	},
	{
		title: "Infrastructure management",
		href: "/#infrastructure",
		description: "Local servers, remote servers and Docker Swarm nodes",
		group: "Platform",
	},
	{
		title: "Networking and security",
		href: "/products/network-edge",
		description: "Domains, HTTPS, TLS certificates and Traefik routing",
		group: "Platform",
	},
	{
		title: "Observability",
		href: "/#observability",
		description: "Resource usage, container logs and deployment status",
		group: "Platform",
	},
	{
		title: "Developer tools",
		href: "/#developers",
		description: "CLI, API, GitHub Actions and webhooks",
		group: "Platform",
	},
	{
		title: "Templates",
		href: "/#templates",
		description: "Deploy open-source applications from one-click blueprints",
		group: "Platform",
	},
	{
		title: "Self-Hosted and Cloud",
		href: "/#deployments",
		description: "Choose how you run the Notploy control plane",
		group: "Platform",
	},
	{
		title: "Open source",
		href: "/#open-source",
		description: "Apache-2.0 source code and GitHub repository",
		group: "Platform",
	},
	{
		title: "Frequently asked questions",
		href: "/#faq",
		description: "Installation requirements, Docker Compose, databases and support",
		group: "Platform",
	},
];

const documentationEntries: SearchEntry[] = [
	{
		title: "Documentation",
		href: "/resources/documentation",
		description: "Guides and product documentation",
		group: "Documentation",
	},
	{
		title: "Installation guide",
		href: "/#install",
		description: "Requirements and installation steps",
		group: "Documentation",
	},
	{
		title: "Applications",
		href: "/#deploy",
		description: "Build methods, deployments and rollbacks",
		group: "Documentation",
	},
	{
		title: "Docker Compose",
		href: "/#deploy",
		description: "Compose files, domains and utilities",
		group: "Documentation",
	},
	{
		title: "Databases",
		href: "/#databases",
		description: "Database engines, backups and restore",
		group: "Documentation",
	},
	{
		title: "Remote servers",
		href: "/#infrastructure",
		description: "Connect servers over SSH",
		group: "Documentation",
	},
	{
		title: "API reference",
		href: "/resources/api",
		description: "HTTP API documentation",
		group: "Documentation",
	},
	{
		title: "CLI",
		href: "/#developers",
		description: "Command-line interface",
		group: "Documentation",
	},
];

const solutionEntries: SearchEntry[] = solutions.map((solution) => ({
	title: solution.title,
	href: solution.path,
	description: solution.description,
	group: "Solutions",
}));

const resourceEntries: SearchEntry[] = resourcePages.map((page) => ({
	title: page.title,
	href: page.path,
	description: page.description,
	group: "Resources",
}));

const companyEntries: SearchEntry[] = companyPages.map((page) => ({
	title: page.title,
	href: page.path,
	description: page.description,
	group: "Company",
}));

export const searchIndex: SearchEntry[] = [
	...platformEntries,
	...documentationEntries,
	...solutionEntries,
	...resourceEntries,
	...companyEntries,
];
