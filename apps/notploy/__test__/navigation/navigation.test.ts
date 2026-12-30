import { House } from "@phosphor-icons/react";
import { describe, expect, it } from "vitest";
import {
	createNavigation,
	findActiveNavigation,
	isActiveRoute,
	isNavigationItemActive,
	type Navigation,
	type NavigationEnvironment,
	type NavigationItem,
	type NavigationSection,
	navigationSectionItems,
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
	return navigation.sections.flatMap((section) =>
		navigationSectionItems(section),
	);
}

function itemIds(navigation: Navigation): string[] {
	return itemsOf(navigation).map((item) => item.id);
}

function findItem(navigation: Navigation, id: string): NavigationItem | undefined {
	return itemsOf(navigation).find((item) => item.id === id);
}

function groupIds(navigation: Navigation): string[] {
	return navigation.sections.flatMap(
		(section) => section.groups?.map((group) => group.id) ?? [],
	);
}

const SECTION_IDS = [
	"primary",
	"build-deploy",
	"infrastructure",
	"organization",
] as const;

const SECTION_LABELS = [
	"Primary",
	"Build & Deploy",
	"Infrastructure",
	"Manage organization",
] as const;

const CANONICAL_GROUPS: Record<string, readonly string[]> = {
	primary: ["observability"],
	"build-deploy": [
		"applications",
		"automation",
		"integrations",
		"storage-databases",
	],
	infrastructure: ["compute", "networking", "domains-dns", "security"],
	organization: ["team-access", "activity", "usage-billing", "settings"],
};

function create(
	environment: NavigationEnvironment,
	options: Partial<Omit<NavigationOptions, "environment">> = {},
): Navigation {
	return createNavigation({
		environment,
		permissions: ALL_PERMISSIONS,
		license: environment === "cloud" ? "enterprise" : null,
		...options,
	});
}

const SELF_EXACT = [
	"home",
	"projects",
	"deployments",
	"monitoring",
	"traffic",
	"services",
	"schedules",
	"gitProviders",
	"containerRegistries",
	"aiProviders",
	"objectStorage",
	"servers",
	"docker",
	"swarm",
	"runtime",
	"networks",
	"traefik",
	"webServer",
	"dnsProviders",
	"certificates",
	"secrets",
	"team",
	"sso",
	"auditLogs",
	"sessions",
	"notifications",
	"tags",
];

const CLOUD_FREE_EXACT = [
	"home",
	"projects",
	"deployments",
	"traffic",
	"services",
	"gitProviders",
	"aiProviders",
	"servers",
	"docker",
	"swarm",
	"runtime",
	"networks",
	"traefik",
	"dnsProviders",
	"certificates",
	"sessions",
	"billing",
	"notifications",
];

const CLOUD_PRO_EXACT = [
	"home",
	"projects",
	"deployments",
	"traffic",
	"services",
	"schedules",
	"gitProviders",
	"containerRegistries",
	"aiProviders",
	"objectStorage",
	"servers",
	"docker",
	"swarm",
	"runtime",
	"networks",
	"traefik",
	"dnsProviders",
	"certificates",
	"secrets",
	"team",
	"sessions",
	"billing",
	"notifications",
	"apiKeys",
	"tags",
];

const CLOUD_ENTERPRISE_EXACT = [
	"home",
	"projects",
	"deployments",
	"traffic",
	"services",
	"schedules",
	"gitProviders",
	"containerRegistries",
	"aiProviders",
	"objectStorage",
	"servers",
	"docker",
	"swarm",
	"runtime",
	"networks",
	"traefik",
	"dnsProviders",
	"certificates",
	"secrets",
	"team",
	"sso",
	"auditLogs",
	"sessions",
	"billing",
	"notifications",
	"apiKeys",
	"tags",
];

describe("navigation environments", () => {
	it("keeps the exact self-hosted set and never leaks Cloud or Console entries", () => {
		expect(itemIds(create("self"))).toEqual(SELF_EXACT);
	});

	it("keeps the exact Cloud set and excludes self-only destinations", () => {
		expect(itemIds(create("cloud"))).toEqual(CLOUD_ENTERPRISE_EXACT);
	});

	it("shows Incidents only to instance administrators", () => {
		expect(itemIds(create("self"))).not.toContain("incidents");
		const navigation = create("self", {
			auth: { role: "owner" } as unknown as NavigationOptions["auth"],
		});
		expect(itemIds(navigation)).toContain("incidents");
	});
});

