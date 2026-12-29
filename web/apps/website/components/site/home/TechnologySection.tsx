"use client";

import { Pause, Play } from "lucide-react";
import { useState } from "react";
import { SiteFrame } from "@/components/site/SiteFrame";
import { technologySection } from "@/lib/content/home";

function LogoGroup({ duplicate = false, paused = false }: { duplicate?: boolean; paused?: boolean }) {
	return (
		<ul
			aria-hidden={duplicate || undefined}
			className="flex shrink-0 animate-marquee items-center [gap:var(--gap)] group-hover:[animation-play-state:paused] group-focus-within:[animation-play-state:paused] motion-reduce:animate-none"
			style={paused ? { animationPlayState: "paused" } : undefined}
		>
			{technologySection.logos.map((logo, index) => (
				<li
					key={`${logo.name}-${index}`}
					className="flex h-[52px] shrink-0 items-center gap-2.5 opacity-80 transition-opacity duration-200 hover:opacity-100 sm:h-[58px]"
				>
					<img
						src={logo.src}
						alt=""
						width={24}
						height={24}
						className="size-6 shrink-0 object-contain"
						loading="lazy"
						decoding="async"
					/>
					<span className="whitespace-nowrap font-mono text-[11px] font-medium uppercase tracking-[0.1em] text-foreground">
						{logo.name}
					</span>
				</li>
			))}
		</ul>
	);
}

export function TechnologySection() {
	const [paused, setPaused] = useState(false);

	return (
		<section
			aria-labelledby="technology-logos-title"
			className="relative w-full overflow-hidden border-b border-border bg-background py-6 sm:py-7"
		>
			<SiteFrame>
				<h2 id="technology-logos-title" className="sr-only">
					{technologySection.label}
				</h2>
				<div className="group relative flex w-full overflow-hidden [--duration:52s] [--gap:46px] [gap:var(--gap)] motion-reduce:overflow-x-auto sm:[--duration:60s] sm:[--gap:70px]">
					<LogoGroup paused={paused} />
					<LogoGroup duplicate paused={paused} />
					<div className="pointer-events-none absolute inset-y-0 left-0 z-10 w-[clamp(38px,7vw,125px)] bg-gradient-to-r from-background to-transparent motion-reduce:hidden" />
					<div className="pointer-events-none absolute inset-y-0 right-0 z-10 w-[clamp(38px,7vw,125px)] bg-gradient-to-l from-background to-transparent motion-reduce:hidden" />
				</div>
				<button
					type="button"
					onClick={() => setPaused((value) => !value)}
					aria-pressed={paused}
					aria-label={paused ? "Resume technology logos" : "Pause technology logos"}
					title={paused ? "Resume technology logos" : "Pause technology logos"}
					className="absolute right-5 top-1/2 z-20 grid size-7 -translate-y-1/2 place-items-center rounded-full border border-border bg-background/90 text-muted-foreground opacity-70 backdrop-blur-sm transition-opacity hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:right-8"
				>
					{paused ? (
						<Play className="size-3 fill-current" aria-hidden="true" />
					) : (
						<Pause className="size-3 fill-current" aria-hidden="true" />
					)}
				</button>
			</SiteFrame>
		</section>
	);
}
