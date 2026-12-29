import { ArrowUpRight, Database, GitBranch, LayoutTemplate, Server } from "lucide-react";
import type { ReactNode } from "react";
import { homeStats } from "@/lib/content/home";
import { LandingHeading, LandingSection, SectionBg } from "./landing/primitives";

const ICONS: ReactNode[] = [
	<LayoutTemplate key="templates" className="size-4" />,
	<Database key="databases" className="size-4" />,
	<GitBranch key="git" className="size-4" />,
	<Server key="server" className="size-4" />,
];

export function StatsSection() {
	return (
		<LandingSection
			ariaLabel="Notploy in numbers"
			bg={<SectionBg pattern="diag" accent="#fb923c" />}
		>
			<LandingHeading
				label="Facts"
				accent="#fb923c"
				title="Numbers from the repository."
				description="A few verifiable facts about the Notploy project: blueprints, database engines, Git providers and deployment options."
			/>
			<div className="mt-14 grid grid-cols-1 overflow-hidden rounded-xl border border-border bg-card sm:grid-cols-2 lg:grid-cols-4">
				{homeStats.map((stat, index) => (
					<a
						key={stat.title}
						href={stat.href}
						target={stat.href.startsWith("http") ? "_blank" : undefined}
						rel={stat.href.startsWith("http") ? "noreferrer" : undefined}
						className="group relative flex flex-col p-6 transition-colors hover:bg-muted/50"
					>
						<div className="flex items-start justify-between">
							<span className="flex size-9 items-center justify-center rounded-md border border-border text-muted-foreground">
								{ICONS[index]}
							</span>
							<ArrowUpRight className="size-4 text-muted-foreground/50 transition-colors group-hover:text-foreground" />
						</div>
						<p className="mt-6 whitespace-nowrap text-3xl font-medium tabular-nums tracking-[-0.045em] text-foreground xl:text-[34px]">
							{stat.value}
							{stat.suffix}
						</p>
						<p className="mt-1 text-sm font-medium text-muted-foreground">
							{stat.title}
						</p>
					</a>
				))}
			</div>
		</LandingSection>
	);
}
