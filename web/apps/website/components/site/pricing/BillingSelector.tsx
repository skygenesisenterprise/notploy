"use client";

import clsx from "clsx";
import type { KeyboardEvent } from "react";
import type { BillingPeriod } from "@/lib/content/pricing/types";

export function BillingSelector({
	period,
	onChange,
	discountPercent,
}: {
	period: BillingPeriod;
	onChange: (period: BillingPeriod) => void;
	discountPercent: number | null;
}) {
	const options: { value: BillingPeriod; label: string }[] = [
		{ value: "monthly", label: "Monthly" },
		{ value: "yearly", label: "Yearly" },
	];

	const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
		if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
		event.preventDefault();
		const next = period === "monthly" ? "yearly" : "monthly";
		onChange(next);
	};

	return (
		<div className="flex flex-col items-center gap-3">
			<div
				role="radiogroup"
				aria-label="Billing period"
				onKeyDown={onKeyDown}
				className="inline-flex rounded-lg border border-border bg-card/40 p-1"
			>
				{options.map((option) => {
					const selected = period === option.value;
					return (
						<button
							key={option.value}
							type="button"
							role="radio"
							aria-checked={selected}
							tabIndex={selected ? 0 : -1}
							onClick={() => onChange(option.value)}
							className={clsx(
								"inline-flex h-9 items-center gap-1.5 rounded-md px-4 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
								selected
									? "bg-foreground text-background"
									: "text-muted-foreground hover:text-foreground",
							)}
						>
							{option.label}
							{option.value === "yearly" &&
							discountPercent !== null &&
							discountPercent > 0 ? (
								<span
									className={clsx(
										"font-mono text-[10px] uppercase tracking-[0.06em]",
										selected ? "text-background/70" : "text-primary",
									)}
								>
									Save {discountPercent}%
								</span>
							) : null}
						</button>
					);
				})}
			</div>
			{period === "yearly" ? (
				<p className="text-xs text-muted-foreground" aria-live="polite">
					Yearly plans are charged once for the full year.
				</p>
			) : null}
		</div>
	);
}
