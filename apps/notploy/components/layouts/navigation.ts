import type { Icon as IconType } from "@phosphor-icons/react";
import {
	Archive,
	ArrowBendUpRight,
	ArrowsClockwise,
	ArrowsLeftRight,
	Bank,
	Bell,
	Book,
	Broadcast,
	Buildings,
	Certificate,
	ChartLineUp,
	ChartPie,
	CirclesFour,
	ClipboardText,
	Clock,
	Cloud,
	Coins,
	Cpu,
	CreditCard,
	Cube,
	Cylinder,
	Database,
	Desktop,
	DeviceMobile,
	Envelope,
	Factory,
	Fingerprint,
	Fire,
	FolderOpen,
	Gauge,
	GearSix,
	GitBranch,
	Globe,
	GlobeHemisphereEast,
	GlobeHemisphereWest,
	HardDrive,
	HardDrives,
	House,
	Key,
	Lightning,
	Link,
	Monitor,
	Network,
	Package,
	Path,
	Plugs,
	Pulse,
	Receipt,
	Robot,
	Rocket,
	RocketLaunch,
	Scroll,
	ShareNetwork,
	ShieldCheck,
	ShieldStar,
	ShieldWarning,
	SignIn,
	SlidersHorizontal,
	SquaresFour,
	Stack,
	StackSimple,
	Table,
	TagSimple,
	TerminalWindow,
	Tray,
	Tree,
	TreeStructure,
	Users,
	UsersThree,
	Vault,
	Wallet,
	WebhooksLogo,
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
 * - `self`  self-hosted Notploy
 * - `cloud` managed Notploy Cloud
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
	/** Console shares Cloud navigation but has no workspace billing surface. */
	billingAvailable?: boolean;
	/** Current workspace licence tier. `null`/omitted means unlicensed. */
	license?: LicenseTier | null;
	/**
	 * Operational capabilities exposed by the current backend and connected
	 * infrastructure providers. A destination that declares `capability` only
	 * renders when the capability is listed here.
	 */
	capabilities?: readonly string[];
};

/** A navigable page in the sidebar. */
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
	/** Operational capability required to render the item. */
	capability?: string;
	isEnabled?: (opts: NavigationContext) => boolean;
};

/** An expandable folder of pages. One nesting level only. */
export type NavigationFolder = {
	id: string;
	label: string;
	icon: IconType;
	items: NavigationItem[];
	environments?: NavigationEnvironment[];
	minLicense?: LicenseTier;
	capability?: string;
	isEnabled?: (opts: NavigationContext) => boolean;
};

/** A flat, labelled section of pages. */
export type NavigationSection = {
	id: string;
	label: string;
	hideLabel?: boolean;
	items: NavigationItem[];
	environments?: NavigationEnvironment[];
	minLicense?: LicenseTier;
	capability?: string;
	isEnabled?: (opts: NavigationContext) => boolean;
};

export type Navigation = {
	/** Sidebar structure: flat sections (self-hosted) or folders (cloud). */
	layout: "sections" | "folders";
	/** Direct pages rendered before the separator in the folders layout. */
	items: NavigationItem[];
	/** Flat labelled sections rendered in the sections layout. */
	sections: NavigationSection[];
	/** Expandable folders rendered in the folders layout. */
	folders: NavigationFolder[];
	external: ExternalNavigationItem[];
};

export type NavigationSearchEntry = {
	item: NavigationItem;
	sectionId?: string;
	sectionLabel?: string;
	folderId?: string;
	folderLabel?: string;
};

export type ExternalNavigationItem = {
	id: string;
	label: string;
	href: string;
	icon: IconType;
	environments?: NavigationEnvironment[];
	isEnabled?: (opts: NavigationContext) => boolean;
};

type ActiveRoute = {
	href: string;
	activeTab?: string | null;
};

/**
 * Intrinsic properties of a page: its identity, where it lives and how it is
 * reached. Presentation concerns (placement, folder, order, label overrides and
 * environment-specific licence) belong to the layouts below.
 */
