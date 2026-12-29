"use client";

import { BrandMark } from "../shared/BrandMark";
import { SiteFrame } from "./SiteFrame";
import { DesktopNavigation } from "./navigation/DesktopNavigation";
import { NavigationActions } from "./navigation/NavigationActions";

export function SiteHeader() {
	return (
		<header className="sticky top-0 z-50 border-b border-border bg-background/80 text-foreground backdrop-blur-md">
			<SiteFrame>
				<nav
					aria-label="Global"
					className="relative flex h-16 items-center justify-between gap-4"
				>
					<div className="flex min-w-0 items-center gap-3 lg:gap-4">
						<BrandMark />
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
