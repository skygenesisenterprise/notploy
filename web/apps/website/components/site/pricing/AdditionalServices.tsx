import { Link } from "@notploy/react";
import { ArrowRight, Layers } from "lucide-react";
import { LandingHeading, LandingSection, SectionBg } from "@/components/site/home/landing/primitives";
import type { AdditionalService } from "@/lib/content/pricing/types";

export function AdditionalServices({
	services,
}: {
	services: readonly AdditionalService[];
}) {
	const visible = services.filter((service) => service.availability !== "hidden");
	if (visible.length === 0) return null;

	return (
		<LandingSection
			id="additional-services"
			ariaLabelledBy="additional-services-title"
			bg={<SectionBg reverse />}
			className="py-20 sm:py-24"
		>
			<div className="flex flex-col gap-10">
				<LandingHeading
					label="Optional services"
					accent="#fb923c"
					title={<span id="additional-services-title">Extend your platform.</span>}
					description="Add infrastructure and managed services as your requirements grow."
					center
				/>

				<ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
					{visible.map((service) => (
						<li
							key={service.id}
							className="flex h-full flex-col rounded-xl border border-border bg-background p-5 sm:p-6"
						>
							<Layers className="size-4 text-muted-foreground" aria-hidden="true" />
							<h3 className="mt-4 text-base font-semibold tracking-[-0.01em] text-foreground">
								{service.name}
							</h3>
							<p className="mt-2 flex-1 text-sm leading-relaxed text-muted-foreground">
								{service.description}
							</p>
							<div className="mt-5 flex items-center justify-between gap-3 border-t border-border pt-4">
								<span className="text-xs text-muted-foreground">
									{service.priceLabel}
								</span>
								{service.href ? (
									<Link
										href={service.href}
										variant="plain"
										className="inline-flex items-center gap-1 text-xs font-medium text-primary no-underline underline-offset-4 hover:underline"
									>
										Contact sales
										<ArrowRight className="size-3" aria-hidden="true" />
									</Link>
								) : null}
							</div>
						</li>
					))}
				</ul>
				<p className="mx-auto max-w-2xl text-center text-xs leading-relaxed text-muted-foreground">
					Optional services are scoped separately. Infrastructure resources are
					never included in the Notploy subscription unless a written agreement
					states otherwise.
				</p>
			</div>
		</LandingSection>
	);
}
