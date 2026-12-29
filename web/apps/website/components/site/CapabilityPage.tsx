import { CtaBand, LinkList, Section } from "@/components/site/Sections";
import { PageHeader } from "@/components/site/PageHeader";
import { Button } from "@/components/ui/button";
import { getDestination } from "@/lib/navigation/destinations";
import Link from "next/link";

export function CapabilityPage({
	destinationId,
	eyebrow,
	parent,
}: {
	destinationId: string;
	eyebrow: string;
	parent: { name: string; path: string };
}) {
	const destination = getDestination(destinationId);
	const description = destination.description ?? "";
	const title = destination.label;

	return (
		<>
			<PageHeader
				eyebrow={eyebrow}
				title={title}
				description={description}
				breadcrumbs={[
					{ name: "Home", path: "/" },
					parent,
					{ name: title, path: destination.canonicalPath ?? parent.path },
				]}
				actions={
					<>
						<Button asChild>
							<Link href="/get-started">Get started</Link>
						</Button>
						<Button variant="outline" asChild>
							<Link href={parent.path}>Back to {parent.name}</Link>
						</Button>
					</>
				}
			/>

			<Section
				eyebrow={eyebrow}
				title={`About ${title}`}
				description={description}
			>
				<div className="max-w-3xl space-y-4 text-sm leading-relaxed text-muted-foreground">
					<p>
						{title} is part of the Notploy platform. Use it with the same
						control plane, API and audit trail as the rest of your deployment
						workflow.
					</p>
					<p>
						This page introduces the capability. Follow the getting started
						guide to install Notploy or open the hosted Cloud experience.
					</p>
				</div>
			</Section>

			<Section title="Useful links">
				<div className="max-w-2xl">
					<LinkList
						links={[
							{ label: parent.name, href: parent.path },
							{ label: "Get started with Notploy", href: "/get-started" },
							{ label: "Contact sales", href: "/contact-sales" },
							{ label: "Documentation", href: "/resources/documentation" },
							{ label: "Help and support", href: "/resources/support" },
						]}
					/>
				</div>
			</Section>

			<CtaBand
				title={`Start using ${title}`}
				description="Choose Self-Hosted or Notploy Cloud and follow the installation or onboarding path."
				primary={{ href: "/get-started", label: "Get started" }}
				secondary={{ href: parent.path, label: `All ${parent.name}` }}
			/>
		</>
	);
}
