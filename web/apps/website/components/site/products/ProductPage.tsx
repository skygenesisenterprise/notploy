import { Link } from "@notploy/react";
import clsx from "clsx";
import { ArrowRight, ExternalLink } from "lucide-react";
import type { Metadata } from "next";
import {
	Accordion,
	AccordionContent,
	AccordionItem,
	AccordionTrigger,
} from "@/components/ui/accordion";
import { SiteFrame } from "@/components/site/SiteFrame";
import { LandingHeading, LandingSection, SectionBg } from "@/components/site/home/landing/primitives";
import {
	categoryLabel,
	getProductCategory,
	getRelatedProducts,
} from "@/lib/content/products";
import type { ProductDefinition } from "@/lib/content/products/types";
import { isExternalUrl } from "@/lib/navigation/resolve";
import { SITE_URL } from "@/lib/domain/queries";
import { ProductDemo } from "./ProductDemo";
import { ProductIcon } from "./ProductIcon";
import { ProductNavigation } from "./ProductNavigation";

const SECTION_SCROLL = "scroll-mt-32";

export function ProductBreadcrumb({ product }: { product: ProductDefinition }) {
	const category = getProductCategory(product.category);
	return (
		<nav aria-label="Breadcrumb" className="border-b border-border bg-background">
			<SiteFrame>
				<ol className="flex flex-wrap items-center gap-x-2 gap-y-1 py-3 text-xs text-muted-foreground">
					<li>
						<Link href="/products" variant="plain" className="text-muted-foreground no-underline hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
							Products
						</Link>
					</li>
					<li aria-hidden="true">/</li>
					<li>
						<Link
							href={`/products?category=${product.category}`}
							variant="plain"
							className="text-muted-foreground no-underline hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
						>
							{category?.name ?? categoryLabel(product.category)}
						</Link>
					</li>
					<li aria-hidden="true">/</li>
					<li aria-current="page" className="font-medium text-foreground">
						{product.name}
					</li>
				</ol>
			</SiteFrame>
		</nav>
	);
}

function ProductHero({ product }: { product: ProductDefinition }) {
	return (
		<section
			id="overview"
			aria-labelledby="product-title"
			className={clsx("relative overflow-hidden border-b border-border", SECTION_SCROLL)}
		>
			<div aria-hidden="true" className="lp-scan pointer-events-none absolute inset-x-0 top-0 h-[420px]" />
			<SiteFrame className="relative grid items-center gap-10 py-12 sm:py-16 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:py-20">
				<div className="flex min-w-0 flex-col items-start gap-5">
					<p className="font-mono text-[11px] uppercase tracking-[0.14em] text-muted-foreground">
						<span className="text-primary">{categoryLabel(product.category)}</span>
					</p>
					<h1
						id="product-title"
						className="text-balance font-sans text-[38px] font-medium leading-[1.06] tracking-[-0.04em] text-foreground sm:text-[50px] lg:text-[58px]"
					>
						{product.heroTitle}
					</h1>
					<p className="max-w-xl text-pretty text-base leading-relaxed text-muted-foreground sm:text-[18px]">
						{product.heroDescription}
					</p>
					<div className="mt-1 flex flex-col gap-3 sm:flex-row">
						<Link
							href="/get-started"
							variant="plain"
							className="group inline-flex h-11 items-center justify-center gap-1.5 rounded-lg bg-foreground px-5 text-sm font-semibold text-background no-underline transition-colors hover:bg-foreground/85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
						>
							Get started
							<span aria-hidden="true" className="transition-transform group-hover:translate-x-0.5">→</span>
						</Link>
						<Link
							href={product.documentationUrl}
							variant="plain"
							target="_blank"
							rel="noopener noreferrer"
							className="inline-flex h-11 items-center justify-center gap-1.5 rounded-lg border border-border px-5 text-sm font-medium text-foreground no-underline transition-colors hover:border-foreground/25 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
						>
							Read documentation
							<ExternalLink aria-hidden="true" className="size-3.5" />
						</Link>
					</div>
				</div>

				<div className="min-w-0 rounded-xl border border-border bg-card p-4 shadow-[0_32px_100px_-48px_rgba(0,0,0,0.9)] sm:p-5">
					<div className="flex items-center justify-between gap-3 border-b border-border pb-3">
						<div className="flex items-center gap-2.5">
							<span className="grid size-8 place-items-center rounded-md border border-border bg-background text-foreground">
								<ProductIcon name={product.icon} className="size-4" />
							</span>
							<div>
								<p className="font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground">Notploy workflow</p>
								<p className="text-sm font-medium text-foreground">{product.name}</p>
							</div>
						</div>
						<span className="rounded-full border border-border px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.06em] text-muted-foreground">
							{product.workflow.length} steps
						</span>
					</div>
					<ol className="mt-3 flex flex-col gap-2">
						{product.workflow.map((step, index) => (
							<li key={step.title} className="flex items-center gap-3 rounded-lg border border-border bg-background/60 px-3 py-3">
								<span className="grid size-7 shrink-0 place-items-center rounded-md border border-border font-mono text-[10px] text-primary">
									{String(index + 1).padStart(2, "0")}
								</span>
								<div className="min-w-0">
									<p className="text-sm font-medium text-foreground">{step.title}</p>
									<p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{step.description}</p>
								</div>
							</li>
						))}
					</ol>
					<p className="mt-3 border-t border-border pt-3 text-[11px] leading-relaxed text-muted-foreground">
						{product.shortDescription}
					</p>
				</div>
			</SiteFrame>
		</section>
	);
}

