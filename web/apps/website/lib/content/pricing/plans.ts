import { links } from "@/lib/content/site";
import type { PricingPlan } from "./types";

/**
 * Production commercial configuration.
 *
 * It contains only information that can be stated without an unapproved price.
 * Proposed Cloud prices live in the development preview configuration.
 */
export const productionPlans: readonly PricingPlan[] = [
	{
		id: "self-hosted",
		name: "Self-Hosted",
		eyebrow: "Open source",
		description:
			"Run Notploy on your own infrastructure with full control over your applications, deployments and data.",
		pricing: {
			model: "free",
			currency: "EUR",
			monthlyMinor: 0,
			yearlyMinor: null,
		},
		priceNote: "Free to self-host.",
		availability: "available",
		publicationApproved: true,
		recommended: false,
		features: [
			"Open-source platform",
			"Docker and Docker Compose",
			"Git-based deployments",
			"Application management",
			"Database management",
			"Custom domains",
			"Automatic TLS certificates",
			"Remote server management",
			"Monitoring and logs",
			"Backup configuration",
			"Community support",
		],
		disclaimer:
			"You provide and manage your own infrastructure. Third-party infrastructure and hosting costs remain your responsibility.",
		primaryAction: {
			label: "Install Notploy →",
			href: links.docs.installation,
			external: true,
		},
		secondaryAction: {
			label: "View documentation ↗",
			href: links.docs.home,
			external: true,
		},
	},
	{
		id: "cloud",
		name: "Cloud",
		eyebrow: "Managed platform",
		description:
			"Focus on your applications while we manage your Notploy control plane.",
		pricing: {
			model: "subscription",
			currency: "EUR",
			monthlyMinor: null,
			yearlyMinor: null,
		},
		priceNote: "Pricing coming soon.",
		availability: "planned",
		publicationApproved: false,
		recommended: false,
		features: [
			"Hosted Notploy control plane",
			"Managed platform updates",
			"Platform maintenance",
			"Remote server management",
			"Team collaboration",
			"Platform configuration backups",
			"Standard support",
		],
		disclaimer:
			"Application servers and infrastructure resources are provided separately.",
		primaryAction: {
			label: "Request information →",
			href: "/contact-sales",
		},
		secondaryAction: {
			label: "Explore Cloud",
			href: "/cloud",
		},
	},
	{
		id: "enterprise",
		name: "Enterprise",
		eyebrow: "Custom solutions",
		description:
			"Tailored deployment, integration and support for organizations with advanced requirements.",
		pricing: {
			model: "custom",
			currency: "EUR",
			monthlyMinor: null,
			yearlyMinor: null,
		},
		priceNote: "Custom pricing · scoped in writing.",
		availability: "available",
		publicationApproved: true,
		recommended: false,
		features: [
			"Deployment assistance",
			"Custom infrastructure integration",
			"Dedicated environments",
			"Enterprise identity integration",
			"Advanced configuration assistance",
			"Priority support",
			"Contractual service commitments",
			"Dedicated technical contact",
		],
		disclaimer:
			"Scope, support terms and any service commitments are defined in a written agreement.",
		primaryAction: {
			label: "Contact sales →",
			href: "/contact-sales",
		},
		secondaryAction: {
			label: "Compare deployment models",
			href: "#deployment-models",
		},
	},
];
