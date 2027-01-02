import {
	Certificate,
	CirclesFour,
	Cpu,
	GearSix,
	House,
	Path,
	RocketLaunch,
	SlidersHorizontal,
	SquaresFour,
	Stack,
} from "@phosphor-icons/react";
import { describe, expect, it } from "vitest";
import {
	createNavigation,
	findActiveNavigation,
	hasNavigationCapability,
	isActiveRoute,
	isNavigationItemActive,
	type Navigation,
	type NavigationEnvironment,
	type NavigationItem,
	navigationBreadcrumbs,
	navigationItems,
	navigationSearchEntries,
	searchNavigationEntries,
} from "@/components/layouts/navigation";

type NavigationOptions = Parameters<typeof createNavigation>[0];
type PermissionSet = NonNullable<NavigationOptions["permissions"]>;

function permissions(...grants: string[]): PermissionSet {
	const granted = new Set(grants);

	return new Proxy({} as PermissionSet, {
		get: (_target, resource) =>
			new Proxy({} as Record<string, boolean>, {
				get: (_actions, action) =>
					granted.has(`${String(resource)}.${String(action)}`),
			}),
	});
}

const ALL_PERMISSIONS = permissions(
	"certificate.read",
	"vaultProvider.create",
	"organization.update",
	"auditLog.read",
	"tag.read",
	"notification.read",
	"gitProviders.read",
	"registry.read",
	"dnsProvider.read",
	"objectStorage.read",
	"member.read",
	"api.read",
	"service.read",
	"deployment.read",
	"traffic.read",
	"server.read",
	"docker.read",
	"traefikFiles.read",
	"billing.read",
	"community.read",
);

function itemsOf(navigation: Navigation): NavigationItem[] {
	return navigationItems(navigation);
}

function itemIds(navigation: Navigation): string[] {
	return itemsOf(navigation).map((item) => item.id);
}

function findItem(
	navigation: Navigation,
	id: string,
): NavigationItem | undefined {
	return itemsOf(navigation).find((item) => item.id === id);
}

function sectionIds(navigation: Navigation): string[] {
	return navigation.sections.map((section) => section.id);
}

function sectionItems(navigation: Navigation, id: string): string[] | undefined {
	return navigation.sections
		.find((section) => section.id === id)
		?.items.map((item) => item.id);
}

function folderIds(navigation: Navigation): string[] {
	return navigation.folders.map((folder) => folder.id);
}

function folderItems(navigation: Navigation, id: string) {
	return navigation.folders
		.find((folder) => folder.id === id)
		?.items.map((item) => item.id);
}

function auth(role: string) {
	return { role } as NavigationOptions["auth"];
}

function create(
	environment: NavigationEnvironment,
	options: Partial<Omit<NavigationOptions, "environment">> = {},
): Navigation {
	return createNavigation({
		environment,
		permissions: ALL_PERMISSIONS,
		auth: auth("owner"),
		license: environment === "cloud" ? "enterprise" : null,
		...options,
	});
}

const SELF_DESTINATIONS = [
	{
		id: "overview",
		label: "Overview",
		items: [
			["services", "Services", "/services"],
			["monitoring", "Monitoring", "/monitoring"],
			["projects", "Projects", "/projects"],
			["deployments", "Deployments", "/deployments"],
			["schedules", "Schedules", "/schedules"],
		],
	},
	{
		id: "infrastructure",
		label: "Infrastructure",
		items: [
			["servers", "Servers", "/settings/servers"],
			["docker", "Docker", "/docker"],
			["swarm", "Swarm", "/swarm"],
			["networks", "Networks", "/networks"],
			["traefik", "Traefik Manager", "/traefik"],
			["dnsProviders", "DNS Providers", "/settings/dns"],
			["webServer", "Web Server", "/settings/server"],
			["objectStorage", "Object Storage", "/settings/destinations"],
			["certificates", "Certificates", "/settings/certificates"],
			["sso", "SSO", "/settings/sso"],
			["secrets", "Secrets Manager", "/settings/secrets"],
			["gitProviders", "Git Providers", "/settings/git-providers"],
			["containerRegistries", "Container Registries", "/settings/registry"],
			["aiProviders", "AI Providers", "/settings/ai"],
		],
	},
	{
		id: "organization",
		label: "Organization",
		items: [
			["team", "Users", "/settings/users"],
			["sessions", "Sessions", "/settings/sessions"],
			["auditLogs", "Audit Logs", "/settings/audit-logs"],
			["tags", "Tags", "/settings/tags"],
			["notifications", "Notifications", "/settings/notifications"],
		],
	},
] as const;

