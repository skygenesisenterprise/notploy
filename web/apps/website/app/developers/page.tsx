import { CtaBand, Section } from "@/components/site/Sections";
import { PageHeader } from "@/components/site/PageHeader";
import { Button } from "@/components/ui/button";
import { getMegaMenus } from "@/lib/content/navigation";
import { links } from "@/lib/content/site";
import { pageMetadata } from "@/lib/domain/queries";
import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = pageMetadata({
	title: "Developers",
	description:
		"Developer hub for Notploy: documentation, API, CLI, integrations and open-source resources.",
	path: "/developers",
});

export default function DevelopersPage() {
	const developers = getMegaMenus().find((menu) => menu.id === "developers");
	if (!developers) return null;

	return (
		<>
			<PageHeader
				eyebrow="Developers"
				title="Build and automate with Notploy."
				description="Use the documentation, API, CLI, webhooks and integrations to manage deployments from your own workflow."
				breadcrumbs={[{ name: "Developers", path: "/developers" }]}
				actions={
					<>
						<Button asChild>
							<a href={links.docs.home} target="_blank" rel="noopener noreferrer">
								Read documentation ↗
							</a>
						</Button>
						<Button variant="outline" asChild>
							<Link href={links.github}>GitHub repository ↗</Link>
						</Button>
					</>
				}
			/>

			{developers.columns.map((column) => (
				<Section key={column.heading} title={column.heading}>
					<ul className="grid gap-px border border-border bg-border sm:grid-cols-2 lg:grid-cols-3">
						{column.items.map((item) => (
							<li key={`${column.heading}-${item.href}`} className="bg-background">
								<Link
									href={item.href}
									target={item.external ? "_blank" : undefined}
									rel={item.external ? "noopener noreferrer" : undefined}
									className="group flex h-full flex-col p-5 no-underline transition-colors hover:bg-muted/40"
								>
									<h3 className="text-base font-semibold text-foreground group-hover:text-primary">
										{item.label}
										{item.external ? " ↗" : ""}
									</h3>
									{item.description ? (
										<p className="mt-2 text-sm leading-relaxed text-muted-foreground">
											{item.description}
										</p>
									) : null}
								</Link>
							</li>
						))}
					</ul>
				</Section>
			))}

			<CtaBand
				title="Start with Notploy"
				description="Install Notploy on your own server or discover the hosted Cloud experience."
				primary={{ href: "/get-started", label: "Get started" }}
				secondary={{ href: links.docs.home, label: "Documentation", external: true }}
			/>
		</>
	);
}
