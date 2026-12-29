import type { ProductCategoryDefinition } from "./types";

export const productCategories: readonly ProductCategoryDefinition[] = [
	{
		id: "application-platform",
		name: "Application Platform",
		description: "Deploy applications, Compose stacks, databases and environments.",
	},
	{
		id: "infrastructure",
		name: "Infrastructure",
		description: "Connect Docker servers, clusters, containers, registries and storage.",
	},
	{
		id: "networking-security",
		name: "Networking & Security",
		description: "Route domains, certificates, networks, users and configuration.",
	},
	{
		id: "operations",
		name: "Operations",
		description: "Monitor services, inspect logs, run backups and review releases.",
	},
];

export function getProductCategory(id: string) {
	return productCategories.find((category) => category.id === id);
}

export function categoryLabel(id: string): string {
	return getProductCategory(id)?.name ?? id;
}
