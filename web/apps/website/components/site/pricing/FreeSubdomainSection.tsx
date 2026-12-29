import type { ReactNode } from "react";
import { Link } from "@notploy/react";
import { ArrowRight, Globe, Lock, Server, Check } from "lucide-react";
import { LandingHeading, LandingSection, SectionBg } from "@/components/site/home/landing/primitives";
import type { FreeSubdomainConfig } from "@/lib/content/pricing/types";

function FlowStep({
	label,
	value,
	icon,
}: {
	label: string;
	value: string;
	icon: ReactNode;
}) {
	return (
		<div className="flex items-center gap-3 rounded-lg border border-border bg-background px-3.5 py-3">
			<span className="text-muted-foreground" aria-hidden="true">
				{icon}
			</span>
			<div className="min-w-0">
				<p className="font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground">
					{label}
				</p>
				<p className="truncate font-mono text-xs text-foreground sm:text-[13px]">
					{value}
				</p>
			</div>
		</div>
	);
}

export function FreeSubdomainSection({
	config,
}: {
	config: FreeSubdomainConfig;
}) {
	if (config.availability === "hidden") return null;

	return (
		<LandingSection
			id="free-subdomains"
			ariaLabelledBy="free-subdomains-title"
			bg={<SectionBg />}
			className="py-20 sm:py-24"
		>
			<div className="grid items-center gap-12 lg:grid-cols-2">
				<div className="flex flex-col gap-5">
					<LandingHeading
						label="Notploy Domains"
						accent="#34d399"
						title={
							<span id="free-subdomains-title">{config.title}</span>
						}
						description={config.description}
					/>
					<div className="flex flex-wrap items-center gap-2">
						<span className="rounded-full border border-border px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground">
							{config.availability === "preview"
								? "Planned · preview illustration"
								: "Planned service"}
						</span>
					</div>
					<ul className="grid gap-2.5 sm:grid-cols-2">
						{config.benefits.map((benefit) => (
							<li
								key={benefit}
								className="flex gap-2.5 text-sm leading-relaxed text-foreground"
							>
								<Check className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
								{benefit}
							</li>
						))}
					</ul>
					<Link
						href={config.href}
						variant="plain"
						className="inline-flex h-10 w-fit items-center gap-1.5 rounded-lg border border-border px-4 text-sm font-medium text-foreground no-underline transition-colors hover:border-foreground/25 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
					>
						Explore domains
						<ArrowRight className="size-3.5" aria-hidden="true" />
					</Link>
				</div>

				<figure className="rounded-xl border border-border bg-card/40 p-5 sm:p-7">
					<figcaption className="mb-4 font-mono text-[11px] uppercase tracking-[0.1em] text-muted-foreground">
						Illustrative subdomain flow
					</figcaption>
					<div className="flex flex-col gap-2">
						<FlowStep label="Project" value="my-project" icon={<Server className="size-4" />} />
						<div aria-hidden="true" className="pl-5 font-mono text-xs text-muted-foreground">
							↓
						</div>
						<FlowStep
							label="Public address"
							value={config.exampleSubdomain}
							icon={<Globe className="size-4" />}
						/>
						<div aria-hidden="true" className="pl-5 font-mono text-xs text-muted-foreground">
							↓
						</div>
						<FlowStep
							label="DNS and HTTPS"
							value="DNS configured · HTTPS active"
							icon={<Lock className="size-4" />}
						/>
						<div aria-hidden="true" className="pl-5 font-mono text-xs text-muted-foreground">
							↓
						</div>
						<FlowStep
							label="Destination"
							value="Application service"
							icon={<Check className="size-4" />}
						/>
					</div>
					<p className="mt-4 text-xs leading-relaxed text-muted-foreground">
						This diagram is illustrative. Free subdomains are not available for
						public use yet.
					</p>
				</figure>
			</div>
		</LandingSection>
	);
}