const CLOUD_FOLDER_IDS = [
	"workloads",
	"observability",
	"compute",
	"databases",
	"domains",
	"networking",
	"storage",
	"security",
	"integrations",
	"organization",
	"settings",
	"billing",
] as const;

describe("navigation structure", () => {
	it("uses flat labelled sections for self-hosted without Home", () => {
		const navigation = create("self");

		expect(navigation.layout).toBe("sections");
		expect(navigation.items).toEqual([]);
		expect(navigation.folders).toEqual([]);
		expect(sectionIds(navigation)).toEqual(
			SELF_DESTINATIONS.map((section) => section.id),
		);
		expect(
			navigation.sections.map((section) => ({
				id: section.id,
				label: section.label,
				items: section.items.map((item) => ({
					id: item.id,
					label: item.label,
					href: item.href,
				})),
			})),
		).toEqual(
			SELF_DESTINATIONS.map((section) => ({
				id: section.id,
				label: section.label,
				items: section.items.map(([id, label, href]) => ({
					id,
					label,
					href,
				})),
			})),
		);
		expect(itemIds(navigation)).not.toContain("home");
		expect(findItem(create("cloud"), "home")).toBeDefined();
	});

	it("keeps Home and Projects as direct pages in Cloud", () => {
		const navigation = create("cloud");

		expect(navigation.layout).toBe("folders");
		expect(navigation.sections).toEqual([]);
		expect(navigation.items.map((item) => item.id)).toEqual([
			"home",
			"projects",
		]);
	});

	it("places Cloud folders in the target order", () => {
		expect(folderIds(create("cloud"))).toEqual(CLOUD_FOLDER_IDS);
		expect(folderIds(create("cloud", { billingAvailable: false }))).toEqual(
			CLOUD_FOLDER_IDS.filter((id) => id !== "billing"),
		);
	});

	it("uses the target Cloud folder placement", () => {
		const navigation = create("cloud");

		expect(folderItems(navigation, "workloads")).toEqual([
			"deployments",
			"services",
			"schedules",
		]);
		expect(folderItems(navigation, "observability")).toEqual([
			"monitoring",
			"logs",
		]);
		expect(folderItems(navigation, "compute")).toEqual([
			"servers",
			"docker",
			"swarm",
			"containers",
			"virtualMachines",
			"images",
			"snapshots",
		]);
		expect(folderItems(navigation, "databases")).toEqual([
			"databases",
			"postgresql",
			"mysql",
			"mariadb",
			"mongodb",
			"redis",
			"libsql",
		]);
		expect(folderItems(navigation, "domains")).toEqual([
			"domains",
			"dnsProviders",
			"dnsZones",
			"certificates",
			"redirects",
		]);
		expect(folderItems(navigation, "networking")).toEqual([
			"networks",
			"traefik",
			"privateNetworks",
			"loadBalancers",
			"publicIps",
		]);
		expect(folderItems(navigation, "storage")).toEqual([
			"objectStorage",
			"volumes",
			"backups",
		]);
		expect(folderItems(navigation, "security")).toEqual([
			"secrets",
			"sso",
			"sessions",
			"sshKeys",
			"firewalls",
			"auditLogs",
		]);
		expect(folderItems(navigation, "integrations")).toEqual([
			"gitProviders",
			"containerRegistries",
			"aiProviders",
			"infrastructureProviders",
			"webhooks",
		]);
		expect(folderItems(navigation, "organization")).toEqual([
			"team",
			"tags",
			"teams",
			"roles",
			"invitations",
			"organizationApiKeys",
			"quotas",
		]);
		expect(folderItems(navigation, "settings")).toEqual([
			"webServer",
			"updates",
			"maintenance",
			"notifications",
		]);
		expect(folderItems(navigation, "billing")).toEqual([
			"billing",
			"usage",
			"invoices",
			"paymentMethods",
		]);
	});

	it("never duplicates a destination across the navigation", () => {
		for (const environment of ["self", "cloud"] as const) {
			const navigation = create(environment);
			const ids = itemIds(navigation);
			expect(new Set(ids).size).toBe(ids.length);

			const containers =
				environment === "self" ? sectionIds(navigation) : folderIds(navigation);
			expect(new Set(containers).size).toBe(containers.length);
		}
	});

	it("gives every destination and Cloud folder an icon", () => {
		for (const environment of ["self", "cloud"] as const) {
			const navigation = create(environment);
			for (const item of itemsOf(navigation)) {
				expect(item.icon).toBeDefined();
			}
			for (const folder of navigation.folders) {
				expect(folder.icon).toBeDefined();
			}
		}
	});

	it("uses the target destination icons", () => {
		const navigation = create("self");
		expect(findItem(navigation, "projects")?.icon).toBe(SquaresFour);
		expect(findItem(navigation, "deployments")?.icon).toBe(RocketLaunch);
		expect(findItem(navigation, "services")?.icon).toBe(Stack);
		expect(findItem(navigation, "swarm")?.icon).toBe(CirclesFour);
		expect(findItem(navigation, "webServer")?.icon).toBe(SlidersHorizontal);
		expect(findItem(navigation, "traefik")?.icon).toBe(Path);
		expect(findItem(navigation, "certificates")?.icon).toBe(Certificate);
	});

	it("uses the target Cloud folder icons", () => {
		const navigation = create("cloud");
		expect(
			navigation.folders.find((folder) => folder.id === "compute")?.icon,
		).toBe(Cpu);
		expect(
			navigation.folders.find((folder) => folder.id === "settings")?.icon,
		).toBe(GearSix);
	});

	it("uses a unique icon for every page and Cloud folder", () => {
		for (const environment of ["self", "cloud"] as const) {
			const navigation = create(environment);
			const icons = [
				...itemsOf(navigation).map((item) => item.icon),
				...navigation.folders.map((folder) => folder.icon),
			];
			expect(new Set(icons).size).toBe(icons.length);
		}
	});

	it("keeps Self-Hosted reference labels and current Cloud labels", () => {
		const self = create("self");
		expect(findItem(self, "team")?.label).toBe("Users");
		expect(findItem(self, "traefik")?.label).toBe("Traefik Manager");
		expect(findItem(self, "webServer")?.label).toBe("Web Server");
		expect(findItem(self, "sso")?.label).toBe("SSO");
		expect(findItem(self, "certificates")?.label).toBe("Certificates");
		expect(findItem(self, "secrets")?.label).toBe("Secrets Manager");

		const cloud = create("cloud");
		expect(findItem(cloud, "team")?.label).toBe("Members");
		expect(findItem(cloud, "traefik")?.label).toBe("Traefik");
		expect(findItem(cloud, "webServer")?.label).toBe("Instance Settings");
		expect(findItem(cloud, "sso")?.label).toBe("Single Sign-On");
		expect(findItem(cloud, "certificates")?.label).toBe("SSL/TLS Certificates");
		expect(findItem(cloud, "secrets")?.label).toBe("Secrets");
		expect(findItem(cloud, "containers")?.href).toBe("/containers");
		expect(findItem(cloud, "virtualMachines")?.href).toBe(
			"/compute/virtual-machines",
		);
		expect(findItem(cloud, "databases")?.href).toBe("/databases");
	});
});