function ProductCapabilities({ product }: { product: ProductDefinition }) {
	return (
		<LandingSection
			id="capabilities"
			ariaLabelledBy="capabilities-title"
			bg={<SectionBg />}
			className={clsx("py-20 sm:py-24", SECTION_SCROLL)}
		>
			<div className="flex flex-col gap-10">
				<LandingHeading
					label="Capabilities"
					accent="#818cf8"
					title={<span id="capabilities-title">Built for your workflow.</span>}
					description={product.description}
				/>
				<ul className="grid gap-px overflow-hidden rounded-xl border border-border bg-border sm:grid-cols-2 lg:grid-cols-4">
					{product.capabilities.map((capability) => (
						<li key={capability.id} className="flex flex-col gap-2 bg-background p-5 sm:p-6">
							<span className="mb-1 grid size-9 place-items-center rounded-lg border border-border bg-card/40 text-foreground">
								<ProductIcon name={capability.icon} className="size-4" />
							</span>
							<h3 className="text-base font-semibold tracking-[-0.01em] text-foreground">
								{capability.title}
							</h3>
							<p className="text-sm leading-relaxed text-muted-foreground">
								{capability.description}
							</p>
						</li>
					))}
				</ul>
			</div>
		</LandingSection>
	);
}

function ProductWorkflow({ product }: { product: ProductDefinition }) {
	return (
		<LandingSection
			id="how-it-works"
			ariaLabelledBy="workflow-title"
			bg={<SectionBg reverse />}
			className={clsx("py-20 sm:py-24", SECTION_SCROLL)}
		>
			<div className="flex flex-col gap-10">
				<LandingHeading
					label="How it works"
					accent="#60a5fa"
					title={<span id="workflow-title">From configuration to running service.</span>}
					description={`A clear workflow for ${product.name.toLowerCase()} in Notploy.`}
				/>
				<ol className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
					{product.workflow.map((step, index) => (
						<li key={step.title} className="relative rounded-xl border border-border bg-background p-5">
							<span className="font-mono text-[11px] text-primary">{String(index + 1).padStart(2, "0")}</span>
							<h3 className="mt-3 text-base font-semibold tracking-[-0.01em] text-foreground">{step.title}</h3>
							<p className="mt-2 text-sm leading-relaxed text-muted-foreground">{step.description}</p>
						</li>
					))}
				</ol>
			</div>
		</LandingSection>
	);
}

function ProductDemoSection({ product }: { product: ProductDefinition }) {
	return (
		<LandingSection
			id="demo"
			ariaLabelledBy="demo-title"
			className={clsx("py-20 sm:py-24", SECTION_SCROLL)}
		>
			<div className="flex flex-col gap-8">
				<LandingHeading
					label="Interactive demonstration"
					accent="#f472b6"
					title={<span id="demo-title">See it in action.</span>}
					description={product.demos[0]?.description ?? `Explore ${product.name} with local illustrative data.`}
				/>
				<div className="rounded-2xl border border-border bg-card/30 p-3 sm:p-5">
					<ProductDemo demoId={product.demoId} />
				</div>
				<p className="text-xs leading-relaxed text-muted-foreground">
					This demonstration runs locally in your browser with deterministic data. It performs no deployment, no authentication and no production API request.
				</p>
			</div>
		</LandingSection>
	);
}

