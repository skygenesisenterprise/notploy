import { CapabilityPage } from "@/components/site/CapabilityPage";
import { pageMetadata } from "@/lib/domain/queries";
import type { Metadata } from "next";

export const metadata: Metadata = pageMetadata({
	title: "Self-Hosted",
	description:
		"Run Notploy on your own infrastructure with full control over your servers and deployments.",
	path: "/self-hosted",
});

export default function SelfHostedPage() {
	return (
		<CapabilityPage
			destinationId="self-hosted"
			eyebrow="Deployment model"
			parent={{ name: "Solutions", path: "/solutions" }}
		/>
	);
}
