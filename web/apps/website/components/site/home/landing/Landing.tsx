import clsx from "clsx";
import type { ReactNode } from "react";
import type { HomePoint } from "@/lib/content/home";

/**
 * Shared layout primitives for the homepage, aligned with Dokploy's display
 * approach: bordered sections, centered 1200px rail, mono eyebrows, split
 * text/visual layout and 2x2 point grids. Colours remain Notploy tokens.
 */

export function SectionBackground({ className }: { className?: string }) {
	return (
		<div aria-hidden="true" className={clsx("pointer-events-none absolute inset-0", className)}>
			<div className="lp-dots absolute inset-0 opacity-40" />
			<div className="absolute inset-0 bg-[radial-gradient(ellipse_60%_60%_at_50%_0%,color-mix(in_oklab,var(--primary)_6%,transparent),transparent_70%)]" />
		</div>
	);
}

export function Eyebrow({
	label,
	index,
	className,
}: {
	label: string;
	index?: string;
	className?: string;
}) {
	return (
		<p
			className={clsx(
				"flex items-center gap-3 font-mono text-[11px] uppercase tracking-[0.14em] text-muted-foreground sm:text-xs",
				className,
			)}
		>
			{index ? (
				<>
					<span className="text-foreground">{index}</span>
					<span aria-hidden="true" className="h-px w-4 bg-muted-foreground/50" />
				</>
			) : (
				<span aria-hidden="true" className="size-1.5 bg-foreground" />
			)}
			{label}
		</p>
	);
}

export function SectionHeading({
	eyebrow,
	index,
	title,
	description,
	center,
	children,
}: {
	eyebrow: string;
	index?: string;
	title: ReactNode;
	description?: ReactNode;
	center?: boolean;
	children?: ReactNode;
}) {
	return (
		<div
			className={clsx(
				"flex flex-col gap-4",
				center ? "mx-auto max-w-3xl items-center text-center" : "max-w-xl",
			)}
		>
			<Eyebrow label={eyebrow} index={index} />
			<h2 className="text-balance font-sans text-3xl font-medium leading-[1.05] tracking-[-0.04em] text-foreground sm:text-4xl lg:text-[52px]">
				{title}
			</h2>
			{description ? (
				<p
					className={clsx(
						"text-pretty text-base leading-relaxed text-muted-foreground sm:text-lg",
						center && "mx-auto",
					)}
				>
					{description}
				</p>
			) : null}
			{children}
		</div>
	);
}

export function LandingSection({
	id,
	children,
	background = true,
	className,
	ariaLabelledBy,
}: {
	id?: string;
	children: ReactNode;
	background?: boolean;
	className?: string;
	ariaLabelledBy?: string;
}) {
	return (
		<section
			id={id}
			aria-labelledby={ariaLabelledBy}
			className={clsx("relative overflow-hidden border-t border-border", className)}
		>
			{background ? <SectionBackground /> : null}
			<div className="relative z-[1] mx-auto w-full max-w-[1240px] px-5 py-20 sm:px-8 sm:py-28">
				{children}
			</div>
		</section>
	);
}

export function PointsGrid({ points, className }: { points: readonly HomePoint[]; className?: string }) {
	return (
		<div className={clsx("mt-6 grid grid-cols-1 gap-x-6 gap-y-5 sm:grid-cols-2", className)}>
			{points.map((point) => (
				<div key={point.title}>
					<h3 className="font-sans text-[15px] font-semibold tracking-[-0.01em] text-foreground">
						{point.title}
					</h3>
					<p className="mt-1 text-sm leading-relaxed text-muted-foreground">{point.description}</p>
				</div>
			))}
		</div>
	);
}

export function SplitSection({
	id,
	eyebrow,
	index,
	title,
	description,
	points,
	footer,
	visual,
	reverse,
	ariaLabelledBy,
	className,
}: {
	id?: string;
	eyebrow: string;
	index?: string;
	title: ReactNode;
	description: string;
	points: readonly HomePoint[];
	footer?: ReactNode;
	visual: ReactNode;
	reverse?: boolean;
	ariaLabelledBy?: string;
	className?: string;
}) {
	return (
		<LandingSection id={id} ariaLabelledBy={ariaLabelledBy} className={className}>
			<div className="grid items-center gap-12 lg:grid-cols-2 lg:gap-16">
				<div className={clsx("min-w-0", reverse && "lg:order-2")}>
					<SectionHeading eyebrow={eyebrow} index={index} title={title} description={description} />
					<PointsGrid points={points} />
					{footer ? <div className="mt-6">{footer}</div> : null}
				</div>
				<div className={clsx("min-w-0", reverse && "lg:order-1")}>{visual}</div>
			</div>
		</LandingSection>
	);
}

/** Dark window frame used around terminal, code and dashboard panels. */
export function Panel({
	children,
	className,
}: {
	children: ReactNode;
	className?: string;
}) {
	return (
		<div
			className={clsx(
				"overflow-hidden rounded-xl border border-border bg-card shadow-[0_30px_80px_-40px_rgba(0,0,0,0.8)]",
				className,
			)}
		>
			{children}
		</div>
	);
}

export function PanelHeader({
	title,
	badge,
	right,
}: {
	title: ReactNode;
	badge?: string;
	right?: ReactNode;
}) {
	return (
		<div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
			<span className="truncate text-sm font-medium text-foreground">{title}</span>
			<div className="flex shrink-0 items-center gap-2">
				{badge ? (
					<span className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground">
						<span className="size-1.5 rounded-full bg-foreground" aria-hidden="true" />
						{badge}
					</span>
				) : null}
				{right}
			</div>
		</div>
	);
}

/** Rectangular mono tab button, used for in-panel switches. */
export function PanelTab({
	active,
	onClick,
	children,
	className,
}: {
	active: boolean;
	onClick: () => void;
	children: ReactNode;
	className?: string;
}) {
	return (
		<button
			type="button"
			aria-pressed={active}
			onClick={onClick}
			className={clsx(
				"h-7 px-2.5 font-mono text-[11px] tracking-[0.04em] transition-colors focus-visible:ring-2 focus-visible:ring-ring",
				active
					? "bg-primary text-primary-foreground"
					: "text-muted-foreground hover:text-foreground",
				className,
			)}
		>
			{children}
		</button>
	);
}

export function CheckLink({
	href,
	label,
	external = true,
}: {
	href: string;
	label: string;
	external?: boolean;
}) {
	return (
		<a
			href={href}
			target={external ? "_blank" : undefined}
			rel={external ? "noreferrer" : undefined}
			className="inline-flex items-center gap-1.5 text-sm font-medium text-foreground underline-offset-4 transition-colors hover:text-primary hover:underline"
		>
			{label}
			<span aria-hidden="true">→</span>
		</a>
	);
}
