"use client";

import clsx from "clsx";
import type { ReactNode } from "react";
import type { ServiceStatus } from "@/lib/demos/types";

export function DemoNode({
	name,
	technology,
	icon,
	selected,
	active,
	status,
	onSelect,
	className,
	style,
}: {
	name: string;
	technology: string;
	icon?: ReactNode;
	selected?: boolean;
	active?: boolean;
	status?: ServiceStatus | "connected";
	onSelect?: () => void;
	className?: string;
	style?: React.CSSProperties;
}) {
	const statusColor =
		status === "failed"
			? "bg-red-400"
			: status === "building" || status === "deploying"
				? "bg-amber-400"
				: status === "stopped"
					? "bg-muted-foreground"
					: "bg-emerald-400";
	const inner = (
		<>
			<span className="flex size-7 flex-none items-center justify-center rounded-md border border-border bg-background text-muted-foreground">
				{icon ?? <span className="size-2 rounded-full bg-current" />}
			</span>
			<span className="min-w-0 flex-1">
				<span className="flex items-center gap-1.5">
					<span className="truncate text-[11.5px] font-medium leading-tight text-foreground">
						{name}
					</span>
					{status ? (
						<span
							aria-label={`Status: ${status}`}
							role="img"
							className={clsx("size-1.5 flex-none rounded-full", statusColor, (status === "building" || status === "deploying") && "lp-pulse motion-reduce:animate-none")}
						/>
					) : null}
				</span>
				<span className="block truncate font-mono text-[10px] leading-tight text-muted-foreground">
					{technology}
				</span>
			</span>
		</>
	);
	const classes = clsx(
		"group flex items-center gap-2 rounded-lg border bg-card px-2.5 py-2 text-left shadow-sm transition-all",
		selected
			? "border-violet-400/80 ring-1 ring-violet-400/50"
			: "border-border",
		onSelect && "hover:border-foreground/30 focus-visible:ring-2 focus-visible:ring-ring",
		active && "border-violet-400 shadow-[0_0_0_3px_rgba(167,139,250,0.16)]",
		className,
	);
	if (!onSelect) {
		return (
			<div className={classes} style={style}>
				{inner}
			</div>
		);
	}
	return (
		<button
			type="button"
			onClick={onSelect}
			aria-pressed={selected}
			className={classes}
			style={style}
		>
			{inner}
		</button>
	);
}

export function DemoConnection({
	d,
	tone = "deploy",
	animated = false,
}: {
	d: string;
	tone?: "deploy" | "traffic";
	animated?: boolean;
}) {
	return (
		<path
			d={d}
			fill="none"
			stroke={tone === "deploy" ? "#a78bfa" : "#60a5fa"}
			strokeOpacity={animated ? 0.95 : 0.4}
			strokeWidth={animated ? 1.8 : 1.2}
			strokeDasharray={tone === "deploy" ? "5 5" : undefined}
			className={clsx(animated && "demo-flow motion-reduce:animate-none")}
			vectorEffect="non-scaling-stroke"
		/>
	);
}
