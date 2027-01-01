import { Link } from "@notploy/react";
import { footerBrand } from "@/lib/content/footer";
import { BrandMark } from "../../shared/BrandMark";
import { FooterRelease } from "./FooterRelease";
import { FooterSocials } from "./FooterSocials";
import { FooterStatus } from "./FooterStatus";

/**
 * Footer brand column. The "Powered by Notploy" badge links to /badges
 * and switches variant by theme (dark: dark badge, light: transparent badge).
 * Kept as a server component so the footer stays lightweight.
 */
export function FooterBrand() {
	return (
		<div className="min-w-0">
			<div className="flex items-center gap-2.5">
				<BrandMark />
				<FooterRelease />
				<FooterStatus />
			</div>
			<p className="mt-4 max-w-[290px] text-sm leading-relaxed text-muted-foreground">
				{footerBrand.description}
			</p>

			<div className="mt-5">
				<FooterSocials />
			</div>

			<div className="mt-5">
				<Link
					href="/badges"
					variant="plain"
					aria-label="Explore official Powered by Notploy badges"
					title="This website is deployed with Notploy."
					className="inline-flex w-fit max-w-full rounded-[8px] no-underline! transition-[opacity,border-color] duration-150 hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
				>
					{/* Light mode: transparent badge (brand-colored) reads on light footer. */}
					{/* eslint-disable-next-line @next/next/no-img-element */}
					<img
						src="/badges/powered-by-transparent.svg"
						alt="Powered by Notploy"
						width={220}
						height={72}
						loading="lazy"
						decoding="async"
						className="block h-auto w-[220px] max-w-full rounded-[8px] border border-transparent transition-colors duration-150 hover:border-border/70 dark:hidden"
						style={{ aspectRatio: "220 / 72" }}
					/>
					{/* Dark mode: official dark badge. */}
					{/* eslint-disable-next-line @next/next/no-img-element */}
					<img
						src="/badges/powered-by-dark.svg"
						alt="Powered by Notploy"
						width={220}
						height={72}
						loading="lazy"
						decoding="async"
						className="hidden h-auto w-[220px] max-w-full rounded-[8px] border border-transparent transition-colors duration-150 hover:border-[#4a4a4a] dark:block"
						style={{ aspectRatio: "220 / 72" }}
					/>
				</Link>
			</div>
		</div>
	);
}
