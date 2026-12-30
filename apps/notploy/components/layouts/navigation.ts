import type { Icon as IconType } from "@phosphor-icons/react";
import {
	AppWindow,
	Bell,
	Book,
	Briefcase,
	Buildings,
	Certificate,
	ChartBarHorizontal,
	ChartPie,
	ClipboardText,
	Clock,
	CreditCard,
	Cube,
	Database,
	DeviceMobile,
	Folder,
	Gauge,
	GitBranch,
	Globe,
	Handshake,
	HardDrive,
	HardDrives,
	House,
	Key,
	Stack as Layers,
	Link,
	Network,
	Newspaper,
	Package,
	Path,
	Pulse,
	Robot,
	Rocket,
	SignIn,
	SlidersHorizontal,
	SquaresFour,
	Stack,
	TagSimple,
	TrendUp,
	User,
	Users,
	Vault,
	Warning,
	Wrench,
} from "@phosphor-icons/react";
import type { inferRouterOutputs } from "@trpc/server";
import { createElement } from "react";
import type { AppRouter } from "@/server/api/root";

type AuthQueryOutput = inferRouterOutputs<AppRouter>["user"]["get"];
type PermissionsOutput =
	inferRouterOutputs<AppRouter>["user"]["getPermissions"];

/**
 * Deployment environments a navigation node can target.
 *
 * - `self`    self-hosted Notploy
 * - `cloud`   managed Notploy Cloud
 */
export type NavigationEnvironment = "self" | "cloud";

/**
 * Workspace licence tiers, from the free plan up to a managed Enterprise
 * agreement. Cloud resolves one per workspace; self-hosted instances are
 * unlicensed (`null`).
 */
export type LicenseTier = "free" | "pro" | "enterprise";

/** Ordered so a destination can require a *minimum* tier. */
const LICENSE_RANK: Record<LicenseTier, number> = {
	free: 0,
	pro: 1,
	enterprise: 2,
};

export type NavigationContext = {
	auth?: AuthQueryOutput;
	permissions?: PermissionsOutput;
	/** Current workspace licence tier. `null`/omitted means unlicensed. */
	license?: LicenseTier | null;
};

export type NavigationItem = {
	/** Stable destination identifier, independent from its label and href. */
	id: string;
	label: string;
	href: string;
	icon: IconType;
	activeTab?: string | null;
	activeRoutes?: Array<{ href: string; activeTab?: string | null }>;
	/** Environments where the item is rendered. Omitted means every environment. */
	environments?: NavigationEnvironment[];
	/**
	 * Minimum licence tier required to render the item. Omitted means every
	 * tier, including unlicensed self-hosted instances.
	 */
	minLicense?: LicenseTier;
	/** Previous display names and common synonyms used by global search. */
	searchAliases?: readonly string[];
	isEnabled?: (opts: NavigationContext) => boolean;
};

/**
 * A logical grouping inside a section.
 *
 * Groups are **structural only**: `SidebarNavigation` renders one flat list per
 * section, so group labels are not displayed. They exist to keep the shared
 * model readable, to scope environment/licence rules, and to preserve a stable
 * ordering that both the sidebar and the breadcrumb consume.
 */
export type NavigationGroup = {
	id: string;
	label: string;
	icon?: IconType;
	items: NavigationItem[];
	environments?: NavigationEnvironment[];
	minLicense?: LicenseTier;
	isEnabled?: (opts: NavigationContext) => boolean;
};
export type NavigationSection = {
	id: string;
	label: string;
	hideLabel?: boolean;
	items: NavigationItem[];
	groups?: NavigationGroup[];
	environments?: NavigationEnvironment[];
	minLicense?: LicenseTier;
	isEnabled?: (opts: NavigationContext) => boolean;
};

export type ExternalNavigationItem = {
	id: string;
	label: string;
	href: string;
	icon: IconType;
	environments?: NavigationEnvironment[];
	isEnabled?: (opts: NavigationContext) => boolean;
};

export type Navigation = {
	sections: NavigationSection[];
	external: ExternalNavigationItem[];
};

export type NavigationSearchEntry = {
	item: NavigationItem;
	sectionId: string;
	sectionLabel: string;
	groupLabel?: string;
};

type ActiveRoute = {
	href: string;
	activeTab?: string | null;
};

/**
 * Intrinsic properties of a destination: its identity, where it lives and how
 * it is reached. Presentation concerns (section, group, order, label overrides
 * and environment-specific licence) belong to the layouts below.
 */
