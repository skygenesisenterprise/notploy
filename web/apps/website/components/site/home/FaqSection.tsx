import {
	Accordion,
	AccordionContent,
	AccordionItem,
	AccordionTrigger,
} from "@/components/ui/accordion";
import { homeFaqs } from "@/lib/content/home";
import { LandingHeading, LandingSection } from "./landing/primitives";

export function FaqSection() {
	return (
		<LandingSection id="faq" ariaLabel="Frequently asked questions">
			<div className="grid gap-12 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
				<div className="lg:sticky lg:top-24 lg:self-start">
					<LandingHeading
						label="FAQ"
						accent="#818cf8"
						title="Frequently asked questions"
						description="If you cannot find what you are looking for, open an issue on GitHub or ask on Discord."
					/>
				</div>
				<Accordion
					type="single"
					collapsible
					className="w-full border-t border-border"
				>
					{homeFaqs.map((faq, index) => (
						<AccordionItem
							value={`${index}`}
							key={faq.question}
							className="border-border"
						>
							<AccordionTrigger className="py-4 text-left text-base font-medium text-foreground hover:no-underline [&>svg]:text-muted-foreground">
								{faq.question}
							</AccordionTrigger>
							<AccordionContent className="pb-4 pr-8 text-sm leading-relaxed text-muted-foreground">
								{faq.answer}
							</AccordionContent>
						</AccordionItem>
					))}
				</Accordion>
			</div>
		</LandingSection>
	);
}