type NavigationDestination = {
	label: string;
	href: string;
	icon: IconType;
	activeTab?: string | null;
	activeRoutes?: readonly ActiveRoute[];
	environments?: readonly NavigationEnvironment[];
	searchAliases?: readonly string[];
	capability?: string;
	isEnabled?: (opts: NavigationContext) => boolean;
};

const isOwnerOrAdmin = ({ auth }: NavigationContext) =>
	auth?.role === "owner" || auth?.role === "admin";
const isNotMember = ({ auth }: NavigationContext) => auth?.role !== "member";

/**
 * Every page reachable from the sidebar, declared once. The object key is the
 * stable destination id used by layouts and rendered as `NavigationItem.id`.
 */
const NAVIGATION_DESTINATIONS = {
	// Direct pages — Home and Projects are the only top-level destinations.
	home: {
		label: "Home",
		href: "/home",
		icon: House,
	},
	projects: {
		label: "Projects",
		href: "/projects",
		icon: SquaresFour,
	},
	deployments: {
		label: "Deployments",
		href: "/deployments",
		icon: RocketLaunch,
		activeTab: null,
		isEnabled: ({ permissions }) => !!permissions?.deployment.read,
	},
	services: {
		label: "Services",
		href: "/services",
		icon: Stack,
		activeTab: null,
		activeRoutes: [{ href: "/overview", activeTab: null }],
		isEnabled: ({ permissions }) => !!permissions?.service.read,
	},
	servers: {
		label: "Servers",
		href: "/settings/servers",
		icon: HardDrives,
		isEnabled: ({ permissions }) => !!permissions?.server.read,
	},
	monitoring: {
		label: "Monitoring",
		href: "/monitoring",
		icon: ChartLineUp,
	},
	logs: {
		label: "Logs",
		href: "/logs",
		icon: TerminalWindow,
	},
	schedules: {
		label: "Schedules",
		href: "/schedules",
		icon: Clock,
		isEnabled: (ctx) =>
			isOwnerOrAdmin(ctx) && !!ctx.permissions?.organization.update,
	},
	notifications: {
		label: "Notifications",
		href: "/settings/notifications",
		icon: Bell,
		isEnabled: (ctx) =>
			isNotMember(ctx) && !!ctx.permissions?.notification.read,
	},

	// Compute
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
		icon: CirclesFour,
		isEnabled: ({ permissions }) => !!permissions?.docker.read,
	},
	containers: {
		label: "Containers",
		href: "/containers",
		icon: StackSimple,
		isEnabled: ({ permissions }) => !!permissions?.docker.read,
	},
	virtualMachines: {
		label: "Virtual Machines",
		href: "/compute/virtual-machines",
		icon: Desktop,
		isEnabled: ({ permissions }) => !!permissions?.server.read,
	},
	images: {
		label: "Images",
		href: "/compute/images",
		icon: Monitor,
		isEnabled: ({ permissions }) => !!permissions?.server.read,
	},
	snapshots: {
		label: "Snapshots",
		href: "/compute/snapshots",
		icon: Tray,
		isEnabled: ({ permissions }) => !!permissions?.server.read,
	},

	// Databases
	databases: {
		label: "All Databases",
		href: "/databases",
		icon: Cylinder,
		isEnabled: ({ permissions }) => !!permissions?.service.read,
	},
	postgresql: {
		label: "PostgreSQL",
		href: "/databases/postgresql",
		icon: Table,
		isEnabled: ({ permissions }) => !!permissions?.service.read,
	},
	mysql: {
		label: "MySQL",
		href: "/databases/mysql",
		icon: Coins,
		isEnabled: ({ permissions }) => !!permissions?.service.read,
	},
	mariadb: {
		label: "MariaDB",
		href: "/databases/mariadb",
		icon: Fire,
		isEnabled: ({ permissions }) => !!permissions?.service.read,
	},
	mongodb: {
		label: "MongoDB",
		href: "/databases/mongodb",
		icon: TreeStructure,
		isEnabled: ({ permissions }) => !!permissions?.service.read,
	},
	redis: {
		label: "Redis",
		href: "/databases/redis",
		icon: Lightning,
		isEnabled: ({ permissions }) => !!permissions?.service.read,
	},
	libsql: {
		label: "LibSQL",
		href: "/databases/libsql",
		icon: Scroll,
		isEnabled: ({ permissions }) => !!permissions?.service.read,
	},

	// Domains
	domains: {
		label: "All Domains",
		href: "/domains",
		icon: GlobeHemisphereWest,
	},
	dnsProviders: {
		label: "DNS Providers",
		href: "/settings/dns",
		icon: GlobeHemisphereEast,
		searchAliases: ["DNS"],
		isEnabled: (ctx) => isNotMember(ctx) && !!ctx.permissions?.dnsProvider.read,
	},
	dnsZones: {
		label: "DNS Zones",
		href: "/domains/dns-zones",
		icon: Link,
		isEnabled: (ctx) => isNotMember(ctx) && !!ctx.permissions?.dnsProvider.read,
	},
	certificates: {
		label: "SSL/TLS Certificates",
		href: "/settings/certificates",
		icon: Certificate,
		searchAliases: ["Certificates", "SSL", "TLS"],
		isEnabled: (ctx) => isNotMember(ctx) && !!ctx.permissions?.certificate.read,
	},
	redirects: {
		label: "Redirects",
		href: "/domains/redirects",
		icon: ArrowBendUpRight,
		isEnabled: (ctx) => isNotMember(ctx) && !!ctx.permissions?.dnsProvider.read,
	},

	// Networking
	networks: {
		label: "Networks",
		href: "/networks",
		icon: ShareNetwork,
		isEnabled: ({ permissions }) => !!permissions?.docker.read,
	},
	traefik: {
		label: "Traefik",
		href: "/traefik",
		icon: Path,
		searchAliases: ["Traefik Manager"],
		isEnabled: ({ permissions }) => !!permissions?.traefikFiles.read,
	},
	privateNetworks: {
		label: "Private Networks",
		href: "/networking/private-networks",
		icon: Tree,
		isEnabled: ({ permissions }) => !!permissions?.server.read,
	},
	loadBalancers: {
		label: "Load Balancers",
		href: "/networking/load-balancers",
		icon: ArrowsLeftRight,
		isEnabled: ({ permissions }) => !!permissions?.server.read,
	},
	publicIps: {
		label: "Public IPs",
		href: "/networking/public-ips",
		icon: Broadcast,
		isEnabled: ({ permissions }) => !!permissions?.server.read,
	},

	// Storage
	objectStorage: {
		label: "Object Storage",
		href: "/settings/destinations",
		icon: Cloud,
		isEnabled: (ctx) =>
			isNotMember(ctx) && !!ctx.permissions?.objectStorage.read,
	},
	volumes: {
		label: "Volumes",
		href: "/storage/volumes",
		icon: FolderOpen,
		isEnabled: ({ permissions }) => !!permissions?.server.read,
	},
	backups: {
		label: "Backups",
		href: "/storage/backups",
		icon: Archive,
		isEnabled: ({ permissions }) => !!permissions?.server.read,
	},

	// Security
	secrets: {
		label: "Secrets",
		href: "/settings/secrets",
		icon: Vault,
		searchAliases: ["Secrets Manager"],
		isEnabled: (ctx) =>
			isNotMember(ctx) && !!ctx.permissions?.vaultProvider.create,
	},
	sso: {
		label: "Single Sign-On",
		href: "/settings/sso",
		icon: SignIn,
		searchAliases: ["SSO", "Single Sign On"],
		isEnabled: (ctx) =>
			isNotMember(ctx) && !!ctx.permissions?.organization.update,
	},
	sessions: {
		label: "Sessions",
		href: "/settings/sessions",
		icon: DeviceMobile,
	},
	sshKeys: {
		label: "SSH Keys",
		href: "/settings/ssh-keys",
		icon: Key,
		isEnabled: (ctx) =>
			isNotMember(ctx) && !!ctx.permissions?.organization.update,
	},
	firewalls: {
		label: "Firewalls",
		href: "/security/firewalls",
		icon: ShieldWarning,
		isEnabled: ({ permissions }) => !!permissions?.organization.update,
	},
	auditLogs: {
		label: "Audit Logs",
		href: "/settings/audit-logs",
		icon: ClipboardText,
		isEnabled: ({ permissions }) => !!permissions?.auditLog.read,
	},

	// Integrations
	gitProviders: {
		label: "Git Providers",
		href: "/settings/git-providers",
		icon: GitBranch,
		searchAliases: ["GitHub", "GitLab", "Gitea", "Bitbucket"],
		isEnabled: (ctx) =>
			isNotMember(ctx) && !!ctx.permissions?.gitProviders.read,
	},
	containerRegistries: {
		label: "Container Registries",
		href: "/settings/registry",
		icon: Package,
		searchAliases: ["Registry", "Docker Registry"],
		isEnabled: (ctx) => isNotMember(ctx) && !!ctx.permissions?.registry.read,
	},
	aiProviders: {
		label: "AI Providers",
		href: "/settings/ai",
		icon: Robot,
		isEnabled: (ctx) =>
			isNotMember(ctx) && !!ctx.permissions?.organization.update,
	},
	infrastructureProviders: {
		label: "Infrastructure Providers",
		href: "/settings/infrastructure-providers",
		icon: Factory,
		searchAliases: ["Proxmox", "Hetzner", "Cloud Providers"],
		isEnabled: (ctx) =>
			isNotMember(ctx) && !!ctx.permissions?.organization.update,
	},
	webhooks: {
		label: "Webhooks",
		href: "/settings/webhooks",
		icon: WebhooksLogo,
		isEnabled: (ctx) =>
			isNotMember(ctx) && !!ctx.permissions?.organization.update,
	},

	// Organization
	team: {
		label: "Members",
		href: "/settings/users",
		icon: Users,
		searchAliases: ["Users"],
		isEnabled: ({ permissions }) => !!permissions?.member.read,
	},
	tags: {
		label: "Tags",
		href: "/settings/tags",
		icon: TagSimple,
		isEnabled: ({ permissions }) => !!permissions?.tag.read,
	},
	teams: {
		label: "Teams",
		href: "/settings/teams",
		icon: UsersThree,
		isEnabled: ({ permissions }) => !!permissions?.organization.update,
	},
	roles: {
		label: "Roles",
		href: "/settings/roles",
		icon: ShieldStar,
		isEnabled: ({ permissions }) => !!permissions?.organization.update,
	},
	invitations: {
		label: "Invitations",
		href: "/settings/invitations",
		icon: Envelope,
		isEnabled: ({ permissions }) => !!permissions?.member.read,
	},
	organizationApiKeys: {
		label: "Organization API Keys",
		href: "/settings/organization-api-keys",
		icon: Fingerprint,
		isEnabled: ({ permissions }) => !!permissions?.organization.update,
	},
	quotas: {
		label: "Quotas",
		href: "/settings/quotas",
		icon: Gauge,
		isEnabled: ({ permissions }) => !!permissions?.organization.update,
	},

	// Settings
	webServer: {
		label: "Instance Settings",
		href: "/settings/server",
		icon: SlidersHorizontal,
		searchAliases: ["Web Server"],
		isEnabled: ({ permissions }) => !!permissions?.organization.update,
	},
	updates: {
		label: "Updates",
		href: "/settings/updates",
		icon: ArrowsClockwise,
		isEnabled: ({ permissions }) => !!permissions?.organization.update,
	},
	maintenance: {
		label: "Maintenance",
		href: "/settings/maintenance",
		icon: Wrench,
		isEnabled: ({ permissions }) => !!permissions?.organization.update,
	},

	// Billing
	billing: {
		label: "Billing Overview",
		href: "/settings/billing",
		icon: Bank,
		isEnabled: (ctx) => isOwnerOrAdmin(ctx) && !!ctx.permissions?.billing?.read,
	},
	usage: {
		label: "Usage",
		href: "/usage",
		icon: ChartPie,
		isEnabled: (ctx) => isOwnerOrAdmin(ctx) && !!ctx.permissions?.billing?.read,
	},
	invoices: {
		label: "Invoices",
		href: "/settings/invoices",
		icon: Receipt,
		isEnabled: (ctx) => isOwnerOrAdmin(ctx) && !!ctx.permissions?.billing?.read,
	},
	paymentMethods: {
		label: "Payment Methods",
		href: "/settings/payment-methods",
		icon: Wallet,
		isEnabled: (ctx) => isOwnerOrAdmin(ctx) && !!ctx.permissions?.billing?.read,
	},
} satisfies Record<string, NavigationDestination>;

