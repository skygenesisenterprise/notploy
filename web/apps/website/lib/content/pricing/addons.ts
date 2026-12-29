import type { AdditionalService, SpecialProgram } from "./types";

/** Production addons stay hidden until approved services and prices exist. */
export const productionAddons: readonly AdditionalService[] = [];

/** Development-only fixtures for the optional services layout. */
export const previewAddons: readonly AdditionalService[] = [
	{
		id: "managed-compute",
		name: "Managed compute",
		description:
			"Infrastructure capacity supplied separately from the Notploy control plane.",
		pricingModel: "custom",
		priceLabel: "By agreement",
		availability: "preview",
		href: "/contact-sales",
	},
	{
		id: "managed-backups",
		name: "Managed backups",
		description:
			"Backup operations for the services that you choose to protect.",
		pricingModel: "custom",
		priceLabel: "By agreement",
		availability: "preview",
		href: "/contact-sales",
	},
	{
		id: "extended-monitoring",
		name: "Extended monitoring",
		description:
			"Additional monitoring coverage and operational follow-up.",
		pricingModel: "custom",
		priceLabel: "By agreement",
		availability: "preview",
		href: "/contact-sales",
	},
	{
		id: "priority-support",
		name: "Priority support",
		description:
			"Priority technical assistance under an agreed scope.",
		pricingModel: "custom",
		priceLabel: "By agreement",
		availability: "preview",
		href: "/contact-sales",
	},
];

/** Programmes are hidden until approved eligibility rules and offers exist. */
export const pricingPrograms: readonly SpecialProgram[] = [];
