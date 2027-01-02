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

	it("keeps sections searchable and filters unauthorized pages", () => {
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

	it("reports the section label for Self-Hosted search entries", () => {
		const navigation = createNavigation({
			environment: "self",
			permissions: permissions("server.read", "docker.read"),
			license: null,
		});
		const entries = navigationSearchEntries(navigation);

		const docker = entries.find((entry) => entry.item.id === "docker");
		expect(docker?.sectionLabel).toBe("Infrastructure");
		expect(docker?.folderLabel).toBeUndefined();
		expect(
			entries.find((entry) => entry.item.id === "servers")?.sectionLabel,
		).toBe("Infrastructure");
		expect(
			entries.find((entry) => entry.item.id === "projects")?.sectionLabel,
		).toBe("Overview");
	});

	it("reports the folder label for Cloud search entries", () => {
		const navigation = createNavigation({
			environment: "cloud",
			permissions: permissions("server.read", "docker.read"),
			license: "pro",
		});
		const entries = navigationSearchEntries(navigation);

		const docker = entries.find((entry) => entry.item.id === "docker");
		expect(docker?.folderLabel).toBe("Compute");
		expect(docker?.sectionLabel).toBeUndefined();
		expect(
			entries.find((entry) => entry.item.id === "projects")?.folderLabel,
		).toBeUndefined();
	});

	it("reports the parent section in Self and folder in Cloud", () => {
		const self = createNavigation({
			environment: "self",
			permissions: permissions("certificate.read"),
			license: null,
		});
		const activeSelf = findActiveNavigation(self, {
			pathname: "/settings/certificates",
		});
		expect(activeSelf?.section?.id).toBe("infrastructure");
		expect(activeSelf?.folder).toBeUndefined();

		const cloud = createNavigation({
			environment: "cloud",
			permissions: permissions("certificate.read"),
			license: "pro",
		});
		const activeCloud = findActiveNavigation(cloud, {
			pathname: "/settings/certificates",
		});
		expect(activeCloud?.folder?.id).toBe("domains");
		expect(activeCloud?.section).toBeUndefined();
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
