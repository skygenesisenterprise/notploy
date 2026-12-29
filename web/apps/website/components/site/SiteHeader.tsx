"use client";

import { Link } from "@notploy/react";
import { Logo } from "../shared/Logo";
import { SiteFrame } from "./SiteFrame";
import { DesktopNavigation } from "./navigation/DesktopNavigation";
import { NavigationActions } from "./navigation/NavigationActions";

export function SiteHeader() {
	return (
		<header className="sticky top-0 z-50 border-b border-border bg-background/80 text-foreground backdrop-blur-md">
			<SiteFrame>
				<nav
					aria-label="Global"
					className="relative flex h-14 items-center justify-between gap-4"
				>
					<div className="flex min-w-0 items-center gap-3 lg:gap-4">
						<Link
							href="/"
							variant="plain"
							aria-label="Notploy home"
							className="flex shrink-0 items-center gap-2 text-foreground no-underline!"
						>
							<Logo className="size-7 text-foreground" />
							<span className="font-sans text-[15px] font-semibold tracking-[-0.02em] text-foreground">
								Notploy
							</span>
						</Link>
						<span
							aria-hidden="true"
							className="text-base font-light text-muted-foreground/30 max-lg:hidden"
						>
							/
						</span>
						<DesktopNavigation />
					</div>

					<NavigationActions />
				</nav>
			</SiteFrame>
		</header>
	);
}
