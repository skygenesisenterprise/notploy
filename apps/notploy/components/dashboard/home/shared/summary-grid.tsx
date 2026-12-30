import { CircleNotch } from "@phosphor-icons/react";
import Link from "next/link";
import { Card, CardContent } from "@/components/ui/card";
import {
	displayMetricValue,
	HOME_TONES,
	metricStateLabel,
} from "../home-state";
import type { HomeMetric, MetricState } from "../types";

const StateCaption = ({ state }: { state: MetricState }) => {
	if (state === "loading") {
		return (
			<span className="inline-flex items-center gap-1.5">
				<CircleNotch className="size-3 animate-spin" aria-hidden />
				{metricStateLabel(state)}
			</span>
		);
	}
	if (state === "available") return null;
	return <span>{metricStateLabel(state)}</span>;
};

const MetricCard = ({ metric }: { metric: HomeMetric }) => {
	const tone = HOME_TONES[metric.tone ?? "neutral"];
	const Icon = metric.icon;
	const isResolved = metric.state === "available";

	const body = (
		<CardContent className="flex h-full flex-col gap-3 p-4 sm:p-5">
			<div className="flex items-start justify-between gap-3">
				<p className="font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
					{metric.label}
				</p>
				{Icon && (
					<span className={`inline-flex size-7 items-center justify-center rounded-md border border-border bg-background ${tone.text}`}>
						<Icon className="size-3.5" aria-hidden />
					</span>
				)}
			</div>
			<p
				className={`text-[30px] font-medium leading-none tracking-[-0.03em] tabular-nums ${
					isResolved ? "text-foreground" : "text-[20px] text-muted-foreground"
				}`}
			>
				{displayMetricValue(metric)}
			</p>
			<p className="flex min-w-0 items-center gap-2 truncate text-[11px] text-muted-foreground">
				{metric.description && <span>{metric.description}</span>}
				{metric.state !== "available" && (
					<span className="font-medium">
						<StateCaption state={metric.state} />
					</span>
				)}
			</p>
		</CardContent>
	);

	return (
		<Card
			className={`min-w-0 gap-0 overflow-hidden py-0 ${
				metric.href
					? "transition-colors hover:border-foreground/20 focus-within:ring-2 focus-within:ring-ring"
					: ""
			}`}
		>
			{metric.href ? (
				<Link href={metric.href} className="block h-full">
					{body}
				</Link>
			) : (
				body
			)}
		</Card>
	);
};

/** A few summary indicators, one card each. */
export const SummaryGrid = ({
	metrics,
	ariaLabel,
}: {
	metrics: HomeMetric[];
	ariaLabel: string;
}) => (
	<section
		aria-label={ariaLabel}
		className="grid grid-cols-2 gap-3 xl:grid-cols-4"
	>
		{metrics.map((metric) => (
			<MetricCard key={metric.id} metric={metric} />
		))}
	</section>
);
