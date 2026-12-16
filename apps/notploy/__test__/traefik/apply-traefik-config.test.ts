import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parse } from "yaml";
import type { FileConfig } from "@notploy/server/utils/traefik/file-types";
import {
	applyTraefikConfig,
	verifyAppliedTraefikConfig,
} from "@notploy/server/utils/traefik/application";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@notploy/server/services/traefik-runtime", () => ({
	getTraefikRuntimeOverview: vi.fn(async () => ({
		status: "running",
		runtimeAvailable: true,
		routers: [
			{
				name: "app-router-2@file",
				provider: "file",
				rule: "Host(`new.example.com`)",
				entryPoints: [],
				service: "app-service@file",
				middlewares: [],
				tls: false,
				status: "enabled",
				using: [],
			},
		],
		services: [{ name: "app-service@file", provider: "file", type: "loadBalancer", status: "enabled", serverCount: 1 }],
		entryPoints: [],
	})),
}));

const previousConfig: FileConfig = {
	http: {
		routers: {
			"app-router-1": { rule: "Host(`old.example.com`)", service: "app-service" },
		},
		services: {
			"app-service": { loadBalancer: { servers: [{ url: "http://app:3000" }] } },
		},
	},
};

const nextConfig: FileConfig = {
	http: {
		routers: {
			"app-router-2": { rule: "Host(`new.example.com`)", service: "app-service" },
		},
		services: {
			"app-service": { loadBalancer: { servers: [{ url: "http://app:3000" }] } },
		},
	},
};

describe("applyTraefikConfig", () => {
	let cwd: string;
	let configPath: string;

	beforeEach(() => {
		cwd = fs.mkdtempSync(path.join(os.tmpdir(), "notploy-apply-"));
		configPath = path.join(cwd, ".docker", "traefik", "dynamic", "app.yml");
		fs.mkdirSync(path.dirname(configPath), { recursive: true });
		vi.spyOn(process, "cwd").mockReturnValue(cwd);
		fs.writeFileSync(configPath, JSON.stringify(previousConfig), "utf8");
	});

	afterEach(() => {
		vi.restoreAllMocks();
		fs.rmSync(cwd, { recursive: true, force: true });
	});

	it("commits a valid config after the acceptance check observes it", async () => {
		await applyTraefikConfig(nextConfig, "app", {
			verify: () => verifyAppliedTraefikConfig("app", nextConfig),
		});
		expect(parse(fs.readFileSync(configPath, "utf8"))).toEqual(nextConfig);
	});

	it("restores the last config when acceptance fails", async () => {
		await expect(
			applyTraefikConfig(nextConfig, "app", {
				verify: async () => {
					throw new Error("ROUTE_NOT_ACTIVE");
				},
			}),
		).rejects.toThrow("ROUTE_NOT_ACTIVE");
		expect(parse(fs.readFileSync(configPath, "utf8"))).toEqual(previousConfig);
	});

	it("rejects structurally invalid config without touching the file", async () => {
		const before = fs.readFileSync(configPath, "utf8");
		await expect(
			applyTraefikConfig(
				{ http: { routers: { broken: { service: "app-service" } } } } as unknown as FileConfig,
				"app",
			),
		).rejects.toThrow(/TRAEFIK_CONFIG_INVALID|ROUTER_RULE_MISSING/);
		expect(fs.readFileSync(configPath, "utf8")).toBe(before);
	});
});
