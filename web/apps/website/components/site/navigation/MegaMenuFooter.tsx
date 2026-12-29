"use client";

import { Link } from "@notploy/react";
import { ArrowRight } from "@phosphor-icons/react";

export interface MegaMenuFooterLink {
	label: string;
	href: string;
	external?: boolean;
}

export function MegaMenuFooter({
	primary,
	links: secondaryLinks,
	onNavigate,
}: {
	primary: MegaMenuFooterLink;
	links: MegaMenuFooterLink[];
	onNavigate: () => void;
}) {
	return (
		<div className="mt-2 flex flex-col gap-2 px-2 pb-1 pt-2 sm:flex-row sm:items-center sm:justify-between">
			<Link
				href={primary.href}
				variant="plain"
				target={primary.external ? "_blank" : undefined}
				rel={primary.external ? "noopener noreferrer" : undefined}
				onClick={onNavigate}
				className="group inline-flex items-center gap-1 text-[13px] font-medium text-primary no-underline! transition-colors hover:text-primary/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
			>
				{primary.label}
				<ArrowRight
					aria-hidden="true"
					className="size-3.5 transition-transform duration-150 group-hover:translate-x-0.5"
				/>
			</Link>

			<ul className="flex flex-wrap items-center gap-x-5 gap-y-1">
				{secondaryLinks.map((item) => (
					<li key={`${item.label}-${item.href}`}>
						<Link
							href={item.href}
							variant="plain"
							target={item.external ? "_blank" : undefined}
							rel={item.external ? "noopener noreferrer" : undefined}
							onClick={onNavigate}
							className="text-[12px] text-muted-foreground no-underline! transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
						>
							{item.label}
						</Link>
					</li>
				))}
			</ul>
		</div>
	);
}
