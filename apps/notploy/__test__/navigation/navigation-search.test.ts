import { describe, expect, it } from "vitest";
import {
	createNavigation,
	findActiveNavigation,
	navigationSearchEntries,
} from "@/components/layouts/navigation";

type NavigationOptions = Parameters<typeof createNavigation>[0];
type PermissionSet = NonNullable<NavigationOptions["permissions"]>;

function permissions(...grants: string[]): PermissionSet {
	const granted = new Set(grants);

	return new Proxy({} as PermissionSet, {
		get: (_target, resource) =>
			new Proxy({} as Record<string, boolean>, {
				get: (_actions, action) =>
					granted.has(`${String(resource)}.${String(action)}`),
			}),
	});
}

describe("navigation search entries", () => {
	it("lists only destinations allowed for the current permissions and licence", () => {
		const navigation = createNavigation({
			environment: "cloud",
			permissions: permissions("service.read", "deployment.read"),
			license: "free",
		});
		const ids = navigationSearchEntries(navigation).map(
			(entry) => entry.item.id,
		);

		expect(ids).toEqual(
			expect.arrayContaining(["home", "projects", "services", "deployments"]),
		);
		expect(ids).not.toContain("secrets");
		expect(ids).not.toContain("sso");
		expect(ids).not.toContain("billing");
	});

	it("keeps section and group labels as search breadcrumbs", () => {
		const navigation = createNavigation({
			environment: "self",
			permissions: permissions("server.read"),
			license: null,
		});
		const entry = navigationSearchEntries(navigation).find(
			(candidate) => candidate.item.id === "servers",
		);

		expect(entry?.sectionLabel).toBe("Infrastructure");
		expect(entry?.groupLabel).toBe("Compute");
	});

	it("reports the active parent group for nested routes", () => {
		const navigation = createNavigation({
			environment: "self",
			permissions: permissions("certificate.read"),
			license: null,
		});
		const active = findActiveNavigation(navigation, {
			pathname: "/settings/certificates",
		});

		expect(active?.group?.id).toBe("security");
	});
});
