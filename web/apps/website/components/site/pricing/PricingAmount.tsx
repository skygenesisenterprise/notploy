import {
	formatMoneyMinor,
	getAnnualDiscountPercent,
	getYearlyMonthlyEquivalentMinor,
} from "@/lib/domain/pricing";
import type { BillingPeriod, PricingPlan } from "@/lib/content/pricing/types";

export function getPlanDiscountPercent(plan: PricingPlan): number | null {
	return getAnnualDiscountPercent(
		plan.pricing.monthlyMinor,
		plan.pricing.yearlyMinor,
	);
}

export function PricingAmount({
	plan,
	period,
}: {
	plan: PricingPlan;
	period: BillingPeriod;
}) {
	const { pricing } = plan;
	const currency = pricing.currency;
	const monthly = pricing.monthlyMinor;
	const yearly = pricing.yearlyMinor;

	if (pricing.model === "free" && monthly === 0) {
		return (
			<div className="flex min-h-[96px] flex-col justify-start">
				<p className="font-sans text-[50px] font-medium leading-none tracking-[-0.04em] text-foreground">
					{formatMoneyMinor(0, currency)}
				</p>
				<p className="mt-2 text-sm text-muted-foreground">{plan.priceNote}</p>
			</div>
		);
	}

	if (pricing.model === "custom") {
		return (
			<div className="flex min-h-[96px] flex-col justify-start">
				<p className="font-sans text-[36px] font-medium leading-[1.1] tracking-[-0.035em] text-foreground sm:text-[40px]">
					Custom pricing
				</p>
				<p className="mt-2 text-sm text-muted-foreground">{plan.priceNote}</p>
			</div>
		);
	}

	if (monthly === null) {
		return (
			<div className="flex min-h-[96px] flex-col justify-start">
				<p className="font-sans text-[32px] font-medium leading-[1.1] tracking-[-0.03em] text-foreground">
					Pricing coming soon.
				</p>
				<p className="mt-2 text-sm text-muted-foreground">{plan.priceNote}</p>
			</div>
		);
	}

	if (period === "yearly" && yearly !== null) {
		const monthlyEquivalent = getYearlyMonthlyEquivalentMinor(yearly);
		const discount = getAnnualDiscountPercent(monthly, yearly);
		return (
			<div className="flex min-h-[96px] flex-col justify-start">
				<div className="flex flex-wrap items-baseline gap-x-2">
					<p className="font-sans text-[50px] font-medium leading-none tracking-[-0.04em] text-foreground">
						{formatMoneyMinor(yearly, currency)}
					</p>
					<span className="text-sm text-muted-foreground">/ year</span>
				</div>
				<p className="mt-2 text-sm text-muted-foreground">
					{monthlyEquivalent !== null
						? `${formatMoneyMinor(monthlyEquivalent, currency)} / month equivalent`
						: null}
					{monthlyEquivalent !== null ? " · " : null}
					Billed annually
					{discount !== null && discount > 0 ? ` · Save ${discount}%` : null}
				</p>
				<p className="mt-1 text-xs text-muted-foreground">{plan.priceNote}</p>
			</div>
		);
	}

	return (
		<div className="flex min-h-[96px] flex-col justify-start">
			<div className="flex flex-wrap items-baseline gap-x-2">
				<p className="font-sans text-[50px] font-medium leading-none tracking-[-0.04em] text-foreground">
					{formatMoneyMinor(monthly, currency)}
				</p>
				<span className="text-sm text-muted-foreground">/ month</span>
			</div>
			<p className="mt-2 text-sm text-muted-foreground">{plan.priceNote}</p>
		</div>
	);
}
