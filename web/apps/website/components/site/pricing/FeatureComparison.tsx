import { LandingHeading, LandingSection, SectionBg } from "@/components/site/home/landing/primitives";
import type { PricingFeatureCategory } from "@/lib/content/pricing/types";
import { FeatureAvailabilityCell } from "./FeatureAvailability";

const PLAN_COLUMNS = [
	{ id: "self-hosted", label: "Self-Hosted" },
	{ id: "cloud", label: "Cloud" },
	{ id: "enterprise", label: "Enterprise" },
] as const;

function FeatureCategory({
	category,
}: {
	category: PricingFeatureCategory;
}) {
	return (
		<details open className="group rounded-xl border border-border bg-background">
			<summary className="flex cursor-pointer list-none items-center justify-between gap-4 px-5 py-4 text-base font-medium text-foreground [&::-webkit-details-marker]:hidden">
				{category.title}
				<span
					aria-hidden="true"
					className="font-mono text-lg leading-none text-muted-foreground transition-transform group-open:rotate-45"
				>
					+
				</span>
			</summary>
			<div className="overflow-x-auto border-t border-border">
				<table className="w-full min-w-[680px] border-collapse text-left text-sm">
					<caption className="sr-only">
						{category.title} availability by plan
					</caption>
					<thead>
						<tr className="border-b border-border bg-muted/40">
							<th
								scope="col"
								className="sticky left-0 z-[1] w-56 bg-muted/40 px-5 py-3 text-xs font-medium uppercase tracking-[0.08em] text-muted-foreground"
							>
								Feature
							</th>
							{PLAN_COLUMNS.map((column) => (
								<th
									key={column.id}
									scope="col"
									className="px-5 py-3 text-sm font-semibold text-foreground"
								>
									{column.label}
								</th>
							))}
						</tr>
					</thead>
					<tbody className="divide-y divide-border">
						{category.features.map((feature) => (
							<tr key={feature.id}>
								<th
									scope="row"
									className="sticky left-0 z-[1] bg-background px-5 py-3.5 align-top font-medium text-foreground"
								>
									<span className="block">{feature.label}</span>
									{feature.description ? (
										<span className="mt-0.5 block text-xs font-normal leading-relaxed text-muted-foreground">
											{feature.description}
										</span>
									) : null}
								</th>
								{PLAN_COLUMNS.map((column) => (
									<td
										key={column.id}
										className="px-5 py-3.5 align-top"
									>
										<FeatureAvailabilityCell
											state={feature.availability[column.id]}
										/>
									</td>
								))}
							</tr>
						))}
					</tbody>
				</table>
			</div>
		</details>
	);
}

export function FeatureComparison({
	categories,
}: {
	categories: readonly PricingFeatureCategory[];
}) {
	return (
		<LandingSection
			id="compare"
			ariaLabelledBy="compare-title"
			bg={<SectionBg reverse />}
			className="py-20 sm:py-24"
		>
			<div className="flex flex-col gap-10">
				<LandingHeading
					label="Feature comparison"
					accent="#818cf8"
					title={<span id="compare-title">Compare all features.</span>}
					description="Review platform capabilities and the differences between Self-Hosted, Cloud and Enterprise."
					center
				/>

				<div className="flex flex-col gap-4">
					{categories.map((category) => (
						<FeatureCategory key={category.id} category={category} />
					))}
				</div>

				<p className="mx-auto max-w-3xl text-center text-xs leading-relaxed text-muted-foreground">
					Availability labels show responsibility and commercial terms. Planned
					items are not available for public use yet. Scope for Enterprise
					services is confirmed in a written agreement.
				</p>
			</div>
		</LandingSection>
	);
}
