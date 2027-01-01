import { companyPages, infrastructurePages, resourcePages, solutions } from "@/lib/content/pages";
import { legalDocuments } from "@/lib/content/legal";
import { productDefinitions } from "@/lib/content/products/index";
import { SITE_URL } from "@/lib/domain/queries";
import type { MetadataRoute } from "next";

export const dynamic = "force-static";

export default function sitemap(): MetadataRoute.Sitemap {
	const now = new Date();
	const entry = (
		path: string,
		priority: number,
		changeFrequency: "weekly" | "monthly" | "yearly" = "monthly",
	) => ({
		url: `${SITE_URL}${path}`,
		lastModified: now,
		changeFrequency,
		priority,
	});

	return [
		entry("/", 1, "weekly"),
		entry("/get-started", 0.9, "weekly"),
		entry("/products", 0.9, "weekly"),
		...productDefinitions
			.filter((product) => product.published)
			.map((product) =>
				entry(product.canonicalPath, 0.85, "weekly"),
			),
		entry("/templates", 0.8, "weekly"),
		entry("/solutions", 0.8),
		...solutions.map((solution) => entry(solution.path, 0.75)),
		entry("/self-hosted", 0.75),
		entry("/cloud", 0.75),
		entry("/developers", 0.75),
		entry("/pricing", 0.9),
		entry("/infrastructure", 0.8),
		...infrastructurePages.map((page) => entry(page.path, 0.75)),
		entry("/resources", 0.7),
		entry("/badges", 0.7),
		...resourcePages.map((page) => entry(page.path, 0.65)),
		entry("/company", 0.6),
		...companyPages.map((page) => entry(page.path, 0.55)),
		entry("/contact-sales", 0.7),
		entry("/legal/terms", 0.3, "yearly"),
		...legalDocuments.map((document) => entry(`/legal/${document.slug}`, 0.3, "yearly")),
	];
}
