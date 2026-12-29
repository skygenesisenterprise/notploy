import { LandingHeading, LandingSection, SectionBg } from "@/components/site/home/landing/primitives";
import { DeploymentIllustration } from "./DeploymentIllustration";
import { ResponsibilityTable } from "./ResponsibilityTable";

export function DeploymentComparison() {
	return (
		<LandingSection
			id="deployment-models"
			ariaLabelledBy="deployment-models-title"
			bg={<SectionBg />}
			className="py-20 sm:py-24"
		>
			<div className="flex flex-col gap-10">
				<LandingHeading
					label="Deployment models"
					accent="#60a5fa"
					title={
						<span id="deployment-models-title">
							Understand what you're paying for.
						</span>
					}
					description="Choose where Notploy runs, who manages the platform and where your applications are deployed."
					center
				/>

				<div className="grid gap-5 lg:grid-cols-2">
					<DeploymentIllustration mode="self-hosted" />
					<DeploymentIllustration mode="cloud" />
				</div>

				<div>
					<h3 className="mb-4 font-sans text-xl font-medium tracking-[-0.02em] text-foreground">
						Responsibility comparison
					</h3>
					<ResponsibilityTable />
				</div>
			</div>
		</LandingSection>
	);
}
