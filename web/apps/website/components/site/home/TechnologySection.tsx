"use client";

import Link from "next/link";
import { SiteFrame } from "@/components/site/SiteFrame";
import { Marquee } from "@/components/site/shared/Marquee";
import { getVisibleTechnologies } from "@/lib/content/technologies";
import { TechnologyLogo } from "./TechnologyLogo";

const TECHNOLOGIES = getVisibleTechnologies();

export function TechnologySection() {
	return (
		<section
			id="works-with"
			aria-labelledby="technology-logos-title"
			className="relative w-full overflow-hidden border-b border-border bg-background py-4 sm:py-5"
		>
			<SiteFrame className="flex flex-col gap-3">
				<div className="flex justify-center text-center">
					<h2
						id="technology-logos-title"
						className="text-balance text-xs font-medium tracking-[-0.01em] text-muted-foreground"
					>
						Works with the tools you already love.
					</h2>
				</div>

				<Marquee
					direction="left"
					speed={30}
					gap={56}
					pauseOnHover
					pauseOnFocus
					showControls
					fadeEdges
					alwaysAnimate
					ariaLabel="Technologies supported by Notploy"
					controlsLabel="technology logos"
					className="[--gap:46px] sm:[--gap:70px]"
				>
					{TECHNOLOGIES.map((technology) => (
						<TechnologyLogo key={technology.id} technology={technology} />
					))}
				</Marquee>

				<div className="flex justify-center">
					<Link
						href="/developers/integrations"
						className="text-xs font-medium text-muted-foreground no-underline underline-offset-4 transition-colors hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
					>
						Explore integrations →
					</Link>
				</div>
			</SiteFrame>
		</section>
	);
}
