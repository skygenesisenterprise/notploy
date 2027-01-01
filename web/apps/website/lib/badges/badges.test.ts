import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
	BADGE_ALT,
	BADGE_DEFAULT_SIZE,
	BADGE_FORMATS,
	BADGE_HEIGHT,
	BADGE_SIZE_META,
	BADGE_SIZES,
	BADGE_SITE_URL,
	BADGE_VARIANTS,
	BADGE_WIDTH,
} from "./config";
import {
	getBadgeAssetPath,
	getBadgeAssetUrl,
	getBadgeDimensions,
	getBadgeDownloadName,
	getBadgeHtmlSnippet,
	getBadgeMarkdownSnippet,
	getBadgeReactSnippet,
	getBadgeSnippet,
	isBadgeFormat,
	isBadgeSize,
	isBadgeVariant,
} from "./utils";

describe("badge config", () => {
	it("exposes the three official variants and four formats", () => {
		expect(BADGE_VARIANTS).toEqual(["dark", "brand", "transparent"]);
		expect(BADGE_FORMATS).toEqual(["html", "markdown", "react", "svg"]);
	});

	it("exposes standardized sizes including lg for footer", () => {
		expect(BADGE_SIZES).toEqual(["xs", "sm", "md", "lg", "xl"]);
		expect(BADGE_SIZE_META.xs).toEqual({ label: "XS", width: 122, height: 40 });
		expect(BADGE_SIZE_META.sm).toEqual({ label: "SM", width: 164, height: 54 });
		expect(BADGE_SIZE_META.md).toEqual({ label: "MD", width: 196, height: 64 });
		expect(BADGE_SIZE_META.lg).toEqual({ label: "LG", width: 220, height: 72 });
		expect(BADGE_SIZE_META.xl).toEqual({ label: "XL", width: 268, height: 88 });
		expect(BADGE_DEFAULT_SIZE).toBe("lg");
	});

	it("uses canonical lg asset dimensions", () => {
		expect(BADGE_WIDTH).toBe(220);
		expect(BADGE_HEIGHT).toBe(72);
		expect(BADGE_ALT).toBe("Powered by Notploy");
	});
});

describe("badge utils", () => {
	it("resolves local asset paths", () => {
		expect(getBadgeAssetPath("dark", "svg")).toBe("/badges/powered-by-dark.svg");
		expect(getBadgeAssetPath("brand", "png")).toBe("/badges/powered-by-brand.png");
		expect(getBadgeAssetPath("transparent", "svg")).toBe(
			"/badges/powered-by-transparent.svg",
		);
	});

	it("resolves absolute production URLs and never localhost", () => {
		for (const variant of BADGE_VARIANTS) {
			const url = getBadgeAssetUrl(variant, "svg");
			expect(url).toBe(`${BADGE_SITE_URL}/badges/powered-by-${variant}.svg`);
			expect(url).not.toContain("localhost");
			expect(url).not.toContain("127.0.0.1");
		}
	});

	it("generates an HTML snippet with selected size and absolute URL", () => {
		const html = getBadgeHtmlSnippet("dark", "lg");
		expect(html).toContain(`href="${BADGE_SITE_URL}/?utm_source=badge&utm_medium=website"`);
		expect(html).toContain(`src="${BADGE_SITE_URL}/badges/powered-by-dark.svg"`);
		expect(html).toContain(`alt="${BADGE_ALT}"`);
		expect(html).toContain('width="220"');
		expect(html).toContain('height="72"');
		expect(html).toContain('rel="noopener noreferrer"');
	});

	it("generates a Markdown snippet", () => {
		const md = getBadgeMarkdownSnippet("brand");
		expect(md).toBe(
			`[![${BADGE_ALT}](${BADGE_SITE_URL}/badges/powered-by-brand.svg)](${BADGE_SITE_URL}/?utm_source=badge&utm_medium=markdown)`,
		);
	});

	it("generates a React JSX snippet with numeric dimensions for selected size", () => {
		const react = getBadgeReactSnippet("transparent", "md");
		expect(react).toContain(`src="${BADGE_SITE_URL}/badges/powered-by-transparent.svg"`);
		expect(react).toContain("width={196}");
		expect(react).toContain("height={64}");
		expect(react).toContain("utm_medium=react");
	});

	it("selects snippet by format and size", () => {
		expect(getBadgeSnippet("dark", "html", "sm")).toContain('width="164"');
		expect(getBadgeSnippet("dark", "markdown", "sm")).toContain("[![");
		expect(getBadgeSnippet("dark", "react", "sm")).toContain("width={164}");
	});

	it("returns stable download filenames", () => {
		expect(getBadgeDownloadName("dark", "svg")).toBe("notploy-powered-by-dark.svg");
		expect(getBadgeDownloadName("brand", "png")).toBe("notploy-powered-by-brand.png");
		expect(getBadgeDownloadName("transparent", "svg")).toBe("notploy-powered-by-transparent.svg");
	});

	it("guards unknown variants/formats/sizes", () => {
		expect(isBadgeVariant("dark")).toBe(true);
		expect(isBadgeVariant("nope")).toBe(false);
		expect(isBadgeFormat("html")).toBe(true);
		expect(isBadgeFormat("nope")).toBe(false);
		expect(isBadgeSize("lg")).toBe(true);
		expect(isBadgeSize("nope")).toBe(false);
		expect(getBadgeDimensions("nope" as never)).toEqual({ width: 220, height: 72 });
	});
});

