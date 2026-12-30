import {
	ArrowRight,
	Info,
	Warning,
	WarningCircle,
} from "@phosphor-icons/react";
import Link from "next/link";
import type { HomeAttentionModel } from "../types";
import { HomePanel } from "./home-panel";
import { HomeStatusBadge, type HomeStatusTone } from "./home-primitives";

const SEVERITY: Record<
	HomeAttentionModel["items"][number]["severity"],
	{ tone: HomeStatusTone; label: string; icon: typeof Warning }
> = {
	critical: { tone: "critical", label: "Critical", icon: WarningCircle },
	warning: { tone: "warning", label: "Warning", icon: Warning },
	info: { tone: "info", label: "Info", icon: Info },
};

/**
 * Actionable conditions across the sources that answered. The panel hides
 * itself when nothing verified requires attention: no empty warning block.
 */
export const AttentionRequiredPanel = ({
	attention,
	className,
}: {
	attention: HomeAttentionModel;
	className?: string;
}) => {
	if (attention.items.length === 0) return null;

	return (
		<HomePanel
			title="Attention required"
			description="Verified conditions that need action"
			className={className}
			badge={
				<HomeStatusBadge
					tone={
						attention.items.some((item) => item.severity === "critical")
							? "critical"
							: "warning"
					}
					dot={false}
				>
					{attention.total}
				</HomeStatusBadge>
			}
		>
			<ul className="divide-y divide-border">
				{attention.items.map((item) => {
					const meta = SEVERITY[item.severity];
					const Icon = meta.icon;
					const content = (
						<>
							<Icon
								className={`mt-0.5 size-4 shrink-0 ${
									item.severity === "critical"
										? "text-destructive"
										: item.severity === "warning"
											? "text-amber-600 dark:text-amber-400"
											: "text-sky-600 dark:text-sky-400"
								}`}
								aria-hidden
							/>
							<span className="min-w-0 flex-1">
								<span className="block truncate text-[13px] font-medium">
									{item.title}
								</span>
								{item.description ? (
									<span className="block truncate text-[11px] text-muted-foreground">
										{item.description}
									</span>
								) : null}
								<span className="mt-0.5 block font-mono text-[10px] uppercase tracking-[0.06em] text-muted-foreground">
									{item.source}
									{item.meta ? ` · ${item.meta}` : ""}
								</span>
							</span>
							<HomeStatusBadge
								tone={meta.tone}
								dot={false}
								className="hidden sm:inline-flex"
							>
								{meta.label}
							</HomeStatusBadge>
							{item.href ? (
								<ArrowRight
									className="mt-0.5 size-3.5 shrink-0 text-muted-foreground"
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
									className="flex min-w-0 items-start gap-3 px-4 py-2.5 transition-colors hover:bg-muted/40 sm:px-5"
								>
									{content}
								</Link>
							) : (
								<div className="flex min-w-0 items-start gap-3 px-4 py-2.5 sm:px-5">
									{content}
								</div>
							)}
						</li>
					);
				})}
			</ul>
			{attention.total > attention.items.length ? (
				<p className="border-t border-border px-4 py-2.5 text-[11px] text-muted-foreground sm:px-5">
					Showing {attention.items.length} of {attention.total} conditions.
				</p>
			) : null}
		</HomePanel>
	);
};
