import type * as React from "react";

/**
 * Small presentation primitives aligned with the official Notploy website
 * (see `web/apps/website/components/site/home/landing/primitives.tsx`).
 *
 * They only carry visual logic: no data source, permission or business rule.
 * Consumers pass already-resolved values, so the same primitives can render
 * real dashboard data or a website demonstration without knowing the
 * difference.
 */

/** "Label" technical eyebrow, set in mono uppercase. */
export const HomeEyebrow = ({
	label,
	children,
	className,
}: {
	label: string;
	children?: React.ReactNode;
	className?: string;
}) => (
	<div
		className={`flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground ${className ?? ""}`}
	>
		<span aria-hidden="true" className="size-1.5 bg-foreground/70" />
		<span>{label}</span>
		{children}
	</div>
);

export type HomeStatusTone = "neutral" | "healthy" | "warning" | "critical" | "info";

const BADGE_TONES: Record<HomeStatusTone, string> = {
	neutral: "border-border bg-background text-muted-foreground",
	healthy:
		"border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
	warning: "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
	critical: "border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300",
	info: "border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300",
};

/** Compact mono status badge with an optional dot. Never colour-only: the label is required. */
export const HomeStatusBadge = ({
	tone = "neutral",
	dot = true,
	children,
	className,
}: {
	tone?: HomeStatusTone;
	dot?: boolean;
	children: React.ReactNode;
	className?: string;
}) => (
	<span
		className={`inline-flex w-fit flex-none items-center gap-1.5 rounded-full border px-2 py-0.5 font-mono text-[10px] font-medium uppercase tracking-[0.06em] ${BADGE_TONES[tone]} ${className ?? ""}`}
	>
		{dot ? (
			<span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
		) : null}
		{children}
	</span>
);

/** Accessible compact utilization meter, used for CPU, memory and storage. */
export const HomeMeter = ({
	label,
	value,
	detail,
	color = "var(--chart-1)",
}: {
	label: string;
	/** Percentage in `[0, 100]`, or `null` when no sample covers this metric. */
	value: number | null;
	detail?: string;
	color?: string;
}) => {
	const clamped = value === null ? null : Math.max(0, Math.min(100, value));
	return (
		<div className="flex min-w-0 flex-col gap-1.5">
			<div className="flex items-baseline justify-between gap-3 font-mono text-[11px]">
				<span className="text-muted-foreground">{label}</span>
				<span className="tabular-nums text-foreground">
					{clamped === null ? "No sample" : `${clamped.toFixed(1)}%`}
				</span>
			</div>
			<div
				role="meter"
				aria-label={label}
				aria-valuemin={0}
				aria-valuemax={100}
				aria-valuenow={clamped === null ? undefined : Math.round(clamped)}
				aria-valuetext={clamped === null ? "No sample" : `${clamped.toFixed(1)}%`}
				className="h-1.5 overflow-hidden rounded-full bg-muted"
			>
				{clamped !== null ? (
					<div
						className="h-full rounded-full transition-[width] duration-500"
						style={{ width: `${clamped}%`, background: color }}
					/>
				) : null}
			</div>
			{detail ? (
				<p className="truncate font-mono text-[10px] text-muted-foreground">
					{detail}
				</p>
			) : null}
		</div>
	);
};

/** Colour used for each resource identity, matching the website accent choices. */
export const RESOURCE_COLORS = {
	projects: "#a78bfa",
	services: "#2dd4bf",
	deployments: "#60a5fa",
	servers: "#818cf8",
	cpu: "#a78bfa",
	memory: "#60a5fa",
	storage: "#fb923c",
} as const;
