"use client";

import { Link } from "@notploy/react";
import {
	Accordion,
	AccordionContent,
	AccordionItem,
	AccordionTrigger,
} from "@/components/ui/accordion";
import { getVisibleFooterGroups } from "@/lib/content/footer";

export function FooterMobileNavigation() {
	const groups = getVisibleFooterGroups();

	return (
		<nav aria-label="Footer" className="min-w-0">
			<Accordion type="multiple" className="border-b-0">
				{groups.map((group) => (
					<AccordionItem
						key={group.title}
						value={group.title}
						className="border-border"
					>
						<AccordionTrigger className="py-3.5 text-[15px] font-medium text-foreground hover:no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
							{group.title}
						</AccordionTrigger>
						<AccordionContent className="pb-4 pt-0">
							<ul className="flex flex-col gap-1">
								{group.links.map((item) => {
									const opensNewTab = item.external && item.href.startsWith("http");
									return (
										<li key={`${group.title}-${item.href}-${item.label}`}>
											<Link
												href={item.href}
												variant="plain"
												target={opensNewTab ? "_blank" : undefined}
												rel={opensNewTab ? "noopener noreferrer" : undefined}
												className="flex items-center gap-2 rounded-md py-2 text-sm text-muted-foreground no-underline! transition-colors duration-150 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
											>
												<span>{item.label}</span>
												{item.badge ? (
													<span className="rounded border border-border px-1.5 py-px font-mono text-[10px] uppercase tracking-wide text-muted-foreground">
														{item.badge}
													</span>
												) : null}
											</Link>
										</li>
									);
								})}
							</ul>
						</AccordionContent>
					</AccordionItem>
				))}
			</Accordion>
		</nav>
	);
}