describe("navigation licences", () => {
	it("keeps self-hosted destinations independent from Cloud licences", () => {
		const unlicensed = create("self", { license: null });
		const enterprise = create("self", { license: "enterprise" });

		expect(itemIds(unlicensed)).toEqual(itemIds(enterprise));
		expect(itemIds(unlicensed)).toContain("servers");
		expect(itemIds(unlicensed)).toContain("certificates");
	});

	it("expands the Cloud menu at each licence tier", () => {
		expect(itemIds(create("cloud", { license: "free" }))).toEqual(
			CLOUD_FREE_EXACT,
		);
		expect(itemIds(create("cloud", { license: "pro" }))).toEqual(
			CLOUD_PRO_EXACT,
		);
		expect(itemIds(create("cloud", { license: "enterprise" }))).toEqual(
			CLOUD_ENTERPRISE_EXACT,
		);
	});

	it("hides Pro and Enterprise destinations on Cloud Free", () => {
		const ids = itemIds(create("cloud", { license: "free" }));

		for (const id of [
			"containerRegistries",
			"objectStorage",
			"secrets",
			"sso",
			"schedules",
			"auditLogs",
			"tags",
			"team",
			"apiKeys",
		]) {
			expect(ids).not.toContain(id);
		}
		expect(ids).toEqual(
			expect.arrayContaining([
				"gitProviders",
				"dnsProviders",
				"certificates",
				"notifications",
				"billing",
				"sessions",
			]),
		);
	});

	it("shows Pro and Free destinations on Cloud Pro but not Enterprise ones", () => {
		const ids = itemIds(create("cloud", { license: "pro" }));

		expect(ids).toEqual(
			expect.arrayContaining([
				"containerRegistries",
				"objectStorage",
				"secrets",
				"schedules",
				"tags",
				"team",
				"apiKeys",
			]),
		);
		expect(ids).not.toContain("sso");
		expect(ids).not.toContain("auditLogs");
	});

	it("shows every Cloud destination on Enterprise", () => {
		const ids = itemIds(create("cloud", { license: "enterprise" }));

		expect(ids).toEqual(
			expect.arrayContaining([
				"containerRegistries",
				"objectStorage",
				"secrets",
				"sso",
				"schedules",
				"auditLogs",
				"tags",
				"team",
				"apiKeys",
			]),
		);
	});

	it("never grants a tiered destination without a licence", () => {
		const ids = itemIds(create("cloud", { license: null }));

		for (const id of [
			"containerRegistries",
			"objectStorage",
			"secrets",
			"sso",
			"schedules",
			"auditLogs",
			"tags",
			"team",
			"apiKeys",
		]) {
			expect(ids).not.toContain(id);
		}
	});

	it("treats an unlicensed Cloud context as the Free baseline", () => {
		expect(itemIds(create("cloud", { license: null }))).toEqual(
			itemIds(create("cloud", { license: "free" })),
		);
	});

	it("never applies Cloud entitlements to Self", () => {
		const baseline = itemIds(create("self", { license: null }));

		for (const license of ["free", "pro", "enterprise"] as const) {
			expect(itemIds(create("self", { license }))).toEqual(baseline);
		}
	});

	it("never renders a Cloud entry above the active licence tier", () => {
		const rank = { free: 0, pro: 1, enterprise: 2 } as const;

		for (const license of ["free", "pro", "enterprise"] as const) {
			for (const item of itemsOf(create("cloud", { license }))) {
				if (!item.minLicense) continue;
				expect(rank[license]).toBeGreaterThanOrEqual(rank[item.minLicense]);
			}
		}
	});

	it("applies licences inside groups and removes empty groups", () => {
		const free = create("cloud", { license: "free" });
		const pro = create("cloud", { license: "pro" });
		const enterprise = create("cloud", { license: "enterprise" });

		const group = (navigation: Navigation, id: string) =>
			navigation.sections
				.find((section) => section.id === "organization")
				?.groups?.find((candidate) => candidate.id === id);

		expect(group(free, "activity")?.items.map((item) => item.id)).toEqual([
			"sessions",
		]);
		expect(group(pro, "activity")?.items.map((item) => item.id)).toEqual([
			"sessions",
		]);
		expect(group(enterprise, "activity")?.items.map((item) => item.id)).toEqual([
			"auditLogs",
			"sessions",
		]);

		expect(group(free, "settings")?.items.map((item) => item.id)).toEqual([
			"notifications",
		]);
		expect(group(pro, "settings")?.items.map((item) => item.id)).toEqual([
			"notifications",
			"apiKeys",
			"tags",
		]);
	});
});

