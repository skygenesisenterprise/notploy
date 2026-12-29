"use client";

import type * as React from "react";
import { links } from "@/lib/content/site";
import {
	isExternalHref,
	type NavigationMenu,
} from "@/lib/content/navigation";
import { cn } from "@/lib/utils";
import { MegaMenuColumn } from "./MegaMenuColumn";
import { MegaMenuFooter } from "./MegaMenuFooter";
import { MegaMenuLink } from "./MegaMenuLink";

export const MEGA_MENU_ID = "site-mega-menu";

const SEE_ALL: Record<
	string,
	{ label: string; href: string; external?: boolean }
> = {
	products: { label: "View all features", href: "/#platform" },
	solutions: { label: "See all solutions", href: "/solutions" },
	developers: {
		label: "See all developer resources",
		href: "/resources/documentation",
	},
	resources: { label: "See all resources", href: "/resources" },
};

const SECONDARY_LINKS = [
	{ label: "Documentation", href: "/resources/documentation" },
	{ label: "Templates", href: "/#templates" },
	{ label: "System Status", href: "/resources/status" },
	{ label: "GitHub", href: links.github, external: true },
];

export function MegaMenu({
	menu,
	panelRef,
	onNavigate,
	onPointerEnter,
	onPointerLeave,
}: {
	menu: NavigationMenu;
	panelRef: React.RefObject<HTMLDivElement | null>;
	onNavigate: () => void;
	onPointerEnter: () => void;
	onPointerLeave: () => void;
}) {
	const columnCount = menu.columns.length + (menu.aside ? 1 : 0);

	const primary = SEE_ALL[menu.id] ?? {
		label: `See all ${menu.label.toLowerCase()}`,
		href: "/",
	};
	const secondary = menu.footer
		? [
				...menu.footer.slice(0, 2).map((featured) => ({
					label: featured.title,
					href: featured.href,
					external: featured.external ?? isExternalHref(featured.href),
				})),
				{
					label: "Documentation",
					href: "/resources/documentation",
				},
			]
		: SECONDARY_LINKS;

	return (
		<div
			ref={panelRef as React.RefObject<HTMLDivElement>}
			id={MEGA_MENU_ID}
			role="region"
			aria-label={`${menu.label} menu`}
			data-menu-id={menu.id}
			onPointerEnter={onPointerEnter}
			onPointerLeave={onPointerLeave}
			className="nav-mega-panel fixed left-1/2 top-[calc(3.5rem+0.4rem)] z-40 w-[min(1344px,calc(100vw-2rem))] -translate-x-1/2 rounded-xl border border-border bg-popover text-popover-foreground shadow-[0_24px_70px_-20px_rgba(0,0,0,0.85)]"
		>
			<div className="max-h-[calc(100svh-4.5rem)] overflow-y-auto overscroll-contain p-4">
				<div key={menu.id} className="nav-mega-content">
					<div
						className={cn(
							"grid overflow-hidden rounded-lg border border-border bg-background/40",
							columnCount >= 4 && "grid-cols-2 lg:grid-cols-4",
							columnCount === 3 && "grid-cols-1 sm:grid-cols-3",
							columnCount === 2 && "grid-cols-1 sm:grid-cols-2",
							columnCount === 1 && "grid-cols-1",
						)}
					>
						{menu.columns.map((column) => (
							<MegaMenuColumn
								key={column.heading}
								column={column}
								onNavigate={onNavigate}
								className="min-w-0 p-4 xl:p-5 [&:not(:first-child)]:border-l [&:not(:first-child)]:border-border max-lg:[&:nth-child(odd)]:border-l-0 max-lg:[&:nth-child(n+3)]:border-t max-lg:[&:nth-child(n+3)]:border-border"
							/>
						))}
						{menu.aside ? (
							<MegaMenuColumn
								column={menu.aside}
								onNavigate={onNavigate}
								emphasis
								className="min-w-0 border-l border-border bg-muted/25 p-4 xl:p-5 max-lg:border-l-0 max-lg:border-t"
							/>
						) : null}
					</div>
				</div>

				<MegaMenuFooter
					primary={primary}
					links={secondary}
					onNavigate={onNavigate}
				/>
			</div>
		</div>
	);
}

/** Keeps the type import used by consumers that build a menu directly. */
export type { NavigationMenu };
export { MegaMenuLink };