type NavigationDestination = {
	label: string;
	href: string;
	icon: IconType;
	activeTab?: string | null;
	activeRoutes?: readonly ActiveRoute[];
	environments?: readonly NavigationEnvironment[];
	searchAliases?: readonly string[];
	isEnabled?: (opts: NavigationContext) => boolean;
};

/**
 * Every page reachable from the sidebar, declared once. The object key is the
 * stable destination id used by layouts and rendered as `NavigationItem.id`.
 */
const NAVIGATION_DESTINATIONS = {
	home: {
		label: "Home",
		href: "/home",
		icon: House,
	},
	projects: {
		label: "Projects",
		href: "/projects",
		icon: Folder,
	},
	monitoring: {
		label: "Monitoring",
		href: "/monitoring",
		icon: ChartBarHorizontal,
	},
	services: {
		label: "Services",
		href: "/services",
		icon: SquaresFour,
		activeTab: null,
		activeRoutes: [{ href: "/overview", activeTab: null }],
		isEnabled: ({ permissions }) => !!permissions?.service.read,
	},
	deployments: {
		label: "Deployments",
		href: "/deployments",
		icon: Rocket,
		activeTab: null,
		isEnabled: ({ permissions }) => !!permissions?.deployment.read,
	},
	schedules: {
		label: "Schedules",
		href: "/schedules",
		icon: Clock,
		isEnabled: ({ permissions }) => !!permissions?.organization.update,
	},
	incidents: {
		label: "Incidents",
		href: "/incidents",
		icon: Warning,
		isEnabled: ({ auth }) => auth?.role === "owner" || auth?.role === "admin",
	},
	operations: {
		label: "Operations",
		href: "/operations",
		icon: Pulse,
	},
	traffic: {
		label: "Traffic",
		href: "/website/traffic",
		icon: TrendUp,
		isEnabled: ({ permissions }) => !!permissions?.traffic.read,
	},
	servers: {
		label: "Servers",
		href: "/settings/servers",
		icon: HardDrives,
		isEnabled: ({ permissions }) => !!permissions?.server.read,
	},
	docker: {
		label: "Docker",
		href: "/docker",
		icon: Cube,
		activeTab: null,
		isEnabled: ({ permissions }) => !!permissions?.docker.read,
	},
	swarm: {
		label: "Swarm",
		href: "/swarm",
		icon: Stack,
		isEnabled: ({ permissions }) => !!permissions?.docker.read,
	},
	runtime: {
		label: "Runtime",
		href: "/containers",
		icon: Cube,
		isEnabled: ({ permissions }) => !!permissions?.docker.read,
	},
	networks: {
		label: "Networks",
		href: "/networks",
		icon: Network,
		isEnabled: ({ permissions }) => !!permissions?.docker.read,
	},
	traefik: {
		label: "Traefik",
		href: "/traefik",
		icon: Path,
		searchAliases: ["Traefik Manager"],
		isEnabled: ({ permissions }) => !!permissions?.traefikFiles.read,
	},
	certificates: {
		label: "SSL/TLS Certificates",
		href: "/settings/certificates",
		icon: Certificate,
		searchAliases: ["Certificates"],
		isEnabled: ({ permissions }) => !!permissions?.certificate.read,
	},
	sso: {
		label: "Single Sign-On",
		href: "/settings/sso",
		icon: SignIn,
		searchAliases: ["SSO", "Single Sign On"],
		isEnabled: ({ permissions }) => !!permissions?.organization.update,
	},
	secrets: {
		label: "Secrets",
		href: "/settings/secrets",
		icon: Vault,
		searchAliases: ["Secrets Manager"],
		isEnabled: ({ permissions }) => !!permissions?.vaultProvider.create,
	},
	gitProviders: {
		label: "Git Providers",
		href: "/settings/git-providers",
		icon: GitBranch,
		isEnabled: ({ permissions }) => !!permissions?.gitProviders.read,
	},
	containerRegistries: {
		label: "Container Registries",
		href: "/settings/registry",
		icon: Package,
		isEnabled: ({ permissions }) => !!permissions?.registry.read,
	},
	dnsProviders: {
		label: "DNS Providers",
		href: "/settings/dns",
		icon: Globe,
		isEnabled: ({ permissions }) => !!permissions?.dnsProvider.read,
	},
	objectStorage: {
		label: "Object Storage",
		href: "/settings/destinations",
		icon: HardDrive,
		isEnabled: ({ permissions }) => !!permissions?.objectStorage.read,
	},
	aiProviders: {
		label: "AI Providers",
		href: "/settings/ai",
		icon: Robot,
		isEnabled: ({ permissions }) => !!permissions?.organization.update,
	},
	webServer: {
		label: "Instance Settings",
		href: "/settings/server",
		icon: SlidersHorizontal,
		searchAliases: ["Web Server"],
		isEnabled: ({ permissions }) => !!permissions?.organization.update,
	},
	storage: {
		label: "Storage",
		href: "/storage",
		icon: Database,
	},
	team: {
		label: "Users",
		href: "/settings/users",
		icon: Users,
		isEnabled: ({ permissions }) => !!permissions?.member.read,
	},
	sessions: {
		label: "Sessions",
		href: "/settings/sessions",
		icon: DeviceMobile,
	},
	auditLogs: {
		label: "Audit Logs",
		href: "/settings/audit-logs",
		icon: ClipboardText,
		isEnabled: ({ permissions }) => !!permissions?.auditLog.read,
	},
	tags: {
		label: "Tags",
		href: "/settings/tags",
		icon: TagSimple,
		isEnabled: ({ permissions }) => !!permissions?.tag.read,
	},
	notifications: {
		label: "Notifications",
		href: "/settings/notifications",
		icon: Bell,
		isEnabled: ({ permissions }) => !!permissions?.notification.read,
	},
	apiKeys: {
		label: "Organization API Keys",
		href: "/settings/api-keys",
		icon: Key,
		isEnabled: ({ permissions }) => !!permissions?.api.read,
	},
	billing: {
		label: "Billing",
		href: "/settings/billing",
		icon: CreditCard,
		isEnabled: ({ permissions }) => !!permissions?.billing?.read,
	},
	profile: {
		label: "Profile",
		href: "/settings/profile",
		icon: User,
	},
	workspaces: {
		label: "Workspaces",
		href: "/workspaces",
		icon: Buildings,
	},
	applications: {
		label: "Applications",
		href: "/applications",
		icon: AppWindow,
	},
	domains: {
		label: "Domains",
		href: "/domains",
		icon: Link,
	},
	usage: {
		label: "Usage",
		href: "/usage",
		icon: ChartPie,
	},
	capacity: {
		label: "Capacity",
		href: "/capacity",
		icon: Gauge,
	},
	platformServices: {
		label: "Platform Services",
		href: "/platform-services",
		icon: Layers,
	},
	maintenance: {
		label: "Maintenance",
		href: "/maintenance",
		icon: Wrench,
	},
	community: {
		label: "Community",
		href: "/website/community",
		icon: Handshake,
		isEnabled: ({ permissions }) => !!permissions?.community.read,
	},
	blog: {
		label: "Blog",
		href: "/website/blog",
		icon: Newspaper,
	},
	careers: {
		label: "Careers",
		href: "/website/careers",
		icon: Briefcase,
	},
} satisfies Record<string, NavigationDestination>;

