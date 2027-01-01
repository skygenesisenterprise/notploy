import { links } from "./site";
import { destinationHref } from "@/lib/navigation/resolve";

/**
 * Central, strongly typed footer configuration.
 *
 * Every destination is defined once and validated by tests. Disabled links
 * and empty groups stay in this file for future features, then get filtered
 * before anything renders.
 */

export type FooterTone = "operational" | "warning" | "critical" | "neutral";

export type FooterLink = {
	label: string;
	href: string;
	external?: boolean;
	badge?: string;
	enabled?: boolean;
};

export type FooterGroup = {
	title: string;
	links: FooterLink[];
};

export type FooterColumn = {
	groups: FooterGroup[];
};

export type FooterSocialLink = {
	name: string;
	href?: string;
	icon: "github" | "discord" | "x" | "twitch" | "slack";
};

export type FooterStatusValue =
	| "operational"
	| "degraded_performance"
	| "partial_outage"
	| "major_outage"
	| "under_maintenance"
	| "unknown";

export const footerBrand = {
	name: "Notploy",
	description:
		"Open-source application deployment and infrastructure management platform built for Docker.",
} as const;

export const footerSocials: FooterSocialLink[] = [
	{ name: "GitHub", href: links.github, icon: "github" },
	{ name: "Discord", href: links.discord, icon: "discord" },
	{ name: "X", href: "https://x.com/getnotploy", icon: "x" },
	{ name: "Twitch", icon: "twitch" },
	{ name: "Slack", icon: "slack" },
];

export const footerColumns: FooterColumn[] = [
	{
		groups: [
			{
				title: "Platform",
				links: [
					{ label: "Applications", href: destinationHref("applications") },
					{ label: "Docker Compose", href: destinationHref("docker-compose") },
					{ label: "Databases", href: destinationHref("databases") },
					{ label: "Servers", href: destinationHref("servers") },
					{ label: "Networking", href: destinationHref("networking") },
					{ label: "Monitoring", href: destinationHref("monitoring") },
					{
						label: "Backups",
						href: destinationHref("backups"),
						external: true,
					},
					{ label: "Pricing", href: "/pricing" },
				],
			},
			{
				title: "Notploy",
				links: [
					{ label: "About Notploy", href: "/company/about" },
					{ label: "Deployment options", href: "/#deployments" },
					{ label: "Contact sales", href: "/contact-sales" },
					{ label: "Partners", href: "/company/partners" },
				],
			},
		],
	},
	{
		groups: [
			{
				title: "Solutions",
				links: [
					{ label: "Self-Hosted", href: destinationHref("self-hosted") },
					{ label: "Notploy Cloud", href: destinationHref("cloud") },
					{ label: "For Developers", href: destinationHref("solution-developers") },
					{ label: "For Startups", href: destinationHref("solution-startups") },
					{ label: "For Enterprises", href: destinationHref("solution-enterprise") },
					{
						label: "Free Subdomains",
						href: "/products/domains",
						badge: "Free",
						enabled: false,
					},
				],
			},
			{
				title: "Open Source",
				links: [
					{ label: "GitHub", href: links.github, external: true },
					{ label: "Releases", href: links.releases, external: true },
					{
						label: "Contributing",
						href: `${links.github}/blob/main/.github/CONTRIBUTING.md`,
						external: true,
					},
					{
						label: "Discussions",
						href: `${links.github}/discussions`,
						external: true,
					},
					{ label: "Issues", href: links.issues, external: true },
					{
						label: "Licence",
						href: `${links.github}/blob/main/LICENSE`,
						external: true,
						badge: "Apache-2.0",
					},
				],
			},
		],
	},
	{
		groups: [
			{
				title: "Developers",
				links: [
					{ label: "Documentation", href: links.docs.home, external: true },
					{ label: "Getting started", href: links.docs.core, external: true },
					{
						label: "Installation",
						href: links.docs.installation,
						external: true,
					},
					{ label: "API reference", href: links.docs.api, external: true },
					{ label: "CLI", href: links.docs.cli, external: true },
					{
						label: "GitHub Actions",
						href: links.githubActions,
						external: true,
					},
					{ label: "VS Code extension", href: links.vscode, external: true },
					{ label: "Integrations", href: destinationHref("integration-git-providers"), external: true },
					{ label: "Webhooks", href: links.docs.autoDeploy, external: true },
				],
			},
			{
				title: "Security",
				links: [
					{ label: "Security policy", href: links.security, external: true },
					{
						label: "Report a vulnerability",
						href: "mailto:security@skygenesisenterprise.com",
						external: true,
					},
					{
						label: "Security advisories",
						href: `${links.github}/security/advisories`,
						external: true,
					},
					{ label: "Report abuse", href: "/resources/support" },
				],
			},
		],
	},
	{
		groups: [
			{
				title: "Resources",
				links: [
					{ label: "Blog", href: "/resources/blog" },
					{ label: "Templates", href: links.templates, external: true },
					{ label: "Tutorials", href: "/resources/tutorials" },
					{ label: "Community", href: links.discord, external: true },
					{ label: "Badges", href: "/badges" },
					{ label: "Support", href: "/resources/support" },
				],
			},
			{
				title: "Company",
				links: [
					{ label: "Sky Genesis Enterprise", href: links.skyGenesis, external: true },
					{ label: "Careers", href: "/company/careers" },
					{ label: "Press", href: "/company/newsroom" },
					{ label: "Contact", href: "/company/contact" },
				],
			},
		],
	},
];