describe("navigation environments and licences", () => {
	it("keeps self-hosted destinations independent from Cloud licences", () => {
		const baseline = itemIds(create("self", { license: null }));

		for (const license of ["free", "pro", "enterprise"] as const) {
			expect(itemIds(create("self", { license }))).toEqual(baseline);
		}
	});

	it("never applies Cloud-only Billing pages to Self", () => {
		expect(itemIds(create("self"))).not.toContain("billing");
		expect(itemIds(create("self"))).not.toContain("usage");
		expect(folderIds(create("self"))).toEqual([]);
	});

	it("treats an unlicensed Cloud context as the Free baseline", () => {
		expect(itemIds(create("cloud", { license: null }))).toEqual(
			itemIds(create("cloud", { license: "free" })),
		);
	});

	it("expands the Cloud menu at each licence tier", () => {
		const free = itemIds(create("cloud", { license: "free" }));
		const pro = itemIds(create("cloud", { license: "pro" }));
		const enterprise = itemIds(create("cloud", { license: "enterprise" }));

		expect(free).not.toContain("secrets");
		expect(free).not.toContain("sso");
		expect(free).not.toContain("virtualMachines");
		expect(free).not.toContain("schedules");
		expect(free).not.toContain("team");

		expect(pro).toContain("secrets");
		expect(pro).toContain("virtualMachines");
		expect(pro).toContain("schedules");
		expect(pro).not.toContain("sso");
		expect(pro).not.toContain("auditLogs");
		expect(pro).not.toContain("roles");
		expect(pro).not.toContain("firewalls");

		expect(enterprise).toContain("sso");
		expect(enterprise).toContain("auditLogs");
		expect(enterprise).toContain("roles");
		expect(enterprise).toContain("firewalls");
		expect(enterprise.length).toBeGreaterThan(pro.length);
		expect(pro.length).toBeGreaterThan(free.length);
	});

	it("hides Billing when the Cloud workspace has no billing surface", () => {
		expect(
			folderIds(create("cloud", { billingAvailable: false })),
		).not.toContain("billing");
		expect(folderItems(create("cloud"), "billing")).toEqual([
			"billing",
			"usage",
			"invoices",
			"paymentMethods",
		]);
	});
});