type NavigationDestinationId = keyof typeof NAVIGATION_DESTINATIONS;

/**
 * Cloud entitlement matrix: the minimum workspace licence required for each
 * destination. Only the `cloud` product is gated. Self-hosted instances are
 * unlicensed and never read this table.
 */
const CLOUD_DESTINATION_MIN_LICENSE = {
	home: "free",
	projects: "free",
	deployments: "free",
	services: "free",
	servers: "free",
	monitoring: "free",
	logs: "free",
	schedules: "pro",
	notifications: "free",
	docker: "free",
	swarm: "free",
	containers: "free",
	virtualMachines: "pro",
	images: "pro",
	snapshots: "pro",
	databases: "free",
	postgresql: "free",
	mysql: "free",
	mariadb: "free",
	mongodb: "free",
	redis: "free",
	libsql: "free",
	domains: "free",
	dnsProviders: "free",
	dnsZones: "free",
	certificates: "free",
	redirects: "free",
	networks: "free",
	traefik: "free",
	privateNetworks: "pro",
	loadBalancers: "pro",
	publicIps: "pro",
	objectStorage: "pro",
	volumes: "pro",
	backups: "pro",
	secrets: "pro",
	sso: "enterprise",
	sessions: "free",
	sshKeys: "pro",
	firewalls: "enterprise",
	auditLogs: "enterprise",
	gitProviders: "free",
	containerRegistries: "pro",
	aiProviders: "free",
	infrastructureProviders: "pro",
	webhooks: "pro",
	team: "pro",
	tags: "pro",
	teams: "pro",
	roles: "enterprise",
	invitations: "pro",
	organizationApiKeys: "pro",
	quotas: "pro",
	webServer: "free",
	updates: "free",
	maintenance: "free",
	billing: "free",
	usage: "free",
	invoices: "free",
	paymentMethods: "free",
} satisfies Record<NavigationDestinationId, LicenseTier>;

