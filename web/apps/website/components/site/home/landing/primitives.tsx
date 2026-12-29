import clsx from "clsx";
import type { CSSProperties, ReactNode } from "react";
import { SiteFrame } from "@/components/site/SiteFrame";

type Pattern = "dots" | "grid" | "diag" | "hl";

/**
 * Section background: faint moving scan lines under a slow spotlight, exactly
 * like the Dokploy landing system. Colours stay in Notploy tokens.
 */
export function SectionBg({
	reverse,
	beam,
}: {
	pattern?: Pattern;
	accent?: string;
	reverse?: boolean;
	beam?: boolean;
}) {
	return (
		<div aria-hidden="true" className="pointer-events-none absolute inset-0 z-0">
			<div className={clsx("lp-lines absolute inset-0", reverse && "lp-lines-r")} />
			{beam ? <div className="lp-beam" /> : null}
		</div>
	);
}

/** "01 — Label" mono eyebrow. */
export function Eyebrow({
	index,
	label,
	accent,
	className,
}: {
	index?: string;
	label: string;
	accent: string;
	className?: string;
}) {
	return (
		<div
			className={clsx(
				"flex items-center gap-3 font-mono text-xs uppercase tracking-[0.14em] text-muted-foreground",
				className,
			)}
		>
			{index ? (
				<>
					<span style={{ color: accent }}>{index}</span>
					<span aria-hidden="true" className="h-px w-4 bg-muted-foreground/50" />
				</>
			) : (
				<span aria-hidden="true" className="size-1.5" style={{ background: accent }} />
			)}
			{label}
		</div>
	);
}

export function LandingHeading({
	index,
	label,
	accent,
	title,
	description,
	center,
	children,
}: {
	index?: string;
	label: string;
	accent: string;
	title: ReactNode;
	description?: ReactNode;
	center?: boolean;
	children?: ReactNode;
}) {
	return (
		<div
			className={clsx(
				"flex flex-col gap-5",
				center ? "mx-auto max-w-3xl items-center text-center" : "max-w-2xl",
			)}
		>
			<Eyebrow index={index} label={label} accent={accent} />
			<h2 className="text-balance font-sans text-4xl font-medium leading-[1.05] tracking-[-0.04em] text-foreground sm:text-5xl">
				{title}
			</h2>
			{description ? (
				<p className="text-pretty text-lg leading-relaxed text-muted-foreground">
					{description}
				</p>
			) : null}
			{children}
		</div>
	);
}

/** Bordered landing section with optional pattern. */
export function LandingSection({
	id,
	children,
	bg,
	className,
	ariaLabel,
	ariaLabelledBy,
}: {
	id?: string;
	children: ReactNode;
	bg?: ReactNode;
	className?: string;
	ariaLabel?: string;
	ariaLabelledBy?: string;
}) {
	return (
		<section
			id={id}
			aria-label={ariaLabel}
			aria-labelledby={ariaLabelledBy}
			className={clsx(
				"relative scroll-mt-20 overflow-hidden border-t border-border py-24 sm:py-32",
				className,
			)}
		>
			{bg}
			<SiteFrame className="relative z-[1]">{children}</SiteFrame>
		</section>
	);
}

export function Split({
	id,
	accent,
	bg,
	reverse,
	text,
	visual,
}: {
	id?: string;
	accent: string;
	bg: ReactNode;
	reverse?: boolean;
	text: ReactNode;
	visual: ReactNode;
}) {
	return (
		<section
			id={id}
			className="relative scroll-mt-20 overflow-hidden border-t border-border py-24 sm:py-28"
			style={{ "--a": accent } as CSSProperties}
		>
			{bg}
			<SiteFrame className="relative z-[1] grid items-center gap-16 lg:grid-cols-2">
				<div className={clsx("min-w-0", reverse && "lg:order-2")}>{text}</div>
				<div className={clsx("min-w-0", reverse && "lg:order-1")}>{visual}</div>
			</SiteFrame>
		</section>
	);
}

export function SplitText({
	label,
	accent,
	title,
	description,
	points,
	footer,
}: {
	label: string;
	accent: string;
	title: ReactNode;
	description: string;
	points: [string, string][];
	footer?: ReactNode;
}) {
	return (
		<div className="flex flex-col gap-5">
			<Eyebrow label={label} accent={accent} />
			<h2 className="text-balance font-sans text-4xl font-medium leading-[1.05] tracking-[-0.045em] text-foreground sm:text-[52px]">
				{title}
			</h2>
			<p className="max-w-[480px] text-lg leading-relaxed text-muted-foreground">
				{description}
			</p>
			<div className="mt-3 grid grid-cols-1 gap-6 sm:grid-cols-2">
				{points.map(([t, d]) => (
					<div key={t}>
						<div className="text-[15px] font-semibold text-foreground">{t}</div>
						<div className="mt-1 text-sm leading-normal text-muted-foreground">{d}</div>
					</div>
				))}
			</div>
			{footer}
		</div>
	);
}

export function PanelHeader({
	title,
	badge,
	live,
}: {
	title: ReactNode;
	badge: string;
	live?: boolean;
}) {
	const accent = "var(--a, var(--foreground))";
	return (
		<div className="flex items-center justify-between gap-3 border-b border-border px-[18px] py-3.5">
			<span className="truncate text-sm font-medium text-foreground">{title}</span>
			<span className="inline-flex flex-none items-center gap-1.5 font-mono text-[11px] uppercase tracking-[0.08em] text-muted-foreground">
				<span
					className={clsx("size-1.5 rounded-full", live && "lp-pulse")}
					style={{ background: live ? "#00c950" : accent }}
				/>
				{badge}
			</span>
		</div>
	);
}
