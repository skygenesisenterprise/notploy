"use client";

import { Link } from "@notploy/react";
import clsx from "clsx";
import { ArrowRight, ExternalLink, Search, X } from "lucide-react";
import { useMemo, useState } from "react";
import type { TemplateItem } from "@/lib/content/templates";

export function TemplatesCatalogue({
	templates,
	categories,
	externalUrl,
}: {
	templates: readonly TemplateItem[];
	categories: readonly string[];
	externalUrl: string;
}) {
	const [query, setQuery] = useState("");
	const [category, setCategory] = useState("All");

	const filtered = useMemo(() => {
		const needle = query.trim().toLowerCase();
		return templates.filter((template) => {
			if (category !== "All" && template.category !== category) return false;
			if (!needle) return true;
			return [
				template.name,
				template.category,
				template.description,
				...template.technologies,
			]
				.join(" ")
				.toLowerCase()
				.includes(needle);
		});
	}, [templates, query, category]);

	const hasFilters = query.trim().length > 0 || category !== "All";
	const clear = () => {
		setQuery("");
		setCategory("All");
	};

	return (
		<section
			id="templates-catalogue"
			aria-labelledby="templates-catalogue-title"
			className="relative scroll-mt-20 border-b border-border py-14 sm:py-20"
		>
			<div className="mx-auto w-full max-w-[1536px] px-5 sm:px-6 lg:px-8">
				<div className="flex flex-col gap-6">
					<div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
						<div>
							<p className="font-mono text-xs uppercase tracking-[0.14em] text-muted-foreground">
								Featured templates
							</p>
							<h2
								id="templates-catalogue-title"
								className="mt-3 font-sans text-3xl font-medium leading-[1.08] tracking-[-0.035em] text-foreground sm:text-4xl"
							>
								Deploy your favourite applications.
							</h2>
						</div>
						<label className="relative block w-full lg:max-w-sm">
							<span className="sr-only">Search templates</span>
							<Search
								aria-hidden="true"
								className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
							/>
							<input
								type="search"
								value={query}
								onChange={(event) => setQuery(event.target.value)}
								placeholder="Search templates..."
								className="h-11 w-full rounded-lg border border-border bg-card/40 pl-9 pr-9 text-sm text-foreground outline-none transition-colors placeholder:text-muted-foreground focus:border-foreground/30 focus-visible:ring-2 focus-visible:ring-ring"
							/>
						</label>
					</div>

					<div className="flex flex-wrap items-center justify-between gap-3">
						<div role="group" aria-label="Template category" className="flex flex-wrap gap-1.5">
							{categories.map((entry) => (
								<button
									key={entry}
									type="button"
									aria-pressed={category === entry}
									onClick={() => setCategory(entry)}
									className={clsx(
										"inline-flex h-8 items-center border px-3 font-mono text-[11px] uppercase tracking-[0.08em] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
										category === entry
											? "border-foreground bg-foreground text-background"
											: "border-border text-muted-foreground hover:border-foreground/40 hover:text-foreground",
									)}
								>
									{entry}
								</button>
							))}
						</div>
						<div className="flex items-center gap-3">
							<p aria-live="polite" className="text-xs text-muted-foreground">
								{filtered.length} {filtered.length === 1 ? "template" : "templates"}
							</p>
							{hasFilters ? (
								<button
									type="button"
									onClick={clear}
									className="inline-flex items-center gap-1 text-xs text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
								>
									<X className="size-3" aria-hidden="true" />
									Clear filters
								</button>
							) : null}
						</div>
					</div>

					{filtered.length === 0 ? (
						<div className="rounded-xl border border-dashed border-border px-6 py-12 text-center">
							<p className="text-base font-medium text-foreground">
								No templates match these filters.
							</p>
							<p className="mt-2 text-sm text-muted-foreground">
								Try a different word or clear the category filter.
							</p>
							<button
								type="button"
								onClick={clear}
								className="mt-4 inline-flex h-9 items-center rounded-lg border border-border px-3 text-sm text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
							>
								Clear filters
							</button>
						</div>
					) : (
						<ul className="grid gap-px overflow-hidden rounded-xl border border-border bg-border sm:grid-cols-2 lg:grid-cols-3">
							{filtered.map((template) => (
								<li key={template.name} className="bg-background">
									<div className="flex h-full flex-col gap-3 p-5 sm:p-6">
										<div className="flex items-start justify-between gap-3">
											<span className="rounded-full border border-border px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground">
												{template.category}
											</span>
											<Link
												href={externalUrl}
												variant="plain"
												target="_blank"
												rel="noopener noreferrer"
												className="inline-flex items-center gap-1 text-xs font-medium text-primary no-underline underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
											>
												View template
												<ExternalLink className="size-3" aria-hidden="true" />
											</Link>
										</div>
										<h3 className="text-base font-semibold tracking-[-0.01em] text-foreground">
											{template.name}
										</h3>
										<p className="flex-1 text-sm leading-relaxed text-muted-foreground">
											{template.description}
										</p>
										<p className="font-mono text-[10px] text-muted-foreground">
											{template.technologies.join(" · ")}
										</p>
									</div>
								</li>
							))}
						</ul>
					)}

					<div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-muted-foreground">
						<span>Browse the complete catalogue on the official templates site.</span>
						<Link
							href={externalUrl}
							variant="plain"
							target="_blank"
							rel="noopener noreferrer"
							className="inline-flex items-center gap-1 font-medium text-primary no-underline underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
						>
							Explore all templates
							<ExternalLink className="size-3.5" aria-hidden="true" />
						</Link>
					</div>
				</div>
			</div>
		</section>
	);
}

export function TemplatesGuideLink() {
	return (
		<Link
			href="/get-started"
			variant="plain"
			className="inline-flex h-11 items-center gap-1.5 rounded-lg bg-foreground px-5 text-sm font-semibold text-background no-underline hover:bg-foreground/85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
		>
			Get started
			<ArrowRight aria-hidden="true" className="size-4" />
		</Link>
	);
}