export const footerLegalLinks: FooterLink[] = [
	{ label: "Terms of Service", href: "/legal/terms" },
	{ label: "Privacy Policy", href: "/legal/privacy" },
	{ label: "Cookie Policy", href: "/legal/cookies" },
	{ label: "Acceptable Use", href: "/legal/acceptable-use" },
];

export const footerLegal = {
	copyrightHolder: "Sky Genesis Enterprise",
} as const;

export const footerStatus = {
	pageUrl: "https://status.skygenesisenterprise.com",
	endpoint: "https://status.skygenesisenterprise.com/api/v1/pages/notploy/status",
	fallbackLabel: "System Status",
} as const;

const STATUS_META: Record<FooterStatusValue, { label: string; tone: FooterTone }> = {
	operational: { label: "All systems operational", tone: "operational" },
	degraded_performance: { label: "Degraded performance", tone: "warning" },
	partial_outage: { label: "Partial outage", tone: "critical" },
	major_outage: { label: "Major outage", tone: "critical" },
	under_maintenance: { label: "Maintenance", tone: "warning" },
	unknown: { label: footerStatus.fallbackLabel, tone: "neutral" },
};

export function getStatusMeta(status?: string | null): {
	label: string;
	tone: FooterTone;
} {
	if (status && status in STATUS_META) {
		return STATUS_META[status as FooterStatusValue];
	}
	return STATUS_META.unknown;
}

/** Validate a semantic version string from release metadata. */
export function parseReleaseVersion(value: unknown): string | null {
	if (typeof value !== "string") return null;
	const trimmed = value.trim();
	if (!/^v?\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(trimmed)) return null;
	return trimmed.replace(/^v/, "");
}

export function formatFooterRelease(version: string | null): string {
	return version ? `v${version} ↗` : "Latest release ↗";
}

export const footerRelease = {
	latestUrl: `${links.releases}/latest`,
	label: "Latest release",
	applicationPackagePath: "apps/notploy/package.json",
} as const;

/** Remove disabled links and links with no valid destination. */
export function filterFooterLinks(linksToFilter: FooterLink[]): FooterLink[] {
	return linksToFilter.filter(
		(item) =>
			item.enabled !== false &&
			item.label.trim().length > 0 &&
			item.href.trim().length > 0 &&
			item.href.trim() !== "#",
	);
}

/** Remove disabled links, empty groups and empty columns before rendering. */
export function getVisibleFooterColumns(
	columns: FooterColumn[] = footerColumns,
): FooterColumn[] {
	return columns
		.map((column) => ({
			groups: column.groups
				.map((group) => ({
					title: group.title,
					links: filterFooterLinks(group.links),
				}))
				.filter((group) => group.title.trim().length > 0 && group.links.length > 0),
		}))
		.filter((column) => column.groups.length > 0);
}

/** Flatten the visible groups in the order used by the mobile accordion. */
export function getVisibleFooterGroups(
	columns: FooterColumn[] = footerColumns,
): FooterGroup[] {
	return getVisibleFooterColumns(columns).flatMap((column) => column.groups);
}

/** Every visible destination, for route validation in tests. */
export function collectFooterLinks(
	columns: FooterColumn[] = footerColumns,
): FooterLink[] {
	const groups = getVisibleFooterGroups(columns);
	return [
		...groups.flatMap((group) => group.links),
		...footerLegalLinks,
		...footerSocials
			.filter((social): social is FooterSocialLink & { href: string } =>
				Boolean(social.href),
			)
			.map((social) => ({
				label: social.name,
				href: social.href,
				external: true,
			})),
		{
			label: footerStatus.fallbackLabel,
			href: footerStatus.pageUrl,
			external: true,
		},
		{
			label: footerRelease.label,
			href: footerRelease.latestUrl,
			external: true,
		},
	];
}
