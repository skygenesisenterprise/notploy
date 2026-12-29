import { Link } from "@notploy/react";
import { Check } from "lucide-react";
import clsx from "clsx";
import type {
	BillingPeriod,
	PlanAction,
	PricingPlan,
} from "@/lib/content/pricing/types";
import { PricingAmount } from "./PricingAmount";

function ActionLink({
	action,
	variant,
}: {
	action: PlanAction;
	variant: "primary" | "recommended" | "secondary";
}) {
	return (
		<Link
			href={action.href}
			variant="plain"
			target={action.external ? "_blank" : undefined}
			rel={action.external ? "noopener noreferrer" : undefined}
			className={clsx(
				"inline-flex h-11 w-full items-center justify-center rounded-lg px-4 text-sm font-medium no-underline transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
				variant === "primary" &&
					"bg-foreground text-background hover:bg-foreground/85",
				variant === "recommended" &&
					"bg-primary text-primary-foreground hover:bg-primary/90",
				variant === "secondary" &&
					"border border-border bg-transparent text-foreground hover:border-foreground/25 hover:bg-muted",
			)}
		>
			{action.label}
		</Link>
	);
}

export function PricingCard({
	plan,
	period,
}: {
	plan: PricingPlan;
	period: BillingPeriod;
}) {
	const recommended = plan.recommended && plan.availability !== "planned";

	return (
		<article
			aria-labelledby={`plan-${plan.id}-title`}
			className={clsx(
				"relative flex h-full flex-col rounded-xl border bg-background p-7 sm:p-8",
				recommended
					? "border-primary/50"
					: "border-border",
			)}
		>
			<div className="flex min-h-[24px] items-center justify-between gap-3">
				<p className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
					{plan.eyebrow}
				</p>
				{recommended ? (
					<span className="rounded-full border border-primary/35 bg-primary/10 px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.08em] text-primary">
						Recommended
					</span>
				) : null}
			</div>

			<h3
				id={`plan-${plan.id}-title`}
				className="mt-3 font-sans text-[24px] font-medium leading-tight tracking-[-0.03em] text-foreground"
			>
				{plan.name}
			</h3>
			<p className="mt-2 min-h-[72px] text-[15px] leading-relaxed text-muted-foreground">
				{plan.description}
			</p>

			<div className="mt-5 border-t border-border pt-5">
				<PricingAmount plan={plan} period={period} />
			</div>

			<div className="mt-6 flex flex-col gap-2.5">
				<ActionLink
					action={plan.primaryAction}
					variant={recommended ? "recommended" : "primary"}
				/>
				{plan.secondaryAction ? (
					<ActionLink action={plan.secondaryAction} variant="secondary" />
				) : null}
			</div>

			<ul className="mt-6 flex flex-1 flex-col gap-2.5 border-t border-border pt-6">
				{plan.features.map((feature) => (
					<li
						key={feature}
						className="flex gap-2.5 text-sm leading-relaxed text-foreground"
					>
						<Check
							aria-hidden="true"
							className={clsx(
								"mt-0.5 size-4 shrink-0",
								recommended ? "text-primary" : "text-muted-foreground",
							)}
						/>
						<span>{feature}</span>
					</li>
				))}
			</ul>

			{plan.disclaimer ? (
				<p className="mt-6 border-t border-border pt-4 text-xs leading-relaxed text-muted-foreground">
					{plan.disclaimer}
				</p>
			) : null}
		</article>
	);
}