describe("badge static assets", () => {
	const publicDir = path.resolve(__dirname, "../../public/badges");

	it("ships the 6 canonical assets", () => {
		for (const variant of BADGE_VARIANTS) {
			for (const ext of ["svg", "png"] as const) {
				const file = path.join(publicDir, `powered-by-${variant}.${ext}`);
				expect(fs.existsSync(file), `${variant}.${ext} should exist`).toBe(true);
				const stat = fs.statSync(file);
				expect(stat.size).toBeGreaterThan(100);
			}
		}
	});

	it("SVGs are self-contained (no external refs, no scripts)", () => {
		for (const variant of BADGE_VARIANTS) {
			const svg = fs.readFileSync(path.join(publicDir, `powered-by-${variant}.svg`), "utf8");
			expect(svg).toContain("<svg");
			expect(svg).toContain("Powered by Notploy");
			expect(svg).not.toMatch(/<script/i);
			expect(svg).not.toMatch(/xlink:href="http/);
			expect(svg).not.toMatch(/href="http/);
			expect(svg).not.toMatch(/@import/);
			expect(svg).not.toMatch(/<image /i); // no rasterized logo
		}
	});

	it("uses the large canonical layout (220x72, 42px logo, 13/22 type, 8px radius)", () => {
		const svg = fs.readFileSync(path.join(publicDir, "powered-by-dark.svg"), "utf8");
		expect(svg).toContain('viewBox="0 0 220 72"');
		expect(svg).toContain('font-size="13"');
		expect(svg).toContain('font-size="22"');
		// stroked rect is inset by 0.5px for crisp border, so rx is 7.5 (visual 8px radius)
		expect(svg).toMatch(/rx="(8|7\.5)"/);
		expect(svg).toContain('width="220"');
		expect(svg).toContain('height="72"');
	});

	it("dark variant has border and dark background", () => {
		const svg = fs.readFileSync(path.join(publicDir, "powered-by-dark.svg"), "utf8");
		expect(svg).toContain("#141414");
		expect(svg).toContain("#303030");
	});

	it("brand variant uses the Notploy brand color", () => {
		const svg = fs.readFileSync(path.join(publicDir, "powered-by-brand.svg"), "utf8");
		expect(svg).toContain("#1769E0");
	});

	it("transparent variant has no background fill", () => {
		const svg = fs.readFileSync(path.join(publicDir, "powered-by-transparent.svg"), "utf8");
		expect(svg).toContain('fill="none"');
	});
});