type NavigationDestinationId = keyof typeof NAVIGATION_DESTINATIONS;

/**
 * Cloud entitlement matrix: the minimum workspace licence required for each
 * destination. Keeping every destination in one exhaustive table makes the
 * Free → Pro → Enterprise expansion explicit and forces newly added pages to
 * declare their tier instead of silently defaulting to "available to everyone".
 *
 * Scope and semantics:
 * - Only the `cloud` product is gated. Self-hosted instances are unlicensed and
 *   never read this table.
 * - `free` is the Cloud baseline (no paid subscription); it is not a gate, so a
 *   missing licence still exposes Free destinations.
 * - `pro` corresponds to the marketed Startup plan and `enterprise` to the
 *   Enterprise plan. The licence tier is resolved by the sidebar from the
 *   active organization's subscription, not from this file.
 * - This table controls navigation visibility only. HardDrives-side authorization
 *   and plan limits remain authoritative for direct URL access and mutations.
 */
const CLOUD_DESTINATION_MIN_LICENSE = {
	home: "free",
	projects: "free",
	monitoring: "free",
	services: "free",
	deployments: "free",
	schedules: "pro",
	incidents: "free",
	operations: "free",
	traffic: "free",
	servers: "free",
	docker: "free",
	swarm: "free",
	runtime: "free",
	networks: "free",
	traefik: "free",
	certificates: "free",
	sso: "enterprise",
	secrets: "pro",
	gitProviders: "free",
	containerRegistries: "pro",
	dnsProviders: "free",
	objectStorage: "pro",
	aiProviders: "free",
	webServer: "free",
	storage: "free",
	team: "pro",
	sessions: "free",
	auditLogs: "enterprise",
	tags: "pro",
	notifications: "free",
	apiKeys: "pro",
	billing: "free",
	profile: "free",
	workspaces: "free",
	applications: "free",
	domains: "free",
	usage: "free",
	capacity: "free",
	platformServices: "free",
	maintenance: "free",
	community: "free",
	blog: "free",
	careers: "free",
} satisfies Record<NavigationDestinationId, LicenseTier>;

