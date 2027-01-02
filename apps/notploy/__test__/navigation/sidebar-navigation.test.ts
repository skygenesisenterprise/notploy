// @vitest-environment happy-dom
import { Sidebar } from "@notploy/react";
import * as React from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
	createNavigation,
	findActiveNavigation,
	type Navigation,
} from "@/components/layouts/navigation";
import { SidebarNavigation } from "@/components/layouts/sidebar-navigation";

const h = React.createElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
	vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
	root = createRoot(document.body.appendChild(document.createElement("div")));
});

afterEach(async () => {
	await React.act(() => root.unmount());
	document.body.replaceChildren();
	vi.unstubAllGlobals();
});

function allPermissions(): NonNullable<
	Parameters<typeof createNavigation>[0]["permissions"]
> {
	return new Proxy({} as never, {
		get: () =>
			new Proxy({} as Record<string, boolean>, {
				get: () => true,
			}),
	});
}

async function render(
	pathname: string,
	environment: "self" | "cloud" = "cloud",
	workspace = "first",
	open = true,
) {
	const navigation = createNavigation({
		environment,
		auth: { role: "owner" } as NonNullable<
			Parameters<typeof createNavigation>[0]["auth"]
		>,
		license: environment === "cloud" ? "enterprise" : null,
		permissions: allPermissions(),
	});
	await React.act(() => {
		root.render(
			h(Sidebar.Provider, {
				defaultOpen: open,
				children: h(SidebarNavigation, {
					key: workspace,
					navigation,
					pathname,
					active: findActiveNavigation(navigation, { pathname }),
				}),
			}),
		);
	});
}

function folderButton(label: string) {
	const button = document.querySelector<HTMLButtonElement>(
		`button[aria-label="${label}"]`,
	);
	if (!button) throw new Error(`Missing ${label} trigger`);
	return button;
}

function links() {
	return [
		...document.querySelectorAll<HTMLAnchorElement>(
			'nav a[data-sidebar="menu-button"]',
		),
	];
}

it("renders flat, static sections for Self-Hosted navigation", async () => {
	await render("/projects", "self");
	const nav = document.querySelector("nav");
	const labels = [
		...document.querySelectorAll('[data-sidebar="group-label"]'),
	].map((node) => node.textContent?.trim());

	expect(labels).toEqual(["Overview", "Infrastructure", "Organization"]);
	expect(links().map((link) => link.getAttribute("href"))).toEqual([
		"/services",
		"/monitoring",
		"/projects",
		"/deployments",
		"/schedules",
		"/settings/servers",
		"/docker",
		"/swarm",
		"/networks",
		"/traefik",
		"/settings/dns",
		"/settings/server",
		"/settings/destinations",
		"/settings/certificates",
		"/settings/sso",
		"/settings/secrets",
		"/settings/git-providers",
		"/settings/registry",
		"/settings/ai",
		"/settings/users",
		"/settings/sessions",
		"/settings/audit-logs",
		"/settings/tags",
		"/settings/notifications",
	]);
	expect(
		document.querySelectorAll('[data-sidebar="separator"]'),
	).toHaveLength(0);
	expect(document.querySelectorAll("[aria-expanded]")).toHaveLength(0);
	expect(nav?.querySelector('a[aria-current="page"]')?.getAttribute("href")).toBe(
		"/projects",
	);
	expect(nav?.textContent).not.toContain("Home");
	expect(nav?.textContent).toContain("Traefik Manager");
	expect(nav?.textContent).toContain("Web Server");
	expect(nav?.textContent).toContain("Certificates");
	expect(nav?.textContent).toContain("SSO");
	expect(nav?.textContent).toContain("Secrets Manager");
	expect(nav?.textContent).toContain("Users");
});

it("marks the active Self-Hosted destination and keeps it clickable", async () => {
	await render("/settings/certificates", "self");
	const active = document.querySelector<HTMLAnchorElement>(
		'nav a[aria-current="page"]',
	);
	expect(active?.getAttribute("href")).toBe("/settings/certificates");
	expect(active?.textContent?.trim()).toBe("Certificates");
});

