import { describe, expect, it } from "vitest";
import {
	collectFooterLinks,
	filterFooterLinks,
	footerColumns,
	footerLegal,
	footerSocials,
	footerStatus,
	getStatusMeta,
	getVisibleFooterColumns,
	getVisibleFooterGroups,
	parseReleaseVersion,
	formatFooterRelease,
} from "./footer";
import { resolveThemePreference } from "../theme";

const VALID_INTERNAL_PATHS = new Set([
	"/",
	"/pricing",
	"/contact-sales",
	"/company/about",
	"/company/partners",
	"/company/careers",
	"/company/contact",
	"/company/newsroom",
	"/solutions/developers",
	"/solutions/startups",
	"/solutions/enterprise",
	"/resources/blog",
	"/resources/documentation",
	"/resources/tutorials",
	"/resources/support",
	"/legal/terms",
	"/legal/privacy",
	"/legal/cookies",
	"/legal/acceptable-use",
]);

const VALID_ANCHORS = new Set([
	"deploy",
	"compose",
	"databases",
	"infrastructure",
	"networking",
	"observability",
	"deployments",
	"install",
	"developers",
	"platform",
	"templates",
	"open-source",
	"faq",
]);

const LEGACY_LABELS = [
	"Project Galileo",
	"Athenian Project",
	"Notploy for Campaigns",
	"Project Fairshot",
	"Notploy Radar",
	"App Innovation Report",
	"Under attack?",
	"Find a partner",
	"GPU and AI infrastructure",
	"Web application protection",
	"Responsible AI",
	"Transparency report",
	"Investors",
];

describe("footer configuration", () => {
	it("builds four navigation columns with two groups each", () => {
		const columns = getVisibleFooterColumns();
		expect(columns).toHaveLength(4);
		for (const column of columns) {
			expect(column.groups).toHaveLength(2);
			for (const group of column.groups) {
				expect(group.title.length).toBeGreaterThan(0);
				expect(group.links.length).toBeGreaterThan(0);
			}
		}
		expect(getVisibleFooterGroups().map((group) => group.title)).toEqual([
			"Platform",
			"Notploy",
			"Solutions",
			"Open Source",
			"Developers",
			"Security",
			"Resources",
			"Company",
		]);
	});

	it("uses valid, non-placeholder destinations everywhere", () => {
		const all = collectFooterLinks();
		expect(all.length).toBeGreaterThan(35);
		for (const entry of all) {
			expect(entry.label.trim().length).toBeGreaterThan(0);
			expect(entry.href).not.toBe("#");
			expect(entry.href).not.toContain("TODO");
			expect(entry.href).not.toContain("example.com");

			if (entry.href.startsWith("mailto:")) {
				expect(entry.href).toBe("mailto:security@skygenesisenterprise.com");
				continue;
			}

			if (/^https:\/\//.test(entry.href)) continue;

			expect(entry.href.startsWith("/")).toBe(true);
			const [path, anchor] = entry.href.split("#");
			if (path) {
				expect(VALID_INTERNAL_PATHS.has(path)).toBe(true);
			}
			if (anchor) {
				expect(VALID_ANCHORS.has(anchor)).toBe(true);
			}
		}
	});

	it("filters disabled links and empty groups before rendering", () => {
		const visible = getVisibleFooterColumns();
		const labels = visible.flatMap((column) =>
			column.groups.flatMap((group) => group.links.map((link) => link.label)),
		);
		expect(labels).not.toContain("Free Subdomains");
		expect(labels).not.toContain("freemium");

		// The future entry stays defined but disabled.
		const rawSolutions = footerColumns
			.flatMap((column) => column.groups)
			.find((group) => group.title === "Solutions");
		const freeDomains = rawSolutions?.links.find(
			(link) => link.label === "Free Subdomains",
		);
		expect(freeDomains).toMatchObject({
			href: "/products/domains",
			badge: "Free",
			enabled: false,
		});

		const custom = getVisibleFooterColumns([
			{
				groups: [
					{ title: "Empty", links: [] },
					{ title: "Disabled", links: [{ label: "Off", href: "/pricing", enabled: false }] },
					{ title: "Kept", links: [{ label: "Pricing", href: "/pricing" }] },
				],
			},
		]);
		expect(custom).toHaveLength(1);
		expect(custom[0].groups.map((group) => group.title)).toEqual(["Kept"]);
		expect(filterFooterLinks([{ label: "Hash", href: "#" }])).toHaveLength(0);
	});

	it("removes legacy cloud and public interest entries", () => {
		const labels = collectFooterLinks().map((link) => link.label);
		for (const legacy of LEGACY_LABELS) {
			expect(labels).not.toContain(legacy);
		}
	});

	it("keeps verified social links and copyright information", () => {
		expect(footerSocials.map((social) => social.name)).toEqual([
			"GitHub",
			"Discord",
			"X",
			"Twitch",
			"Slack",
		]);
		expect(
			footerSocials
				.filter((social) => social.href)
				.every((social) => social.href?.startsWith("https://")),
		).toBe(true);
		expect(footerSocials.find((social) => social.name === "X")?.href).toBe(
			"https://x.com/getnotploy",
		);
		expect(footerLegal.copyrightHolder).toBe("Sky Genesis Enterprise");
		const labels = collectFooterLinks().map((link) => link.label);
		expect(labels).not.toContain("LK7Cloud LLC.");
	});
});

describe("footer status and release fallbacks", () => {
	it("returns a neutral label when status is unavailable or stale", () => {
		expect(getStatusMeta(null)).toEqual({
			label: "System Status",
			tone: "neutral",
		});
		expect(getStatusMeta("something-else")).toEqual({
			label: "System Status",
			tone: "neutral",
		});
		expect(footerStatus.pageUrl).toBe("https://status.notploy.com");
	});

	it("maps every public status to the correct tone", () => {
		expect(getStatusMeta("operational").tone).toBe("operational");
		expect(getStatusMeta("degraded_performance").tone).toBe("warning");
		expect(getStatusMeta("under_maintenance").tone).toBe("warning");
		expect(getStatusMeta("partial_outage").tone).toBe("critical");
		expect(getStatusMeta("major_outage").tone).toBe("critical");
	});

	it("validates release metadata and falls back cleanly", () => {
		expect(parseReleaseVersion("1.4.10")).toBe("1.4.10");
		expect(parseReleaseVersion("v2.0.0-beta.1")).toBe("2.0.0-beta.1");
		expect(parseReleaseVersion("next")).toBeNull();
		expect(parseReleaseVersion(undefined)).toBeNull();
		expect(formatFooterRelease("1.4.10")).toBe("v1.4.10 ↗");
		expect(formatFooterRelease(null)).toBe("Latest release ↗");
	});
});

describe("theme preferences", () => {
	it("resolves light, dark and system preferences", () => {
		expect(resolveThemePreference("light", true)).toBe("light");
		expect(resolveThemePreference("dark", false)).toBe("dark");
		expect(resolveThemePreference("system", true)).toBe("dark");
		expect(resolveThemePreference("system", false)).toBe("light");
	});
});
