import { Link } from "@notploy/react";
import { ArrowRight, Box, Database, Eye, GitBranch, Globe, Terminal } from "lucide-react";
import { LandingHeading, LandingSection, SectionBg } from "@/components/site/home/landing/primitives";
import { destinationHref } from "@/lib/navigation/resolve";

const capabilities = [
	{
		title: "Application deployment",
		description: "Deploy applications from Git repositories and container images.",
		href: destinationHref("applications"),
		icon: GitBranch,
		accent: "#60a5fa",
	},
	{
		title: "Docker management",
		description:
			"Manage containers, Docker Compose stacks and supported orchestration environments.",
		href: destinationHref("containers"),
		icon: Box,
		accent: "#fb923c",
	},
	{
		title: "Databases",
		description:
			"Deploy and configure database services alongside your applications.",
		href: destinationHref("databases"),
		icon: Database,
		accent: "#f472b6",
	},
	{
		title: "Networking",
		description: "Manage domain names, reverse proxy routing and TLS.",
		href: destinationHref("networking"),
		icon: Globe,
		accent: "#818cf8",
	},
	{
		title: "Observability",
		description: "Inspect resource usage, application health and logs.",
		href: destinationHref("monitoring"),
		icon: Eye,
		accent: "#34d399",
	},
	{
		title: "Developer tools",
		description: "Integrate Notploy with existing development workflows.",
		href: destinationHref("developer-api"),
		icon: Terminal,
		accent: "#a78bfa",
	},
];

export function IncludedFeatures() {
	return (
		<LandingSection
			id="included"
			ariaLabelledBy="included-title"
			bg={<SectionBg />}
			className="py-20 sm:py-24"
		>
			<div className="flex flex-col gap-10">
				<LandingHeading
					label="Platform capabilities"
					accent="var(--foreground)"
					title={<span id="included-title">The platform you need to deploy.</span>}
					description="Self-Hosted and Cloud are built on the same Notploy platform. These capabilities are part of the open-source product."
					center
				/>

				<ul className="grid grid-cols-1 gap-px overflow-hidden rounded-xl border border-border bg-border sm:grid-cols-2 lg:grid-cols-3">
					{capabilities.map((item) => {
						const Icon = item.icon;
						return (
							<li key={item.title} className="bg-background">
								<Link
									href={item.href}
									variant="plain"
									className="group flex h-full flex-col gap-2 p-6 no-underline! transition-colors hover:bg-card"
								>
									<div className="mb-1 flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.08em] text-muted-foreground">
										<span
											aria-hidden="true"
											className="size-1.5"
											style={{ background: item.accent }}
										/>
										<Icon className="size-3.5" aria-hidden="true" />
									</div>
									<h3 className="text-base font-semibold tracking-[-0.01em] text-foreground group-hover:text-primary">
										{item.title}
									</h3>
									<p className="flex-1 text-sm leading-relaxed text-muted-foreground">
										{item.description}
									</p>
									<span className="mt-2 inline-flex items-center gap-1.5 text-sm font-medium text-primary">
										Explore
										<ArrowRight className="size-3.5" aria-hidden="true" />
									</span>
								</Link>
							</li>
						);
					})}
				</ul>
			</div>
		</LandingSection>
	);
}
