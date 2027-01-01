import { links } from "@/lib/content/site";
import type { NavigationDestination } from "./types";

const visible = { header: true, footer: true, search: true, sitemap: false };

function route(
	id: string,
	type: NavigationDestination["type"],
	label: string,
	description: string,
	path: string,
): NavigationDestination {
	return {
		id,
		type,
		label,
		description,
		canonicalPath: path,
		status: "available",
		visibility: { ...visible, sitemap: true },
	};
}

function product(
	id: string,
	label: string,
	description: string,
	canonicalPath: string,
	fallbackHref: string,
): NavigationDestination {
	return {
		id,
		type: "product",
		label,
		description,
		canonicalPath,
		fallbackHref,
		status: "documentation",
		visibility: visible,
	};
}

function external(
	id: string,
	type: NavigationDestination["type"],
	label: string,
	description: string,
	href: string,
): NavigationDestination {
	return {
		id,
		type,
		label,
		description,
		fallbackHref: href,
		status: "available",
		external: true,
		visibility: { ...visible, sitemap: false },
	};
}

function planned(
	id: string,
	label: string,
	description: string,
	canonicalPath: string,
	fallbackHref?: string,
): NavigationDestination {
	return {
		id,
		type: "product",
		label,
		description,
		canonicalPath,
		fallbackHref,
		status: fallbackHref ? "planned" : "unavailable",
		visibility: visible,
	};
}

