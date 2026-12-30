import { describe, expect, it } from "vitest";
import {
	clearRecentIds,
	isRecentEligible,
	MAX_RECENTS,
	readRecentIds,
	recentScopeKey,
	recordRecentId,
	resolveRecentItems,
} from "@/components/layouts/recent-navigation";
import { createNavigation } from "@/components/layouts/navigation";

function memoryStorage() {
	const values = new Map<string, string>();
	return {
		values,
		getItem: (key: string) => values.get(key) ?? null,
		setItem: (key: string, value: string) => {
			values.set(key, value);
		},
		removeItem: (key: string) => {
			values.delete(key);
		},
	};
}

describe("recent navigation", () => {
	it("scopes history to the active user and organization", () => {
		const storage = memoryStorage();
		const userA = recentScopeKey("user-a", "org-1");
		const userB = recentScopeKey("user-b", "org-1");

		recordRecentId(storage, userA, "projects");
		recordRecentId(storage, userB, "deployments");

		expect(readRecentIds(storage, userA)).toEqual(["projects"]);
		expect(readRecentIds(storage, userB)).toEqual(["deployments"]);
	});

	it("deduplicates, keeps the newest first and caps the history", () => {
		const storage = memoryStorage();
		const scope = recentScopeKey("user-a", "org-1");

		for (let i = 0; i < MAX_RECENTS + 3; i++) {
			recordRecentId(storage, scope, `item-${i}`);
		}
		recordRecentId(storage, scope, "item-5");

		const ids = readRecentIds(storage, scope);
		expect(ids).toHaveLength(MAX_RECENTS);
		expect(ids[0]).toBe("item-5");
		expect(new Set(ids).size).toBe(ids.length);
	});

	it("clears history without touching another scope", () => {
		const storage = memoryStorage();
		const scopeA = recentScopeKey("user-a", "org-1");
		const scopeB = recentScopeKey("user-a", "org-2");

		recordRecentId(storage, scopeA, "projects");
		recordRecentId(storage, scopeB, "servers");
		clearRecentIds(storage, scopeA);

		expect(readRecentIds(storage, scopeA)).toEqual([]);
		expect(readRecentIds(storage, scopeB)).toEqual(["servers"]);
	});

	it("never records sensitive or query-bearing destinations", () => {
		expect(isRecentEligible({ id: "projects", href: "/projects" })).toBe(true);
		expect(isRecentEligible({ id: "profile", href: "/settings/profile" })).toBe(
			false,
		);
		expect(isRecentEligible({ id: "apiKeys", href: "/settings/api-keys" })).toBe(
			false,
		);
		expect(isRecentEligible({ id: "sso", href: "/settings/sso" })).toBe(false);
		expect(
			isRecentEligible({ id: "secrets", href: "/settings/secrets" }),
		).toBe(false);
		expect(
			isRecentEligible({ id: "projects", href: "/projects?token=secret" }),
		).toBe(false);
	});

	it("drops destinations unavailable to the current navigation", () => {
		const navigation = createNavigation({ environment: "self" });
		const ids = ["projects", "sso", "missing", "projects"];

		const items = resolveRecentItems(navigation, ids);
		expect(items.map((item) => item.id)).toEqual(["projects"]);
	});
});