/**
 * Cloud keeps its established display labels. Self-Hosted reorganizes the
 * sidebar into functional sections and adopts clearer labels for these
 * destinations; the ids and routes stay unchanged in both editions.
 */
const CLOUD_DESTINATION_LABELS: Partial<
	Record<NavigationDestinationId, string>
> = {
	traefik: "Traefik Manager",
	certificates: "Certificates",
	sso: "SSO",
	secrets: "Secrets Manager",
	webServer: "Web Server",
};

/**
 * A destination as it appears in the shared navigation tree. Every environment
 * reads the same sections and groups; a placement only declares which
 * environments render it, plus any environment-specific label or licence.
 *
 * Cloud licence requirements normally come from
 * `CLOUD_DESTINATION_MIN_LICENSE`. `minLicense` remains available for the rare
 * placement that needs to override the shared entitlement.
 */
type NavigationPlacement = {
	destination: NavigationDestinationId;
	environments?: readonly NavigationEnvironment[];
	/** A string applies to every environment; a map overrides per environment. */
	label?: string | Partial<Record<NavigationEnvironment, string>>;
	/** A tier applies to every environment; a map overrides per environment. */
	minLicense?:
		| LicenseTier
		| Partial<Record<NavigationEnvironment, LicenseTier>>;
};

type NavigationGroupDefinition = {
	id: string;
	label: string;
	icon?: IconType;
	items: readonly NavigationPlacement[];
	environments?: readonly NavigationEnvironment[];
	minLicense?: LicenseTier;
	isEnabled?: (opts: NavigationContext) => boolean;
};

type NavigationSectionId =
	| "overview"
	| "infrastructure"
	| "networkingEdge"
	| "security"
	| "integrations"
	| "organization";

/**
 * One shared section model across Self and Cloud. Each edition composes its
 * own section layout from the same placement declarations below, so destination
 * ids, labels, routes, icons and visibility rules are never duplicated. Empty
 * groups and sections are removed after filtering.
 */
type NavigationSectionDefinition = {
	id: NavigationSectionId;
	label: string;
	hideLabel?: boolean;
	items?: readonly NavigationPlacement[];
	groups?: readonly NavigationGroupDefinition[];
	environments?: readonly NavigationEnvironment[];
	minLicense?: LicenseTier;
	isEnabled?: (opts: NavigationContext) => boolean;
};

/** Shared placement declarations, keyed by the stable destination id. */
const PLACEMENTS = {
	monitoring: { destination: "monitoring" },
	services: { destination: "services" },
	projects: { destination: "projects" },
	deployments: { destination: "deployments" },
	schedules: { destination: "schedules" },

	servers: { destination: "servers" },
	docker: { destination: "docker" },
	swarm: { destination: "swarm" },
	networks: { destination: "networks" },
	objectStorage: { destination: "objectStorage" },
	webServer: { destination: "webServer" },

	traefik: { destination: "traefik" },
	dnsProviders: { destination: "dnsProviders" },
	certificates: { destination: "certificates" },

	secrets: { destination: "secrets" },
	sso: { destination: "sso" },
	sessions: { destination: "sessions" },
	auditLogs: { destination: "auditLogs" },

	gitProviders: { destination: "gitProviders" },
	containerRegistries: { destination: "containerRegistries" },
	aiProviders: { destination: "aiProviders" },

	team: { destination: "team" },
	tags: { destination: "tags" },
	notifications: { destination: "notifications" },
} as const satisfies Record<string, NavigationPlacement>;

const OVERVIEW_ITEMS: readonly NavigationPlacement[] = [
	PLACEMENTS.monitoring,
	PLACEMENTS.services,
	PLACEMENTS.projects,
	PLACEMENTS.deployments,
	PLACEMENTS.schedules,
];

