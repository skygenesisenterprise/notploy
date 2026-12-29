"use client";

import { useState } from "react";
import { SiteFrame } from "@/components/site/SiteFrame";
import { LandingHeading, SectionBg } from "@/components/site/home/landing/primitives";
import { getAnnualDiscountPercent } from "@/lib/domain/pricing";
import { showsBillingSelector } from "@/lib/content/pricing/index";
import type { BillingPeriod, PricingPlan } from "@/lib/content/pricing/types";
import { BillingSelector } from "./BillingSelector";
import { PricingCard } from "./PricingCard";

export function PricingExperience({
	plans,
	source,
}: {
	plans: readonly PricingPlan[];
	source: "production" | "preview";
}) {
	const [period, setPeriod] = useState<BillingPeriod>("monthly");
	const discountPercent = plans.reduce<number | null>((best, plan) => {
		const discount = getAnnualDiscountPercent(
			plan.pricing.monthlyMinor,
			plan.pricing.yearlyMinor,
		);
		if (discount === null) return best;
		return best === null ? discount : Math.max(best, discount);
	}, null);
	const showSelector = showsBillingSelector(plans);
	const columns =
		plans.length === 1
			? "mx-auto max-w-md grid-cols-1"
			: plans.length === 2
				? "mx-auto max-w-4xl grid-cols-1 md:grid-cols-2"
				: "grid-cols-1 lg:grid-cols-3";

	return (
		<section
			id="plans"
			aria-labelledby="plans-title"
			className="relative scroll-mt-20 overflow-hidden border-b border-border py-14 sm:py-20"
		>
			<SectionBg />
			<SiteFrame className="relative z-[1] flex flex-col gap-8">
				<div className="flex flex-col items-center gap-5 text-center">
					<LandingHeading
						label="Plans"
						accent="#818cf8"
						title={<span id="plans-title">Choose how you run Notploy.</span>}
						description="Start with the open-source platform, add a managed control plane or ask for a tailored Enterprise engagement."
						center
					/>
					{source === "preview" ? (
						<p className="rounded-md border border-primary/30 bg-primary/10 px-3 py-1.5 font-mono text-[11px] uppercase tracking-[0.08em] text-primary">
							Development preview · proposed pricing, not published
						</p>
					) : null}
					{showSelector ? (
						<BillingSelector
							period={period}
							onChange={setPeriod}
							discountPercent={discountPercent}
						/>
					) : null}
				</div>

				<div className={`grid items-stretch gap-5 ${columns}`}>
					{plans.map((plan) => (
						<PricingCard key={plan.id} plan={plan} period={period} />
					))}
				</div>

				<p className="mx-auto max-w-3xl text-center text-xs leading-relaxed text-muted-foreground">
					Self-Hosted is free and runs on infrastructure that you manage.
					Cloud covers the managed Notploy control plane only. Application
					servers, storage and other infrastructure resources are provided and
					billed separately unless a written agreement states otherwise.
				</p>
			</SiteFrame>
		</section>
	);
}
