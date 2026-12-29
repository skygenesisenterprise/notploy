import type { PricingConfig, PricingPlan } from "./types";
import { productionPricingConfig } from "./index";
import { previewAddons } from "./addons";

/**
 * Development-only commercial fixtures.
 *
 * These values are proposed data for visual validation. They are not approved
 * public prices. Production builds must never use this module.
 */
export const previewPlans: readonly PricingPlan[] = [
	{
		...productionPricingConfig.plans[0],
	},
	{
		...productionPricingConfig.plans[1],
		pricing: {
			model: "subscription",
			currency: "EUR",
			monthlyMinor: 900,
			yearlyMinor: 8640,
		},
		priceNote: "Per month, excluding infrastructure.",
		availability: "preview",
		recommended: true,
		primaryAction: {
			label: "Get started →",
			href: "/get-started",
		},
		secondaryAction: {
			label: "Contact sales",
			href: "/contact-sales",
		},
	},
	{
		...productionPricingConfig.plans[2],
	},
];

export const previewPricingConfig: PricingConfig = {
	...productionPricingConfig,
	source: "preview",
	plans: previewPlans,
	addons: previewAddons,
	freeSubdomains: {
		availability: "preview",
		title: "Your first address is on us.",
		description:
			"Give your application a free .notploy.app subdomain and share your project without purchasing a domain name.",
		exampleSubdomain: "my-project.notploy.app",
		benefits: [
			"Free public subdomain",
			"Managed DNS configuration",
			"Automated HTTPS",
			"Self-Hosted compatibility",
			"Custom domain compatibility",
		],
		href: "/products/domains",
	},
};
