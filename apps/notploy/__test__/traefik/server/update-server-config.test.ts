import { fs, vol } from "memfs";

vi.mock("node:fs", () => ({
	...fs,
	default: fs,
}));

const observe = vi.hoisted(() => vi.fn());
vi.mock("@notploy/server/services/traefik-runtime", () => ({
	getTraefikRuntimeOverview: observe,
}));

import type { FileConfig } from "@notploy/server";
import {
	createDefaultServerTraefikConfig,
	createDefaultMiddlewares,
	hasDashboardRedirect,
	paths,
	dashboardConfig,
	loadOrCreateConfig,
	updateServerTraefik,
} from "@notploy/server";
import type { webServerSettings } from "@notploy/server/db/schema";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

type WebServerSettings = typeof webServerSettings.$inferSelect;

const baseSettings: WebServerSettings = {
	id: "",
 tlsPlan:null,
	https: false,
	certificateType: "none",
	customCertResolver: null,
	host: null,
	serverIp: null,
	letsEncryptEmail: null,
	sshPrivateKey: null,
	enableDockerCleanup: false,
	buildsConcurrency: 1,
	logCleanupCron: null,
	metricsConfig: {
		containers: {
			refreshRate: 20,
			services: {
				include: [],
				exclude: [],
			},
		},
		server: {
			type: "Notploy",
			cronJob: "",
			port: 4500,
			refreshRate: 20,
			retentionDays: 2,
			token: "",
			thresholds: {
				cpu: 0,
				memory: 0,
			},
			urlCallback: "",
		},
	},
	whitelabelingConfig: {
		appName: null,
		appDescription: null,
		logoUrl: null,
		faviconUrl: null,
		customCss: null,
		loginLogoUrl: null,
		supportUrl: null,
		docsUrl: null,
		errorPageTitle: null,
		errorPageDescription: null,
		ogImageUrl: null,
		footerText: null,
	},
	cleanupCacheApplications: false,
	cleanupCacheOnCompose: false,
	cleanupCacheOnPreviews: false,
	remoteServersOnly: false,
	enforceSSO: false,
	createdAt: null,
	updatedAt: new Date(),
};

const observed = () => {
	const { http } = loadOrCreateConfig("notploy");
	return {
		status: "running",
		runtimeAvailable: true,
		routers: Object.entries(http?.routers ?? {}).map(([name, router]) => ({ name: `${name}@file`, ...router })),
		services: [{ name: "notploy-service-app@file" }],
		entryPoints: [{ name: "web" }, { name: "websecure" }],
		middlewares: [{ name: "redirect-to-https@file", status: "enabled" }],
	};
};

beforeEach(() => {
	vol.reset();
	createDefaultServerTraefikConfig();
	observe.mockReset().mockImplementation(async () => observed());
});
afterEach(() => { vi.unstubAllEnvs(); });

test("initialization reuses an administrator's shared file provider middleware", () => {
	const dir = paths().DYNAMIC_TRAEFIK_PATH;
	fs.writeFileSync(`${dir}/shared.toml`, '[http.middlewares.redirect-to-https.redirectScheme]\nscheme = "https"');
	createDefaultMiddlewares();
	expect(hasDashboardRedirect()).toBe(true);
	expect(fs.existsSync(`${dir}/middlewares.yml`)).toBe(false);
});

test("waits for the secure router, redirect middleware and its attachment independently", async () => {
	const old = observed();
	observe.mockResolvedValueOnce(old)
		.mockImplementationOnce(async () => ({ ...observed(), middlewares: [] }))
		.mockImplementationOnce(async () => ({
			...observed(), routers: observed().routers.map(router => ({ ...router, middlewares: [] })),
		}));
	await updateServerTraefik({ ...baseSettings, https: true }, "console.notploy.lan");
	expect(observe).toHaveBeenCalledTimes(4);
	expect(loadOrCreateConfig("notploy").http?.routers?.["notploy-router-app-secure"]).toMatchObject({
		rule: "Host(`console.notploy.lan`)", service: "notploy-service-app", entryPoints: ["websecure"], tls: {},
	});
});

