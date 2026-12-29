import { CtaBand, LinkList, Section } from "@/components/site/Sections";
import { PageHeader } from "@/components/site/PageHeader";
import { Button } from "@/components/ui/button";
import { installSection } from "@/lib/content/home";
import { links } from "@/lib/content/site";
import { pageMetadata } from "@/lib/domain/queries";
import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = pageMetadata({
	title: "Get started",
	description:
		"Choose how you want to deploy and manage your applications with Notploy: Self-Hosted or Notploy Cloud.",
	path: "/get-started",
});

export default function GetStartedPage() {
	return (
		<>
			<PageHeader
				eyebrow="Get started"
				title="Get started with Notploy."
				description="Choose how you want to deploy and manage your applications."
				breadcrumbs={[{ name: "Get started", path: "/get-started" }]}
			/>

			<Section
				id="self-hosted"
				eyebrow="Option 1"
				title="Self-Hosted"
				description="Run Notploy on your own infrastructure with full control over your servers and deployments."
				actions={
					<>
						<Button asChild>
							<Link href="/#install">Install Notploy</Link>
						</Button>
						<Button variant="outline" asChild>
							<a href={links.docs.installation} target="_blank" rel="noopener noreferrer">
								Read installation guide ↗
							</a>
						</Button>
					</>
				}
			>
				<div className="grid gap-8 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)]">
					<div className="space-y-4 text-sm leading-relaxed text-muted-foreground">
						<p>
							Notploy Self-Hosted is open-source software under Apache-2.0. It
							runs on a Linux server you control and manages Docker servers,
							applications, Compose stacks and databases.
						</p>
						<div className="border border-border bg-muted/30 p-4">
							<p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
								Installation command
							</p>
							<code className="mt-2 block break-all font-mono text-xs text-foreground">
								{installSection.command}
							</code>
						</div>
						<p>
							Prerequisites: a supported Linux server with root access, ports 80
							and 443 available, and enough memory for the applications you
							build. Docker is installed automatically when it is missing.
						</p>
					</div>
					<div>
						<h2 className="text-sm font-semibold">Supported deployment</h2>
						<ul className="mt-3 space-y-2 text-sm text-muted-foreground">
							<li>Local Notploy server for the control plane and applications</li>
							<li>Remote Docker servers managed over SSH</li>
							<li>Docker Swarm clusters for replication across nodes</li>
						</ul>
						<a
							href={links.docs.deploymentOptions}
							target="_blank"
							rel="noopener noreferrer"
							className="mt-4 inline-block text-sm font-medium text-primary underline-offset-4 hover:underline"
						>
							Deployment options documentation ↗
						</a>
					</div>
				</div>
			</Section>

			<Section
				id="cloud"
				eyebrow="Option 2"
				title="Notploy Cloud"
				description="Discover the hosted Notploy experience without maintaining the control plane yourself."
				actions={
					<>
						<Button asChild>
							<a href={links.app} target="_blank" rel="noopener noreferrer">
								Open Notploy Cloud ↗
							</a>
						</Button>
						<Button variant="outline" asChild>
							<a href={links.docs.cloud} target="_blank" rel="noopener noreferrer">
								About Notploy Cloud ↗
							</a>
						</Button>
					</>
				}
			>
				<div className="space-y-3 text-sm leading-relaxed text-muted-foreground">
					<p>
						The control plane (dashboard and management layer) is hosted by
						Notploy. Your applications run on servers you bring or on managed
						servers, with the same platform and API as Self-Hosted.
					</p>
					<p>
						Open Notploy Cloud to continue with the hosted onboarding flow. No
						separate registration form is hosted on this website.
					</p>
				</div>
			</Section>

			<Section
				title="Additional resources"
				description="Documentation, source code, templates and community support for both editions."
			>
				<div className="max-w-2xl">
					<LinkList
						links={[
							{ label: "Documentation", href: links.docs.home, external: true },
							{ label: "GitHub repository", href: links.github, external: true },
							{ label: "Templates", href: links.templates, external: true },
							{ label: "Community support", href: links.discord, external: true },
							{ label: "Help and support", href: "/resources/support" },
						]}
					/>
				</div>
			</Section>

			<CtaBand
				title="Need help choosing?"
				description="Tell us how you want to run your applications. We can point to the right edition and installation path."
				primary={{ href: "/contact-sales", label: "Contact sales" }}
				secondary={{ href: links.docs.home, label: "Read documentation", external: true }}
			/>
		</>
	);
}