/**
 * Self-Hosted functional sections: flat, static headings with every
 * destination one click away. Section and destination order is intentional.
 */
const SELF_NAVIGATION_SECTIONS: readonly NavigationSectionDefinition[] = [
	{ id: "overview", label: "Overview", items: OVERVIEW_ITEMS },
	{
		id: "infrastructure",
		label: "Infrastructure",
		items: [
			PLACEMENTS.servers,
			PLACEMENTS.docker,
			PLACEMENTS.swarm,
			PLACEMENTS.networks,
			PLACEMENTS.objectStorage,
			PLACEMENTS.webServer,
		],
	},
	{
		id: "networkingEdge",
		label: "Networking & Edge",
		items: [
			PLACEMENTS.traefik,
			PLACEMENTS.dnsProviders,
			PLACEMENTS.certificates,
		],
	},
	{
		id: "security",
		label: "Security",
		items: [
			PLACEMENTS.secrets,
			PLACEMENTS.sso,
			PLACEMENTS.sessions,
			PLACEMENTS.auditLogs,
		],
	},
	{
		id: "integrations",
		label: "Integrations",
		items: [
			PLACEMENTS.gitProviders,
			PLACEMENTS.containerRegistries,
			PLACEMENTS.aiProviders,
		],
	},
	{
		id: "organization",
		label: "Organization",
		items: [PLACEMENTS.team, PLACEMENTS.tags, PLACEMENTS.notifications],
	},
];

/** Cloud preserves its existing three-section layout and destination order. */
const CLOUD_NAVIGATION_SECTIONS: readonly NavigationSectionDefinition[] = [
	{ id: "overview", label: "Overview", items: OVERVIEW_ITEMS },
	{
		id: "infrastructure",
		label: "Infrastructure",
		items: [
			PLACEMENTS.servers,
			PLACEMENTS.docker,
			PLACEMENTS.swarm,
			PLACEMENTS.networks,
			PLACEMENTS.traefik,
			PLACEMENTS.dnsProviders,
			PLACEMENTS.webServer,
			PLACEMENTS.objectStorage,
			PLACEMENTS.certificates,
			PLACEMENTS.sso,
			PLACEMENTS.secrets,
			PLACEMENTS.gitProviders,
			PLACEMENTS.containerRegistries,
			PLACEMENTS.aiProviders,
		],
	},
	{
		id: "organization",
		label: "Organization",
		items: [
			PLACEMENTS.team,
			PLACEMENTS.sessions,
			PLACEMENTS.auditLogs,
			PLACEMENTS.tags,
			PLACEMENTS.notifications,
		],
	},
];

const NAVIGATION_SECTIONS_BY_ENVIRONMENT: Record<
	NavigationEnvironment,
	readonly NavigationSectionDefinition[]
> = {
	self: SELF_NAVIGATION_SECTIONS,
	cloud: CLOUD_NAVIGATION_SECTIONS,
};

type ExternalNavigationDestination = {
	label: string;
	href: string;
	icon: IconType;
	environments?: readonly NavigationEnvironment[];
	isEnabled?: (opts: NavigationContext) => boolean;
};

const DiscordLogoIcon = (({ className }: { className?: string }) =>
	createElement(
		"svg",
		{
			viewBox: "0 0 24 24",
			fill: "currentColor",
			"aria-hidden": "true",
			className,
		},
		createElement("path", {
			d: "M20.317 4.3698a19.7913 19.7913 0 00-4.8851-1.5152.0741.0741 0 00-.0785.0371c-.211.3753-.4447.8648-.6083 1.2495-1.8447-.2762-3.68-.2762-5.4868 0-.1636-.3933-.4058-.8742-.6177-1.2495a.077.077 0 00-.0785-.037 19.7363 19.7363 0 00-4.8852 1.515.0699.0699 0 00-.0321.0277C.5334 9.0458-.319 13.5799.0992 18.0578a.0824.0824 0 00.0312.0561c2.0528 1.5076 4.0413 2.4228 5.9929 3.0294a.0777.0777 0 00.0842-.0276c.4616-.6304.8731-1.2952 1.226-1.9942a.076.076 0 00-.0416-.1057c-.6528-.2476-1.2743-.5495-1.8722-.8923a.077.077 0 01-.0076-.1277c.1258-.0943.2517-.1923.3718-.2914a.0743.0743 0 01.0776-.0105c3.9278 1.7933 8.18 1.7933 12.0614 0a.0739.0739 0 01.0785.0095c.1202.099.246.1981.3728.2924a.077.077 0 01-.0066.1276 12.2986 12.2986 0 01-1.873.8914.0766.0766 0 00-.0407.1067c.3604.698.7719 1.3628 1.225 1.9932a.076.076 0 00.0842.0286c1.961-.6067 3.9495-1.5219 6.0023-3.0294a.077.077 0 00.0313-.0552c.5004-5.177-.8382-9.6739-3.5485-13.6604a.061.061 0 00-.0312-.0286zM8.02 15.3312c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9555-2.4189 2.157-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.9555 2.4189-2.1569 2.4189zm7.9748 0c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9554-2.4189 2.1569-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.946 2.4189-2.1568 2.4189Z",
		}),
	)) as unknown as IconType;