function ProductUseCases({ product }: { product: ProductDefinition }) {
	return (
		<LandingSection
			id="use-cases"
			ariaLabelledBy="use-cases-title"
			bg={<SectionBg />}
			className={clsx("py-20 sm:py-24", SECTION_SCROLL)}
		>
			<div className="flex flex-col gap-10">
				<LandingHeading
					label="Use cases"
					accent="#34d399"
					title={<span id="use-cases-title">Use it in real deployments.</span>}
					description={`Common ways teams use ${product.name} with Notploy.`}
				/>
				<ul className="grid gap-px overflow-hidden rounded-xl border border-border bg-border md:grid-cols-3">
					{product.useCases.map((useCase) => (
						<li key={useCase} className="bg-background p-5 text-sm leading-relaxed text-muted-foreground sm:p-6">
							{useCase}
						</li>
					))}
				</ul>
				{product.integrations.length > 0 ? (
					<div id="integrations" className="scroll-mt-32">
						<h3 className="text-base font-semibold text-foreground">Integrations</h3>
						<ul className="mt-3 flex flex-wrap gap-2">
							{product.integrations.map((integration) => (
								<li key={integration} className="rounded-md border border-border bg-background px-3 py-1.5 text-xs text-muted-foreground">
									{integration}
								</li>
							))}
						</ul>
					</div>
				) : null}
			</div>
		</LandingSection>
	);
}

function ProductAvailability({ product }: { product: ProductDefinition }) {
	return (
		<LandingSection
			id="availability"
			ariaLabelledBy="availability-title"
			className={clsx("py-16 sm:py-20", SECTION_SCROLL)}
		>
			<div className="flex flex-col gap-6">
				<LandingHeading
					label="Availability"
					accent="var(--foreground)"
					title={<span id="availability-title">Available in both deployment models.</span>}
					description={product.availability.note}
				/>
				<div className="grid gap-px overflow-hidden rounded-xl border border-border bg-border sm:grid-cols-2">
					{(["selfHosted", "cloud"] as const).map((key) => (
						<div key={key} className="bg-background p-5 sm:p-6">
							<p className="text-sm font-semibold text-foreground">
								{key === "selfHosted" ? "Self-Hosted" : "Notploy Cloud"}
							</p>
							<p className="mt-2 text-sm text-muted-foreground">{product.availability[key]}</p>
						</div>
					))}
				</div>
				<Link
					href="/pricing"
					variant="plain"
					className="inline-flex w-fit items-center gap-1.5 text-sm font-medium text-primary no-underline underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
				>
					Compare deployment options
					<ArrowRight aria-hidden="true" className="size-3.5" />
				</Link>
			</div>
		</LandingSection>
	);
}

function RelatedProducts({ product }: { product: ProductDefinition }) {
	const related = getRelatedProducts(product);
	if (related.length === 0) return null;
	return (
		<LandingSection
			ariaLabelledBy="related-title"
			bg={<SectionBg reverse />}
			className="py-20 sm:py-24"
		>
			<div className="flex flex-col gap-8">
				<LandingHeading
					label="Related products"
					accent="#fb923c"
					title={<span id="related-title">Explore related capabilities.</span>}
					description="Continue through the platform with products that work well with this capability."
				/>
				<ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
					{related.map((entry) => (
						<li key={entry.id}>
							<Link
								href={entry.canonicalPath}
								variant="plain"
								className="group flex h-full flex-col gap-2 rounded-xl border border-border bg-background p-5 no-underline! transition-colors hover:border-foreground/20 hover:bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
							>
								<div className="flex items-center justify-between gap-3">
									<span className="grid size-8 place-items-center rounded-md border border-border bg-card/40 text-foreground">
										<ProductIcon name={entry.icon} className="size-4" />
									</span>
									<ArrowRight aria-hidden="true" className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" />
								</div>
								<h3 className="mt-1 text-base font-semibold text-foreground group-hover:text-primary">
									{entry.name}
								</h3>
								<p className="text-sm leading-relaxed text-muted-foreground">
									{entry.shortDescription}
								</p>
							</Link>
						</li>
					))}
				</ul>
			</div>
		</LandingSection>
	);
}

