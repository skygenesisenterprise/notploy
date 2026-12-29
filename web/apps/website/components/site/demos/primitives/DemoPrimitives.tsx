import clsx from "clsx";
import type { ReactNode } from "react";
import type { DeploymentStatus, ServiceStatus } from "@/lib/demos/types";

export function DemoFrame({
	children,
	className,
	toolbar,
}: {
	children: ReactNode;
	className?: string;
	toolbar?: ReactNode;
}) {
	return (
		<div
			className={clsx(
				"overflow-hidden rounded-xl border border-border bg-card shadow-[0_32px_100px_-48px_rgba(0,0,0,0.9)]",
				className,
			)}
		>
			{toolbar ? <div className="border-b border-border">{toolbar}</div> : null}
			{children}
		</div>
	);
}

type BadgeTone = "neutral" | "success" | "warning" | "error" | "info" | "violet";

const TONE_CLASSES: Record<BadgeTone, string> = {
	neutral: "border-border bg-background text-muted-foreground",
	success: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
	warning: "border-amber-500/30 bg-amber-500/10 text-amber-300",
	error: "border-red-500/30 bg-red-500/10 text-red-300",
	info: "border-sky-500/30 bg-sky-500/10 text-sky-300",
	violet: "border-violet-500/30 bg-violet-500/10 text-violet-300",
};

export function DemoBadge({
	children,
	tone = "neutral",
	dot = false,
	className,
}: {
	children: ReactNode;
	tone?: BadgeTone;
	dot?: boolean;
	className?: string;
}) {
	return (
		<span
			className={clsx(
				"inline-flex w-fit flex-none items-center gap-1.5 rounded-full border px-2 py-0.5 font-mono text-[10px] font-medium uppercase tracking-[0.06em]",
				TONE_CLASSES[tone],
				className,
			)}
		>
			{dot ? (
				<span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
			) : null}
			{children}
		</span>
	);
}

export function serviceStatusTone(status: ServiceStatus): BadgeTone {
	switch (status) {
		case "running":
			return "success";
		case "building":
		case "deploying":
			return "warning";
		case "failed":
			return "error";
		default:
			return "neutral";
	}
}

export function deploymentStatusTone(status: DeploymentStatus): BadgeTone {
	switch (status) {
		case "successful":
		case "running":
			return "success";
		case "building":
		case "deploying":
		case "queued":
			return "warning";
		case "failed":
			return "error";
	}
}

export function DemoStatus({ children, tone = "neutral" }: { children: ReactNode; tone?: BadgeTone }) {
	return (
		<span className={clsx("inline-flex items-center gap-1.5 font-mono text-[11px]", TONE_CLASSES[tone], "border-0 bg-transparent px-0 uppercase tracking-[0.06em]")}>
			<span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
			{children}
		</span>
	);
}

export function DemoMetric({
	label,
	value,
	percent,
	color = "var(--chart-1, #a78bfa)",
}: {
	label: string;
	value: string;
	percent: number;
	color?: string;
}) {
	const clamped = Math.max(0, Math.min(100, percent));
	return (
		<div className="flex flex-col gap-1.5">
			<div className="flex items-baseline justify-between gap-3 font-mono text-[11px]">
				<span className="text-muted-foreground">{label}</span>
				<span className="tabular-nums text-foreground">{value}</span>
			</div>
			<div
				role="meter"
				aria-label={label}
				aria-valuemin={0}
				aria-valuemax={100}
				aria-valuenow={Math.round(clamped)}
				className="h-1.5 overflow-hidden rounded-full bg-muted"
			>
				<div
					className="h-full rounded-full transition-[width] duration-500"
					style={{ width: `${clamped}%`, background: color }}
				/>
			</div>
		</div>
	);
}

export function DemoCodeBlock({
	code,
	label,
	copyAction,
}: {
	code: string;
	label?: string;
	copyAction?: ReactNode;
}) {
	return (
		<div className="overflow-hidden rounded-lg border border-border bg-background">
			{(label || copyAction) && (
				<div className="flex items-center justify-between gap-3 border-b border-border px-3 py-2">
					{label ? <span className="font-mono text-[11px] text-muted-foreground">{label}</span> : <span />}
					{copyAction}
				</div>
			)}
			<pre className="overflow-x-auto p-3 font-mono text-[11.5px] leading-[1.7] text-foreground">
				<code>{code}</code>
			</pre>
		</div>
	);
}
