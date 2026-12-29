import { Link } from "@notploy/react";
import { footerLegal, footerLegalLinks } from "@/lib/content/footer";
import { FooterPreferences } from "./FooterPreferences";
import { FooterStatus } from "./FooterStatus";

export function FooterLegal() {
	const year = new Date().getFullYear();

	return (
		<div className="flex flex-col gap-5 border-t border-border py-6 lg:grid lg:grid-cols-[1fr_auto_1fr] lg:items-center lg:gap-8">
			<div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs leading-relaxed text-muted-foreground">
				<p>
					© {year} {footerLegal.copyrightHolder}. All rights reserved.
				</p>
				<FooterStatus className="text-xs" />
			</div>

			<ul className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-xs text-muted-foreground">
				{footerLegalLinks.map((item) => (
					<li key={item.href}>
						<Link
							href={item.href}
							variant="plain"
							className="text-muted-foreground no-underline! transition-colors duration-150 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
						>
							{item.label}
						</Link>
					</li>
				))}
			</ul>

			<div className="lg:justify-self-end">
				<FooterPreferences />
			</div>
		</div>
	);
}
