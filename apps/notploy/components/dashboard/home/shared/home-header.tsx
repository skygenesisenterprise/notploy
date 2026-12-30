import type * as React from "react";
import { HomeEyebrow } from "./home-primitives";

interface HomeHeaderProps {
	title: string;
	/** Contextual scope label, e.g. "Self-hosted instance". */
	eyebrow?: string;
	/** Kept for compatibility; the header favours concise metadata over prose. */
	description?: string;
	scope: string;
	scopeDetail?: string;
	/** Compact contextual metadata (edition, last update, version…). */
	meta?: React.ReactNode;
	actions?: React.ReactNode;
}

/**
 * Page header in the website's section-header language: mono eyebrow, a
 * restrained title and one line of verified metadata. Explanatory paragraphs
 * are intentionally avoided.
 */
export const HomeHeader = ({
	title,
	eyebrow,
	scope,
	scopeDetail,
	meta,
	actions,
}: HomeHeaderProps) => (
	<header className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-4">
		<div className="min-w-0 space-y-2">
			<HomeEyebrow label={eyebrow ?? scope} />
			<div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
				<h1 className="text-[28px] font-medium leading-tight tracking-[-0.03em] sm:text-[30px]">
					{title}
				</h1>
				{scopeDetail ? (
					<span className="font-mono text-[11px] text-muted-foreground">
						{scopeDetail}
					</span>
				) : null}
			</div>
			{meta ? (
				<div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] text-muted-foreground">
					{meta}
				</div>
			) : null}
		</div>
		{actions ? (
			<div className="flex flex-wrap items-center gap-2">{actions}</div>
		) : null}
	</header>
);
