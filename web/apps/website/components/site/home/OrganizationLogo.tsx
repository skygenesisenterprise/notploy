import type { OrganizationReference } from "@/lib/types/ecosystem";

export function OrganizationLogo({
	organization,
}: {
	organization: OrganizationReference;
}) {
	const href = organization.caseStudy ?? organization.website;
	const external = href ? /^https?:\/\//.test(href) : false;
	const logo = organization.logo ? (
		<img
			src={organization.logo}
			alt={organization.name}
			width={140}
			height={36}
			className="h-8 w-auto max-w-[180px] object-contain opacity-75 transition-opacity hover:opacity-100 sm:h-9"
			loading="lazy"
			decoding="async"
		/>
	) : (
		<span className="text-lg font-medium tracking-[-0.02em] text-muted-foreground/75 transition-colors hover:text-foreground">
			{organization.name}
		</span>
	);

	return (
		<li className="shrink-0">
			{href ? (
				<a
					href={href}
					target={external ? "_blank" : undefined}
					rel={external ? "noopener noreferrer" : undefined}
					aria-label={organization.name}
					className="inline-flex items-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
				>
					{logo}
				</a>
			) : (
				<span className="inline-flex items-center">{logo}</span>
			)}
		</li>
	);
}
