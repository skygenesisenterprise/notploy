"use client";

import { Link } from "@notploy/react";
import clsx from "clsx";
import { useState } from "react";
import { homeFeatures, type HomeFeatureCategory } from "@/lib/content/home";
import { LandingHeading, LandingSection, SectionBg } from "./landing/primitives";

const CATEGORY_COLORS: Record<HomeFeatureCategory, string> = {
	Deploy: "#60a5fa",
	Scale: "#fb923c",
	Operate: "#f472b6",
	Secure: "#818cf8",
};

const FILTERS = [
	"All",
	...Object.keys(CATEGORY_COLORS),
] as ("All" | HomeFeatureCategory)[];

export function PlatformOverview() {
	const [filter, setFilter] = useState<"All" | HomeFeatureCategory>("Deploy");
	const visible = homeFeatures.filter(
		(feature) => filter === "All" || feature.category === filter,
	);
	const fillers = (3 - (visible.length % 3)) % 3;

	return (
		<LandingSection
			id="platform"
			ariaLabelledBy="platform-title"
			bg={<SectionBg pattern="grid" />}
		>
			<div className="flex flex-col gap-8 lg:flex-row lg:items-end lg:justify-between">
				<LandingHeading
					label="Platform"
					accent="var(--foreground)"
					title={
						<span id="platform-title">Powerful deployment tailored to you</span>
					}
					description="From the first Git push to a multi-server infrastructure, every Notploy feature uses the same control plane, API and audit trail."
				/>
				<div
					role="group"
					aria-label="Feature category"
					className="flex flex-wrap gap-1.5"
				>
					{FILTERS.map((category) => (
						<button
							key={category}
							type="button"
							aria-pressed={filter === category}
							onClick={() => setFilter(category)}
							className={clsx(
								"inline-flex h-8 items-center gap-2 border px-3 font-mono text-[11px] uppercase tracking-[0.08em] transition-colors",
								filter === category
									? "border-foreground bg-foreground text-background"
									: "border-border text-muted-foreground hover:border-foreground/40 hover:text-foreground",
							)}
						>
							{category !== "All" ? (
								<span
									aria-hidden="true"
									className="size-1.5"
									style={{ background: CATEGORY_COLORS[category] }}
								/>
							) : null}
							{category}
						</button>
					))}
				</div>
			</div>

			<div className="mt-12 grid grid-cols-1 gap-px overflow-hidden rounded-xl border border-border bg-border sm:grid-cols-2 lg:grid-cols-3">
				{visible.map((feature) => (
					<Link
						key={feature.title}
						href={feature.href}
						variant="plain"
						className="lp-fu group flex flex-col gap-2 bg-background p-6 no-underline! transition-colors duration-200 hover:bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
					>
						<div className="mb-1 flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.08em] text-muted-foreground">
							<span
								aria-hidden="true"
								className="size-1.5"
								style={{ background: CATEGORY_COLORS[feature.category] }}
							/>
							{feature.category}
						</div>
						<h3 className="text-base font-semibold tracking-[-0.01em] text-foreground group-hover:text-primary">
							{feature.title}
						</h3>
						<p className="text-sm leading-relaxed text-muted-foreground">
							{feature.description}
						</p>
						<span className="mt-auto inline-flex items-center gap-1 text-xs font-medium text-muted-foreground transition-colors group-hover:text-primary">
							Explore
							<span aria-hidden="true" className="transition-transform group-hover:translate-x-0.5">→</span>
						</span>
					</Link>
				))}
				{Array.from({ length: fillers }, (_, index) => (
					<div
						key={`filler-${index}`}
						aria-hidden="true"
						className="hidden bg-background lg:block"
					/>
				))}
			</div>
		</LandingSection>
	);
}