/**
 * A page as it appears in the shared navigation tree. Every environment reads
 * the same pages; a placement only declares which environments render it, plus
 * any environment-specific label or licence. Each environment composes its own
 * sidebar layout below.
 */
type NavigationPlacement = {
	destination: NavigationDestinationId;
	environments?: readonly NavigationEnvironment[];
	label?: string | Partial<Record<NavigationEnvironment, string>>;
	minLicense?:
		| LicenseTier
		| Partial<Record<NavigationEnvironment, LicenseTier>>;
};

type NavigationFolderDefinition = {
	id: string;
	label: string;
	icon: IconType;
	items: readonly NavigationPlacement[];
	environments?: readonly NavigationEnvironment[];
	minLicense?: LicenseTier;
	capability?: string;
	isEnabled?: (opts: NavigationContext) => boolean;
};

type NavigationSectionDefinition = {
	id: string;
	label: string;
	hideLabel?: boolean;
	items: readonly NavigationPlacement[];
	environments?: readonly NavigationEnvironment[];
	minLicense?: LicenseTier;
	capability?: string;
	isEnabled?: (opts: NavigationContext) => boolean;
};

/**
 * Direct pages, in rendered order. The first page (Projects) is the default
 * landing experience. Pages are filtered by environment, permission, licence
 * and capability before rendering.
 */
