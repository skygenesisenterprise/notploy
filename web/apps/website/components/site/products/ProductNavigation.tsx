"use client";

import { Link } from "@notploy/react";
import { useEffect, useState } from "react";

const SECTIONS = [
	{ id: "overview", label: "Overview" },
	{ id: "capabilities", label: "Features" },
	{ id: "how-it-works", label: "How it works" },
	{ id: "demo", label: "Demo" },
	{ id: "use-cases", label: "Use cases" },
	{ id: "faq", label: "FAQ" },
];

export function ProductNavigation({
	docsUrl,
	docsExternal,
}: {
	docsUrl: string;
	docsExternal: boolean;
}) {
	const [active, setActive] = useState("overview");

	useEffect(() => {
		const sections = SECTIONS.map((section) =>
			document.getElementById(section.id),
		).filter((section): section is HTMLElement => Boolean(section));
		if (sections.length === 0) return;
		const observer = new IntersectionObserver(
			(entries) => {
				const visible = entries
					.filter((entry) => entry.isIntersecting)
					.sort((a, b) => b.intersectionRatio - a.intersectionRatio);
				if (visible[0]?.target.id) setActive(visible[0].target.id);
			},
			{ rootMargin: "-120px 0px -55% 0px", threshold: [0.1, 0.4, 0.8] },
		);
		for (const section of sections) observer.observe(section);
		return () => observer.disconnect();
	}, []);

	return (
		<div className="sticky top-16 z-40 border-b border-border bg-background/85 backdrop-blur-md">
			<div className="mx-auto flex w-full max-w-[1536px] items-center gap-3 overflow-x-auto px-5 py-2.5 sm:px-6 lg:px-8">
				<nav
					aria-label="Product sections"
					className="flex min-w-0 flex-1 items-center gap-1"
				>
					{SECTIONS.map((section) => (
						<a
							key={section.id}
							href={`#${section.id}`}
							aria-current={active === section.id ? "location" : undefined}
							className={
								active === section.id
									? "shrink-0 rounded-md bg-muted px-2.5 py-1.5 text-xs font-medium text-foreground no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
									: "shrink-0 rounded-md px-2.5 py-1.5 text-xs text-muted-foreground no-underline transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
							}
						>
							{section.label}
						</a>
					))}
				</nav>
				<div className="flex shrink-0 items-center gap-2">
					<Link
						href={docsUrl}
						variant="plain"
						target={docsExternal ? "_blank" : undefined}
						rel={docsExternal ? "noopener noreferrer" : undefined}
						className="hidden h-8 items-center rounded-md border border-border px-2.5 text-xs font-medium text-foreground no-underline hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:inline-flex"
					>
						Documentation ↗
					</Link>
					<Link
						href="/get-started"
						variant="plain"
						className="inline-flex h-8 items-center rounded-md bg-foreground px-2.5 text-xs font-semibold text-background no-underline hover:bg-foreground/85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
					>
						Get started →
					</Link>
				</div>
			</div>
		</div>
	);
}
