import Link from "next/link";
import { SiteFrame } from "@/components/site/SiteFrame";
import { Marquee } from "@/components/site/shared/Marquee";
import {
	getVisibleShowcaseProjects,
	showcaseProjects,
} from "@/lib/content/showcase";
import { getEcosystemLayout } from "@/lib/marquee";
import type { ShowcaseProject } from "@/lib/types/ecosystem";
import { ShowcaseCard } from "./ShowcaseCard";
import { Eyebrow, SectionBg } from "./landing/primitives";

export async function PoweredBySection({
	projects,
}: {
	projects?: ShowcaseProject[];
} = {}) {
	let source = projects;
	if (!source) {
		source =
			process.env.NODE_ENV === "development"
				? (await import("@/lib/content/ecosystem-fixtures")).showcaseFixtures
				: showcaseProjects;
	}
	const visible = getVisibleShowcaseProjects(source);
	if (getEcosystemLayout(visible.length) === "hidden") return null;

	return (
		<section
			id="powered-by"
			aria-labelledby="powered-by-title"
			className="relative scroll-mt-20 overflow-hidden border-t border-border py-20 sm:py-24"
		>
			<SectionBg />
			<SiteFrame className="relative z-[1] flex flex-col gap-10">
				<div className="flex flex-col gap-4">
					<Eyebrow label="Powered by Notploy" accent="#60a5fa" />
					<h2
						id="powered-by-title"
						className="max-w-2xl text-balance font-sans text-3xl font-medium leading-[1.08] tracking-[-0.04em] text-foreground sm:text-4xl"
					>
						Real projects. Real deployments.
					</h2>
					<p className="max-w-2xl text-base leading-relaxed text-muted-foreground">
						Discover applications, services and open-source projects running on
						infrastructure managed with Notploy.
					</p>
				</div>

				<Marquee
					direction="right"
					speed={18}
					gap={20}
					pauseOnHover
					pauseOnFocus
					showControls
					fadeEdges
					alwaysAnimate
					ariaLabel="Projects powered by Notploy"
					controlsLabel="project showcase"
				>
					{visible.map((project) => (
						<li key={project.id} className="w-[290px] shrink-0 self-stretch sm:w-[320px]">
							<ShowcaseCard project={project} />
						</li>
					))}
				</Marquee>

				<Link
					href="/resources"
					className="inline-flex w-fit items-center gap-1 text-sm font-medium text-primary no-underline underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
				>
					Explore resources →
				</Link>
			</SiteFrame>
		</section>
	);
}