const PRIMARY_PAGES: readonly NavigationPlacement[] = [
	{ destination: "home" },
	{ destination: "projects" },
];

/**
 * Expandable folders, in rendered order. One level of nesting only. Folders
 * without an authorized page disappear.
 */
const RESOURCE_FOLDERS: readonly NavigationFolderDefinition[] = [
	{
		id: "workloads",
		label: "Workloads",
		icon: Rocket,
		items: [
			{ destination: "deployments" },
			{ destination: "services" },
			{ destination: "schedules" },
		],
	},
	{
		id: "observability",
		label: "Observability",
		icon: Pulse,
		items: [{ destination: "monitoring" }, { destination: "logs" }],
	},
	{
		id: "compute",
		label: "Compute",
		icon: Cpu,
		items: [
			{ destination: "servers" },
			{ destination: "docker" },
			{ destination: "swarm" },
			{ destination: "containers" },
			{ destination: "virtualMachines" },
			{ destination: "images" },
			{ destination: "snapshots" },
		],
	},
	{
		id: "databases",
		label: "Databases",
		icon: Database,
		items: [
			{ destination: "databases" },
			{ destination: "postgresql" },
			{ destination: "mysql" },
			{ destination: "mariadb" },
			{ destination: "mongodb" },
			{ destination: "redis" },
			{ destination: "libsql" },
		],
	},
	{
		id: "domains",
		label: "Domains",
		icon: Globe,
		items: [
			{ destination: "domains" },
			{ destination: "dnsProviders" },
			{ destination: "dnsZones" },
			{ destination: "certificates" },
			{ destination: "redirects" },
		],
	},
	{
		id: "networking",
		label: "Networking",
		icon: Network,
		items: [
			{ destination: "networks" },
			{ destination: "traefik" },
			{ destination: "privateNetworks" },
			{ destination: "loadBalancers" },
			{ destination: "publicIps" },
		],
	},
	{
		id: "storage",
		label: "Storage",
		icon: HardDrive,
		items: [
			{ destination: "objectStorage" },
			{ destination: "volumes" },
			{ destination: "backups" },
		],
	},
	{
		id: "security",
		label: "Security",
		icon: ShieldCheck,
		items: [
			{ destination: "secrets" },
			{ destination: "sso" },
			{ destination: "sessions" },
			{ destination: "sshKeys" },
			{ destination: "firewalls" },
			{ destination: "auditLogs" },
		],
	},
	{
		id: "integrations",
		label: "Integrations",
		icon: Plugs,
		items: [
			{ destination: "gitProviders" },
			{ destination: "containerRegistries" },
			{ destination: "aiProviders" },
			{ destination: "infrastructureProviders" },
			{ destination: "webhooks" },
		],
	},
	{
		id: "organization",
		label: "Organization",
		icon: Buildings,
		items: [
			{ destination: "team" },
			{ destination: "tags" },
			{ destination: "teams" },
			{ destination: "roles" },
			{ destination: "invitations" },
			{ destination: "organizationApiKeys" },
			{ destination: "quotas" },
		],
	},
	{
		id: "settings",
		label: "Settings",
		icon: GearSix,
		items: [
			{ destination: "webServer" },
			{ destination: "updates" },
			{ destination: "maintenance" },
			{ destination: "notifications" },
		],
	},
	{
		id: "billing",
		label: "Billing",
		icon: CreditCard,
		environments: ["cloud"],
		isEnabled: ({ billingAvailable }) => billingAvailable !== false,
		items: [
			{ destination: "billing" },
			{ destination: "usage" },
			{ destination: "invoices" },
			{ destination: "paymentMethods" },
		],
	},
];

