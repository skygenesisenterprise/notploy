import { Link } from "@notploy/react";
import { ExternalLink, Terminal } from "lucide-react";
import type { Metadata } from "next";
import { SiteFrame } from "@/components/site/SiteFrame";
import { Eyebrow } from "@/components/site/home/landing/primitives";
import { TemplatesCatalogue } from "@/components/site/products/TemplatesCatalogue";
import { links } from "@/lib/content/site";
import {
	templateCategories,
	templateItems,
	templatesExternalUrl,
} from "@/lib/content/templates";
import { pageMetadata } from "@/lib/domain/queries";

export const metadata: Metadata = pageMetadata({
	title: "Templates",
	description:
		"Browse Notploy Docker Compose templates for self-hosted applications, automation, media, observability, analytics and security.",
	path: "/templates",
});

export default function TemplatesPage() {
	return (
		<div className="relative overflow-hidden bg-background text-foreground">
			<div
				aria-hidden="true"
				className="pointer-events-none absolute inset-y-0 left-1/2 z-[3] hidden w-full max-w-[1536px] -translate-x-1/2 border-x border-dashed border-border/70 xl:block"
			/>
			<section className="relative overflow-hidden border-b border-border">
				<div aria-hidden="true" className="lp-scan pointer-events-none absolute inset-x-0 top-0 h-[420px]" />
				<SiteFrame className="relative flex flex-col items-center gap-5 py-12 text-center sm:py-16 lg:py-20">
					<Eyebrow label="Templates" accent="#34d399" />
					<h1 className="lp-fu mx-auto max-w-4xl text-balance font-sans text-[40px] font-medium leading-[1.07] tracking-[-0.04em] text-foreground sm:text-[54px] lg:text-[62px]">
						Start with a ready-to-deploy application.
					</h1>
					<p className="lp-fu mx-auto max-w-2xl text-balance text-base leading-relaxed text-muted-foreground sm:text-[18px]">
						One-click Docker Compose blueprints for open-source applications,
						ready to deploy on your own server. Read the file, change it, own it.
					</p>
					<div className="lp-fu mt-1 flex flex-col items-center gap-3 sm:flex-row">
						<Link
							href={links.templates}
							variant="plain"
							target="_blank"
							rel="noopener noreferrer"
							className="inline-flex h-11 items-center gap-1.5 rounded-lg bg-foreground px-5 text-sm font-semibold text-background no-underline transition-colors hover:bg-foreground/85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
						>
							Explore all templates 
							<ExternalLink aria-hidden="true" className="size-3.5" />
						</Link>
						<Link
							href="/get-started"
							variant="plain"
							className="inline-flex h-11 items-center gap-1.5 rounded-lg border border-border px-5 text-sm font-medium text-foreground no-underline transition-colors hover:border-foreground/25 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
						>
							Get started
						</Link>
					</div>
				</SiteFrame>
			</section>

			<TemplatesCatalogue
				templates={templateItems}
				categories={templateCategories}
				externalUrl={templatesExternalUrl}
			/>

			<section className="border-b border-border py-14 sm:py-16">
				<div className="mx-auto w-full max-w-[1536px] px-5 sm:px-6 lg:px-8">
					<div className="grid gap-5 lg:grid-cols-2">
						<article className="rounded-xl border border-border bg-card/30 p-6 sm:p-8">
							<div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.1em] text-muted-foreground">
								<Terminal className="size-4" aria-hidden="true" />
								Installation guidance
							</div>
							<h2 className="mt-3 font-sans text-2xl font-medium tracking-[-0.03em] text-foreground">
								Deploy from a template on your own server.
							</h2>
							<ol className="mt-4 flex flex-col gap-2.5 text-sm leading-relaxed text-muted-foreground">
								<li>1. Install Notploy from the installation guide.</li>
								<li>2. Connect the Docker server or cluster that will run the application.</li>
								<li>3. Open the template Compose definition, review its services, variables and volumes.</li>
								<li>4. Deploy the stack and configure domains, routing and backups as needed.</li>
							</ol>
							<div className="mt-5 flex flex-wrap gap-3">
								<Link href={links.docs.installation} variant="plain" target="_blank" rel="noopener noreferrer" className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-border px-4 text-sm font-medium text-foreground no-underline hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
									Installation guide
									<ExternalLink className="size-3.5" aria-hidden="true" />
								</Link>
								<Link href="/products/docker-compose" variant="plain" className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-border px-4 text-sm font-medium text-foreground no-underline hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
									Docker Compose in Notploy
								</Link>
							</div>
						</article>
						<article className="rounded-xl border border-border bg-card/30 p-6 sm:p-8">
							<div className="font-mono text-[11px] uppercase tracking-[0.1em] text-muted-foreground">
								Related products
							</div>
							<h2 className="mt-3 font-sans text-2xl font-medium tracking-[-0.03em] text-foreground">
								What templates rely on.
							</h2>
							<p className="mt-3 text-sm leading-relaxed text-muted-foreground">
								Most blueprints combine several platform capabilities. Review
								these products before deploying a template stack.
							</p>
							<ul className="mt-4 grid gap-2.5 sm:grid-cols-2">
								{[
									{ label: "Docker Compose", href: "/products/docker-compose" },
									{ label: "Applications", href: "/products/applications" },
									{ label: "Databases", href: "/products/databases" },
									{ label: "Storage & Volumes", href: "/products/storage" },
								].map((entry) => (
									<li key={entry.href}>
										<Link href={entry.href} variant="plain" className="flex items-center justify-between gap-2 rounded-md border border-border bg-background px-3 py-2.5 text-sm text-foreground no-underline hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
											{entry.label}
											<span aria-hidden="true">→</span>
										</Link>
									</li>
								))}
							</ul>
						</article>
					</div>
				</div>
			</section>

			<section className="lp-cta relative overflow-hidden py-20 sm:py-24">
				<SiteFrame className="relative z-[2] mx-auto flex max-w-3xl flex-col items-center gap-5 text-center">
					<h2 className="text-balance font-sans text-3xl font-medium tracking-[-0.04em] text-foreground sm:text-5xl sm:leading-[1.04]">
						Ready to deploy from a template?
					</h2>
					<p className="max-w-xl text-balance text-base leading-relaxed text-muted-foreground">
						Install Notploy on your server or choose the deployment model that
						fits your team.
					</p>
					<div className="mt-1 flex flex-col items-center gap-3 sm:flex-row">
						<Link href="/get-started" variant="plain" className="inline-flex h-11 items-center gap-1.5 rounded-lg bg-foreground px-5 text-sm font-semibold text-background no-underline hover:bg-foreground/85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
							Get started
							<span aria-hidden="true">→</span>
						</Link>
						<Link href="/pricing" variant="plain" className="inline-flex h-11 items-center rounded-lg border border-border px-5 text-sm font-medium text-foreground no-underline transition-colors hover:border-foreground/25 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
							Compare deployment options
						</Link>
					</div>
				</SiteFrame>
			</section>
		</div>
	);
}