describe("navigation permissions", () => {
	it("filters permission-guarded Self-Hosted sections", () => {
		const navigation = create("self", { permissions: undefined });

		expect(itemIds(navigation)).toEqual([
			"monitoring",
			"projects",
			"sessions",
		]);
		expect(sectionIds(navigation)).toEqual(["overview", "organization"]);
		expect(sectionItems(navigation, "overview")).toEqual([
			"monitoring",
			"projects",
		]);
		expect(sectionItems(navigation, "organization")).toEqual(["sessions"]);
	});

	it("keeps only the authorized Self-Hosted destinations", () => {
		const navigation = create("self", {
			permissions: permissions("docker.read"),
		});

		expect(sectionItems(navigation, "overview")).toEqual([
			"monitoring",
			"projects",
		]);
		expect(sectionItems(navigation, "infrastructure")).toEqual([
			"docker",
			"swarm",
			"networks",
		]);
		expect(sectionItems(navigation, "organization")).toEqual(["sessions"]);
	});

	it("keeps only Cloud folders with authorized pages", () => {
		const navigation = create("cloud", {
			permissions: permissions("docker.read"),
		});

		expect(navigation.items.map((item) => item.id)).toEqual([
			"home",
			"projects",
		]);
		expect(folderIds(navigation)).toEqual([
			"observability",
			"compute",
			"domains",
			"networking",
			"security",
		]);
		expect(folderItems(navigation, "observability")).toEqual([
			"monitoring",
			"logs",
		]);
		expect(folderItems(navigation, "compute")).toEqual([
			"docker",
			"swarm",
			"containers",
		]);
		expect(folderItems(navigation, "domains")).toEqual(["domains"]);
		expect(folderItems(navigation, "networking")).toEqual(["networks"]);
		expect(folderItems(navigation, "security")).toEqual(["sessions"]);
	});

	it("never lets a licence bypass permission checks", () => {
		const navigation = create("cloud", {
			license: "enterprise",
			permissions: permissions(),
		});

		expect(navigation.items.map((item) => item.id)).toEqual([
			"home",
			"projects",
		]);
		expect(itemIds(navigation)).not.toContain("billing");
	});

	it("honors role checks even with custom grants", () => {
		const navigation = create("cloud", { auth: auth("member") });
		const ids = itemIds(navigation);

		for (const id of [
			"notifications",
			"secrets",
			"sso",
			"gitProviders",
			"containerRegistries",
			"billing",
			"dnsProviders",
		]) {
			expect(ids).not.toContain(id);
		}
		expect(folderIds(navigation)).not.toContain("integrations");
		expect(folderIds(navigation)).not.toContain("billing");
		expect(folderItems(navigation, "storage")).toEqual(["volumes", "backups"]);
		expect(folderItems(navigation, "settings")).toEqual([
			"webServer",
			"updates",
			"maintenance",
		]);
		expect(navigation.items.map((item) => item.id)).toEqual([
			"home",
			"projects",
		]);
	});

	it("requires owner or admin for Billing", () => {
		for (const role of ["admin", "owner"]) {
			expect(
				folderItems(
					create("cloud", { auth: auth(role), license: "free" }),
					"billing",
				),
			).toEqual(["billing", "usage", "invoices", "paymentMethods"]);
		}
		for (const user of [auth("member"), undefined]) {
			expect(folderIds(create("cloud", { auth: user }))).not.toContain(
				"billing",
			);
		}
	});
});

