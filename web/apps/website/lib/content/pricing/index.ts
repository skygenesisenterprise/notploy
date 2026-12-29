import { pricingFeatures } from "./features";
import { pricingFaqs } from "./faq";
import { productionAddons, pricingPrograms } from "./addons";
import { productionPlans } from "./plans";
import type { PricingConfig, PricingPlan } from "./types";

export const productionPricingConfig: PricingConfig = {
	source: "production",
	plans: productionPlans,
	features: pricingFeatures,
	addons: productionAddons,
	programs: pricingPrograms,
	freeSubdomains: {
		availability: "hidden",
		title: "Your first address is on us.",
		description: "Free .notploy.app subdomains are planned.",
		exampleSubdomain: "my-project.notploy.app",
		benefits: [],
		href: "/products/domains",
	},
	faqs: pricingFaqs,
};

export function getVisiblePlans(
	plans: readonly PricingPlan[],
): readonly PricingPlan[] {
	return plans.filter((plan) => plan.availability !== "hidden");
}

export function showsBillingSelector(plans: readonly PricingPlan[]): boolean {
	return getVisiblePlans(plans).some(
		(plan) =>
			plan.pricing.model === "subscription" &&
			plan.pricing.monthlyMinor !== null &&
			plan.pricing.yearlyMinor !== null,
	);
}

export type {
	AdditionalService,
	BillingPeriod,
	CommercialAvailability,
	FeatureAvailability,
	FreeSubdomainConfig,
	PlanAction,
	PlanId,
	PlanPricing,
	PricingConfig,
	PricingFaqItem,
	PricingFeature,
	PricingFeatureCategory,
	PricingModel,
	PricingPlan,
	SpecialProgram,
} from "./types";
