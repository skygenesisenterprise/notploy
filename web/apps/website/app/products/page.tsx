import { Link } from "@notploy/react";
import { ArrowRight, ExternalLink } from "lucide-react";
import type { Metadata } from "next";
import { SiteFrame } from "@/components/site/SiteFrame";
import { ProductCatalogue, type CatalogueItem } from "@/components/site/products/ProductCatalogue";
import { Eyebrow } from "@/components/site/home/landing/primitives";
import {
	categoryLabel,
	productDefinitions,
} from "@/lib/content/products";
import { links } from "@/lib/content/site";
import { pageMetadata } from "@/lib/domain/queries";

export const metadata: Metadata = pageMetadata({
	title: "Products",
	description:
		"Explore the Notploy product catalogue: application deployment, Docker Compose, databases, servers, networking, security and operations.",
	path: "/products",
});

export default function ProductsPage() {
	const items: CatalogueItem[] = productDefinitions
		.filter((product) => product.published)
		.map((product) => ({
			id: product.id,
			name: product.name,
			category: product.category,
			categoryName: categoryLabel(product.category),
			href: product.canonicalPath,
			shortDescription: product.shortDescription,
			icon: product.icon,
			searchAliases: product.searchAliases,
		}));

	return (
		<div className="relative overflow-hidden bg-background text-foreground">
			<div
				aria-hidden="true"
				className="pointer-events-none absolute inset-y-0 left-1/2 z-[3] hidden w-full max-w-[1536px] -translate-x-1/2 border-x border-dashed border-border/70 xl:block"
			/>
			<section className="relative overflow-hidden border-b border-border">
				<div aria-hidden="true" className="lp-scan pointer-events-none absolute inset-x-0 top-0 h-[420px]" />
				<SiteFrame className="relative flex flex-col items-center gap-5 py-12 text-center sm:py-16 lg:py-20">
					<Eyebrow label="Notploy products" accent="#818cf8" />
					<h1 className="lp-fu mx-auto max-w-4xl text-balance font-sans text-[40px] font-medium leading-[1.07] tracking-[-0.04em] text-foreground sm:text-[54px] lg:text-[62px]">
						Everything you need to deploy
						<br />
						and manage applications.
					</h1>
					<p className="lp-fu mx-auto max-w-2xl text-balance text-base leading-relaxed text-muted-foreground sm:text-[18px]">
						Explore the tools that bring application deployment, infrastructure
						management, networking and observability together in one
						open-source platform.
					</p>
					<div className="lp-fu mt-1 flex flex-col items-center gap-3 sm:flex-row">
						<Link
							href="/get-started"
							variant="plain"
							className="group inline-flex h-11 items-center gap-1.5 rounded-lg bg-foreground px-5 text-sm font-semibold text-background no-underline transition-colors hover:bg-foreground/85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
						>
							Get started
							<span aria-hidden="true" className="transition-transform group-hover:translate-x-0.5">→</span>
						</Link>
						<Link
							href={links.docs.home}
							variant="plain"
							target="_blank"
							rel="noopener noreferrer"
							className="inline-flex h-11 items-center gap-1.5 rounded-lg border border-border px-5 text-sm font-medium text-foreground no-underline transition-colors hover:border-foreground/25 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
						>
							Read documentation
							<ExternalLink aria-hidden="true" className="size-3.5" />
						</Link>
					</div>
				</SiteFrame>
			</section>

			<ProductCatalogue items={items} />

			<section className="border-b border-border py-14 sm:py-16">
				<div className="mx-auto w-full max-w-[1536px] px-5 sm:px-6 lg:px-8">
					<div className="flex flex-col items-start justify-between gap-5 rounded-xl border border-border bg-card/30 p-6 sm:flex-row sm:items-center sm:p-8">
						<div>
							<p className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
								Templates
							</p>
							<h2 className="mt-2 font-sans text-2xl font-medium tracking-[-0.03em] text-foreground">
								Start from a ready-to-deploy application.
							</h2>
							<p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
								Browse Docker Compose blueprints for open-source applications
								and deploy them on your own servers.
							</p>
						</div>
						<Link
							href="/templates"
							variant="plain"
							className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-lg border border-border px-4 text-sm font-medium text-foreground no-underline hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
						>
							Explore templates
							<ArrowRight aria-hidden="true" className="size-3.5" />
						</Link>
					</div>
				</div>
			</section>

			<section className="lp-cta relative overflow-hidden py-20 sm:py-24">
				<SiteFrame className="relative z-[2] mx-auto flex max-w-3xl flex-col items-center gap-5 text-center">
					<h2 className="text-balance font-sans text-3xl font-medium tracking-[-0.04em] text-foreground sm:text-5xl sm:leading-[1.04]">
						One platform for your applications.
					</h2>
					<p className="max-w-xl text-balance text-base leading-relaxed text-muted-foreground">
						Install the open-source platform or compare deployment options for
						your team.
					</p>
					<div className="mt-1 flex flex-col items-center gap-3 sm:flex-row">
						<Link
							href="/get-started"
							variant="plain"
							className="group inline-flex h-11 items-center gap-1.5 rounded-lg bg-foreground px-5 text-sm font-semibold text-background no-underline transition-colors hover:bg-foreground/85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
						>
							Get started
							<span aria-hidden="true" className="transition-transform group-hover:translate-x-0.5">→</span>
						</Link>
						<Link
							href="/pricing"
							variant="plain"
							className="inline-flex h-11 items-center rounded-lg border border-border px-5 text-sm font-medium text-foreground no-underline transition-colors hover:border-foreground/25 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
						>
							Compare deployment options
						</Link>
					</div>
				</SiteFrame>
			</section>
		</div>
	);
}