/**
 * Self-hosted sidebar: flat sections with static headings and every
 * destination one click away. Labels and order mirror the self-hosted
 * reference layout.
 */
const SELF_NAVIGATION_SECTIONS: readonly NavigationSectionDefinition[] = [
	{
		id: "overview",
		label: "Overview",
		items: [
			{ destination: "services" },
			{ destination: "monitoring" },
			{ destination: "projects" },
			{ destination: "deployments" },
			{ destination: "schedules" },
		],
	},
	{
		id: "infrastructure",
		label: "Infrastructure",
		items: [
			{ destination: "servers" },
			{ destination: "docker" },
			{ destination: "swarm" },
			{ destination: "networks" },
			{ destination: "traefik", label: "Traefik Manager" },
			{ destination: "dnsProviders" },
			{ destination: "webServer", label: "Web Server" },
			{ destination: "objectStorage" },
			{ destination: "certificates", label: "Certificates" },
			{ destination: "sso", label: "SSO" },
			{ destination: "secrets", label: "Secrets Manager" },
			{ destination: "gitProviders" },
			{ destination: "containerRegistries" },
			{ destination: "aiProviders" },
		],
	},
	{
		id: "organization",
		label: "Organization",
		items: [
			{ destination: "team", label: "Users" },
			{ destination: "sessions" },
			{ destination: "auditLogs" },
			{ destination: "tags" },
			{ destination: "notifications" },
		],
	},
];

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

