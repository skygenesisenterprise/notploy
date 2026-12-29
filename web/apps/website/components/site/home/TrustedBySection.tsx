import { SiteFrame } from "@/components/site/SiteFrame";
import { Marquee } from "@/components/site/shared/Marquee";
import { getVisibleOrganizations, organizations } from "@/lib/content/customers";
import type { OrganizationReference } from "@/lib/types/ecosystem";
import { OrganizationLogo } from "./OrganizationLogo";
import { Eyebrow } from "./landing/primitives";

export async function TrustedBySection({
	items,
}: {
	items?: OrganizationReference[];
} = {}) {
	let source = items;
	if (!source) {
		source =
			process.env.NODE_ENV === "development"
				? (await import("@/lib/content/ecosystem-fixtures")).organizationFixtures
				: organizations;
	}
	const visible = getVisibleOrganizations(source);
	if (visible.length === 0) return null;

	return (
		<section
			id="trusted-by"
			aria-labelledby="trusted-by-title"
			className="relative scroll-mt-20 overflow-hidden border-t border-border py-16 sm:py-20"
		>
			<SiteFrame className="flex flex-col items-center gap-8 text-center">
				<div className="flex max-w-2xl flex-col items-center gap-3">
					<Eyebrow label="Trusted by" accent="var(--foreground)" className="justify-center" />
					<h2
						id="trusted-by-title"
						className="text-balance font-sans text-2xl font-medium tracking-[-0.03em] text-foreground sm:text-3xl"
					>
						Trusted by developers and organizations.
					</h2>
					<p className="text-sm leading-relaxed text-muted-foreground">
						From independent developers to growing organizations, discover the
						teams using Notploy.
					</p>
				</div>

				<Marquee
					direction="left"
					speed={15}
					gap={80}
					pauseOnHover
					pauseOnFocus
					showControls
					fadeEdges
					alwaysAnimate
					ariaLabel="Organizations using Notploy"
					controlsLabel="organization logos"
				>
					{visible.map((organization) => (
						<OrganizationLogo key={organization.id} organization={organization} />
					))}
				</Marquee>
			</SiteFrame>
		</section>
	);
}
