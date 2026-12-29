"use client";

import type { NavigationColumn } from "@/lib/content/navigation";
import { cn } from "@/lib/utils";
import { MegaMenuLink } from "./MegaMenuLink";

export function MegaMenuColumn({
	column,
	onNavigate,
	className,
	emphasis = false,
}: {
	column: NavigationColumn;
	onNavigate: () => void;
	className?: string;
	emphasis?: boolean;
}) {
	return (
		<div className={cn("min-w-0", className)}>
			<p className="mb-2 text-[12px] font-medium leading-none text-muted-foreground">
				{column.heading}
			</p>
			<ul className={cn("space-y-0.5", emphasis && "space-y-0")}>
				{column.items.map((item) => (
					<MegaMenuLink
						key={`${column.heading}-${item.label}-${item.href}`}
						item={item}
						onNavigate={onNavigate}
						emphasis={emphasis}
					/>
				))}
			</ul>
		</div>
	);
}