test.each(["rejected", "unavailable", "middleware", "entrypoint"])("rolls back when %s", async (failure) => {
	vi.stubEnv("NOTPLOY_TRAEFIK_CONVERGE_MS", "0");
	const before = loadOrCreateConfig("notploy");
	observe.mockImplementation(async () => ({
		...observed(),
		runtimeAvailable: failure !== "unavailable",
		routers: observed().routers.map(router => ({
			...router, status: failure === "rejected" && router.name.includes("secure") ? "disabled" : "enabled",
		})),
		middlewares: failure === "middleware" ? [{ name: "redirect-to-https@docker" }] : observed().middlewares,
		entryPoints: failure === "entrypoint" ? [{ name: "web" }] : observed().entryPoints,
	}));
	const errors = { rejected: "ROUTER_DISABLED", unavailable: "RUNTIME_VERIFICATION_UNAVAILABLE", middleware: "MIDDLEWARE_NOT_LOADED", entrypoint: "ENTRYPOINT_NOT_ACTIVE" };
	await expect(updateServerTraefik({ ...baseSettings, https: true }, "example.com"))
		.rejects.toThrow(errors[failure as keyof typeof errors]);
	expect(loadOrCreateConfig("notploy")).toEqual(before);
});

test("preserves administrator middleware, service and existing certificate ownership", async () => {
	const settings: WebServerSettings = { ...baseSettings, https: true, certificateType: "letsencrypt",
		tlsPlan: { hostname: "example.com", organizationId: "owner", serverId: null,
			strategy: "existing-certificate", certificateId: "manual", renewalOwner: "manual" } };
	const config = dashboardConfig(settings, "example.com");
	config.http!.routers!["notploy-router-app"]!.middlewares = ["auth@docker", "redirect-to-https@file"];
	config.http!.services!["notploy-service-app"] = { loadBalancer: { servers: [{ url: "http://custom:3000" }] } };
	const { applyTraefikConfig } = await import("@notploy/server/utils/traefik/application");
	await applyTraefikConfig(config, "notploy", { verify: async () => ({ runtimeVerified: true }) });
	const next = dashboardConfig(settings, "example.com");
	expect(next.http?.routers?.["notploy-router-app"]?.middlewares).toEqual(["auth@docker", "redirect-to-https@file"]);
	expect(next.http?.routers?.["notploy-router-app-secure"]?.tls).toEqual({});
	expect(next.http?.services).toEqual(config.http?.services);
});

test("Should read the configuration file", () => {
	const config: FileConfig = loadOrCreateConfig("notploy");
	expect(config.http?.routers?.["notploy-router-app"]?.service).toBe(
		"notploy-service-app",
	);
});

test("Should apply redirect-to-https", async () => {
	// No issued certificate in the runtime inventory yet.
	observe.mockImplementation(async () => ({ ...observed(), certificates: [] }));
	await updateServerTraefik(
		{
			...baseSettings,
			https: true,
			certificateType: "letsencrypt",
		},
		"example.com",
	);

	const config: FileConfig = loadOrCreateConfig("notploy");

	expect(config.http?.routers?.["notploy-router-app-secure"]?.tls).toEqual({ certResolver: "letsencrypt" });
	expect(config.http?.services?.["notploy-service-app"]).toMatchObject({
		loadBalancer: { servers: [{ url: "http://notploy:3000" }] },
	});
	expect(config.http?.routers?.["notploy-router-app"]?.middlewares).toContain(
		"redirect-to-https",
	);
});

test("Should change only host when no certificate", async () => {
	await updateServerTraefik(baseSettings, "example.com");

	const config: FileConfig = loadOrCreateConfig("notploy");

	expect(config.http?.routers?.["notploy-router-app-secure"]).toBeUndefined();
});

test("Should not touch config without host", async () => {
	const originalConfig: FileConfig = loadOrCreateConfig("notploy");

	await updateServerTraefik(baseSettings, null);

	const config: FileConfig = loadOrCreateConfig("notploy");

	expect(originalConfig).toEqual(config);
});

test("Should remove websecure if https rollback to http", async () => {
	await updateServerTraefik(
		{ ...baseSettings, certificateType: "letsencrypt" },
		"example.com",
	);

	await updateServerTraefik(
		{ ...baseSettings, certificateType: "none" },
		"example.com",
	);

	const config: FileConfig = loadOrCreateConfig("notploy");

	expect(config.http?.routers?.["notploy-router-app-secure"]).toBeUndefined();
	expect(
		config.http?.routers?.["notploy-router-app"]?.middlewares,
	).not.toContain("redirect-to-https");
});
