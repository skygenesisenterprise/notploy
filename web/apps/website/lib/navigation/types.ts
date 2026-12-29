export type DestinationStatus =
	| "available"
	| "documentation"
	| "planned"
	| "unavailable";

export type DestinationType =
	| "product"
	| "solution"
	| "developer"
	| "resource"
	| "company"
	| "external";

export interface NavigationDestination {
	id: string;
	type: DestinationType;
	label: string;
	description?: string;
	canonicalPath?: string;
	documentationUrl?: string;
	fallbackHref?: string;
	status: DestinationStatus;
	external?: boolean;
	visibility?: {
		header?: boolean;
		footer?: boolean;
		homepage?: boolean;
		search?: boolean;
		sitemap?: boolean;
	};
}

export interface ResolvedDestination extends NavigationDestination {
	href: string;
	external: boolean;
}
