import { PlatformDemo } from "@/components/site/demos/PlatformDemo";
import { SiteFrame } from "@/components/site/SiteFrame";
import { LandingHeading } from "./landing/primitives";

export function DemoSection() {
	return (
		<section
			id="demo"
			aria-label="Interactive platform demonstration"
			className="relative scroll-mt-20 border-b border-border py-16 sm:py-20"
		>
			<SiteFrame className="flex flex-col gap-10">
				<LandingHeading
					center
					label="The Notploy Platform"
					accent="#a78bfa"
					title="One platform. Complete control."
					description="Deploy applications, manage infrastructure and operate your services from a unified platform."
				/>
				<PlatformDemo />
			</SiteFrame>
		</section>
	);
}
