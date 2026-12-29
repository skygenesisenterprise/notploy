import type { Metadata } from "next";
import { HeroSection } from "@/components/site/home/HeroSection";
import { DemoSection } from "@/components/site/home/DemoSection";
import { TechnologySection } from "@/components/site/home/TechnologySection";
import { DeploymentSection } from "@/components/site/home/DeploymentSection";
import { ComposeSection } from "@/components/site/home/ComposeSection";
import { InfrastructureSection } from "@/components/site/home/InfrastructureSection";
import { PoweredBySection } from "@/components/site/home/PoweredBySection";
import { TrustedBySection } from "@/components/site/home/TrustedBySection";
import { NetworkingSection } from "@/components/site/home/NetworkingSection";
import { DatabaseSection } from "@/components/site/home/DatabaseSection";
import { DeveloperToolsSection } from "@/components/site/home/DeveloperToolsSection";
import { TemplatesSection } from "@/components/site/home/TemplatesSection";
import { OpenSourceSection } from "@/components/site/home/OpenSourceSection";
import { ObservabilitySection } from "@/components/site/home/ObservabilitySection";
import { PlatformOverview } from "@/components/site/home/PlatformOverview";
import { StatsSection } from "@/components/site/home/StatsSection";
import { DeploymentOptionsSection } from "@/components/site/home/DeploymentOptionsSection";
import { FaqSection } from "@/components/site/home/FaqSection";
import { FinalCtaSection } from "@/components/site/home/FinalCtaSection";
import { links } from "@/lib/content/site";
import { SITE_NAME, SITE_URL, pageMetadata } from "@/lib/domain/queries";

const title = "Notploy — Open-Source Application Deployment Platform";
const description =
	"Deploy and manage Docker applications, databases and services on your own infrastructure with Notploy, an open-source application deployment platform.";

export const metadata: Metadata = {
	...pageMetadata({ title, description, path: "/" }),
	title: { absolute: title },
};

const structuredData = {
	"@context": "https://schema.org",
	"@graph": [
		{
			"@type": "Organization",
			name: "Notploy",
			legalName: "Sky Genesis Enterprise",
			url: SITE_URL,
			logo: `${SITE_URL}/icon.svg`,
			description: "Open-source application deployment platform developed by Sky Genesis Enterprise.",
			sameAs: [links.github, links.skyGenesis],
		},
		{
			"@type": "WebSite",
			name: SITE_NAME,
			url: SITE_URL,
			inLanguage: "en",
			description,
		},
		{
			"@type": "SoftwareApplication",
			name: "Notploy",
			applicationCategory: "DeveloperApplication",
			operatingSystem: "Linux",
			url: SITE_URL,
			description,
			license: "https://www.apache.org/licenses/LICENSE-2.0",
			codeRepository: links.github,
			publisher: {
				"@type": "Organization",
				name: "Sky Genesis Enterprise",
				url: links.skyGenesis,
			},
		},
	],
};

export default function HomePage() {
	return (
		<>
			<script
				type="application/ld+json"
				dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }}
			/>

			<div className="relative overflow-hidden bg-background text-foreground">
				<div
					aria-hidden="true"
					className="pointer-events-none absolute inset-y-0 left-1/2 z-[3] hidden w-full max-w-[1536px] -translate-x-1/2 border-x border-dashed border-border/70 xl:block"
				/>
				<main>
					<HeroSection />
					<TechnologySection />
					<DemoSection />
					<PlatformOverview />
					<DeploymentSection />
					<ComposeSection />
					<DatabaseSection />
					<InfrastructureSection />
					<PoweredBySection />
					<NetworkingSection />
					<ObservabilitySection />
					<DeveloperToolsSection />
					<TemplatesSection />
					<OpenSourceSection />
					<StatsSection />
					<TrustedBySection />
					<DeploymentOptionsSection />
					<FaqSection />
					<FinalCtaSection />
				</main>
			</div>
		</>
	);
}
