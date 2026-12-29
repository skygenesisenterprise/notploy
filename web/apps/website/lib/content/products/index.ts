import { applicationProducts } from "./application";
import { categoryLabel, getProductCategory, productCategories } from "./categories";
import { infrastructureProducts } from "./infrastructure";
import { networkingProducts } from "./networking";
import { operationsProducts } from "./operations";
import type { ProductCategory, ProductDefinition } from "./types";

export const productDefinitions: readonly ProductDefinition[] = [
	...applicationProducts,
	...infrastructureProducts,
	...networkingProducts,
	...operationsProducts,
];

export const productBySlug = new Map(
	productDefinitions.map((product) => [product.slug, product]),
);

export const productByPath = new Map(
	productDefinitions.map((product) => [product.canonicalPath, product]),
);

export function getProductBySlug(slug: string): ProductDefinition | undefined {
	return productBySlug.get(slug);
}

export function getProductByPath(path: string): ProductDefinition | undefined {
	return productByPath.get(path);
}

export function getProductsByCategory(
	category: ProductCategory | "all",
): readonly ProductDefinition[] {
	if (category === "all") return productDefinitions.filter((product) => product.published);
	return productDefinitions.filter(
		(product) => product.published && product.category === category,
	);
}

export function getRelatedProducts(product: ProductDefinition): ProductDefinition[] {
	const result: ProductDefinition[] = [];
	for (const id of product.relatedProducts) {
		const related = productDefinitions.find(
			(candidate) =>
				(candidate.id === id || candidate.slug === id) &&
				candidate.id !== product.id,
		);
		if (related && !result.some((entry) => entry.id === related.id)) {
			result.push(related);
		}
	}
	return result;
}

export function getProductCategories() {
	return productCategories;
}

export { categoryLabel, getProductCategory, productCategories };
export type {
	ProductAvailability,
	ProductCapability,
	ProductCategory,
	ProductCategoryDefinition,
	ProductDefinition,
	ProductFaqItem,
	ProductWorkflowStep,
} from "./types";
