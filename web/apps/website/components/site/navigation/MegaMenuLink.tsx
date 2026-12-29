"use client";

import { Link } from "@notploy/react";
import { ArrowSquareOut } from "@phosphor-icons/react";
import type { NavigationItem } from "@/lib/content/navigation";
import { cn } from "@/lib/utils";

export function MegaMenuLink({
	item,
	onNavigate,
	emphasis = false,
}: {
	item: NavigationItem;
	onNavigate: () => void;
	emphasis?: boolean;
}) {
	return (
		<li>
			<Link
				href={item.href}
				variant="plain"
				target={item.external ? "_blank" : undefined}
				rel={item.external ? "noopener noreferrer" : undefined}
				onClick={onNavigate}
				className={cn(
					"group/link -mx-2 flex items-start justify-between gap-3 rounded-md px-2 py-2.5 no-underline! transition-colors hover:bg-muted/60 focus-visible:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
					emphasis && "py-2",
				)}
			>
				<span className="min-w-0">
					<span className="block text-[14px] font-medium leading-snug text-foreground transition-colors group-hover/link:text-primary">
						{item.label}
					</span>
					{item.description ? (
						<span className="mt-0.5 block text-[12px] leading-snug text-muted-foreground">
							{item.description}
						</span>
					) : null}
				</span>
				{item.external ? (
					<ArrowSquareOut
						aria-hidden="true"
						className="mt-0.5 size-3.5 shrink-0 text-muted-foreground/50 transition-colors group-hover/link:text-muted-foreground"
					/>
				) : null}
			</Link>
		</li>
	);
}