function ProductFAQSection({ product }: { product: ProductDefinition }) {
	return (
		<LandingSection
			id="faq"
			ariaLabelledBy="product-faq-title"
			className={clsx("py-20 sm:py-24", SECTION_SCROLL)}
		>
			<div className="grid gap-12 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
				<LandingHeading
					label="FAQ"
					accent="#818cf8"
					title={<span id="product-faq-title">{product.name} questions, answered plainly.</span>}
					description="Practical details about how this capability works in Notploy."
				/>
				<Accordion type="single" collapsible className="w-full border-t border-border">
					{product.faq.map((item, index) => (
						<AccordionItem key={item.question} value={`${index}`} className="border-border">
							<AccordionTrigger className="py-4 text-left text-base font-medium text-foreground hover:no-underline [&>svg]:text-muted-foreground">
								{item.question}
							</AccordionTrigger>
							<AccordionContent className="pb-4 pr-8 text-sm leading-relaxed text-muted-foreground">
								{item.answer}
							</AccordionContent>
						</AccordionItem>
					))}
				</Accordion>
			</div>
		</LandingSection>
	);
}

function ProductCTA({ product }: { product: ProductDefinition }) {
	return (
		<section className="lp-cta relative overflow-hidden border-t border-border py-20 sm:py-24">
			<SiteFrame className="relative z-[2] mx-auto flex max-w-3xl flex-col items-center gap-5 text-center">
				<h2 className="text-balance font-sans text-3xl font-medium tracking-[-0.04em] text-foreground sm:text-5xl sm:leading-[1.04]">
					Ready to get started with {product.name}?
				</h2>
				<p className="max-w-2xl text-balance text-base leading-relaxed text-muted-foreground">
					Install the open-source platform or review the deployment options for your team.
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
						href={product.documentationUrl}
						variant="plain"
						target="_blank"
						rel="noopener noreferrer"
						className="inline-flex h-11 items-center gap-1.5 rounded-lg border border-border px-5 text-sm font-medium text-foreground no-underline transition-colors hover:border-foreground/25 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
					>
						Read {product.name} documentation
						<ExternalLink aria-hidden="true" className="size-3.5" />
					</Link>
				</div>
			</SiteFrame>
		</section>
	);
}

export function ProductPage({ product }: { product: ProductDefinition }) {
	const docsExternal = isExternalUrl(product.documentationUrl);
	const breadcrumbSchema = {
		"@context": "https://schema.org",
		"@type": "BreadcrumbList",
		itemListElement: [
			{ "@type": "ListItem", position: 1, name: "Products", item: `${SITE_URL}/products` },
			{
				"@type": "ListItem",
				position: 2,
				name: categoryLabel(product.category),
				item: `${SITE_URL}/products?category=${product.category}`,
			},
			{
				"@type": "ListItem",
				position: 3,
				name: product.name,
				item: `${SITE_URL}${product.canonicalPath}`,
			},
		],
	};

	return (
		<>
			<script
				type="application/ld+json"
				dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbSchema) }}
			/>
			<ProductBreadcrumb product={product} />
			<ProductNavigation
				docsUrl={product.documentationUrl}
				docsExternal={docsExternal}
			/>
			<div className="relative overflow-hidden bg-background text-foreground">
				<div
					aria-hidden="true"
					className="pointer-events-none absolute inset-y-0 left-1/2 z-[3] hidden w-full max-w-[1536px] -translate-x-1/2 border-x border-dashed border-border/70 xl:block"
				/>
				<ProductHero product={product} />
				<ProductCapabilities product={product} />
				<ProductWorkflow product={product} />
				<ProductDemoSection product={product} />
				<ProductUseCases product={product} />
				<ProductAvailability product={product} />
				<RelatedProducts product={product} />
				<ProductFAQSection product={product} />
				<ProductCTA product={product} />
			</div>
		</>
	);
}

export type ProductPageMetadata = Metadata;