describe("navigation permissions", () => {
	it("filters permission-guarded entries", () => {
		const navigation = create("self", { permissions: undefined });

		expect(itemIds(navigation)).toEqual([
			"home",
			"projects",
			"monitoring",
			"sessions",
		]);
	});

	it("keeps entries that are not permission-guarded", () => {
		const navigation = create("cloud", { permissions: undefined });

		expect(itemIds(navigation)).toEqual(["home", "projects", "sessions"]);
	});

	it("never lets a licence bypass permission checks", () => {
		const navigation = create("cloud", {
			license: "enterprise",
			permissions: permissions(),
		});

		expect(itemIds(navigation)).toEqual(["home", "projects", "sessions"]);
	});

	it("keeps the same rules for direct items and grouped items", () => {
		const navigation = create("self", {
			permissions: permissions("server.read"),
		});
		const infrastructure = navigation.sections.find(
			(section) => section.id === "infrastructure",
		);

		expect(infrastructure?.groups?.map((group) => group.id)).toEqual([
			"compute",
		]);
		expect(infrastructure?.groups?.[0]?.items.map((item) => item.id)).toEqual([
			"servers",
		]);
	});

	it("removes a group when every entry is filtered out", () => {
		const navigation = create("self", {
			permissions: permissions("docker.read"),
		});
		const infrastructure = navigation.sections.find(
			(section) => section.id === "infrastructure",
		);

		expect(infrastructure?.groups?.map((group) => group.id)).toEqual([
			"compute",
			"networking",
		]);
		expect(
			infrastructure?.groups?.find((group) => group.id === "security"),
		).toBeUndefined();
	});
});