describe("navigation capabilities", () => {
	it("resolves provider-backed capabilities", () => {
		expect(
			hasNavigationCapability(
				{ capabilities: ["compute.instances.read"] },
				"compute.instances.read",
			),
		).toBe(true);
		expect(
			hasNavigationCapability(
				{ capabilities: ["compute.instances.read"] },
				"storage.volumes.read",
			),
		).toBe(false);
		expect(hasNavigationCapability({}, "compute.instances.read")).toBe(false);
		expect(
			hasNavigationCapability({ capabilities: [] }, "compute.instances.read"),
		).toBe(false);
	});

	it("accepts capabilities without changing current pages", () => {
		const baseline = itemIds(create("self"));
		expect(
			itemIds(create("self", { capabilities: ["compute.instances.read"] })),
		).toEqual(baseline);
	});
});

describe("navigation routes", () => {
	it("matches exact, nested and trailing-slash routes", () => {
		expect(isActiveRoute({ itemUrl: "/home", pathname: "/home" })).toBe(true);
		expect(isActiveRoute({ itemUrl: "/home", pathname: "/home/details" })).toBe(
			true,
		);
		expect(isActiveRoute({ itemUrl: "/home/", pathname: "/home" })).toBe(true);
		expect(isActiveRoute({ itemUrl: "/home", pathname: "/home/" })).toBe(true);
	});

	it("keeps the projects/project normalisation", () => {
		expect(
			isActiveRoute({ itemUrl: "/projects", pathname: "/project/abc" }),
		).toBe(true);
		expect(
			isActiveRoute({ itemUrl: "/projects", pathname: "/projects/abc" }),
		).toBe(true);
	});

	it("resolves active tab rules", () => {
		expect(
			isActiveRoute({
				itemUrl: "/docker?tab=logs",
				pathname: "/docker",
				currentTab: "logs",
			}),
		).toBe(true);
		expect(
			isActiveRoute({
				itemUrl: "/overview",
				pathname: "/overview",
				activeTab: null,
			}),
		).toBe(true);
		expect(
			isActiveRoute({
				itemUrl: "/overview",
				pathname: "/overview",
				activeTab: null,
				currentTab: "services",
			}),
		).toBe(false);
	});

	it("does not treat a longer sibling path as a prefix match", () => {
		expect(
			isActiveRoute({
				itemUrl: "/settings/server",
				pathname: "/settings/servers",
			}),
		).toBe(false);
	});

	it("finds the active Self-Hosted page and its section", () => {
		const active = findActiveNavigation(create("self"), {
			pathname: "/settings/certificates",
		});

		expect(active?.section?.id).toBe("infrastructure");
		expect(active?.folder).toBeUndefined();
		expect(active?.item.id).toBe("certificates");
	});

	it("keeps Home out of Self-Hosted navigation", () => {
		expect(
			findActiveNavigation(create("self"), { pathname: "/home" }),
		).toBeUndefined();
		expect(
			findActiveNavigation(create("cloud"), { pathname: "/home" })?.item.id,
		).toBe("home");
	});

	it("finds the active Cloud page and its folder", () => {
		const active = findActiveNavigation(create("cloud"), {
			pathname: "/settings/certificates",
		});

		expect(active?.folder?.id).toBe("domains");
		expect(active?.section).toBeUndefined();
		expect(active?.item.id).toBe("certificates");
	});

	it("finds a direct Cloud page without a folder", () => {
		const active = findActiveNavigation(create("cloud"), {
			pathname: "/projects",
		});

		expect(active?.folder).toBeUndefined();
		expect(active?.item.id).toBe("projects");
	});

	it("navigates nested project pages to Projects", () => {
		const active = findActiveNavigation(create("self"), {
			pathname: "/project/abc/environment/def",
		});

		expect(active?.section?.id).toBe("overview");
		expect(active?.item.id).toBe("projects");
	});

	it("respects activeTab null when finding the active page", () => {
		expect(
			findActiveNavigation(create("self"), { pathname: "/docker" })?.item.id,
		).toBe("docker");
		expect(
			findActiveNavigation(create("self"), {
				pathname: "/docker",
				tab: "logs",
			}),
		).toBeUndefined();
	});

	it("uses the same active-item helper as the sidebar and breadcrumb", () => {
		for (const environment of ["self", "cloud"] as const) {
			const navigation = create(environment);
			const locations = [
				{ pathname: "/home" },
				{ pathname: "/settings/certificates" },
				{ pathname: "/project/abc/environment/def" },
				{ pathname: "/docker" },
				{ pathname: "/docker", tab: "logs" },
				{ pathname: "/unknown" },
			];

			for (const location of locations) {
				const fromBreadcrumb = findActiveNavigation(navigation, location);
				const fromSidebar = itemsOf(navigation).find((item) =>
					isNavigationItemActive(item, location),
				);

				expect(fromSidebar?.id).toBe(fromBreadcrumb?.item.id);
			}
		}
	});

	it("supports pages with custom activeRoutes", () => {
		const navigation: Navigation = {
			layout: "folders",
			items: [
				{
					id: "custom",
					label: "Custom",
					href: "/home",
					icon: House,
					activeRoutes: [{ href: "/projects" }],
				},
			],
			sections: [],
			folders: [],
			external: [],
		};

		expect(
			findActiveNavigation(navigation, { pathname: "/projects" })?.item.id,
		).toBe("custom");
	});
});

