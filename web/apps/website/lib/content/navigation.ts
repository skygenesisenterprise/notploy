import { links } from "./site";
import { destinationLink } from "@/lib/navigation/resolve";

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
	actionLabel?: string;
	href: string;
	external?: boolean;
	status?: "available" | "planned";
}

export interface NavigationLinkItem {
	label: string;
	href: string;
	external?: boolean;
}

export interface NavigationMenu {
	kind: "menu";
	id: string;
	label: string;
	columns: NavigationColumn[];
	aside?: NavigationColumn;
	primary: NavigationLinkItem;
	footer?: NavigationFeaturedItem[];
	routes: string[];
}

export interface NavigationLinkEntry {
	kind: "link";
	label: string;
	href: string;
	external?: boolean;
}

export type NavigationEntry = NavigationMenu | NavigationLinkEntry;

export function isExternalHref(href: string): boolean {
	return /^(https?:\/\/|mailto:)/.test(href);
}

function dest(id: string, icon?: NavigationIcon): NavigationItem {
	const resolved = destinationLink(id);
	return {
		label: resolved.label,
		description: resolved.description,
		href: resolved.href,
		external: resolved.external,
		...(icon ? { icon } : {}),
	};
}

function column(heading: string, ids: [string, NavigationIcon?][]): NavigationColumn {
	return {
		heading,
		items: ids.map(([id, icon]) => dest(id, icon)),
	};
}

function footerItem(id: string): NavigationFeaturedItem {
	const resolved = destinationLink(id);
	return {
		title: resolved.label,
		description: resolved.description ?? "",
		href: resolved.href,
		external: resolved.external,
		status: "available",
	};
}

const productsMenu: NavigationMenu = {
	kind: "menu",
	id: "products",
	label: "Products",
	routes: ["/products"],
	columns: [
		column("Application Platform", [
			["applications", "rocket"],
			["docker-compose", "cube"],
			["databases", "database"],
			["deployments"],
			["environments"],
			["templates"],
		]),
		column("Infrastructure", [
			["servers", "server"],
			["docker-swarm"],
			["containers"],
			["registries"],
			["storage-volumes"],
		]),
		column("Networking & Security", [
			["domains", "globe"],
			["ssl-certificates"],
			["reverse-proxy"],
			["networking"],
			["access-control", "lock"],
			["secrets"],
		]),
		column("Operations", [
			["monitoring"],
			["logs"],
			["backups"],
			["notifications"],
			["scheduled-tasks"],
			["deployment-history"],
		]),
	],
	primary: dest("products-overview"),
	footer: [footerItem("self-hosted"), footerItem("cloud")],
};

const solutionsMenu: NavigationMenu = {
	kind: "menu",
	id: "solutions",
	label: "Solutions",
	routes: ["/solutions", "/self-hosted", "/cloud"],
	columns: [
		column("By use case", [
			["application-hosting"],
			["docker-management"],
			["ci-cd"],
			["database-hosting"],
			["internal-developer-platform"],
			["multi-server"],
		]),
		column("By organisation", [
			["solution-developers", "code"],
			["solution-startups"],
			["solution-agencies"],
			["solution-enterprise"],
			["solution-students"],
			["solution-hosting-providers"],
			["solution-open-source"],
		]),
		column("Deployment models", [
			["self-hosted"],
			["cloud"],
			["private-infrastructure"],
			["self-hosting"],
		]),
	],
	aside: column("Featured resources", [
		["getting-started", "rocket"],
		["installation-guide", "book"],
		["explore-templates", "compass"],
		["deployment-options"],
		["compare-editions"],
	]),
	primary: dest("solutions-overview"),
};

const developersMenu: NavigationMenu = {
	kind: "menu",
	id: "developers",
	label: "Developers",
	routes: ["/developers"],
	columns: [
		column("Documentation", [
			["docs-getting-started", "book"],
			["docs-installation"],
			["docs-configuration"],
			["docs-deployment-guides"],
			["docs-troubleshooting", "lifebuoy"],
			["docs-upgrade-guides"],
		]),
		column("Developer tools", [
			["developer-api"],
			["developer-cli", "terminal"],
			["developer-github-actions"],
			["developer-github-app"],
			["developer-vscode"],
			["developer-webhooks"],
		]),
		column("Integrations", [
			["integration-git-providers"],
			["integration-container-registries"],
			["integration-notification-providers"],
		]),
		column("Open Source", [
			["github-repo"],
			["github-releases"],
			["github-contributing"],
			["github-issues"],
			["github-discussions"],
			["github-security-advisories"],
		]),
	],
	primary: dest("developer-hub"),
	footer: [
		{
			title: "Read documentation",
			description: "Guides and API reference for Notploy.",
			href: "/resources/documentation",
			status: "available",
		},
	],
};

const resourcesMenu: NavigationMenu = {
	kind: "menu",
	id: "resources",
	label: "Resources",
	routes: [
		"/resources",
		"/blog",
		"/tutorials",
		"/community",
		"/support",
		"/security",
		"/brand",
		"/badges",
	],
	columns: [
		column("Learn", [
			["blog", "book"],
			["tutorials"],
			["templates"],
			["badges"],
			["changelog"],
			["examples"],
		]),
		column("Community", [
			["community", "users"],
			["github-repo"],
			["discord"],
			["github-discussions"],
			["roadmap"],
		]),
		column("Support", [
			["support", "lifebuoy"],
			["system-status"],
			["report-issue"],
			["security", "lock"],
			["report-vulnerability"],
			["report-abuse"],
		]),
		column("Company", [
			["about"],
			["sky-genesis"],
			["contact"],
			["partners"],
			["brand-assets"],
			["legal"],
		]),
	],
	primary: dest("resources-overview"),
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
	signUp: { href: "/get-started", label: "Get started", external: false },
} as const;

export const mobileUtilityActions: NavigationItem[] = [
	dest("github-repo"),
	dest("discord"),
	dest("docs-home"),
	dest("contact"),
];

/** Explicit metadata for routes that do not follow a menu prefix. */
const ROUTE_SECTION: Record<string, string> = {
	"/self-hosted": "solutions",
	"/cloud": "solutions",
	"/blog": "resources",
	"/tutorials": "resources",
	"/community": "resources",
	"/support": "resources",
	"/security": "resources",
	"/brand": "resources",
	"/get-started": "solutions",
};

export function getActiveMenuId(pathname: string): string | null {
	const section = ROUTE_SECTION[pathname];
	if (section) return section;
	const menu = getMegaMenus().find((entry) =>
		entry.routes.some((route) => pathname === route || pathname.startsWith(`${route}/`)),
	);
	return menu?.id ?? null;
}

export function isNavigationLinkActive(href: string, pathname: string): boolean {
	if (isExternalHref(href) || href.includes("#")) return false;
	return pathname === href || (href !== "/" && pathname.startsWith(`${href}/`));
}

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

		for (const col of entry.columns) found.push(...col.items);
		if (entry.aside) found.push(...entry.aside.items);
		found.push(entry.primary);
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
		{ label: headerActions.signUp.label, href: headerActions.signUp.href },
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
	for (const col of menu.columns) items.push(...col.items);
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
