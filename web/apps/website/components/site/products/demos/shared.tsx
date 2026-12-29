import clsx from "clsx";
import type { ReactNode } from "react";

export function DemoShell({
	title,
	badge = "Local simulation",
	children,
}: {
	title: string;
	badge?: string;
	children: ReactNode;
}) {
	return (
		<div className="overflow-hidden rounded-xl border border-border bg-card shadow-[0_32px_100px_-48px_rgba(0,0,0,0.9)]">
			<div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
				<h3 className="text-sm font-semibold text-foreground">{title}</h3>
				<span className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground">
					<span aria-hidden="true" className="size-1.5 rounded-full bg-emerald-500" />
					{badge}
				</span>
			</div>
			<div className="p-4">{children}</div>
		</div>
	);
}

export function DemoChoice({
	label,
	options,
	value,
	onChange,
}: {
	label: string;
	options: readonly { id: string; label: string }[];
	value: string;
	onChange: (id: string) => void;
}) {
	return (
		<div
			role="group"
			aria-label={label}
			className="flex flex-wrap gap-1.5"
		>
			{options.map((option) => (
				<button
					key={option.id}
					type="button"
					aria-pressed={value === option.id}
					onClick={() => onChange(option.id)}
					className={clsx(
						"h-8 rounded-md border px-2.5 font-mono text-[11px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
						value === option.id
							? "border-foreground bg-foreground text-background"
							: "border-border text-muted-foreground hover:text-foreground",
					)}
				>
					{option.label}
				</button>
			))}
		</div>
	);
}

export function DemoField({
	label,
	value,
}: {
	label: string;
	value: string;
}) {
	return (
		<div className="rounded-md border border-border bg-background/60 px-3 py-2">
			<p className="font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground">
				{label}
			</p>
			<p className="mt-1 break-words font-mono text-xs text-foreground">{value}</p>
		</div>
	);
}
