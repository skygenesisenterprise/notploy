import { describe, expect, it } from "vitest";
import {
	collectNavigationLinks,
	getMegaMenus,
	getMenuDestinations,
	headerActions,
	isExternalHref,
	mainNavigation,
	mobileUtilityActions,
} from "./navigation";
import {
	initialMegaMenuState,
	megaMenuReducer,
} from "../../components/site/navigation/menu-state";

const VALID_INTERNAL_PATHS = [
	"/",
	"/pricing",
	"/contact-sales",
	"/solutions",
	"/resources",
	"/infrastructure",
	"/company",
	"/products",
	"/legal",
];

describe("navigation configuration", () => {
	it("exposes the target top-level entries in order", () => {
		expect(mainNavigation.map((entry) => entry.label)).toEqual([
			"Products",
			"Solutions",
			"Developers",
			"Resources",
			"Pricing",
		]);
		const pricing = mainNavigation[4];
		expect(pricing.kind).toBe("link");
		if (pricing.kind === "link") expect(pricing.href).toBe("/pricing");
	});

	it("gives each category a dedicated mega menu with four content areas", () => {
		const menus = getMegaMenus();
		expect(menus.map((menu) => menu.id)).toEqual([
			"products",
			"solutions",
			"developers",
			"resources",
		]);
		for (const menu of menus) {
			const areas = menu.columns.length + (menu.aside ? 1 : 0);
			expect(areas).toBe(4);
			expect(menu.columns.length).toBeGreaterThanOrEqual(3);
			for (const column of menu.columns) {
				expect(column.heading.length).toBeGreaterThan(0);
				expect(column.items.length).toBeGreaterThan(0);
			}
		}
	});

	it("includes the Products utility strip and Solutions featured resources", () => {
		const products = getMegaMenus().find((menu) => menu.id === "products");
		const solutions = getMegaMenus().find((menu) => menu.id === "solutions");
		expect(products?.footer?.map((item) => item.title)).toEqual([
			"Notploy Self-Hosted",
			"Notploy Cloud",
			"Platform Overview",
		]);
		expect(solutions?.aside?.heading).toBe("Featured Resources");
		expect(solutions?.aside?.items.length).toBe(4);
	});

	it("uses valid, non-placeholder destinations everywhere", () => {
		const all = collectNavigationLinks();
		expect(all.length).toBeGreaterThan(50);
		for (const entry of all) {
			expect(entry.label.trim().length).toBeGreaterThan(0);
			expect(entry.href.trim().length).toBeGreaterThan(0);
			expect(entry.href).not.toBe("#");
			expect(entry.href).not.toContain("example.com");
			expect(entry.href).not.toContain("TODO");
			const external = entry.external ?? isExternalHref(entry.href);
			if (external) {
				expect(entry.href).toMatch(/^https:\/\//);
			} else {
				expect(entry.href.startsWith("/") || entry.href.startsWith("#")).toBe(true);
			}
		}
		const anchors = all
			.filter((entry) => entry.href.includes("#"))
			.map((entry) => entry.href.split("#")[1]);
		for (const anchor of anchors) {
			expect([
				"deploy",
				"databases",
				"infrastructure",
				"developers",
				"templates",
				"platform",
				"deployments",
				"observability",
				"install",
				"faq",
				"open-source",
			]).toContain(anchor);
		}
	});

	it("shares the same destinations between desktop menus and mobile", () => {
		for (const menu of getMegaMenus()) {
			const destinations = getMenuDestinations(menu);
			for (const column of menu.columns) {
				for (const item of column.items) {
					expect(destinations).toContainEqual(item);
				}
			}
			if (menu.aside) {
				for (const item of menu.aside.items) {
					expect(destinations).toContainEqual(item);
				}
			}
			if (menu.footer) {
				for (const featured of menu.footer) {
					expect(destinations.some((item) => item.href === featured.href)).toBe(
						true,
					);
				}
			}
		}
		expect(mobileUtilityActions.map((item) => item.label)).toEqual([
			"GitHub",
			"Discord",
			"Documentation",
			"Contact sales",
		]);
	});


	it("keeps documentation destinations inside the website", () => {
		const all = collectNavigationLinks();
		for (const entry of all) {
			expect(entry.href).not.toContain("docs.notploy.com");
		}
		const allowedExternalHosts = [
			"github.com",
			"discord.gg",
			"skygenesisenterprise.com",
			"app.notploy.com",
		];
		for (const entry of all) {
			if (isExternalHref(entry.href)) {
				const url = new URL(entry.href);
				expect(allowedExternalHosts).toContain(url.hostname);
			} else if (entry.href.startsWith("/")) {
				const path = entry.href.split("#")[0];
				expect(path === "" || VALID_INTERNAL_PATHS.some((prefix) => path === prefix || path.startsWith(`${prefix}/`))).toBe(true);
			}
		}
	});

	it("keeps the Dokploy-style right header actions", () => {
		expect(headerActions.github.label).toBe("GitHub");
		expect(headerActions.discord.label).toBe("Discord");
		expect(headerActions.signIn.label).toBe("Sign in");
		expect(headerActions.contactSales.label).toBe("Contact sales");
		expect(headerActions.signUp.label).toBe("Get started");
		expect(headerActions.signIn.href).toBe("https://app.notploy.com");
		expect(headerActions.signUp.href).toBe("https://app.notploy.com");
		expect(headerActions.contactSales.href).toBe("/contact-sales");
		expect(headerActions.github.href).toBe("https://github.com/skygenesisenterprise/notploy");
	});
});

describe("mega menu state", () => {
	it("opens one menu and switches cleanly to another", () => {
		const opened = megaMenuReducer(initialMegaMenuState, {
			type: "open",
			id: "products",
		});
		expect(opened.openId).toBe("products");
		const switched = megaMenuReducer(opened, {
			type: "open",
			id: "developers",
		});
		expect(switched.openId).toBe("developers");
	});

	it("closes when the active trigger is toggled", () => {
		const opened = megaMenuReducer(initialMegaMenuState, {
			type: "toggle",
			id: "solutions",
		});
		expect(opened.openId).toBe("solutions");
		const closed = megaMenuReducer(opened, {
			type: "toggle",
			id: "solutions",
		});
		expect(closed.openId).toBeNull();
	});

	it("closes on escape, outside click, navigation and explicit close", () => {
		const opened = megaMenuReducer(initialMegaMenuState, {
			type: "open",
			id: "resources",
		});
		for (const type of ["escape", "outside", "navigate", "close"] as const) {
			expect(megaMenuReducer(opened, { type }).openId).toBeNull();
		}
	});
});
