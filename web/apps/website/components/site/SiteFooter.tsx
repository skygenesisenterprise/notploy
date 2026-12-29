import { SiteFrame } from "./SiteFrame";
import { FooterBrand } from "./footer/FooterBrand";
import { FooterLegal } from "./footer/FooterLegal";
import { FooterMobileNavigation } from "./footer/FooterMobileNavigation";
import { FooterNavigation } from "./footer/FooterNavigation";

/**
 * Global footer: main navigation on desktop and tablet, accessible
 * accordions on mobile, and an institutional bar for legal links and
 * language/theme preferences.
 */
export function SiteFooter() {
	return (
		<footer className="border-t border-border bg-background text-foreground">
			<SiteFrame>
				<div className="grid gap-10 py-14 xl:grid-cols-[minmax(0,26fr)_minmax(0,74fr)] xl:gap-14 xl:py-16">
					<FooterBrand />
					<div className="hidden md:block">
						<FooterNavigation />
					</div>
				</div>

				<div className="border-t border-border py-1 md:hidden">
					<FooterMobileNavigation />
				</div>

				<FooterLegal />
			</SiteFrame>
		</footer>
	);
}
