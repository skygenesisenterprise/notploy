import { CapabilityPage } from "@/components/site/CapabilityPage";
import { CtaBand, LinkList, Section } from "@/components/site/Sections";
import { PageHeader } from "@/components/site/PageHeader";
import { developerBySlug, developerPages } from "@/lib/content/pages";
import { destinationList, getDestinationByPath } from "@/lib/navigation/destinations";
import { pageMetadata } from "@/lib/domain/queries";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

type PageProps = { params: Promise<{ slug: string }> };

const destinationSlugs = destinationList
	.filter(
		(destination) =>
			destination.canonicalPath?.startsWith("/developers/") &&
			destination.canonicalPath.split("/").length === 3 &&
			destination.status !== "unavailable",
	)
	.map((destination) => destination.canonicalPath!.split("/").pop()!);

export function generateStaticParams() {
	return [...new Set([...developerPages.map((page) => page.path.split("/").pop() ?? ""), ...destinationSlugs])]
		.filter(Boolean)
		.map((slug) => ({ slug }));
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
	const { slug } = await params;
	const path = `/developers/${slug}`;
	const destination = getDestinationByPath(path);
	if (destination) {
		return pageMetadata({
			title: destination.label,
			description: destination.description ?? "",
			path,
		});
	}
	const page = developerBySlug.get(slug);
	if (!page) return { title: "Page not found", robots: { index: false } };
	return pageMetadata({ title: page.title, description: page.description, path: page.path });
}

export default async function DeveloperDetailPage({ params }: PageProps) {
	const { slug } = await params;
	const path = `/developers/${slug}`;
	const destination = getDestinationByPath(path);
	if (destination) {
		return <CapabilityPage destinationId={destination.id} eyebrow="Developers" parent={{ name: "Developers", path: "/developers" }} />;
	}

	const page = developerBySlug.get(slug);
	if (!page) notFound();

	return (
		<>
			<PageHeader
				eyebrow={page.eyebrow}
				title={page.title}
				description={page.description}
				breadcrumbs={[
					{ name: "Developers", path: "/developers" },
					{ name: page.title, path: page.path },
				]}
			/>
			<Section>
				<div className="grid gap-10 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,0.8fr)]">
					<div className="space-y-8">
						<p className="max-w-3xl text-base leading-relaxed text-muted-foreground">{page.intro}</p>
						{page.sections.map((section) => (
							<div key={section.heading}>
								<h2 className="font-display text-xl tracking-tight">{section.heading}</h2>
								<p className="mt-2 max-w-3xl text-sm leading-relaxed text-muted-foreground">{section.body}</p>
							</div>
						))}
					</div>
					{page.related && page.related.length > 0 && (
						<div>
							<h2 className="mb-3 text-sm font-semibold">Related</h2>
							<LinkList links={page.related} />
						</div>
					)}
				</div>
			</Section>
			<CtaBand
				title="Start with Notploy"
				description="Install Notploy on your own server or discover the hosted Cloud experience."
				primary={{ href: "/get-started", label: "Get started" }}
				secondary={{ href: "/developers", label: "Developer Hub" }}
			/>
		</>
	);
}
