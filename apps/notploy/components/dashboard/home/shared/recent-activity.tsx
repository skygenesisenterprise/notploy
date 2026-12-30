import { ArrowRight, CircleNotch } from "@phosphor-icons/react";
import Link from "next/link";
import type * as React from "react";
import { HOME_TONES } from "../home-state";
import type { HomeActivityPanel } from "../types";
import { HomePanel, HomePanelMessage } from "./home-panel";
import { HomeStatusBadge } from "./home-primitives";

interface RecentActivityProps {
	title?: string;
	description?: string;
	panel: HomeActivityPanel;
	emptyMessage: string;
	action?: React.ReactNode;
}

/**
 * Recent operational activity as a compact timeline. A failed source is
 * stated instead of being rendered as an empty list.
 */
export const RecentActivityPanel = ({
	title = "Recent activity",
	description,
	panel,
	emptyMessage,
	action,
}: RecentActivityProps) => {
	let body: React.ReactNode;

	if (panel.items.length > 0) {
		body = (
			<ul className="divide-y divide-border">
				{panel.items.map((item) => {
					const tone = HOME_TONES[item.tone ?? "neutral"];
					const badgeTone =
						item.tone === "healthy"
							? "healthy"
							: item.tone === "warning"
								? "warning"
								: item.tone === "critical"
									? "critical"
									: item.tone === "info"
										? "info"
										: "neutral";
					const content = (
						<>
							<span
								className={`mt-1.5 size-1.5 shrink-0 rounded-full ${tone.dot}`}
								aria-hidden
							/>
							<span className="min-w-0 flex-1">
								<span className="block truncate text-[13px] font-medium">
									{item.title}
								</span>
								{item.subtitle && (
									<span className="block truncate text-[11px] text-muted-foreground">
										{item.subtitle}
									</span>
								)}
								{item.meta && (
									<span className="mt-0.5 block font-mono text-[10px] text-muted-foreground sm:hidden">
										{item.meta}
									</span>
								)}
							</span>
							{item.badge && (
								<HomeStatusBadge tone={badgeTone} dot={false} className="hidden sm:inline-flex">
									{item.badge}
								</HomeStatusBadge>
							)}
							{item.meta && (
								<span className="hidden shrink-0 font-mono text-[10px] text-muted-foreground sm:inline">
									{item.meta}
								</span>
							)}
							{item.href ? (
								<ArrowRight
									className="size-3.5 shrink-0 text-muted-foreground"
									aria-hidden
								/>
							) : null}
						</>
					);
					return (
						<li key={item.id}>
							{item.href ? (
								<Link
									href={item.href}
									className="flex min-w-0 items-start gap-3 px-4 py-2.5 transition-colors hover:bg-muted/40 sm:items-center sm:px-5"
								>
									{content}
								</Link>
							) : (
								<div className="flex min-w-0 items-start gap-3 px-4 py-2.5 sm:items-center sm:px-5">
									{content}
								</div>
							)}
						</li>
					);
				})}
			</ul>
		);
	} else if (panel.state === "loading") {
		body = (
			<HomePanelMessage>
				<span className="inline-flex items-center gap-2">
					<CircleNotch className="size-4 animate-spin" aria-hidden />
					Loading recent activity.
				</span>
			</HomePanelMessage>
		);
	} else if (panel.state === "restricted") {
		body = (
			<HomePanelMessage>
				{panel.message ?? "You do not have access to this activity."}
			</HomePanelMessage>
		);
	} else if (panel.state === "unavailable") {
		body = (
			<HomePanelMessage>
				{panel.message ?? "Recent activity is unavailable right now."}
			</HomePanelMessage>
		);
	} else {
		body = <HomePanelMessage>{emptyMessage}</HomePanelMessage>;
	}

	return (
		<HomePanel title={title} description={description} action={action}>
			{body}
			{panel.items.length > 0 && panel.message && (
				<p className="border-t border-border px-4 py-2.5 text-[11px] text-muted-foreground sm:px-5">
					{panel.message}
				</p>
			)}
		</HomePanel>
	);
};
