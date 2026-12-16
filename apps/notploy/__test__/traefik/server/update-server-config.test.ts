import { fs, vol } from "memfs";

vi.mock("node:fs", () => ({
	...fs,
	default: fs,
}));

// These tests use an in-memory filesystem, so a real Traefik process cannot
// observe the written candidate. Report runtime verification as unavailable
// instead of rejecting the file against unrelated live routers.
vi.mock("@notploy/server/services/traefik-runtime", () => ({
	getTraefikRuntimeOverview: vi.fn(async () => ({
		status: "unavailable",
		runtimeAvailable: false,
		routers: [],
		services: [],
		entryPoints: [],
	})),
}));

import type { FileConfig } from "@notploy/server";
import {
	createDefaultServerTraefikConfig,
	loadOrCreateConfig,
	updateServerTraefik,
} from "@notploy/server";
import type { webServerSettings } from "@notploy/server/db/schema";
import { beforeEach, expect, test, vi } from "vitest";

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

beforeEach(() => {
	vol.reset();
	createDefaultServerTraefikConfig();
});

test("Should read the configuration file", () => {
	const config: FileConfig = loadOrCreateConfig("notploy");
	expect(config.http?.routers?.["notploy-router-app"]?.service).toBe(
		"notploy-service-app",
	);
});

test("Should apply redirect-to-https", async () => {
	await updateServerTraefik(
		{
			...baseSettings,
			https: true,
			certificateType: "letsencrypt",
		},
		"example.com",
	);

	const config: FileConfig = loadOrCreateConfig("notploy");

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
