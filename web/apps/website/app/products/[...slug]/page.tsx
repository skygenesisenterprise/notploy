import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ProductPage } from "@/components/site/products/ProductPage";
import { CapabilityPage } from "@/components/site/CapabilityPage";
import {
	AvailabilityTable,
	DeliveryModels,
	PricingTable,
	RelatedProducts as LegacyRelatedProducts,
	SpecGroups,
} from "@/components/catalogue/CatalogueViews";
import { CtaBand, Section } from "@/components/site/Sections";
import { PageHeader } from "@/components/site/PageHeader";
import { AvailabilityBadge } from "@/components/site/StatusBadge";
import { Button } from "@/components/ui/button";
import { getProductByPath, productDefinitions } from "@/lib/content/products";
import { destinationList, getDestinationByPath } from "@/lib/navigation/destinations";
import {
	FAMILIES,
	SITE_URL,
	getDetailedProducts,
	getPlansForProduct,
	getProductByRoute,
	pageMetadata,
} from "@/lib/domain/queries";
import { hasProductDetail } from "@/lib/domain/schema";
import Link from "next/link";

type PageProps = { params: Promise<{ slug: string[] }> };

export function generateStaticParams() {
	const products = productDefinitions
		.filter((product) => product.published)
		.map((product) => ({
			slug: product.canonicalPath.replace("/products/", "").split("/"),
		}));
	const legacy = getDetailedProducts().flatMap((product) =>
		product.route
			? [{ slug: product.route.replace("/products/", "").split("/") }]
			: [],
	);
	const capabilities = destinationList
		.filter(
			(destination) =>
				destination.canonicalPath?.startsWith("/products/") &&
				destination.status !== "unavailable",
		)
		.map((destination) => ({
			slug: destination.canonicalPath!.replace("/products/", "").split("/"),
		}));
	const seen = new Set<string>();
	return [...products, ...legacy, ...capabilities].filter((entry) => {
		const key = entry.slug.join("/");
		if (seen.has(key)) return false;
		seen.add(key);
		return true;
	});
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
	const { slug } = await params;
	const path = `/products/${slug.join("/")}`;
	const product = getProductByPath(path);
	if (product?.published) {
		return pageMetadata({
			title: product.seo.title,
			description: product.seo.description,
			path: product.canonicalPath,
		});
	}
	const destination = getDestinationByPath(path);
	if (destination) {
		return pageMetadata({
			title: destination.label,
			description: destination.description ?? "",
			path,
		});
	}
	const legacy = getProductByRoute(path);
	if (!legacy || !hasProductDetail(legacy)) {
		return { title: "Product not found", robots: { index: false } };
	}
	return pageMetadata({
		title: legacy.seo.title,
		description: legacy.seo.description,
		path: legacy.route,
	});
}

export default async function ProductRoutePage({ params }: PageProps) {
	const { slug } = await params;
	const path = `/products/${slug.join("/")}`;
	const product = getProductByPath(path);
	if (product?.published) {
		return <ProductPage product={product} />;
	}

	// Preserve legacy destinations that are not part of the current registry.
	const destination = getDestinationByPath(path);
	if (destination) {
		return (
			<CapabilityPage
				destinationId={destination.id}
				eyebrow="Products"
				parent={{ name: "Products", path: "/products" }}
			/>
		);
	}

	const legacy = getProductByRoute(path);
	if (!legacy || !hasProductDetail(legacy)) notFound();

	const family = FAMILIES[legacy.family];
	const plans = getPlansForProduct(legacy.id);
	const breadcrumbs = [
		{ name: "Products", path: "/products" },
		{ name: family.name, path: family.route },
		{ name: legacy.name, path: legacy.route },
	];
	const serviceSchema = {
		"@context": "https://schema.org",
		"@type": "Service",
		name: legacy.name,
		description: legacy.summary,
		serviceType: family.name,
		url: `${SITE_URL}${legacy.route}`,
		provider: { "@type": "Organization", name: "Notploy", url: SITE_URL },
	};

	return (
		<>
			<script
				type="application/ld+json"
				dangerouslySetInnerHTML={{ __html: JSON.stringify(serviceSchema) }}
			/>
			<PageHeader
				eyebrow={family.name}
				title={legacy.name}
				description={legacy.summary}
				breadcrumbs={breadcrumbs}
				actions={
					<>
						<Button asChild>
							<Link href="/contact-sales">Discuss this product</Link>
						</Button>
						{legacy.docsPath && (
							<Button variant="outline" asChild>
								<Link href={legacy.docsPath}>Documentation</Link>
							</Button>
						)}
					</>
				}
				aside={
					<div className="border border-border p-5">
						<AvailabilityBadge status={legacy.availability} showDescription />
						<dl className="mt-4 space-y-2 border-t border-border pt-4 text-sm">
							<div className="flex justify-between gap-3">
								<dt className="text-muted-foreground">Family</dt>
								<dd className="font-medium">
									<Link href={family.route} className="text-foreground underline-offset-4 hover:underline">
										{family.name}
									</Link>
								</dd>
							</div>
							<div className="flex justify-between gap-3">
								<dt className="text-muted-foreground">Regions modelled</dt>
								<dd className="font-medium">{legacy.availabilityByRegion.length}</dd>
							</div>
						</dl>
						{legacy.deliveryModels.length > 0 && (
							<div className="mt-4 border-t border-border pt-4">
								<h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Delivery</h2>
								<div className="mt-2">
									<DeliveryModels product={legacy} />
								</div>
							</div>
						)}
					</div>
				}
			/>
			<Section title="Overview">
				<div className="space-y-4 text-base leading-relaxed text-muted-foreground">
					<p>{legacy.description}</p>
					<p className="rounded-lg border border-border bg-card/40 p-4 text-sm">
						This is a legacy product destination. For current Notploy capabilities, visit the{" "}
						<Link href="/products" className="text-primary underline-offset-4 hover:underline">
							product catalogue
						</Link>
						.
					</p>
				</div>
			</Section>
			<Section title="Capabilities">
				<ul className="grid gap-px border border-border bg-border sm:grid-cols-2 lg:grid-cols-3">
					{legacy.features.map((feature) => (
						<li key={feature} className="bg-background p-4 text-sm text-muted-foreground">{feature}</li>
					))}
				</ul>
			</Section>
			<Section title="Technical specifications">
				<SpecGroups product={legacy} />
			</Section>
			<Section id="availability" title="Availability">
				<AvailabilityTable product={legacy} />
			</Section>
			{plans.length > 0 && (
				<Section id="pricing" title="Pricing">
					<PricingTable product={legacy} />
				</Section>
			)}
			{legacy.related.length > 0 && (
				<Section title="Related services">
					<LegacyRelatedProducts product={legacy} />
				</Section>
			)}
			<CtaBand
				title={`Discuss ${legacy.name}`}
				description="Visit the current product catalogue or contact sales for commercial terms."
				primary={{ href: "/products", label: "Explore products" }}
				secondary={{ href: "/contact-sales", label: "Contact sales" }}
			/>
		</>
	);
}
