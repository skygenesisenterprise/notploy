import { links } from "./site";

/**
 * Central navigation configuration for the Notploy website.
 *
 * Desktop mega menus and the mobile drawer render from the same data, so every
 * destination is defined once. Destinations follow the website route audit:
 * dedicated page, then official documentation, then homepage anchor, then an
 * existing official external resource.
 */

export type NavigationIcon =
	| "book"
	| "code"
	| "compass"
	| "cube"
	| "database"
	| "globe"
	| "lifebuoy"
	| "lock"
	| "rocket"
	| "server"
	| "terminal"
	| "users";

export interface NavigationItem {
	label: string;
	description?: string;
	href: string;
	external?: boolean;
	icon?: NavigationIcon;
}

export interface NavigationColumn {
	heading: string;
	items: NavigationItem[];
}

export interface NavigationFeaturedItem {
	title: string;
	description: string;
	actionLabel: string;
	href: string;
	external?: boolean;
	status?: "available" | "planned";
}

export interface NavigationMenu {
	kind: "menu";
	id: string;
	label: string;
	columns: NavigationColumn[];
	/** Optional highlighted column, used for the Solutions featured resources. */
	aside?: NavigationColumn;
	/** Optional bottom utility strip, used for the Products platform strip. */
	footer?: NavigationFeaturedItem[];
}

export interface NavigationLinkEntry {
	kind: "link";
	label: string;
	href: string;
	external?: boolean;
}

export type NavigationEntry = NavigationMenu | NavigationLinkEntry;

export function isExternalHref(href: string): boolean {
	return href.startsWith("http://") || href.startsWith("https://");
}

function item(
	label: string,
	href: string,
	description?: string,
	icon?: NavigationIcon,
): NavigationItem {
	return {
		label,
		href,
		description,
		external: isExternalHref(href),
		...(icon ? { icon } : {}),
	};
}

const productsMenu: NavigationMenu = {
	kind: "menu",
	id: "products",
	label: "Products",
	columns: [
		{
			heading: "Application Platform",
			items: [
				item("Applications", "/#deploy", "Deploy from Git repositories or container images", "rocket"),
				item("Docker Compose", "/#deploy", "Deploy multi-service Compose stacks", "cube"),
				item("Databases", "/#databases", "Run databases next to your applications", "database"),
				item("Deployments", "/#deploy", "Build, release and roll back safely"),
				item("Environments", "/resources/documentation", "Separate configuration per environment"),
				item("Templates", "/#templates", "One-click open-source blueprints"),
			],
		},
		{
			heading: "Infrastructure",
			items: [
				item("Servers", "/#infrastructure", "Local, remote and Swarm nodes", "server"),
				item("Remote Servers", "/#infrastructure", "Manage servers over SSH"),
				item("Docker Swarm", "/#infrastructure", "Join nodes and replicate services"),
				item("Containers", "/#infrastructure", "Inspect containers and resources"),
				item("Images", "/#infrastructure", "Pull from container registries"),
				item("Volumes", "/#infrastructure", "Volumes and volume backups"),
			],
		},
		{
			heading: "Network & Security",
			items: [
				item("Domains", "/products/network-edge", "Connect custom domains", "globe"),
				item("SSL Certificates", "/products/network-edge", "Automatic and uploaded TLS"),
				item("Reverse Proxy", "/products/network-edge", "Traefik routing for services"),
				item("Networks", "/products/network-edge", "Private networks between services"),
				item("Access Control", "/products/security-identity", "Roles and permissions", "lock"),
				item("Secrets", "/products/security-identity", "Provider-backed environment secrets"),
			],
		},
		{
			heading: "Operations",
			items: [
				item("Monitoring", "/#observability", "CPU, memory, disk and network usage"),
				item("Logs", "/#observability", "Container and deployment logs"),
				item("Notifications", "/#observability", "Email, chat and webhook alerts"),
				item("Backups", "/#databases", "Schedule and restore backups"),
				item("Deployment History", "/#deploy", "Inspect past deployments"),
				item("Audit Logs", "/products/security-identity", "Record changes in the organisation"),
			],
		},
	],
	footer: [
		{
			title: "Notploy Self-Hosted",
			description: "Run Notploy on your own infrastructure.",
			actionLabel: "Install Notploy",
			href: "/#install",
			status: "available",
		},
		{
			title: "Notploy Cloud",
			description: "Discover the hosted Notploy experience.",
			actionLabel: "Explore Cloud",
			href: "/#deployments",
			status: "available",
		},
		{
			title: "Platform Overview",
			description: "Explore the complete Notploy platform.",
			actionLabel: "View all features",
			href: "/#platform",
			status: "available",
		},
	],
};

