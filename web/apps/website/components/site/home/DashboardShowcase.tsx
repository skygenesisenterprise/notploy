"use client";

import { Tab } from "@headlessui/react";
import clsx from "clsx";
import { dashboardShowcase } from "@/lib/content/home";
import { LandingHeading, LandingSection, SectionBg } from "./landing/primitives";

export function DashboardShowcase() {
	return (
		<LandingSection
			id="dashboard"
			ariaLabelledBy="dashboard-showcase-title"
			bg={<SectionBg pattern="dots" accent="#38bdf8" reverse />}
		>
			<LandingHeading
				label="Dashboard"
				accent="#38bdf8"
				title={
					<span id="dashboard-showcase-title">
						{ dashboardShowcase.title }
					</span>
				}
				description={dashboardShowcase.description}
			/>
			<Tab.Group as="div" className="mt-12">
				{({ selectedIndex }) => (
					<>
						<div className="-mx-4 overflow-x-auto px-4 pb-1">
							<Tab.List className="flex gap-1 whitespace-nowrap">
								{dashboardShowcase.items.map((feature, featureIndex) => (
									<Tab
										key={feature.title}
										className={clsx(
											"border px-3.5 py-2 font-mono text-xs uppercase tracking-[0.08em] outline-none transition-colors focus-visible:ring-1 focus-visible:ring-ring",
											selectedIndex === featureIndex
												? "border-foreground bg-foreground text-background"
												: "border-transparent text-muted-foreground hover:text-foreground",
										)}
									>
										{feature.title}
									</Tab>
								))}
							</Tab.List>
						</div>
						<Tab.Panels className="mt-6">
							{dashboardShowcase.items.map((feature, featureIndex) => (
								<Tab.Panel
									key={feature.title}
									className="overflow-hidden rounded-xl border border-border bg-card outline-none"
								>
									<div className="flex h-11 items-center gap-3 border-b border-border px-4 text-[13px]">
										<div className="flex gap-1.5" aria-hidden="true">
											<span className="size-2.5 rounded-full bg-muted" />
											<span className="size-2.5 rounded-full bg-muted" />
											<span className="size-2.5 rounded-full bg-muted" />
										</div>
										<span className="text-muted-foreground">Notploy</span>
										<span className="text-muted-foreground/50">/</span>
										<span className="border border-border bg-background px-2 py-0.5 font-medium text-foreground">
											{feature.title}
										</span>
										<span className="ml-auto font-mono text-xs text-muted-foreground">
											{String(featureIndex + 1).padStart(2, "0")} /{" "}
											{String(dashboardShowcase.items.length).padStart(2, "0")}
										</span>
									</div>
									<div className="grid lg:grid-cols-[1fr_300px]">
										<img
											key={feature.image}
											src={feature.image}
											alt={`Notploy dashboard: ${feature.title}`}
											width={1280}
											height={720}
											className="lp-fu block w-full border-border lg:border-r"
										/>
										<div
											key={feature.title}
											className="lp-fu flex flex-col gap-3 border-t border-border p-6 lg:border-t-0"
										>
											<div className="font-mono text-xs uppercase tracking-[0.1em] text-[#38bdf8]">
												{String(featureIndex + 1).padStart(2, "0")}
											</div>
											<div className="text-xl font-semibold tracking-[-0.02em] text-foreground">
												{feature.title}
											</div>
											<p className="text-sm leading-relaxed text-muted-foreground">
												{feature.description}
											</p>
										</div>
									</div>
								</Tab.Panel>
							))}
						</Tab.Panels>
					</>
				)}
			</Tab.Group>
		</LandingSection>
	);
}
