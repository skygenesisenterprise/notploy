import { describe, expect, it } from "vitest";
import {
	createNavigation,
	findActiveNavigation,
	navigationSearchEntries,
	searchNavigationEntries,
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
			expect.arrayContaining(["projects", "services", "deployments"]),
		);
		expect(ids).not.toContain("secrets");
		expect(ids).not.toContain("sso");
		expect(ids).not.toContain("billing");
	});

	it("keeps section labels as search breadcrumbs", () => {
		const navigation = createNavigation({
			environment: "self",
			permissions: permissions("server.read"),
			license: null,
		});
		const entry = navigationSearchEntries(navigation).find(
			(candidate) => candidate.item.id === "servers",
		);

		expect(entry?.sectionLabel).toBe("Infrastructure");
		expect(entry?.groupLabel).toBeUndefined();
	});

	it("reports no parent group for flat routes", () => {
		const navigation = createNavigation({
			environment: "self",
			permissions: permissions("certificate.read"),
			license: null,
		});
		const active = findActiveNavigation(navigation, {
			pathname: "/settings/certificates",
		});

		expect(active?.group).toBeUndefined();
	});

	it("keeps previous names searchable without exposing unauthorized destinations", () => {
		const navigation = createNavigation({
			environment: "self",
			permissions: permissions("organization.update", "certificate.read"),
			license: null,
		});
		const entries = navigationSearchEntries(navigation);

		expect(
			searchNavigationEntries(entries, "Web Server").map(
				(entry) => entry.item.id,
			),
		).toEqual(["webServer"]);
		expect(
			searchNavigationEntries(entries, "SSO").map((entry) => entry.item.id),
		).toEqual(["sso"]);
		expect(
			searchNavigationEntries(entries, "Certificates").map(
				(entry) => entry.item.id,
			),
		).toEqual(["certificates"]);
		expect(
			searchNavigationEntries(entries, "Secrets Manager").map(
				(entry) => entry.item.id,
			),
		).toEqual([]);
		expect(
			searchNavigationEntries(entries, "Traefik Manager").map(
				(entry) => entry.item.id,
			),
		).toEqual([]);
	});

	it("uses the reorganized section names as search categories on Self", () => {
		const entries = navigationSearchEntries(
			createNavigation({
				environment: "self",
				permissions: permissions(
					"service.read",
					"deployment.read",
					"organization.update",
					"server.read",
					"docker.read",
					"traefikFiles.read",
					"dnsProvider.read",
					"certificate.read",
					"vaultProvider.create",
					"auditLog.read",
					"gitProviders.read",
					"registry.read",
					"member.read",
					"tag.read",
					"notification.read",
				),
			}),
		);

		expect(
			searchNavigationEntries(entries, "Networking & Edge").map(
				(entry) => entry.item.id,
			),
		).toEqual(["traefik", "dnsProviders", "certificates"]);
		expect(
			searchNavigationEntries(entries, "Integrations").map(
				(entry) => entry.item.id,
			),
		).toEqual(["gitProviders", "containerRegistries", "aiProviders"]);
		expect(
			entries.find((entry) => entry.item.id === "webServer")?.sectionLabel,
		).toBe("Infrastructure");
		expect(
			entries.find((entry) => entry.item.id === "sessions")?.sectionLabel,
		).toBe("Security");
	});
});
