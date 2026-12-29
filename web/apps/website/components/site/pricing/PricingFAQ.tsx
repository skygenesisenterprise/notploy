import {
	Accordion,
	AccordionContent,
	AccordionItem,
	AccordionTrigger,
} from "@/components/ui/accordion";
import { LandingHeading, LandingSection } from "@/components/site/home/landing/primitives";
import type { PricingFaqItem } from "@/lib/content/pricing/types";

export function PricingFAQ({ items }: { items: readonly PricingFaqItem[] }) {
	if (items.length === 0) return null;

	return (
		<LandingSection id="faq" ariaLabelledBy="pricing-faq-title" className="py-20 sm:py-24">
			<div className="grid gap-12 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
				<div className="lg:sticky lg:top-24 lg:self-start">
					<LandingHeading
						label="FAQ"
						accent="#818cf8"
						title={<span id="pricing-faq-title">Pricing questions, answered plainly.</span>}
						description="What each deployment model covers, who manages infrastructure and how commercial terms are confirmed."
					/>
				</div>
				<Accordion
					type="single"
					collapsible
					className="w-full border-t border-border"
				>
					{items.map((item, index) => (
						<AccordionItem
							key={item.question}
							value={`${index}`}
							className="border-border"
						>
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