function isInEnvironment(
	environments: readonly NavigationEnvironment[] | undefined,
	environment: NavigationEnvironment,
): boolean {
	return !environments || environments.includes(environment);
}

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
	capability?: string;
	isEnabled?: (opts: NavigationContext) => boolean;
};

/**
 * Returns true when the context exposes the requested operational capability.
 * A missing capability list means no provider-backed capability is available,
 * so a capability-gated destination stays hidden.
 */
export function hasNavigationCapability(
	context: Pick<NavigationContext, "capabilities">,
	capability: string,
): boolean {
	return context.capabilities?.includes(capability) ?? false;
}

function isVisible(
	node: VisibilityRules,
	context: NavigationContext,
	environment: NavigationEnvironment,
): boolean {
	return (
		isInEnvironment(node.environments, environment) &&
		passesLicense(node.minLicense, context.license ?? null) &&
		(!node.capability || hasNavigationCapability(context, node.capability)) &&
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

	return {
		id: placement.destination,
		label: labelForEnvironment(placement.label, destination.label, environment),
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
		capability: destination.capability,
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
	const items = resolveItems(section.items, context, environment);
	if (items.length === 0) return undefined;

	return {
		id: section.id,
		label: section.label,
		hideLabel: section.hideLabel,
		items,
		environments: section.environments ? [...section.environments] : undefined,
		minLicense: section.minLicense,
		capability: section.capability,
		isEnabled: section.isEnabled,
	};
}

function resolveFolder(
	folder: NavigationFolderDefinition,
	context: NavigationContext,
	environment: NavigationEnvironment,
): NavigationFolder | undefined {
	if (!isVisible(folder, context, environment)) return undefined;
	const items = resolveItems(folder.items, context, environment);
	if (items.length === 0) return undefined;

	return {
		id: folder.id,
		label: folder.label,
		icon: folder.icon,
		items,
		environments: folder.environments ? [...folder.environments] : undefined,
		minLicense: folder.minLicense,
		capability: folder.capability,
		isEnabled: folder.isEnabled,
	};
}

export function createNavigation(opts: {
	environment: NavigationEnvironment;
	billingAvailable?: boolean;
	auth?: AuthQueryOutput;
	permissions?: PermissionsOutput;
	license?: LicenseTier | null;
	capabilities?: readonly string[];
	whitelabeling?: {
		docsUrl?: string | null;
		supportUrl?: string | null;
	} | null;
}): Navigation {
	const context: NavigationContext = {
		billingAvailable: opts.billingAvailable,
		auth: opts.auth,
		permissions: opts.permissions,
		license: opts.license ?? null,
		capabilities: opts.capabilities,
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

	if (opts.environment === "self") {
		const sections: NavigationSection[] = [];
		for (const section of SELF_NAVIGATION_SECTIONS) {
			const resolved = resolveSection(section, context, opts.environment);
			if (resolved) sections.push(resolved);
		}

		return {
			layout: "sections",
			items: [],
			sections,
			folders: [],
			external,
		};
	}

	const items = resolveItems(PRIMARY_PAGES, context, opts.environment);
	const folders: NavigationFolder[] = [];
	for (const folder of RESOURCE_FOLDERS) {
		const resolved = resolveFolder(folder, context, opts.environment);
		if (resolved) folders.push(resolved);
	}

	return {
		layout: "folders",
		items,
		sections: [],
		folders,
		external,
	};
}

/** Flat rendering order of a section. */
export function navigationSectionItems(
	section: NavigationSection,
): NavigationItem[] {
	return [...section.items];
}

/** Flat rendering order across the active layout. */
export function navigationItems(navigation: Navigation): NavigationItem[] {
	if (navigation.layout === "sections") {
		return navigation.sections.flatMap((section) =>
			navigationSectionItems(section),
		);
	}

	return [
		...navigation.items,
		...(navigation.folders.flatMap((folder) => folder.items) ?? []),
	];
}

/**
 * Single source of truth for whether a rendered navigation entry is active.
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

export type NavigationActiveMatch = {
	item: NavigationItem;
	section?: NavigationSection;
	folder?: NavigationFolder;
};

export function findActiveNavigation(
	navigation: Navigation,
	location: { pathname: string; tab?: string },
): NavigationActiveMatch | undefined {
	if (navigation.layout === "sections") {
		for (const section of navigation.sections) {
			const item = section.items.find((candidate) =>
				isNavigationItemActive(candidate, location),
			);
			if (item) return { section, item };
		}

		return undefined;
	}

	const direct = navigation.items.find((candidate) =>
		isNavigationItemActive(candidate, location),
	);
	if (direct) return { item: direct };

	for (const folder of navigation.folders) {
		const item = folder.items.find((candidate) =>
			isNavigationItemActive(candidate, location),
		);
		if (item) return { folder, item };
	}

	return undefined;
}

/**
 * Flat, permission-filtered search entries for the navigation palette.
 */
export function navigationSearchEntries(
	navigation: Navigation,
): NavigationSearchEntry[] {
	const entries: NavigationSearchEntry[] = [];

	if (navigation.layout === "sections") {
		for (const section of navigation.sections) {
			for (const item of section.items) {
				entries.push({
					item,
					sectionId: section.id,
					sectionLabel: section.label,
				});
			}
		}
		return entries;
	}

	for (const item of navigation.items) {
		entries.push({ item });
	}
	for (const folder of navigation.folders) {
		for (const item of folder.items) {
			entries.push({ item, folderId: folder.id, folderLabel: folder.label });
		}
	}

	return entries;
}

/**
 * Breadcrumb data derived from the same active navigation match as the
 * sidebar. Self-hosted exposes its section heading; Cloud exposes its folder.
 */
export function navigationBreadcrumbs(
	active: NavigationActiveMatch | undefined,
):
	| {
			itemLabel: string;
			sectionLabel?: string;
			folderLabel?: string;
	  }
	| undefined {
	if (!active) return undefined;

	return {
		...(active.section ? { sectionLabel: active.section.label } : {}),
		...(active.folder ? { folderLabel: active.folder.label } : {}),
		itemLabel: active.item.label,
	};
}

/**
 * Filters permission-checked search entries by page label, section/folder
 * label and search aliases.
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
			entry.sectionLabel ?? "",
			entry.folderLabel ?? "",
		]
			.join(" ")
			.toLowerCase()
			.includes(needle),
	);
}