const EXTERNAL_DESTINATIONS = {
	documentation: {
		label: "Documentation",
		href: "https://docs.notploy.com/docs/core",
		icon: Book,
	},
	support: {
		label: "Support",
		href: "https://discord.gg/GUkDugVh34",
		icon: DiscordLogoIcon,
	},
} satisfies Record<string, ExternalNavigationDestination>;

type ExternalDestinationId = keyof typeof EXTERNAL_DESTINATIONS;

/** Externally hosted destinations, in rendered order. */
const EXTERNAL_LINKS: readonly {
	destination: ExternalDestinationId;
}[] = [{ destination: "documentation" }, { destination: "support" }];

function getRoute(href: string): { pathname: string; tab?: string } {
	const [pathname = "", query = ""] = href.split("?", 2);
	return {
		pathname,
		tab: new URLSearchParams(query).get("tab") ?? undefined,
	};
}

function normalizePathname(pathname: string): string {
	const normalized = pathname.replace(/\/+$/, "") || "/";
	if (normalized === "/projects" || normalized.startsWith("/projects/")) {
		return normalized.replace(/^\/projects(?=\/|$)/, "/project");
	}
	return normalized;
}

function routeMatches(opts: {
	itemUrl: string;
	pathname: string;
	activeTab?: string | null;
	currentTab?: string;
}): boolean {
	const itemRoute = getRoute(opts.itemUrl);
	const currentPathname = normalizePathname(opts.pathname);
	const targetPathname = normalizePathname(itemRoute.pathname);
	if (
		currentPathname !== targetPathname &&
		!currentPathname.startsWith(`${targetPathname}/`)
	) {
		return false;
	}

	const expectedTab =
		opts.activeTab !== undefined ? opts.activeTab : itemRoute.tab;
	if (expectedTab === null) return opts.currentTab === undefined;
	if (expectedTab !== undefined) return opts.currentTab === expectedTab;
	return true;
}

export function isActiveRoute(opts: {
	itemUrl: string;
	pathname: string;
	activeTab?: string | null;
	currentTab?: string;
}): boolean {
	return routeMatches(opts);
}

/**
 * Environment visibility pass. Distinct from `isEnabled` (access control).
 * An omitted list means every environment; an empty list matches none.
 */
function isInEnvironment(
	environments: readonly NavigationEnvironment[] | undefined,
	environment: NavigationEnvironment,
): boolean {
	return !environments || environments.includes(environment);
}

/**
 * Licence visibility pass. A node declaring `minLicense` is only rendered when
 * the workspace tier is at least that high; an unlicensed context never
 * satisfies a tiered requirement.
 */
function passesLicense(
	minLicense: LicenseTier | undefined,
	license: LicenseTier | null,
): boolean {
	if (!minLicense) return true;
	if (license === null) return false;
	return LICENSE_RANK[license] >= LICENSE_RANK[minLicense];
}

type VisibilityRules = {
	environments?: readonly NavigationEnvironment[];
	minLicense?: LicenseTier;
	isEnabled?: (opts: NavigationContext) => boolean;
};

/**
 * Single visibility pass shared by sections, groups and destinations, so the
 * same rules apply whether an entry is rendered directly or inside a group.
 */
function isVisible(
	node: VisibilityRules,
	context: NavigationContext,
	environment: NavigationEnvironment,
): boolean {
	return (
		isInEnvironment(node.environments, environment) &&
		passesLicense(node.minLicense, context.license ?? null) &&
		(node.isEnabled?.(context) ?? true)
	);
}

function labelForEnvironment(
	label: NavigationPlacement["label"],
	fallback: string,
	environment: NavigationEnvironment,
): string {
	if (!label) return fallback;
	if (typeof label === "string") return label;
	return label[environment] ?? fallback;
}

