import { SiteFrame } from "@/components/site/SiteFrame";
import { technologySection } from "@/lib/content/home";

function LogoGroup({ duplicate = false }: { duplicate?: boolean }) {
	return (
		<ul
			aria-hidden={duplicate || undefined}
			className="flex shrink-0 animate-marquee items-center [gap:var(--gap)] group-hover:[animation-play-state:paused] motion-reduce:animate-none"
		>
			{technologySection.technologies.map((technology) => (
				<li
					key={technology}
					className="flex h-[67px] min-w-[105px] max-w-[230px] shrink-0 items-center justify-center opacity-60 transition-all duration-200 hover:opacity-100 sm:h-[76px] sm:min-w-[130px]"
				>
					<span className="whitespace-nowrap border border-border bg-background px-4 py-2 font-mono text-xs uppercase tracking-[0.12em] text-foreground grayscale">
						{technology}
					</span>
				</li>
			))}
		</ul>
	);
}

export function TechnologySection() {
	return (
		<section
			aria-label="Works with the tools you already use"
			className="relative w-full overflow-hidden border-b border-border bg-background py-8 sm:py-10"
		>
			<SiteFrame>
				<p className="mx-auto mb-5 max-w-[420px] text-center text-[13px] leading-normal text-muted-foreground sm:mb-7 sm:max-w-none sm:text-sm">
					{technologySection.title}
				</p>
				<div className="group relative flex w-full overflow-hidden [--duration:47s] [--gap:43px] [gap:var(--gap)] motion-reduce:overflow-x-auto sm:[--duration:54s] sm:[--gap:74px]">
					<LogoGroup />
					<LogoGroup duplicate />
					<div className="pointer-events-none absolute inset-y-0 left-0 z-10 w-[clamp(38px,7vw,125px)] bg-gradient-to-r from-background to-transparent motion-reduce:hidden" />
					<div className="pointer-events-none absolute inset-y-0 right-0 z-10 w-[clamp(38px,7vw,125px)] bg-gradient-to-l from-background to-transparent motion-reduce:hidden" />
				</div>
			</SiteFrame>
		</section>
	);
}
