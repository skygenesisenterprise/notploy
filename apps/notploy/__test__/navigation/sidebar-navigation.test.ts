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

async function render(pathname: string, workspace = "first", open = true) {
	const navigation = createNavigation({
		environment: "self",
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

it("renders direct destinations first, one separator, and no section headings", async () => {
	await render("/projects");
	const nav = document.querySelector("nav");
	const links = [
		...document.querySelectorAll<HTMLAnchorElement>('nav a[data-sidebar="menu-button"]'),
	];
	expect(links.length).toBeGreaterThan(0);
	expect(
		links.slice(0, 2).map((link) => link.getAttribute("href")),
	).toEqual(["/home", "/projects"]);
	expect(document.querySelectorAll('[data-sidebar="separator"]')).toHaveLength(
		1,
	);
	const text = nav?.textContent ?? "";
	expect(text).not.toContain("Workspace");
	expect(text).not.toContain("Administration");
});

it("does not show a separator when only one navigation area is populated", async () => {
	const navigation: Navigation = {
		items: [
			{
				id: "projects",
				label: "Projects",
				href: "/projects",
				icon: (() => null) as never,
			},
		],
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
	expect(document.querySelectorAll('[data-sidebar="separator"]')).toHaveLength(
		0,
	);
});

it("reveals deep links, respects manual collapse and reopens on history navigation", async () => {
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

it("resets manual expansion after switching organizations", async () => {
	await render("/projects");
	await React.act(() => folderButton("Compute").click());
	expect(folderButton("Compute").getAttribute("aria-expanded")).toBe("true");
	await render("/projects", "second");
	expect(folderButton("Compute").getAttribute("aria-expanded")).toBe("false");
});

it("keeps all folders closed by default and allows multiple open folders", async () => {
	await render("/projects");
	expect(folderButton("Compute").getAttribute("aria-expanded")).toBe("false");
	await React.act(() => folderButton("Compute").click());
	await React.act(() => folderButton("Security").click());
	expect(folderButton("Compute").getAttribute("aria-expanded")).toBe("true");
	expect(folderButton("Security").getAttribute("aria-expanded")).toBe("true");
});

it("uses a popover with a real current link when collapsed", async () => {
	await render("/settings/sessions", "first", false);
	expect(document.querySelector('[href="/settings/sessions"]')).toBeNull();
	await React.act(() => folderButton("Security").click());
	expect(
		document
			.querySelector('[role="dialog"] a[aria-current="page"]')
			?.getAttribute("href"),
	).toBe("/settings/sessions");
});

it("keeps the mobile drawer open for disclosures and closes it for destinations", async () => {
	const navigation = createNavigation({
		environment: "self",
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
