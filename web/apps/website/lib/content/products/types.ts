export type ProductCategory =
	| "application-platform"
	| "infrastructure"
	| "networking-security"
	| "operations";

export interface ProductCapability {
	id: string;
	title: string;
	description: string;
	icon: string;
	documentationUrl?: string;
}

export interface ProductWorkflowStep {
	title: string;
	description: string;
}

export interface ProductFaqItem {
	question: string;
	answer: string;
}

export interface ProductAvailability {
	selfHosted: string;
	cloud: string;
	note: string;
}

export interface ProductDefinition {
	id: string;
	slug: string;
	name: string;
	category: ProductCategory;
	canonicalPath: string;
	shortDescription: string;
	description: string;
	icon: string;
	heroTitle: string;
	heroDescription: string;
	capabilities: readonly ProductCapability[];
	workflow: readonly ProductWorkflowStep[];
	demos: readonly { title: string; description: string }[];
	useCases: readonly string[];
	integrations: readonly string[];
	faq: readonly ProductFaqItem[];
	availability: ProductAvailability;
	documentationUrl: string;
	demoId: string;
	relatedProducts: readonly string[];
	searchAliases: readonly string[];
	seo: { title: string; description: string };
	published: boolean;
}

export interface ProductCategoryDefinition {
	id: ProductCategory;
	name: string;
	description: string;
}
