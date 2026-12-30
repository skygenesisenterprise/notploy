"use client";

import { Sidebar } from "@notploy/react";
import { ClockCounterClockwise, Trash } from "@phosphor-icons/react";
import {
	isNavigationItemActive,
	type Navigation,
	type NavigationItem,
	navigationSearchEntries,
} from "./navigation";

export const MAX_RECENTS = 8;
export const RECENT_STORAGE_PREFIX = "notploy:recent-navigation:v1";

/**
 * Destinations that should never be restored from local history: account,
 * credential and security surfaces. The list is intentionally conservative.
 */
const EXCLUDED_RECENT_IDS = new Set([
	"profile",
	"apiKeys",
	"sso",
	"secrets",
	"sessions",
	"billing",
]);

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export function recentScopeKey(
	userId?: string | null,
	organizationId?: string | null,
): string {
	return `${userId ?? "anonymous"}:${organizationId ?? "none"}`;
}

export function recentStorageKey(scopeKey: string): string {
	return `${RECENT_STORAGE_PREFIX}:${scopeKey}`;
}

export function isRecentEligible(
	item: Pick<NavigationItem, "id" | "href">,
): boolean {
	return (
		item.href.startsWith("/") &&
		!item.href.includes("?") &&
		!EXCLUDED_RECENT_IDS.has(item.id)
	);
}

export function readRecentIds(
	storage: StorageLike | null | undefined,
	scopeKey: string,
): string[] {
	if (!storage) return [];
	try {
		const raw = storage.getItem(recentStorageKey(scopeKey));
		if (!raw) return [];
		const parsed: unknown = JSON.parse(raw);
		if (!Array.isArray(parsed)) return [];
		const seen = new Set<string>();
		const ids: string[] = [];
		for (const value of parsed) {
			if (typeof value !== "string" || seen.has(value)) continue;
			seen.add(value);
			ids.push(value);
			if (ids.length >= MAX_RECENTS) break;
		}
		return ids;
	} catch {
		return [];
	}
}

export function writeRecentIds(
	storage: StorageLike | null | undefined,
	scopeKey: string,
	ids: string[],
): void {
	if (!storage) return;
	try {
		storage.setItem(
			recentStorageKey(scopeKey),
			JSON.stringify(ids.slice(0, MAX_RECENTS)),
		);
	} catch {
		// Storage can be unavailable in private mode or full quota.
	}
}

export function recordRecentId(
	storage: StorageLike | null | undefined,
	scopeKey: string,
	id: string,
): string[] {
	const next = [
		id,
		...readRecentIds(storage, scopeKey).filter((entry) => entry !== id),
	].slice(0, MAX_RECENTS);
	writeRecentIds(storage, scopeKey, next);
	return next;
}

export function clearRecentIds(
	storage: StorageLike | null | undefined,
	scopeKey: string,
): void {
	if (!storage) return;
	try {
		storage.removeItem(recentStorageKey(scopeKey));
	} catch {
		// Ignore unavailable storage.
	}
}

/**
 * Resolve stored ids against the current navigation tree. This drops entries
 * for destinations that are no longer available to the current user, licence
 * or edition, and keeps the stored order without duplicates.
 */
export function resolveRecentItems(
	navigation: Navigation,
	ids: string[],
): NavigationItem[] {
	const byId = new Map(
		navigationSearchEntries(navigation).map((entry) => [
			entry.item.id,
			entry.item,
		]),
	);
	const seen = new Set<string>();
	const items: NavigationItem[] = [];
	for (const id of ids) {
		if (seen.has(id)) continue;
		const item = byId.get(id);
		if (!item || !isRecentEligible(item)) continue;
		seen.add(id);
		items.push(item);
		if (items.length >= MAX_RECENTS) break;
	}
	return items;
}

interface RecentsMenuProps {
	navigation: Navigation;
	recentIds: string[];
	location: { pathname: string; tab?: string };
	open: boolean;
	onOpenChange: (open: boolean) => void;
	onClear: () => void;
}

export function RecentsMenu({
	navigation,
	recentIds,
	location,
	open,
	onOpenChange,
	onClear,
}: RecentsMenuProps) {
	const items = resolveRecentItems(navigation, recentIds);

	return (
		<Sidebar.MenuItem>
			<Sidebar.Collapsible
				open={open}
				onOpenChange={onOpenChange}
				autoScrollOnOpen
			>
				<Sidebar.CollapsibleTrigger
					render={
						<Sidebar.MenuButton icon={ClockCounterClockwise} tooltip="Recents">
							<span className="truncate">Recents</span>
							<Sidebar.MenuChevron />
						</Sidebar.MenuButton>
					}
				/>
				<Sidebar.CollapsibleContent>
					<Sidebar.MenuSub className="mt-0.5 gap-0.5 pl-3 [&>li[aria-hidden]]:hidden">
						{items.length === 0 ? (
							<li className="px-2 py-1.5 text-xs text-notploy-subtle">
								No recent destinations yet
							</li>
						) : (
							items.map((item) => {
								const isActive = isNavigationItemActive(item, location);
								return (
									<Sidebar.MenuSubButton
										key={item.id}
										href={item.href}
										active={isActive}
										aria-current={isActive ? "page" : undefined}
										className="min-h-8 rounded-md px-2 text-[13px] font-normal"
									>
										<item.icon
											aria-hidden
											className="size-4 shrink-0 text-notploy-subtle"
										/>
										<span className="truncate">{item.label}</span>
									</Sidebar.MenuSubButton>
								);
							})
						)}
						{items.length > 0 && (
							<Sidebar.MenuSubButton
								onClick={onClear}
								className="min-h-8 rounded-md px-2 text-xs font-normal text-notploy-subtle"
							>
								<Trash aria-hidden className="size-3.5 shrink-0" />
								<span className="truncate">Clear history</span>
							</Sidebar.MenuSubButton>
						)}
					</Sidebar.MenuSub>
				</Sidebar.CollapsibleContent>
			</Sidebar.Collapsible>
		</Sidebar.MenuItem>
	);
}
