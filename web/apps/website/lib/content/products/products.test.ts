import { describe, expect, it } from "vitest";
import sitemap from "@/app/sitemap";
import { SITE_URL } from "@/lib/domain/queries";
import { getMegaMenus } from "@/lib/content/navigation";
import { getDestinationByPath } from "@/lib/navigation/destinations";
import { isAvailableInternalPath, isExternalUrl } from "@/lib/navigation/resolve";
import { templateCategories, templateItems } from "@/lib/content/templates";
import {
	categoryLabel,
	getProductByPath,
	getProductBySlug,
	getProductCategories,
	getRelatedProducts,
	productDefinitions,
} from "./index";

const REQUIRED_SLUGS = [
	"applications",
	"docker-compose",
	"databases",
	"deployments",
	"environments",
	"servers",
	"docker-swarm",
	"containers",
	"registries",
	"storage",
	"domains",
	"ssl",
	"reverse-proxy",
	"networks",
	"access-control",
	"secrets",
	"monitoring",
	"logs",
	"backups",
	"notifications",
	"schedules",
	"deployment-history",
];

describe("product registry", () => {
	it("contains all 22 canonical product routes", () => {
		expect(productDefinitions).toHaveLength(22);
		for (const slug of REQUIRED_SLUGS) {
			const product = getProductBySlug(slug);
			expect(product, slug).toBeDefined();
			expect(product?.canonicalPath).toBe(`/products/${slug}`);
			expect(getProductByPath(`/products/${slug}`)?.id).toBe(product?.id);
		}
		expect(getProductBySlug("unknown-product")).toBeUndefined();
	});

	it("uses unique ids, slugs, paths and SEO metadata", () => {
		const ids = new Set(productDefinitions.map((product) => product.id));
		const paths = new Set(productDefinitions.map((product) => product.canonicalPath));
		const titles = new Set(productDefinitions.map((product) => product.seo.title));
		expect(ids.size).toBe(22);
		expect(paths.size).toBe(22);
		expect(titles.size).toBe(22);
		for (const product of productDefinitions) {
			expect(product.seo.description.length).toBeGreaterThan(20);
			expect(product.seo.title).not.toMatch(/\|\s*Notploy$/i);
		}
	});

	it("keeps valid categories and meaningful content on every product", () => {
		const categories = new Set(getProductCategories().map((entry) => entry.id));
		for (const product of productDefinitions) {
			expect(categories.has(product.category)).toBe(true);
			expect(categoryLabel(product.category).length).toBeGreaterThan(0);
			expect(product.capabilities.length).toBeGreaterThanOrEqual(3);
			expect(product.workflow.length).toBeGreaterThanOrEqual(3);
			expect(product.useCases.length).toBeGreaterThanOrEqual(3);
			expect(product.faq.length).toBeGreaterThanOrEqual(3);
			expect(product.demoId.length).toBeGreaterThan(0);
			expect(isExternalUrl(product.documentationUrl)).toBe(true);
		}
	});

	it("resolves related products without self-reference or unknown ids", () => {
		for (const product of productDefinitions) {
			const related = getRelatedProducts(product);
			expect(related.length).toBeGreaterThanOrEqual(3);
			expect(related.some((entry) => entry.id === product.id)).toBe(false);
			expect(new Set(related.map((entry) => entry.id)).size).toBe(related.length);
		}
	});

	it("does not expose legacy IaaS claims in product definitions", () => {
		const serialized = JSON.stringify(productDefinitions);
		expect(serialized).not.toMatch(/public cloud regions|managed Kubernetes|guaranteed zero downtime/i);
	});
});

describe("navigation and route integration", () => {
	it("connects all product mega-menu entries to registry pages or /templates", () => {
		const productsMenu = getMegaMenus().find((menu) => menu.id === "products");
		expect(productsMenu).toBeDefined();
		const items = productsMenu?.columns.flatMap((column) => column.items) ?? [];
		const productPaths = items
			.map((item) => item.href)
			.filter((href) => href !== "/templates");
		expect(productPaths).toHaveLength(22);
		for (const href of productPaths) {
			expect(getProductByPath(href), href).toBeDefined();
			expect(getDestinationByPath(href), href).toBeDefined();
			expect(isAvailableInternalPath(href), href).toBe(true);
		}
		expect(items.some((item) => item.href === "/templates")).toBe(true);
	});

	it("keeps templates as a top-level destination", () => {
		expect(templateItems.length).toBeGreaterThan(0);
		expect(templateCategories[0]).toBe("All");
		for (const template of templateItems) {
			expect(templateCategories).toContain(template.category);
			expect(template.technologies.length).toBeGreaterThan(0);
		}
	});

	it("provides availability and documentation on every product", () => {
		for (const product of productDefinitions) {
			expect(product.availability.selfHosted.length).toBeGreaterThan(0);
			expect(product.availability.cloud.length).toBeGreaterThan(0);
			expect(product.availability.note.length).toBeGreaterThan(0);
			expect(product.documentationUrl.startsWith("https://")).toBe(true);
		}
	});

	it("publishes every product route and templates in the sitemap", () => {
		const paths = new Set(sitemap().map((entry) => entry.url));
		for (const product of productDefinitions) {
			expect(paths.has(`${SITE_URL}${product.canonicalPath}`), product.slug).toBe(true);
		}
		expect(paths.has(`${SITE_URL}/templates`)).toBe(true);
	});
});