function minLicenseForEnvironment(
	minLicense: NavigationPlacement["minLicense"],
	environment: NavigationEnvironment,
): LicenseTier | undefined {
	if (!minLicense) return undefined;
	if (typeof minLicense === "string") return minLicense;
	return minLicense[environment];
}

/**
 * Licence required for a placement in a given environment. Cloud reads the
 * shared entitlement matrix; Self stays unlicensed unless a placement
 * explicitly opts into a tier.
 *
 * `free` is the baseline, so it resolves to no minimum rather than requiring a
 * non-null licence. This keeps an unlicensed Cloud context (for example while
 * subscription data is unavailable) on the Free menu instead of blanking it.
 */
function requiredLicenseForPlacement(
	placement: NavigationPlacement,
	environment: NavigationEnvironment,
): LicenseTier | undefined {
	const override = minLicenseForEnvironment(placement.minLicense, environment);
	if (override) return override;
	if (environment !== "cloud") return undefined;
	const entitlement = CLOUD_DESTINATION_MIN_LICENSE[placement.destination];
	return entitlement === "free" ? undefined : entitlement;
}

function resolvePlacement(
	placement: NavigationPlacement,
	context: NavigationContext,
	environment: NavigationEnvironment,
): NavigationItem | undefined {
	const destination: NavigationDestination =
		NAVIGATION_DESTINATIONS[placement.destination];

	if (!isInEnvironment(placement.environments, environment)) return undefined;
	if (!isVisible(destination, context, environment)) return undefined;

	const minLicense = requiredLicenseForPlacement(placement, environment);
	if (!passesLicense(minLicense, context.license ?? null)) return undefined;

	const fallbackLabel =
		environment === "cloud"
			? (CLOUD_DESTINATION_LABELS[placement.destination] ?? destination.label)
			: destination.label;

	return {
		id: placement.destination,
		label: labelForEnvironment(placement.label, fallbackLabel, environment),
		href: destination.href,
		icon: destination.icon,
		activeTab: destination.activeTab,
		activeRoutes: destination.activeRoutes
			? [...destination.activeRoutes]
			: undefined,
		minLicense,
		searchAliases: destination.searchAliases
			? [...destination.searchAliases]
			: undefined,
		isEnabled: destination.isEnabled,
	};
}

function resolveItems(
	placements: readonly NavigationPlacement[],
	context: NavigationContext,
	environment: NavigationEnvironment,
): NavigationItem[] {
	const items: NavigationItem[] = [];
	for (const placement of placements) {
		const item = resolvePlacement(placement, context, environment);
		if (item) items.push(item);
	}
	return items;
}

function resolveSection(
	section: NavigationSectionDefinition,
	context: NavigationContext,
	environment: NavigationEnvironment,
): NavigationSection | undefined {
	if (!isVisible(section, context, environment)) return undefined;

	const items = resolveItems(section.items ?? [], context, environment);
	const groups: NavigationGroup[] = [];

	for (const group of section.groups ?? []) {
		if (!isVisible(group, context, environment)) continue;
		const groupItems = resolveItems(group.items, context, environment);
		if (groupItems.length === 0) continue;
		groups.push({
			id: group.id,
			label: group.label,
			icon: group.icon,
			items: groupItems,
			minLicense: group.minLicense,
			isEnabled: group.isEnabled,
		});
	}

	if (items.length === 0 && groups.length === 0) return undefined;

	return {
		id: section.id,
		label: section.label,
		hideLabel: section.hideLabel,
		items,
		groups: groups.length > 0 ? groups : undefined,
		minLicense: section.minLicense,
		isEnabled: section.isEnabled,
	};
}

export function createNavigation(opts: {
	environment: NavigationEnvironment;
	auth?: AuthQueryOutput;
	permissions?: PermissionsOutput;
	license?: LicenseTier | null;
	whitelabeling?: {
		docsUrl?: string | null;
		supportUrl?: string | null;
	} | null;
}): Navigation {
	const context: NavigationContext = {
		auth: opts.auth,
		permissions: opts.permissions,
		license: opts.license ?? null,
	};

	const external: ExternalNavigationItem[] = [];
	for (const { destination: id } of EXTERNAL_LINKS) {
		const destination: ExternalNavigationDestination =
			EXTERNAL_DESTINATIONS[id];
		if (!isVisible(destination, context, opts.environment)) continue;

		// Whitelabeling is matched by stable id rather than by mutable label.
		const href =
			id === "documentation" && opts.whitelabeling?.docsUrl
				? opts.whitelabeling.docsUrl
				: id === "support" && opts.whitelabeling?.supportUrl
					? opts.whitelabeling.supportUrl
					: destination.href;

		external.push({
			id,
			label: destination.label,
			href,
			icon: destination.icon,
			environments: destination.environments
				? [...destination.environments]
				: undefined,
			isEnabled: destination.isEnabled,
		});
	}

	const sections: NavigationSection[] = [];
	for (const section of NAVIGATION_SECTIONS_BY_ENVIRONMENT[opts.environment]) {
		const resolved = resolveSection(section, context, opts.environment);
		if (resolved) sections.push(resolved);
	}

	return { sections, external };
}