describe("breadcrumbs and search", () => {
	it("uses section and page labels for Self-Hosted breadcrumbs", () => {
		const navigation = create("self");
		const expected: Array<[string, string, string]> = SELF_DESTINATIONS.flatMap(
			(section) =>
				section.items.map(([, label, href]) => [
					href,
					section.label,
					label,
				]),
		);

		for (const [pathname, sectionLabel, itemLabel] of expected) {
			const breadcrumbs = navigationBreadcrumbs(
				findActiveNavigation(navigation, { pathname }),
			);

			expect(breadcrumbs).toEqual({ sectionLabel, itemLabel });
		}
	});

	it("uses only page and folder labels in Cloud breadcrumbs", () => {
		const navigation = create("cloud");
		const expected: Array<[string, string | undefined, string]> = [
			["/home", undefined, "Home"],
			["/projects", undefined, "Projects"],
			["/monitoring", "Observability", "Monitoring"],
			["/logs", "Observability", "Logs"],
			["/deployments", "Workloads", "Deployments"],
			["/services", "Workloads", "Services"],
			["/schedules", "Workloads", "Schedules"],
			["/settings/servers", "Compute", "Servers"],
			["/settings/notifications", "Settings", "Notifications"],
			["/docker", "Compute", "Docker"],
			["/settings/dns", "Domains", "DNS Providers"],
			["/settings/certificates", "Domains", "SSL/TLS Certificates"],
			["/traefik", "Networking", "Traefik"],
			["/settings/destinations", "Storage", "Object Storage"],
			["/settings/secrets", "Security", "Secrets"],
			["/settings/sso", "Security", "Single Sign-On"],
			["/settings/sessions", "Security", "Sessions"],
			["/settings/audit-logs", "Security", "Audit Logs"],
			["/settings/git-providers", "Integrations", "Git Providers"],
			["/settings/registry", "Integrations", "Container Registries"],
			["/settings/users", "Organization", "Members"],
			["/settings/tags", "Organization", "Tags"],
			["/settings/server", "Settings", "Instance Settings"],
			["/settings/billing", "Billing", "Billing Overview"],
		];

		for (const [pathname, folderLabel, itemLabel] of expected) {
			const breadcrumbs = navigationBreadcrumbs(
				findActiveNavigation(navigation, { pathname }),
			);

			expect(breadcrumbs?.folderLabel).toBe(folderLabel);
			expect(breadcrumbs?.itemLabel).toBe(itemLabel);
			expect(breadcrumbs).not.toHaveProperty("sectionLabel");
		}
	});

	it("uses section labels as Self-Hosted search categories", () => {
		const entries = navigationSearchEntries(create("self"));

		expect(
			entries.find((entry) => entry.item.id === "docker")?.sectionLabel,
		).toBe("Infrastructure");
		expect(
			entries.find((entry) => entry.item.id === "projects")?.sectionLabel,
		).toBe("Overview");
		expect(
			entries.find((entry) => entry.item.id === "team")?.sectionLabel,
		).toBe("Organization");
		expect(
			entries.find((entry) => entry.item.id === "projects")?.folderLabel,
		).toBeUndefined();
	});

	it("indexes Self-Hosted pages with aliases and section labels", () => {
		const entries = navigationSearchEntries(create("self"));

		const byAlias: Array<[string, string]> = [
			["SSL", "certificates"],
			["TLS", "certificates"],
			["DNS", "dnsProviders"],
			["GitHub", "gitProviders"],
			["SSO", "sso"],
			["Secrets Manager", "secrets"],
			["Web Server", "webServer"],
			["Traefik Manager", "traefik"],
			["Docker", "docker"],
			["Users", "team"],
		];
		for (const [query, id] of byAlias) {
			expect(
				searchNavigationEntries(entries, query).map((entry) => entry.item.id),
			).toContain(id);
		}

		expect(
			searchNavigationEntries(entries, "Infrastructure").map(
				(entry) => entry.item.id,
			),
		).toEqual(
			expect.arrayContaining([
				"servers",
				"docker",
				"certificates",
				"aiProviders",
			]),
		);
		expect(new Set(entries.map((entry) => entry.item.id)).size).toBe(
			entries.length,
		);
	});

	it("indexes Cloud pages with folder labels and aliases", () => {
		const entries = navigationSearchEntries(create("cloud"));

		const byAlias: Array<[string, string]> = [
			["Proxmox", "infrastructureProviders"],
			["SSL", "certificates"],
			["DNS", "dnsProviders"],
			["GitHub", "gitProviders"],
			["Secrets Manager", "secrets"],
			["Web Server", "webServer"],
			["Traefik Manager", "traefik"],
			["Users", "team"],
		];
		for (const [query, id] of byAlias) {
			expect(
				searchNavigationEntries(entries, query).map((entry) => entry.item.id),
			).toContain(id);
		}

		expect(
			entries.find((entry) => entry.item.id === "docker")?.folderLabel,
		).toBe("Compute");
		expect(
			entries.find((entry) => entry.item.id === "projects")?.folderLabel,
		).toBeUndefined();
		expect(
			searchNavigationEntries(entries, "Networking").map(
				(entry) => entry.item.id,
			),
		).toEqual(
			expect.arrayContaining(["networks", "traefik", "privateNetworks"]),
		);
		expect(
			searchNavigationEntries(entries, "Compute").map(
				(entry) => entry.item.id,
			),
		).toEqual(
			expect.arrayContaining([
				"docker",
				"swarm",
				"containers",
				"virtualMachines",
			]),
		);
		expect(new Set(entries.map((entry) => entry.item.id)).size).toBe(
			entries.length,
		);
	});
});

describe("external navigation", () => {
	it("keeps documentation and support destinations", () => {
		const navigation = create("self");

		expect(navigation.external.map((item) => item.id)).toEqual([
			"documentation",
			"support",
		]);
		expect(navigation.external.map((item) => item.href)).toEqual([
			"https://docs.notploy.com/docs/core",
			"https://discord.gg/GUkDugVh34",
		]);
	});

	it("applies whitelabeling overrides by destination id", () => {
		const navigation = create("self", {
			whitelabeling: {
				docsUrl: "https://example.com/docs",
				supportUrl: "https://example.com/support",
			},
		});

		expect(navigation.external).toEqual(
			expect.arrayContaining([
				expect.objectContaining({
					id: "documentation",
					href: "https://example.com/docs",
				}),
				expect.objectContaining({
					id: "support",
					href: "https://example.com/support",
				}),
			]),
		);
	});
});
