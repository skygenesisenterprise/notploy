"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { ArrowSquareOut, MagnifyingGlass, X } from "@phosphor-icons/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import * as React from "react";
import type { SearchEntry } from "@/lib/content/search-index";
import { cn } from "@/lib/utils";

export function SiteSearch({
	entries,
	variant = "default",
	className,
}: {
	entries: SearchEntry[];
	variant?: "default" | "icon";
	className?: string;
}) {
	const iconOnly = variant === "icon";
	const [open, setOpen] = React.useState(false);
	const [query, setQuery] = React.useState("");
	const [activeIndex, setActiveIndex] = React.useState(0);
	const router = useRouter();

	React.useEffect(() => {
		function onKeyDown(event: KeyboardEvent) {
			if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
				event.preventDefault();
				setOpen((value) => !value);
				return;
			}
			if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) return;
			const target = event.target as HTMLElement | null;
			if (
				target &&
				(target.tagName === "INPUT" ||
					target.tagName === "TEXTAREA" ||
					target.tagName === "SELECT" ||
					target.isContentEditable)
			) {
				return;
			}
			event.preventDefault();
			setOpen(true);
		}
		window.addEventListener("keydown", onKeyDown);
		return () => window.removeEventListener("keydown", onKeyDown);
	}, []);

	React.useEffect(() => {
		if (!open) setQuery("");
	}, [open]);

	const results = React.useMemo(() => {
		const term = query.trim().toLowerCase();
		const matches = (entry: SearchEntry) => {
			const haystack = [
				entry.title,
				entry.description,
				entry.group,
				...(entry.aliases ?? []),
			]
				.join(" ")
				.toLowerCase();
			return haystack.includes(term);
		};
		if (!term) {
			return entries
				.filter((entry) => entry.group === "Products" || entry.group === "Solutions")
				.slice(0, 8);
		}
		const score = (entry: SearchEntry) => {
			const title = entry.title.toLowerCase();
			if (title === term) return 0;
			if (title.startsWith(term)) return 1;
			if (title.includes(term)) return 2;
			if ((entry.aliases ?? []).some((alias) => alias.includes(term))) return 3;
			return 4;
		};
		return entries
			.filter(matches)
			.sort((a, b) => score(a) - score(b))
			.slice(0, 14);
	}, [entries, query]);

	React.useEffect(() => {
		setActiveIndex(0);
	}, [query, open]);

	const grouped = React.useMemo(() => {
		const map = new Map<string, SearchEntry[]>();
		for (const entry of results) {
			const list = map.get(entry.group) ?? [];
			list.push(entry);
			map.set(entry.group, list);
		}
		return [...map.entries()];
	}, [results]);

	const openEntry = React.useCallback(
		(entry: SearchEntry) => {
			setOpen(false);
			if (entry.external) {
				window.open(entry.href, "_blank", "noopener,noreferrer");
			} else {
				router.push(entry.href);
			}
		},
		[router],
	);

	return (
		<Dialog.Root open={open} onOpenChange={setOpen}>
			<Dialog.Trigger asChild>
				<button
					type="button"
					className={cn(
						"text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
						iconOnly
							? "inline-flex size-8 items-center justify-center rounded-md"
							: "inline-flex h-9 items-center gap-2 rounded-md border border-border px-2.5 text-sm hover:bg-accent hover:text-foreground md:min-w-52 md:justify-start",
						className,
					)}
					aria-label="Search the site"
				>
					<MagnifyingGlass className="size-4" aria-hidden="true" />
					{iconOnly ? null : (
						<>
							<span className="hidden md:inline">Search</span>
							<kbd className="ml-auto hidden rounded border border-border bg-muted px-1.5 py-0.5 font-sans text-[11px] text-muted-foreground md:inline">
								Ctrl K
							</kbd>
						</>
					)}
				</button>
			</Dialog.Trigger>
			<Dialog.Portal>
				<Dialog.Overlay className="fixed inset-0 z-[60] bg-overlay" />
				<Dialog.Content
					className="fixed left-1/2 top-[12vh] z-[61] w-[calc(100%-2rem)] max-w-xl -translate-x-1/2 overflow-hidden rounded-xl border border-border bg-popover shadow-2xl focus:outline-none"
					aria-describedby="site-search-description"
				>
					<Dialog.Title className="sr-only">Search Notploy</Dialog.Title>
					<Dialog.Description id="site-search-description" className="sr-only">
						Search Notploy products, solutions, developer tools, documentation and resources.
					</Dialog.Description>
					<div className="flex items-center gap-2 border-b border-border px-3">
						<MagnifyingGlass
							className="size-4 shrink-0 text-muted-foreground"
							aria-hidden="true"
						/>
						<input
							// eslint-disable-next-line jsx-a11y/no-autofocus -- focus belongs in the dialog
							autoFocus
							value={query}
							onChange={(event) => setQuery(event.target.value)}
							onKeyDown={(event) => {
								if (event.key === "ArrowDown") {
									event.preventDefault();
									setActiveIndex((index) =>
										results.length ? (index + 1) % results.length : 0,
									);
								}
								if (event.key === "ArrowUp") {
									event.preventDefault();
									setActiveIndex((index) =>
										results.length
											? (index - 1 + results.length) % results.length
											: 0,
									);
								}
								if (event.key === "Enter" && results[activeIndex]) {
									event.preventDefault();
									openEntry(results[activeIndex]);
								}
							}}
							placeholder="Search products, documentation, pages…"
							aria-label="Search query"
							className="h-12 w-full bg-transparent text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
						/>
						<Dialog.Close asChild>
							<button
								type="button"
								aria-label="Close search"
								className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
							>
								<X className="size-4" aria-hidden="true" />
							</button>
						</Dialog.Close>
					</div>
					<div className="max-h-[60vh] overflow-y-auto p-2">
						{results.length === 0 ? (
							<p className="px-3 py-8 text-center text-sm text-muted-foreground">
								No page matches “{query}”. Try “docker”, “backup” or “pricing”.
							</p>
						) : (
							<div role="listbox" aria-label="Search results">
								{grouped.map(([group, items]) => (
									<div key={group} className="mb-2">
										<p className="px-2 py-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
											{group}
										</p>
										<ul>
											{items.map((item) => {
												const index = results.indexOf(item);
												const active = index === activeIndex;
												return (
													<li key={`${item.group}-${item.href}-${item.title}`}>
														{!item.external ? (
															<Link
																href={item.href}
																onClick={() => setOpen(false)}
																onMouseEnter={() => setActiveIndex(index)}
																aria-selected={active}
																role="option"
																className={cn(
																	"flex items-start justify-between gap-3 rounded-md px-2 py-2 no-underline focus-visible:bg-accent",
																	active ? "bg-accent" : "hover:bg-accent",
																)}
															>
																<span className="min-w-0">
																	<span className="block text-sm font-medium text-foreground">
																		{item.title}
																	</span>
																	<span className="block text-xs text-muted-foreground">
																		{item.description}
																	</span>
																</span>
															</Link>
														) : (
															<a
																href={item.href}
																target={item.href.startsWith("mailto:") ? undefined : "_blank"}
																rel={item.href.startsWith("mailto:") ? undefined : "noopener noreferrer"}
																onClick={() => setOpen(false)}
																onMouseEnter={() => setActiveIndex(index)}
																aria-selected={active}
																role="option"
																className={cn(
																	"flex items-start justify-between gap-3 rounded-md px-2 py-2 no-underline focus-visible:bg-accent",
																	active ? "bg-accent" : "hover:bg-accent",
																)}
															>
																<span className="min-w-0">
																	<span className="block text-sm font-medium text-foreground">
																		{item.title}
																	</span>
																	<span className="block text-xs text-muted-foreground">
																		{item.description}
																	</span>
																</span>
																<ArrowSquareOut
																	aria-hidden="true"
																	className="mt-0.5 size-3.5 shrink-0 text-muted-foreground"
																/>
															</a>
														)}
													</li>
												);
											})}
										</ul>
									</div>
								))}
							</div>
						)}
					</div>
					<div className="border-t border-border px-3 py-2 text-[11px] text-muted-foreground">
						↑ ↓ to move · Enter opens the selected result · Esc closes
					</div>
				</Dialog.Content>
			</Dialog.Portal>
		</Dialog.Root>
	);
}