const solutionsMenu: NavigationMenu = {
	kind: "menu",
	id: "solutions",
	label: "Solutions",
	columns: [
		{
			heading: "By Use Case",
			items: [
				item("Application Hosting", "/#deploy", "Ship web apps and APIs"),
				item("Docker Management", "/#deploy", "Run Compose stacks and containers"),
				item("CI/CD Automation", "/#developers", "Git pushes, webhooks and API"),
				item("Database Deployment", "/#databases", "PostgreSQL, MySQL, MariaDB, MongoDB, Redis"),
				item("Internal Developer Platform", "/#platform", "One control plane for your team"),
				item("Infrastructure Management", "/#infrastructure", "Servers, storage and monitoring"),
			],
		},
		{
			heading: "By Organization",
			items: [
				item("Developers", "/solutions/developers", "Deploy without leaving Git", "code"),
				item("Startups", "/solutions/startups", "Start small on one server"),
				item("Agencies", "/#deployments", "Manage several clients and projects"),
				item("DevOps Teams", "/#infrastructure", "Standardise deployments across servers", "users"),
				item("Enterprises", "/solutions/enterprise", "Scoped infrastructure and support"),
			],
		},
		{
			heading: "Deployment Models",
			items: [
				item("Self-Hosted", "/#deployments", "Full control on your infrastructure"),
				item("Notploy Cloud", "/#deployments", "Hosted control plane"),
				item("Private Infrastructure", "/#infrastructure", "Run on servers you operate"),
				item("Multi-server Deployments", "/#infrastructure", "Remote servers and Swarm nodes"),
			],
		},
	],
	aside: {
		heading: "Featured Resources",
		items: [
			item("Get started with Notploy", "/#install", "Install Notploy on a Linux server", "rocket"),
			item("Installation guide", "/resources/documentation", "Prepare a server and install", "book"),
			item("Explore templates", "/#templates", "One-click open-source blueprints", "compass"),
			item("Read documentation", "/resources/documentation", "Guides and API reference"),
		],
	},
};

const developersMenu: NavigationMenu = {
	kind: "menu",
	id: "developers",
	label: "Developers",
	columns: [
		{
			heading: "Documentation",
			items: [
				item("Getting Started", "/resources/documentation", "Start using Notploy", "book"),
				item("Installation", "/#install", "Prepare a server and install"),
				item("Configuration", "/#deployments", "Servers, remote nodes and clusters"),
				item("Deployment Guides", "/#deploy", "Applications and build methods"),
				item("Troubleshooting", "/resources/support", "Diagnose common issues", "lifebuoy"),
			],
		},
		{
			heading: "Developer Tools",
			items: [
				item("CLI", "/#developers", "Manage Notploy from the terminal", "terminal"),
				item("API Reference", "/resources/api", "HTTP endpoints and schemas"),
				item("GitHub Actions", "/#developers", "Automate builds and deployments"),
				item("VS Code Extension", "/#developers", "Manage projects from the editor"),
				item("Webhooks", "/#developers", "Trigger deployments on push"),
			],
		},
		{
			heading: "Integrations",
			items: [
				item("GitHub", "/#developers", "Connect GitHub repositories"),
				item("GitLab", "/#developers", "Connect GitLab repositories"),
				item("Gitea", "/#developers", "Connect Gitea repositories"),
				item("Bitbucket", "/#developers", "Connect Bitbucket repositories"),
				item("Container Registries", "/#developers", "Docker Hub, GHCR and more"),
			],
		},
		{
			heading: "Open Source",
			items: [
				item("GitHub Repository", links.github, "Source code and releases"),
				item("Releases", links.releases, "Version history and assets"),
				item("Changelog", links.releases, "Release notes on GitHub"),
				item("Contributing", links.governance, "Project governance"),
				item("Report an Issue", links.issues, "Bugs and feature requests"),
			],
		},
	],
};