/**
 * Flat rendering order of a section: direct items first, then each group in
 * declaration order. The sidebar and the breadcrumb both use this helper so
 * they can never disagree about which entry comes first.
 */
export function navigationSectionItems(
	section: NavigationSection,
): NavigationItem[] {
	return [
		...section.items,
		...(section.groups?.flatMap((group) => group.items) ?? []),
	];
}

/**
 * Single source of truth for whether a rendered navigation entry is active.
 * It accounts for the item's primary route, its optional `activeRoutes`, the
 * `activeTab` overrides and the `?tab=` query parameter.
 */
export function isNavigationItemActive(
	item: NavigationItem,
	location: { pathname: string; tab?: string },
): boolean {
	return [
		{ href: item.href, activeTab: item.activeTab },
		...(item.activeRoutes ?? []),
	].some((route) =>
		isActiveRoute({
			itemUrl: route.href,
			pathname: location.pathname,
			activeTab: route.activeTab,
			currentTab: location.tab,
		}),
	);
}

export function findActiveNavigation(
	navigation: Navigation,
	location: { pathname: string; tab?: string },
):
	| {
			section: NavigationSection;
			group?: NavigationGroup;
			item: NavigationItem;
	  }
	| undefined {
	for (const section of navigation.sections) {
		const direct = section.items.find((candidate) =>
			isNavigationItemActive(candidate, location),
		);
		if (direct) return { section, item: direct };

		for (const group of section.groups ?? []) {
			const item = group.items.find((candidate) =>
				isNavigationItemActive(candidate, location),
			);
			if (item) return { section, group, item };
		}
	}

	return undefined;
}

/**
 * Flat, permission-filtered search entries for the navigation palette.
 * Presentation keeps the section and group labels as breadcrumbs.
 */
export function navigationSearchEntries(
	navigation: Navigation,
): NavigationSearchEntry[] {
	const entries: NavigationSearchEntry[] = [];

	for (const section of navigation.sections) {
		for (const item of section.items) {
			entries.push({
				item,
				sectionId: section.id,
				sectionLabel: section.label,
			});
		}

		for (const group of section.groups ?? []) {
			for (const item of group.items) {
				entries.push({
					item,
					sectionId: section.id,
					sectionLabel: section.label,
					groupLabel: group.label,
				});
			}
		}
	}

	return entries;
}

export type NavigationActiveMatch = NonNullable<
	ReturnType<typeof findActiveNavigation>
>;

/**
 * Breadcrumb data derived from the same active navigation match as the sidebar.
 * Static section headings have no destination; only navigable parent groups
 * (if ever introduced) expose a link target.
 */
export function navigationBreadcrumbs(
	active: NavigationActiveMatch | undefined,
):
	| {
			sectionLabel: string;
			itemLabel: string;
			groupLabel?: string;
			groupHref?: string;
	  }
	| undefined {
	if (!active) return undefined;

	return {
		sectionLabel: active.section.label,
		itemLabel: active.item.label,
		groupLabel: active.group?.label,
		groupHref: active.group?.items[0]?.href,
	};
}

/**
 * Filters permission-checked search entries by destination label, section label
 * and search aliases (previous display names kept discoverable after renames).
 */
export function searchNavigationEntries(
	entries: readonly NavigationSearchEntry[],
	query: string,
): NavigationSearchEntry[] {
	const needle = query.trim().toLowerCase();
	if (!needle) return [...entries];

	return entries.filter((entry) =>
		[
			entry.item.label,
			...(entry.item.searchAliases ?? []),
			entry.sectionLabel,
			entry.groupLabel ?? "",
		]
			.join(" ")
			.toLowerCase()
			.includes(needle),
	);
}
