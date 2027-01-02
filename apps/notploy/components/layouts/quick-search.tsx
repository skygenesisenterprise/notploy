"use client";

import { CommandPalette, Button as NotployButton } from "@notploy/react";
import { MagnifyingGlass } from "@phosphor-icons/react";
import { useRouter } from "next/router";
import { useEffect, useMemo, useState } from "react";
import { cn } from "@/lib/utils";
import {
	type Navigation,
	type NavigationSearchEntry,
	navigationSearchEntries,
	searchNavigationEntries,
} from "./navigation";

interface QuickSearchProps {
	navigation: Navigation;
	className?: string;
}

/**
 * Cloudflare-inspired quick search entry. Searches the same filtered navigation
 * tree, so it only exposes destinations allowed for the current organization,
 * permissions, licence and edition. Rendered in the Cloud sidebar.
 */
export function QuickSearch({ navigation, className }: QuickSearchProps) {
	const router = useRouter();
	const [open, setOpen] = useState(false);
	const [query, setQuery] = useState("");
	const [highlightedId, setHighlightedId] = useState<string | null>(null);
	const [isMac, setIsMac] = useState(false);

	useEffect(() => {
		setIsMac(
			typeof navigator !== "undefined" &&
				/Mac|iPhone|iPad|iPod/.test(navigator.platform),
		);
	}, []);

	useEffect(() => {
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key.toLowerCase() === "k" && (event.metaKey || event.ctrlKey)) {
				event.preventDefault();
				setOpen((previous) => !previous);
				return;
			}
			// Cloudflare-style shortcut: `/` opens search when not typing.
			if (
				event.key === "/" &&
				!event.metaKey &&
				!event.ctrlKey &&
				!event.altKey
			) {
				const target = event.target as HTMLElement | null;
				const tag = target?.tagName?.toLowerCase();
				if (
					tag === "input" ||
					tag === "textarea" ||
					tag === "select" ||
					target?.isContentEditable
				) {
					return;
				}
				event.preventDefault();
				setOpen(true);
			}
		};

		document.addEventListener("keydown", onKeyDown);
		return () => document.removeEventListener("keydown", onKeyDown);
	}, []);

	useEffect(() => {
		if (!open) {
			setQuery("");
			setHighlightedId(null);
		}
	}, [open]);

	const entries = useMemo(
		() => navigationSearchEntries(navigation),
		[navigation],
	);

	const results = useMemo(
		() => searchNavigationEntries(entries, query),
		[entries, query],
	);

	const go = (entry: NavigationSearchEntry | undefined) => {
		if (!entry) return;
		setOpen(false);
		void router.push(entry.item.href);
	};

	const activeEntry =
		results.find((entry) => entry.item.id === highlightedId) ?? results[0];

	return (
		<>
			<NotployButton
				variant="secondary"
				size="sm"
				onClick={() => setOpen(true)}
				aria-label="Quick search"
				aria-keyshortcuts="Control+K Meta+K /"
				title="Quick search (Ctrl K)"
				className={cn(
					"h-8 w-full justify-start gap-2 rounded-lg border border-border bg-transparent px-2.5 text-xs font-normal text-notploy-subtle shadow-none hover:bg-accent group-data-[state=collapsed]/sidebar:justify-center group-data-[state=collapsed]/sidebar:px-0",
					className,
				)}
			>
				<MagnifyingGlass className="size-4 shrink-0" />
				<span className="min-w-0 flex-1 truncate text-left group-data-[state=collapsed]/sidebar:hidden">
					Quick search...
				</span>
				<kbd className="shrink-0 rounded border border-border bg-background px-1.5 py-0.5 font-sans text-[10px] leading-none text-notploy-subtle group-data-[state=collapsed]/sidebar:hidden">
					{isMac ? "⌘ K" : "Ctrl K"}
				</kbd>
			</NotployButton>

			<CommandPalette.Root
				open={open}
				onOpenChange={setOpen}
				items={results}
				value={query}
				onValueChange={setQuery}
				itemToStringValue={(entry) => entry.item.label}
				onItemHighlighted={(entry) => setHighlightedId(entry?.item.id ?? null)}
				onSelect={(entry) => go(entry)}
				getSelectableItems={(list) => list}
				filter={() => true}
			>
				<CommandPalette.Input
					placeholder="Search navigation..."
					onKeyDown={(event) => {
						if (event.key === "Enter" && !event.metaKey && !event.ctrlKey) {
							event.preventDefault();
							go(activeEntry);
						}
					}}
				/>
				<CommandPalette.List>
					{results.length > 0 ? (
						<CommandPalette.Results>
							{(entry: NavigationSearchEntry) => (
								<CommandPalette.ResultItem
									key={entry.item.id}
									value={entry}
									title={entry.item.label}
									breadcrumbs={
										entry.sectionLabel
											? [entry.sectionLabel]
											: entry.folderLabel
												? [entry.folderLabel]
												: []
									}
									icon={<entry.item.icon aria-hidden className="size-4" />}
									onClick={() => go(entry)}
								/>
							)}
						</CommandPalette.Results>
					) : (
						<CommandPalette.Empty>No destinations found</CommandPalette.Empty>
					)}
				</CommandPalette.List>
				<CommandPalette.Footer>
					<span>↑↓ to navigate · Enter to open · Esc to close</span>
				</CommandPalette.Footer>
			</CommandPalette.Root>
		</>
	);
}
