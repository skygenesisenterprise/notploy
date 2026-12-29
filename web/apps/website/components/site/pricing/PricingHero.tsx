import { SiteFrame } from "@/components/site/SiteFrame";
import { Eyebrow } from "@/components/site/home/landing/primitives";

export function PricingHero() {
	return (
		<section className="relative overflow-hidden border-b border-border">
			<div
				aria-hidden="true"
				className="lp-scan pointer-events-none absolute inset-x-0 top-0 h-[420px]"
			/>
			<SiteFrame className="relative flex flex-col items-center gap-5 py-12 text-center sm:py-16 lg:py-20">
				<Eyebrow label="Pricing" accent="#818cf8" />
				<h1 className="lp-fu mx-auto max-w-4xl text-balance font-sans text-[42px] font-medium leading-[1.06] tracking-[-0.04em] text-foreground sm:text-[56px] lg:text-[64px]">
					Simple pricing.
					<br />
					Your infrastructure.
				</h1>
				<p className="lp-fu mx-auto max-w-2xl text-balance text-base leading-relaxed text-muted-foreground sm:text-[18px]">
					Start with our open-source platform, manage your own infrastructure
					or let us operate Notploy for you.
				</p>
			</SiteFrame>
		</section>
	);
}
