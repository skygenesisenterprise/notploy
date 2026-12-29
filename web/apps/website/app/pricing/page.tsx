import type { Metadata } from "next";
import { PricingHero } from "@/components/site/pricing/PricingHero";
import { PricingExperience } from "@/components/site/pricing/PricingExperience";
import { DeploymentComparison } from "@/components/site/pricing/DeploymentComparison";
import { IncludedFeatures } from "@/components/site/pricing/IncludedFeatures";
import { AdditionalServices } from "@/components/site/pricing/AdditionalServices";
import { FreeSubdomainSection } from "@/components/site/pricing/FreeSubdomainSection";
import { FeatureComparison } from "@/components/site/pricing/FeatureComparison";
import { SpecialPrograms } from "@/components/site/pricing/SpecialPrograms";
import { PricingFAQ } from "@/components/site/pricing/PricingFAQ";
import { PricingCTA } from "@/components/site/pricing/PricingCTA";
import { TrustedBySection } from "@/components/site/home/TrustedBySection";
import {
	getVisiblePlans,
	productionPricingConfig,
} from "@/lib/content/pricing/index";
import type { PricingConfig } from "@/lib/content/pricing/types";
import { pageMetadata } from "@/lib/domain/queries";

export const metadata: Metadata = pageMetadata({
	title: "Pricing",
	description:
		"Compare Notploy Self-Hosted, Cloud and Enterprise deployment options. Explore platform features, infrastructure requirements and available support.",
	path: "/pricing",
});

async function loadPricingConfig(): Promise<PricingConfig> {
	if (process.env.NODE_ENV === "development") {
		return (await import("@/lib/content/pricing/preview")).previewPricingConfig;
	}
	return productionPricingConfig;
}

export default async function PricingPage() {
	const config = await loadPricingConfig();
	const plans = getVisiblePlans(config.plans);

	return (
		<div className="relative overflow-hidden bg-background text-foreground">
			<div
				aria-hidden="true"
				className="pointer-events-none absolute inset-y-0 left-1/2 z-[3] hidden w-full max-w-[1536px] -translate-x-1/2 border-x border-dashed border-border/70 xl:block"
			/>
			<main>
				<PricingHero />
				<PricingExperience plans={plans} source={config.source} />
				<DeploymentComparison />
				<IncludedFeatures />
				<AdditionalServices services={config.addons} />
				<FreeSubdomainSection config={config.freeSubdomains} />
				<FeatureComparison categories={config.features} />
				<SpecialPrograms programs={config.programs} />
				<TrustedBySection />
				<PricingFAQ items={config.faqs} />
				<PricingCTA />
			</main>
		</div>
	);
}
