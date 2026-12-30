import type * as React from "react";
import { Card } from "@/components/ui/card";

interface HomePanelProps {
	title: string;
	description?: string;
	/** Mono uppercase badge shown at the right of the panel header. */
	badge?: React.ReactNode;
	action?: React.ReactNode;
	children: React.ReactNode;
	className?: string;
}

/**
 * Panel shell shared by the homepages, following the website's `PanelHeader`:
 * a thin bordered header with a compact title, an optional technical badge and
 * an optional action. Data state and permissions stay in the callers.
 */
export const HomePanel = ({
	title,
	description,
	badge,
	action,
	children,
	className,
}: HomePanelProps) => (
	<Card className={`min-w-0 gap-0 overflow-hidden py-0 ${className ?? ""}`}>
		<div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3 sm:px-5">
			<div className="min-w-0">
				<h2 className="truncate text-sm font-medium text-foreground">{title}</h2>
				{description ? (
					<p className="mt-0.5 truncate text-[11px] text-muted-foreground">
						{description}
					</p>
				) : null}
			</div>
			<div className="flex shrink-0 items-center gap-2">
				{badge ? (
					<span className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground">
						{badge}
					</span>
				) : null}
				{action}
			</div>
		</div>
		{children}
	</Card>
);

/** Centred message filling a panel body, for empty, error and gate states. */
export const HomePanelMessage = ({
	children,
	className,
}: {
	children: React.ReactNode;
	className?: string;
}) => (
	<div
		className={`flex min-h-36 items-center justify-center px-5 py-8 text-center text-sm text-muted-foreground ${className ?? ""}`}
	>
		{children}
	</div>
);
