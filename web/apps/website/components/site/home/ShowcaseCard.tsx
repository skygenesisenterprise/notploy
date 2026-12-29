import { ArrowSquareOut } from "@phosphor-icons/react/dist/ssr";
import type { ShowcaseProject } from "@/lib/types/ecosystem";

const RELATIONSHIP_LABEL: Record<ShowcaseProject["relationship"], string> = {
	internal: "Sky Genesis Enterprise project",
	community: "Community project",
	customer: "Customer project",
	"open-source": "Open source",
};

export function ShowcaseCard({ project }: { project: ShowcaseProject }) {
	const href = project.caseStudy ?? project.website ?? project.repository;
	const external = href ? /^https?:\/\//.test(href) : false;

	return (
		<article className="flex h-full min-h-[190px] flex-col rounded-xl border border-border bg-card p-5 transition-colors hover:border-foreground/20 sm:p-6">
			<div className="flex items-start justify-between gap-3">
				<div className="flex min-w-0 items-center gap-3">
					{project.logo ? (
						<img
							src={project.logo}
							alt=""
							width={32}
							height={32}
							className="size-8 shrink-0 rounded-md object-contain"
							loading="lazy"
							decoding="async"
						/>
					) : (
						<span
							aria-hidden="true"
							className="grid size-8 shrink-0 place-items-center rounded-md border border-border bg-muted font-mono text-xs font-semibold text-foreground"
						>
							{project.name.slice(0, 1)}
						</span>
					)}
					<div className="min-w-0">
						<h3 className="truncate text-sm font-semibold text-foreground">
							{project.name}
						</h3>
						<p className="mt-0.5 text-xs text-muted-foreground">
							{project.category}
						</p>
					</div>
				</div>
				{project.openSource ? (
					<span className="shrink-0 rounded-full border border-border px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground">
						Open source
					</span>
				) : null}
			</div>

			<p className="mt-3 flex-1 text-sm leading-relaxed text-muted-foreground">
				{project.description}
			</p>

			<div className="mt-4 flex flex-wrap items-center justify-between gap-3">
				<p className="font-mono text-[11px] uppercase tracking-[0.08em] text-muted-foreground/80">
					{RELATIONSHIP_LABEL[project.relationship]}
				</p>
				{href ? (
					<a
						href={href}
						target={external ? "_blank" : undefined}
						rel={external ? "noopener noreferrer" : undefined}
						className="inline-flex items-center gap-1 text-xs font-medium text-primary no-underline underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
					>
						Explore project
						<ArrowSquareOut className="size-3" aria-hidden="true" />
					</a>
				) : null}
			</div>
			{project.technologies.length > 0 ? (
				<p className="mt-3 text-[11px] text-muted-foreground">
					{project.technologies.join(" · ")}
				</p>
			) : null}
		</article>
	);
}