describe("navigation structure", () => {
	it.each<NavigationEnvironment>(["self", "cloud"])(
		"keeps section order and removes empty containers in %s",
		(environment) => {
			const navigation = create(environment);

			expect(navigation.sections.map((section) => section.id)).toEqual(
				SECTION_IDS,
			);
			expect(navigation.sections.map((section) => section.label)).toEqual(
				SECTION_LABELS,
			);
			expect(
				navigation.sections.find((section) => section.id === "primary")
					?.hideLabel,
			).toBe(true);

			for (const section of navigation.sections) {
				expect(
					section.items.length + (section.groups?.length ?? 0),
				).toBeGreaterThan(0);
				for (const group of section.groups ?? []) {
					expect(group.items.length).toBeGreaterThan(0);
					expect(group.label.length).toBeGreaterThan(0);
				}
			}
		},
	);

	it.each<NavigationEnvironment>(["self", "cloud"])(
		"keeps the same group logic in %s",
		(environment) => {
			const navigation = create(environment);

			for (const section of navigation.sections) {
				const groups = section.groups?.map((group) => group.id) ?? [];
				const canonical = CANONICAL_GROUPS[section.id] ?? [];
				expect(groups).toEqual(
					canonical.filter((group) => groups.includes(group)),
				);
			}
		},
	);

	it("gives every expandable group and destination a consistent icon", () => {
		const navigation = create("self");

		for (const section of navigation.sections) {
			for (const item of section.items) {
				expect(item.icon).toBeDefined();
			}
			for (const group of section.groups ?? []) {
				expect(group.icon).toBeDefined();
				for (const item of group.items) {
					expect(item.icon).toBeDefined();
				}
			}
		}
	});

	it("flattens groups in rendered order", () => {
		const item = (id: string, href: string): NavigationItem => ({
			id,
			label: id,
			href,
			icon: House,
		});
		const section: NavigationSection = {
			id: "primary",
			label: "Primary",
			items: [item("direct", "/home")],
			groups: [
				{
					id: "first",
					label: "First",
					items: [item("group-a", "/projects"), item("group-b", "/deployments")],
				},
				{
					id: "second",
					label: "Second",
					items: [item("group-c", "/schedules")],
				},
			],
		};

		expect(navigationSectionItems(section).map((entry) => entry.id)).toEqual([
			"direct",
			"group-a",
			"group-b",
			"group-c",
		]);
	});

	it.each<NavigationEnvironment>(["self", "cloud"])(
		"keeps groups nested instead of promoting them to sections in %s",
		(environment) => {
			const navigation = create(environment);
			const sectionIds = navigation.sections.map((section) => section.id);
			const groups = navigation.sections.flatMap(
				(section) => section.groups?.map((group) => group.id) ?? [],
			);

			for (const groupId of groups) {
				expect(sectionIds).not.toContain(groupId);
			}
		},
	);

	it.each<NavigationEnvironment>(["self", "cloud"])(
		"uses stable destination ids without duplicates in %s",
		(environment) => {
			const navigation = create(environment);
			const ids = itemIds(navigation);

			expect(new Set(ids).size).toBe(ids.length);

			for (const section of navigation.sections) {
				const groups = section.groups?.map((group) => group.id) ?? [];
				expect(new Set(groups).size).toBe(groups.length);
			}
		},
	);

	it("uses the target labels on shared destinations", () => {
		const self = create("self");
		const cloud = create("cloud");

		expect(findItem(self, "swarm")?.label).toBe("Swarm");
		expect(findItem(self, "docker")?.label).toBe("Docker");
		expect(findItem(self, "tags")?.label).toBe("Tags");
		expect(findItem(cloud, "tags")?.label).toBe("Tags");
		expect(findItem(self, "team")?.label).toBe("Members");
		expect(findItem(cloud, "team")?.label).toBe("Members");
		expect(findItem(self, "secrets")?.label).toBe("Secrets Manager");
		expect(findItem(self, "containerRegistries")?.label).toBe(
			"Container Registries",
		);
		expect(findItem(self, "traefik")?.label).toBe("Traefik");
		expect(findItem(self, "sessions")?.label).toBe("Organization Sessions");
	});
});

describe("navigation routes", () => {
	it("matches exact, nested and trailing-slash routes", () => {
		expect(isActiveRoute({ itemUrl: "/home", pathname: "/home" })).toBe(true);
		expect(
			isActiveRoute({ itemUrl: "/home", pathname: "/home/details" }),
		).toBe(true);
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

	it("reads a tab from the item url and respects activeTab null", () => {
		expect(
			isActiveRoute({
				itemUrl: "/docker?tab=logs",
				pathname: "/docker",
				currentTab: "logs",
			}),
		).toBe(true);
		expect(
			isActiveRoute({
				itemUrl: "/docker?tab=logs",
				pathname: "/docker",
				currentTab: "metrics",
			}),
		).toBe(false);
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

	it("finds the active destination in a group", () => {
		const active = findActiveNavigation(create("self"), {
			pathname: "/settings/certificates",
		});

		expect(active?.section.id).toBe("infrastructure");
		expect(active?.group?.id).toBe("security");
		expect(active?.item.id).toBe("certificates");
	});

	it("finds the active destination on cloud", () => {
		const active = findActiveNavigation(create("cloud"), {
			pathname: "/settings/billing",
		});

		expect(active?.section.id).toBe("organization");
		expect(active?.item.id).toBe("billing");
	});

	it("navigates nested project pages to Projects", () => {
		const active = findActiveNavigation(create("self"), {
			pathname: "/project/abc/environment/def",
		});

		expect(active?.section.id).toBe("primary");
		expect(active?.item.id).toBe("projects");
	});

	it("respects activeTab null when finding the active destination", () => {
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
		const navigation = create("self");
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
	});

	it("supports destinations with custom activeRoutes", () => {
		const navigation: Navigation = {
			sections: [
				{
					id: "primary",
					label: "Primary",
					items: [
						{
							id: "custom",
							label: "Custom",
							href: "/home",
							icon: House,
							activeRoutes: [{ href: "/projects" }],
						},
					],
				},
			],
			external: [],
		};

		expect(
			findActiveNavigation(navigation, { pathname: "/projects" })?.item.id,
		).toBe("custom");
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
