export type PlanId = "self-hosted" | "cloud" | "enterprise";

export type BillingPeriod = "monthly" | "yearly";

export type CommercialAvailability =
	| "available"
	| "preview"
	| "planned"
	| "hidden";

export type PricingModel = "free" | "subscription" | "custom";

export type FeatureAvailability =
	| "included"
	| "not-included"
	| "managed-by-you"
	| "managed-by-notploy"
	| "optional"
	| "by-agreement"
	| "limited"
	| "planned"
	| "not-applicable";

export type CurrencyCode = "EUR" | "USD";

export interface PlanAction {
	label: string;
	href: string;
	external?: boolean;
}

export interface PlanPricing {
	model: PricingModel;
	currency: CurrencyCode;
	/** Integer minor units, for example 900 = €9.00. */
	monthlyMinor: number | null;
	/** Integer minor units, for example 8640 = €86.40. */
	yearlyMinor: number | null;
}

export interface PricingPlan {
	id: PlanId;
	name: string;
	eyebrow: string;
	description: string;
	pricing: PlanPricing;
	priceNote: string;
	availability: CommercialAvailability;
	publicationApproved: boolean;
	recommended: boolean;
	features: readonly string[];
	disclaimer?: string;
	primaryAction: PlanAction;
	secondaryAction?: PlanAction;
}

export interface PricingFeature {
	id: string;
	label: string;
	description?: string;
	href?: string;
	availability: Record<PlanId, FeatureAvailability>;
}

export interface PricingFeatureCategory {
	id: string;
	title: string;
	features: readonly PricingFeature[];
}

export interface AdditionalService {
	id: string;
	name: string;
	description: string;
	pricingModel:
		| "included"
		| "free"
		| "usage-based"
		| "per-unit"
		| "subscription"
		| "custom";
	priceLabel: string;
	availability: CommercialAvailability;
	href?: string;
}

export interface SpecialProgram {
	id: string;
	name: string;
	description: string;
	href: string;
}

export interface FreeSubdomainConfig {
	availability: CommercialAvailability;
	title: string;
	description: string;
	exampleSubdomain: string;
	benefits: readonly string[];
	href: string;
}

export interface PricingFaqItem {
	question: string;
	answer: string;
}

export interface PricingConfig {
	source: "production" | "preview";
	plans: readonly PricingPlan[];
	features: readonly PricingFeatureCategory[];
	addons: readonly AdditionalService[];
	programs: readonly SpecialProgram[];
	freeSubdomains: FreeSubdomainConfig;
	faqs: readonly PricingFaqItem[];
}
