import { Link } from "@notploy/react";
import { ArrowRight } from "lucide-react";
import { LandingHeading, LandingSection } from "@/components/site/home/landing/primitives";
import type { SpecialProgram } from "@/lib/content/pricing/types";

export function SpecialPrograms({
	programs,
}: {
	programs: readonly SpecialProgram[];
}) {
	if (programs.length === 0) return null;

	return (
		<LandingSection
			id="programs"
			ariaLabelledBy="programs-title"
			className="py-20 sm:py-24"
		>
			<div className="flex flex-col gap-10">
				<LandingHeading
					label="Programmes"
					accent="#f472b6"
					title={<span id="programs-title">Building something new?</span>}
					description="Support programmes for students, early-stage startups and open-source maintainers."
					center
				/>
				<ul className="grid gap-5 md:grid-cols-3">
					{programs.map((program) => (
						<li
							key={program.id}
							className="flex h-full flex-col rounded-xl border border-border bg-background p-6"
						>
							<h3 className="text-base font-semibold text-foreground">
								{program.name}
							</h3>
							<p className="mt-2 flex-1 text-sm leading-relaxed text-muted-foreground">
								{program.description}
							</p>
							<Link
								href={program.href}
								variant="plain"
								className="mt-5 inline-flex items-center gap-1.5 text-sm font-medium text-primary no-underline underline-offset-4 hover:underline"
							>
								Learn more
								<ArrowRight className="size-3.5" aria-hidden="true" />
							</Link>
						</li>
					))}
				</ul>
			</div>
		</LandingSection>
	);
}