it("renders direct destinations first, one separator, and no headings in Cloud", async () => {
	await render("/projects");
	const nav = document.querySelector("nav");
	expect(links().slice(0, 2).map((link) => link.getAttribute("href"))).toEqual([
		"/home",
		"/projects",
	]);
	expect(
		document.querySelectorAll('[data-sidebar="separator"]'),
	).toHaveLength(1);
	expect(document.querySelectorAll('[data-sidebar="group-label"]')).toHaveLength(
		0,
	);
	const text = nav?.textContent ?? "";
	expect(text).not.toContain("Workspace");
	expect(text).not.toContain("Administration");
});

it("does not show a separator when only one navigation area is populated", async () => {
	const navigation: Navigation = {
		layout: "folders",
		items: [
			{
				id: "projects",
				label: "Projects",
				href: "/projects",
				icon: (() => null) as never,
			},
		],
		sections: [],
		folders: [],
		external: [],
	};
	await React.act(() => {
		root.render(
			h(Sidebar.Provider, {
				defaultOpen: true,
				children: h(SidebarNavigation, {
					navigation,
					pathname: "/projects",
				}),
			}),
		);
	});
	expect(
		document.querySelectorAll('[data-sidebar="separator"]'),
	).toHaveLength(0);
});

it("reveals deep links, respects manual folder collapse and reopens on history navigation", async () => {
	await render("/settings/sessions");
	const security = () => folderButton("Security");
	expect(security().getAttribute("aria-expanded")).toBe("true");
	const panel = document.getElementById(
		security().getAttribute("aria-controls") ?? "",
	);
	expect(panel?.querySelector('[aria-current="page"]')?.textContent).toContain(
		"Sessions",
	);
	await React.act(() => security().click());
	await render("/settings/sessions");
	expect(security().getAttribute("aria-expanded")).toBe("false");
	await render("/projects");
	await render("/settings/sessions");
	expect(security().getAttribute("aria-expanded")).toBe("true");
});

it("resets manual folder expansion after switching organizations", async () => {
	await render("/projects");
	await React.act(() => folderButton("Compute").click());
	expect(folderButton("Compute").getAttribute("aria-expanded")).toBe("true");
	await render("/projects", "cloud", "second");
	expect(folderButton("Compute").getAttribute("aria-expanded")).toBe("false");
});

it("keeps all Cloud folders closed by default and allows multiple open folders", async () => {
	await render("/projects");
	expect(folderButton("Compute").getAttribute("aria-expanded")).toBe("false");
	await React.act(() => folderButton("Compute").click());
	await React.act(() => folderButton("Security").click());
	expect(folderButton("Compute").getAttribute("aria-expanded")).toBe("true");
	expect(folderButton("Security").getAttribute("aria-expanded")).toBe("true");
});

it("uses a popover with a real current link when Cloud is collapsed", async () => {
	await render("/settings/sessions", "cloud", "first", false);
	expect(document.querySelector('[href="/settings/sessions"]')).toBeNull();
	await React.act(() => folderButton("Security").click());
	expect(
		document
			.querySelector('[role="dialog"] a[aria-current="page"]')
			?.getAttribute("href"),
	).toBe("/settings/sessions");
});

it("keeps the mobile drawer open for Cloud disclosures and closes it for destinations", async () => {
	const navigation = createNavigation({
		environment: "cloud",
		license: "enterprise",
		auth: { role: "owner" } as NonNullable<
			Parameters<typeof createNavigation>[0]["auth"]
		>,
		permissions: allPermissions(),
	});
	await React.act(() => {
		root.render(
			h(Sidebar.Provider, {
				mobileBreakpoint: 5000,
				children: [
					h(Sidebar.Trigger, { key: "toggle" }),
					h(Sidebar, {
						key: "drawer",
						children: h(SidebarNavigation, {
							navigation,
							pathname: "/projects",
						}),
					}),
				],
			}),
		);
	});
	const drawer = document.querySelector('[data-mobile="true"]');
	await React.act(() =>
		document.querySelector<HTMLButtonElement>("button")?.click(),
	);
	await React.act(() => folderButton("Security").click());
	expect(drawer?.getAttribute("aria-hidden")).toBe("false");
	expect(folderButton("Security").getAttribute("aria-expanded")).toBe("true");
	const link = document.querySelector<HTMLAnchorElement>(
		'[href="/settings/sessions"]',
	);
	link?.addEventListener("click", (event) => event.preventDefault());
	await React.act(() => link?.click());
	expect(drawer?.getAttribute("aria-hidden")).toBe("true");
});
