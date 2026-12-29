"use client";

import { Link } from "@notploy/react";
import clsx from "clsx";
import { ArrowRight, Search, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { productCategories } from "@/lib/content/products/categories";
import type { ProductCategory } from "@/lib/content/products/types";
import { ProductIcon } from "./ProductIcon";

export interface CatalogueItem {
	id: string;
	name: string;
	category: ProductCategory;
	categoryName: string;
	href: string;
	shortDescription: string;
	icon: string;
	searchAliases: readonly string[];
}

type CategoryFilter = "all" | ProductCategory;

export function ProductCatalogue({ items }: { items: readonly CatalogueItem[] }) {
	const [query, setQuery] = useState("");
	const [category, setCategory] = useState<CategoryFilter>("all");
	const initialized = useRef(false);

	useEffect(() => {
		if (initialized.current) return;
		initialized.current = true;
		const params = new URLSearchParams(window.location.search);
		const initialQuery = params.get("q") ?? "";
		const initialCategory = params.get("category") ?? "all";
		if (initialQuery) setQuery(initialQuery);
		if (
			initialCategory === "all" ||
			productCategories.some((entry) => entry.id === initialCategory)
		) {
			setCategory(initialCategory as CategoryFilter);
		}
	}, []);

	useEffect(() => {
		if (!initialized.current) return;
		const params = new URLSearchParams(window.location.search);
		if (query.trim()) params.set("q", query.trim());
		else params.delete("q");
		if (category !== "all") params.set("category", category);
		else params.delete("category");
		const next = params.toString();
		const url = next
			? `${window.location.pathname}?${next}${window.location.hash}`
			: `${window.location.pathname}${window.location.hash}`;
		window.history.replaceState(null, "", url);
	}, [query, category]);

	const filtered = useMemo(() => {
		const needle = query.trim().toLowerCase();
		return items.filter((item) => {
			if (category !== "all" && item.category !== category) return false;
			if (!needle) return true;
			const haystack = [
				item.name,
				item.categoryName,
				item.shortDescription,
				...item.searchAliases,
			]
				.join(" ")
				.toLowerCase();
			return haystack.includes(needle);
		});
	}, [items, query, category]);

	const grouped = productCategories
		.map((entry) => ({
			...entry,
			items: filtered.filter((item) => item.category === entry.id),
		}))
		.filter((entry) => entry.items.length > 0);

	const hasFilters = query.trim().length > 0 || category !== "all";
	const clearFilters = () => {
		setQuery("");
		setCategory("all");
	};

	return (
		<section
			id="catalogue"
			aria-labelledby="catalogue-title"
			className="relative scroll-mt-20 overflow-hidden border-b border-border py-14 sm:py-20"
		>
			<div className="mx-auto w-full max-w-[1536px] px-5 sm:px-6 lg:px-8">
				<div className="flex flex-col gap-6">
					<div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
						<div>
							<p className="font-mono text-xs uppercase tracking-[0.14em] text-muted-foreground">
								Catalogue
							</p>
							<h2
								id="catalogue-title"
								className="mt-3 font-sans text-3xl font-medium leading-[1.08] tracking-[-0.035em] text-foreground sm:text-4xl"
							>
								Explore every capability.
							</h2>
						</div>
						<label className="relative block w-full lg:max-w-sm">
							<span className="sr-only">Search products and capabilities</span>
							<Search
								aria-hidden="true"
								className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
							/>
							<input
								type="search"
								value={query}
								onChange={(event) => setQuery(event.target.value)}
								placeholder="Search products and capabilities..."
								className="h-11 w-full rounded-lg border border-border bg-card/40 pl-9 pr-9 text-sm text-foreground outline-none transition-colors placeholder:text-muted-foreground focus:border-foreground/30 focus-visible:ring-2 focus-visible:ring-ring"
							/>
						</label>
					</div>

					<div className="flex flex-wrap items-center justify-between gap-3">
						<div
							role="group"
							aria-label="Product category"
							className="flex flex-wrap gap-1.5"
						>
							<button
								type="button"
								aria-pressed={category === "all"}
								onClick={() => setCategory("all")}
								className={clsx(
									"inline-flex h-8 items-center border px-3 font-mono text-[11px] uppercase tracking-[0.08em] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
									category === "all"
										? "border-foreground bg-foreground text-background"
										: "border-border text-muted-foreground hover:border-foreground/40 hover:text-foreground",
								)}
							>
								All products
							</button>
							{productCategories.map((entry) => (
								<button
									key={entry.id}
									type="button"
									aria-pressed={category === entry.id}
									onClick={() => setCategory(entry.id)}
									className={clsx(
										"inline-flex h-8 items-center border px-3 font-mono text-[11px] uppercase tracking-[0.08em] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
										category === entry.id
											? "border-foreground bg-foreground text-background"
											: "border-border text-muted-foreground hover:border-foreground/40 hover:text-foreground",
									)}
								>
									{entry.name}
								</button>
							))}
						</div>
						<div className="flex items-center gap-3">
							<p aria-live="polite" className="text-xs text-muted-foreground">
								{filtered.length} {filtered.length === 1 ? "product" : "products"}
							</p>
							{hasFilters ? (
								<button
									type="button"
									onClick={clearFilters}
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
								No products match these filters.
							</p>
							<p className="mt-2 text-sm text-muted-foreground">
								Try a different word or clear the category filter.
							</p>
							<button
								type="button"
								onClick={clearFilters}
								className="mt-4 inline-flex h-9 items-center rounded-lg border border-border px-3 text-sm text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
							>
								Clear filters
							</button>
						</div>
					) : (
						<div className="flex flex-col gap-10">
							{grouped.map((group) => (
								<div key={group.id} className="flex flex-col gap-4">
									<div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
										<h3 className="font-sans text-xl font-medium tracking-[-0.02em] text-foreground">
											{group.name}
										</h3>
										<p className="text-xs text-muted-foreground">
											{group.description}
										</p>
									</div>
									<ul className="grid gap-px overflow-hidden rounded-xl border border-border bg-border sm:grid-cols-2 lg:grid-cols-3">
										{group.items.map((item) => (
											<li key={item.id} className="bg-background">
												<Link
													href={item.href}
													variant="plain"
													className="group flex h-full flex-col gap-2 p-5 no-underline! transition-colors hover:bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:p-6"
												>
													<div className="flex items-center justify-between gap-3">
														<span className="grid size-9 place-items-center rounded-lg border border-border bg-card/40 text-foreground transition-colors group-hover:border-foreground/20">
															<ProductIcon name={item.icon} className="size-4" />
														</span>
														<ArrowRight
															aria-hidden="true"
															className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground"
														/>
													</div>
													<p className="mt-1 font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground">
														{item.categoryName}
													</p>
													<h4 className="text-base font-semibold tracking-[-0.01em] text-foreground group-hover:text-primary">
														{item.name}
													</h4>
													<p className="text-sm leading-relaxed text-muted-foreground">
														{item.shortDescription}
													</p>
												</Link>
											</li>
										))}
									</ul>
								</div>
							))}
						</div>
					)}
				</div>
			</div>
		</section>
	);
}
