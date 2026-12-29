import { Link } from "@notploy/react";
import { SiteFrame } from "@/components/site/SiteFrame";

export function PricingCTA() {
	return (
		<section
			id="get-started"
			aria-labelledby="pricing-cta-title"
			className="lp-cta relative scroll-mt-20 overflow-hidden border-t border-border py-24 sm:py-28"
		>
			<SiteFrame className="relative z-[2] mx-auto flex max-w-3xl flex-col items-center gap-6 text-center">
				<h2
					id="pricing-cta-title"
					className="text-balance font-sans text-4xl font-medium tracking-[-0.045em] text-foreground sm:text-5xl sm:leading-[1.04]"
				>
					Ready to deploy?
				</h2>
				<p className="max-w-2xl text-balance text-base leading-relaxed text-muted-foreground sm:text-lg">
					Start with the open-source platform or find the right deployment
					model for your team.
				</p>
				<div className="mt-1 flex flex-col items-center gap-3 sm:flex-row">
					<Link
						href="/get-started"
						variant="plain"
						className="group inline-flex h-11 items-center gap-1.5 rounded-lg bg-foreground px-5 text-sm font-semibold text-background no-underline transition-colors hover:bg-foreground/85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
					>
						Get started
						<span
							aria-hidden="true"
							className="transition-transform duration-200 group-hover:translate-x-0.5"
						>
							→
						</span>
					</Link>
					<Link
						href="/contact-sales"
						variant="plain"
						className="inline-flex h-11 items-center rounded-lg border border-border px-5 text-sm font-medium text-foreground no-underline transition-colors hover:border-foreground/25 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
					>
						Contact sales
					</Link>
				</div>
			</SiteFrame>
		</section>
	);
}