export const destinationList: NavigationDestination[] = [
	// Application platform
	product("applications", "Applications", "Deploy applications from Git repositories and container images.", "/products/applications", links.docs.applications),
	product("docker-compose", "Docker Compose", "Deploy and manage multi-service application stacks.", "/products/docker-compose", links.docs.compose),
	product("databases", "Databases", "Run database services alongside your applications.", "/products/databases", links.docs.databases),
	product("deployments", "Deployments", "Build, deploy and manage application releases.", "/products/deployments", links.docs.deploymentOptions),
	product("environments", "Environments", "Organise development, staging and production environments.", "/products/environments", links.docs.environments),
	route("templates", "resource", "Templates", "Discover ready-to-deploy applications.", "/templates"),

	// Infrastructure
	product("servers", "Servers", "Manage local and remote Docker servers.", "/products/servers", links.docs.remoteServers),
	product("docker-swarm", "Docker Swarm", "Manage supported distributed container workloads.", "/products/docker-swarm", links.docs.cluster),
	product("containers", "Containers", "Inspect and manage containerised services.", "/products/containers", links.docs.docker),
	product("registries", "Registries", "Connect private and public container registries.", "/products/registries", links.docs.registry),
	product("storage-volumes", "Storage & Volumes", "Manage persistent application data.", "/products/storage", links.docs.backups),

	// Networking & security
	product("domains", "Domains", "Connect custom domains to your applications.", "/products/domains", links.docs.domains),
	product("ssl-certificates", "SSL Certificates", "Manage HTTPS and certificate configuration.", "/products/ssl", links.docs.certificates),
	product("reverse-proxy", "Reverse Proxy", "Configure application routing through Traefik.", "/products/reverse-proxy", "/#networking"),
	product("networking", "Networking", "Organise application networks and connectivity.", "/products/networks", links.docs.networks),
	product("access-control", "Access Control", "Manage users, roles and permissions.", "/products/access-control", links.docs.accessControl),
	product("secrets", "Secrets", "Manage sensitive application configuration.", "/products/secrets", links.docs.secrets),

	// Operations
	product("monitoring", "Monitoring", "Inspect service and infrastructure resource usage.", "/products/monitoring", links.docs.monitoring),
	product("logs", "Logs", "Follow application and deployment logs.", "/products/logs", links.docs.logs),
	product("backups", "Backups", "Manage supported backup and restoration workflows.", "/products/backups", links.docs.backups),
	product("notifications", "Notifications", "Receive deployment and operational notifications.", "/products/notifications", links.docs.notifications),
	product("scheduled-tasks", "Scheduled Tasks", "Automate recurring application operations.", "/products/schedules", links.docs.autoDeploy),
	product("deployment-history", "Deployment History", "Review previous deployments and their status.", "/products/deployment-history", "/#deploy"),

	// Editions and overviews
	product("self-hosted", "Self-Hosted", "Run Notploy on your own infrastructure.", "/self-hosted", "/get-started#self-hosted"),
	product("cloud", "Notploy Cloud", "Discover the hosted Notploy experience.", "/cloud", "/get-started#cloud"),
	route("products-overview", "product", "Explore all products", "Discover every available Notploy capability.", "/products"),
	route("pricing", "product", "Pricing", "Understand Self-Hosted and Cloud edition availability.", "/pricing"),
	route("contact-sales", "company", "Contact sales", "Ask about commercial options and support.", "/contact-sales"),
	route("solutions-overview", "solution", "Explore all solutions", "Find the Notploy approach for your use case and organisation.", "/solutions"),
	route("resources-overview", "resource", "Explore resources", "Guides, community, support and company information.", "/resources"),
	route("badges", "resource", "Badges", "Show that your project runs on Notploy.", "/badges"),
	route("developer-hub", "developer", "Developer Hub", "Documentation, tools and integrations for developers.", "/developers"),

	// Solutions — use cases
	product("application-hosting", "Application Hosting", "Ship web applications and APIs.", "/solutions/application-hosting", "/#deploy"),
	product("docker-management", "Docker Management", "Run Compose stacks and containers.", "/solutions/docker-management", "/#compose"),
	product("ci-cd", "CI/CD Automation", "Connect Git push, webhooks, API and pipelines.", "/solutions/ci-cd", "/#developers"),
	product("database-hosting", "Database Deployment", "Run PostgreSQL, MySQL, MariaDB, MongoDB and Redis.", "/solutions/database-hosting", "/#databases"),
	product("internal-developer-platform", "Internal Developer Platform", "One control plane for applications and servers.", "/solutions/internal-developer-platform", "/#platform"),
	product("multi-server", "Multi-server Management", "Connect remote servers and Docker Swarm nodes.", "/solutions/multi-server", "/#infrastructure"),

	// Solutions — organisations
	route("solution-developers", "solution", "For Developers", "Deploy from Git and automate with API, CLI and webhooks.", "/solutions/developers"),
	route("solution-startups", "solution", "For Startups", "Start on one server and add capacity as you grow.", "/solutions/startups"),
	product("solution-agencies", "For Agencies", "Manage several client projects and servers.", "/solutions/agencies", "/solutions/enterprise"),
	route("solution-enterprise", "solution", "For Enterprises", "Access control, remote infrastructure and support.", "/solutions/enterprise"),
	product("solution-students", "For Students", "Learn Docker deployment on your own server.", "/solutions/students", "/get-started"),
	route("solution-hosting-providers", "solution", "For Hosting Providers", "Manage applications across multiple servers.", "/solutions/hosting-providers"),
	route("solution-open-source", "solution", "For Open Source", "Apache-2.0 source code, releases and governance.", "/company/about"),

	// Deployment models
	product("private-infrastructure", "Private Infrastructure", "Run on servers you operate.", "/solutions/private-infrastructure", "/#infrastructure"),
	product("self-hosting", "Self-Hosting", "Install and operate Notploy on your server.", "/solutions/self-hosting", "/#install"),

	// Featured resources
	route("getting-started", "resource", "Getting started", "Choose Self-Hosted or Notploy Cloud and begin.", "/get-started"),
	route("installation-guide", "developer", "Installation guide", "Requirements and installation steps.", "/developers/installation"),
	route("explore-templates", "resource", "Explore templates", "Browse ready-to-deploy application blueprints.", "/templates"),
	product("deployment-options", "Deployment options", "Compare Self-Hosted and Notploy Cloud.", "/deployment-options", "/#deployments"),
	product("compare-editions", "Compare editions", "See how Self-Hosted and Cloud differ.", "/compare-editions", "/#deployments"),

	// Developer documentation
	route("docs-getting-started", "developer", "Getting started", "Start using Notploy.", "/developers/getting-started"),
	route("docs-installation", "developer", "Installation", "Prepare a server and install Notploy.", "/developers/installation"),
	route("docs-configuration", "developer", "Configuration", "Configure servers, environments and deployments.", "/developers/configuration"),
	route("docs-deployment-guides", "developer", "Deployment guides", "Applications, Compose and build methods.", "/developers/deployment-guides"),
	route("docs-troubleshooting", "developer", "Troubleshooting", "Diagnose common issues.", "/developers/troubleshooting"),
	route("docs-upgrade-guides", "developer", "Upgrade guides", "Update an existing Notploy installation.", "/developers/upgrade-guides"),
	route("docs-home", "developer", "Documentation", "Read the official Notploy documentation.", "/resources/documentation"),

	// Developer tools
	route("developer-api", "developer", "API Reference", "HTTP endpoints, authentication and schemas.", "/resources/api"),
	route("developer-cli", "developer", "CLI", "Manage Notploy from the terminal.", "/developers/cli"),
	route("developer-github-actions", "developer", "GitHub Actions", "Automate deployment steps from a workflow.", "/developers/github-actions"),
	route("developer-github-app", "developer", "GitHub App", "Connect GitHub repositories.", "/developers/github-app"),
	route("developer-vscode", "developer", "VS Code Extension", "Manage projects from the editor.", "/developers/vscode"),
	route("developer-webhooks", "developer", "Webhooks", "Trigger deployments on push.", "/developers/webhooks"),
	route("integration-git-providers", "developer", "Git providers", "GitHub, GitLab, Gitea and Bitbucket.", "/developers/git-providers"),
	route("integration-container-registries", "developer", "Container Registries", "Docker Hub, GHCR and private registries.", "/developers/container-registries"),
	route("integration-notification-providers", "developer", "Notification Providers", "Email, chat and webhook notifications.", "/developers/notifications"),

	// Open source
	route("github-repo", "resource", "GitHub repository", "Source code and releases.", "/resources/github"),
	route("github-releases", "resource", "Releases", "Version history and assets.", "/resources/releases"),
	route("github-contributing", "resource", "Contributing", "Project governance and contribution guide.", "/resources/contributing"),
	route("github-issues", "resource", "Issues", "Bugs and feature requests.", "/resources/issues"),
	route("github-discussions", "resource", "Discussions", "Ask questions and share ideas.", "/resources/discussions"),
	route("github-security-advisories", "resource", "Security advisories", "Published security advisories.", "/resources/security-advisories"),
	route("github-actions", "resource", "GitHub Actions workflows", "Workflow examples on GitHub.", "/developers/github-actions"),

	// Learn
	route("blog", "resource", "Blog", "Engineering and product notes.", "/resources/blog"),
	route("tutorials", "resource", "Tutorials", "Step-by-step walkthroughs.", "/resources/tutorials"),
	route("changelog", "resource", "Changelog", "Release notes and version history.", "/resources/changelog"),
	route("examples", "developer", "Examples", "Example projects and compose files.", "/resources/examples"),

	// Community
	route("community", "resource", "Community", "Join the Notploy community.", "/resources/community"),
	route("discord", "resource", "Discord", "Chat with Notploy users and maintainers.", "/resources/discord"),
	route("roadmap", "resource", "Roadmap", "Follow planned work on GitHub.", "/resources/roadmap"),

	// Support
	route("support", "resource", "Help and Support", "How to get help and what each route covers.", "/resources/support"),
	route("system-status", "resource", "System Status", "Incidents and maintenance.", "/resources/status"),
	route("report-issue", "resource", "Report an Issue", "Open a GitHub issue.", "/resources/issues"),
	route("security", "resource", "Security", "Read the security policy.", "/resources/security"),
	route("report-vulnerability", "resource", "Report a Vulnerability", "Contact the security team privately.", "/resources/security-report"),
	route("report-abuse", "resource", "Report Abuse", "Report abuse to the Notploy team.", "/resources/report-abuse"),

	// Company
	route("about", "company", "About Notploy", "What Notploy is and who builds it.", "/company/about"),
	route("sky-genesis", "company", "Sky Genesis Enterprise", "The organisation behind Notploy.", "/resources/sky-genesis"),
	route("contact", "company", "Contact", "Sales, support, partnership and security routes.", "/company/contact"),
	route("partners", "company", "Partners", "Infrastructure and service partners.", "/company/partners"),
	route("brand-assets", "company", "Brand Assets", "Notploy name, logo and usage guidelines.", "/resources/brand"),
	route("legal", "company", "Legal", "Terms and policies.", "/legal/terms"),

	// Planned future entry — hidden until a verified page exists.
	planned(
		"free-subdomains",
		"Free Subdomains",
		"Get a free public address for your application.",
		"/products/domains/free-subdomains",
	),
];

export const destinations: Record<string, NavigationDestination> =
	Object.fromEntries(destinationList.map((destination) => [destination.id, destination]));

export function getDestination(id: string): NavigationDestination {
	const destination = destinations[id];
	if (!destination) throw new Error(`Unknown navigation destination: ${id}`);
	return destination;
}

export function getDestinationByPath(path: string): NavigationDestination | undefined {
	return destinationList.find(
		(destination) =>
			destination.canonicalPath === path && destination.status !== "unavailable",
	);
}
