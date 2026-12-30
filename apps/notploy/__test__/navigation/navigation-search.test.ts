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
	it("indexes direct and nested pages with shared metadata", () => {
		const entries = navigationSearchEntries(
			createNavigation({
				environment: "self",
				permissions: permissions("service.read", "deployment.read"),
			}),
		);

		expect(
			searchNavigationEntries(entries, "Projects").map(
				(entry) => entry.item.id,
			),
		).toEqual(["projects"]);
		expect(
			searchNavigationEntries(entries, "Services").map(
				(entry) => entry.item.id,
			),
		).toEqual(["services"]);
		expect(
			searchNavigationEntries(entries, "Deployments").map(
				(entry) => entry.item.id,
			),
		).toEqual(["deployments"]);
	});

	it("keeps folders searchable while collapsed and filters unauthorized pages", () => {
		const entries = navigationSearchEntries(
			createNavigation({
				environment: "self",
				permissions: permissions(
					"certificate.read",
					"registry.read",
					"docker.read",
					"dnsProvider.read",
					"api.read",
					"member.read",
				),
			}),
		);
		for (const [query, id] of Object.entries({
			SSL: "certificates",
			TLS: "certificates",
			DNS: "dnsProviders",
			registry: "containerRegistries",
			Docker: "docker",
			Users: "team",
		})) {
			expect(
				searchNavigationEntries(entries, query).map((entry) => entry.item.id),
			).toContain(id);
		}
		expect(searchNavigationEntries(entries, "API keys")).toEqual([]);
		expect(searchNavigationEntries(entries, "SSO")).toEqual([]);
	});

	it("lists only pages allowed for the current permissions and licence", () => {
		const navigation = createNavigation({
			environment: "cloud",
			permissions: permissions("service.read", "deployment.read"),
			license: "free",
		});
		const ids = navigationSearchEntries(navigation).map(
			(entry) => entry.item.id,
		);

		expect(ids).toEqual(
			expect.arrayContaining([
				"projects",
				"services",
				"deployments",
				"monitoring",
				"logs",
				"databases",
				"postgresql",
			]),
		);
		expect(ids).not.toContain("secrets");
		expect(ids).not.toContain("sso");
		expect(ids).not.toContain("billing");
		expect(ids).not.toContain("virtualMachines");
	});

	it("reports the folder label as the search category", () => {
		const navigation = createNavigation({
			environment: "self",
			permissions: permissions("server.read", "docker.read"),
			license: null,
		});
		const entries = navigationSearchEntries(navigation);

		const docker = entries.find((entry) => entry.item.id === "docker");
		expect(docker?.folderLabel).toBe("Compute");
		expect(
			entries.find((entry) => entry.item.id === "servers")?.folderLabel,
		).toBe("Compute");
		expect(
			entries.find((entry) => entry.item.id === "projects")?.folderLabel,
		).toBeUndefined();
	});

	it("reports the parent folder for nested routes", () => {
		const navigation = createNavigation({
			environment: "self",
			permissions: permissions("certificate.read"),
			license: null,
		});
		const active = findActiveNavigation(navigation, {
			pathname: "/settings/certificates",
		});

		expect(active?.folder?.id).toBe("domains");
	});

	it("supports old names without exposing unauthorized pages", () => {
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
		expect(searchNavigationEntries(entries, "Secrets Manager")).toEqual([]);
		expect(searchNavigationEntries(entries, "Traefik Manager")).toEqual([]);
	});
});