const resourcesMenu: NavigationMenu = {
	kind: "menu",
	id: "resources",
	label: "Resources",
	columns: [
		{
			heading: "Learn",
			items: [
				item("Documentation", "/resources/documentation", "Guides and product manuals", "book"),
				item("Blog", "/resources/blog", "Engineering and product notes"),
				item("Tutorials", "/resources/tutorials", "Step-by-step walkthroughs"),
				item("Templates", "/#templates", "One-click open-source blueprints"),
				item("Changelog", links.releases, "Release notes on GitHub"),
			],
		},
		{
			heading: "Community",
			items: [
				item("Discord", links.discord, "Chat with other Notploy users"),
				item("GitHub", links.github, "Repositories and discussions"),
				item("Discussions", `${links.github}/discussions`, "Ask questions and share ideas"),
				item("Contributing", links.governance, "How the project is governed"),
				item("Releases", links.releases, "Version history and assets"),
			],
		},
		{
			heading: "Support",
			items: [
				item("Help Center", "/resources/support", "Support routes and scope", "lifebuoy"),
				item("System Status", "/resources/status", "Incidents and maintenance"),
				item("Troubleshooting", "/resources/support", "Guides for common problems"),
				item("Contact sales", "/contact-sales", "Sales and general enquiries"),
				item("Report an Issue", links.issues, "Open a GitHub issue"),
			],
		},
		{
			heading: "Company",
			items: [
				item("About Notploy", "/company/about", "What Notploy is and who builds it"),
				item("Sky Genesis Enterprise", links.skyGenesis, "The organisation behind Notploy"),
				item("Security", "/products/security-identity", "Security policy and reporting", "lock"),
				item("Legal", "/legal/terms", "Terms and policies"),
				item("Privacy", "/legal/privacy", "Data protection policies"),
			],
		},
	],
};

export const mainNavigation: NavigationEntry[] = [
	productsMenu,
	solutionsMenu,
	developersMenu,
	resourcesMenu,
	{ kind: "link", label: "Pricing", href: "/pricing" },
];

export const headerActions = {
	github: { href: links.github, label: "GitHub", external: true },
	discord: { href: links.discord, label: "Discord", external: true },
	signIn: { href: links.app, label: "Sign in", external: true },
	contactSales: { href: "/contact-sales", label: "Contact sales", external: false },
	signUp: { href: links.app, label: "Get started", external: true },
} as const;

export const mobileUtilityActions: NavigationItem[] = [
	item("GitHub", links.github, "Open-source repository"),
	item("Discord", links.discord, "Community chat"),
	item("Documentation", "/resources/documentation", "Guides and API reference"),
	item("Contact sales", "/contact-sales", "Sales and general enquiries"),
];

/** Every destination exposed by the navigation, for validation in tests. */
export function collectNavigationLinks(): { label: string; href: string; external?: boolean }[] {
	const found: { label: string; href: string; external?: boolean }[] = [];

	for (const entry of mainNavigation) {
		if (entry.kind === "link") {
			found.push({
				label: entry.label,
				href: entry.href,
				external: entry.external ?? isExternalHref(entry.href),
			});
			continue;
		}

		for (const column of entry.columns) {
			found.push(...column.items);
		}
		if (entry.aside) {
			found.push(...entry.aside.items);
		}
		if (entry.footer) {
			for (const featured of entry.footer) {
				found.push({
					label: featured.title,
					href: featured.href,
					external: featured.external ?? isExternalHref(featured.href),
				});
			}
		}
	}

	found.push(
		{ label: headerActions.github.label, href: headerActions.github.href, external: true },
		{ label: headerActions.discord.label, href: headerActions.discord.href, external: true },
		{ label: headerActions.signIn.label, href: headerActions.signIn.href, external: true },
		{ label: headerActions.contactSales.label, href: headerActions.contactSales.href },
		{ label: headerActions.signUp.label, href: headerActions.signUp.href, external: true },
		...mobileUtilityActions,
	);

	return found;
}

/** Menus exposed on desktop and in the mobile drawer. */
export function getMegaMenus(): NavigationMenu[] {
	return mainNavigation.filter((entry): entry is NavigationMenu => entry.kind === "menu");
}

/** Destinations listed in a menu, including aside and footer links. */
export function getMenuDestinations(menu: NavigationMenu): NavigationItem[] {
	const items: NavigationItem[] = [];
	for (const column of menu.columns) items.push(...column.items);
	if (menu.aside) items.push(...menu.aside.items);
	if (menu.footer) {
		for (const featured of menu.footer) {
			items.push({
				label: featured.title,
				description: featured.description,
				href: featured.href,
				external: featured.external ?? isExternalHref(featured.href),
			});
		}
	}
	return items;
}
