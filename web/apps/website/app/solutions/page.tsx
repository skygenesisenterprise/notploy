import { CtaBand, Section } from "@/components/site/Sections";
import { PageHeader } from "@/components/site/PageHeader";
import { getMegaMenus } from "@/lib/content/navigation";
import { pageMetadata } from "@/lib/domain/queries";
import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = pageMetadata({
	title: "Solutions",
	description:
		"Notploy solutions by use case, organisation and deployment model for application deployment and infrastructure management.",
	path: "/solutions",
});

export default function SolutionsPage() {
	const solutions = getMegaMenus().find((menu) => menu.id === "solutions");
	if (!solutions) return null;

	return (
		<>
			<PageHeader
				eyebrow="Solutions"
				title="How teams use Notploy."
				description="Find the Notploy approach for your workload, your organisation and your deployment model."
				breadcrumbs={[{ name: "Solutions", path: "/solutions" }]}
			/>

			{solutions.columns.map((column) => (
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
				title="Find the right fit"
				description="Tell us about your workload and how you want to run Notploy."
				primary={{ href: "/get-started", label: "Get started" }}
				secondary={{ href: "/contact-sales", label: "Contact sales" }}
			/>
		</>
	);
}
