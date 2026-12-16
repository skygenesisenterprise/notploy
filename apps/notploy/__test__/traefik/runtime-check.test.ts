import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parse } from "yaml";
import type { FileConfig } from "@notploy/server/utils/traefik/file-types";
import { applyTraefikConfig, checkTraefikRuntimeState } from "@notploy/server/utils/traefik/application";
import { withTraefikLock } from "@notploy/server/utils/traefik/lock";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const expected: FileConfig = {
	http: {
		routers: {
			"app-router-1": {
				rule: "Host(`app.example.com`)",
				service: "app-service",
				entryPoints: ["websecure"],
				middlewares: ["auth-app"],
				tls: { certResolver: "letsencrypt" },
			},
		},
		services: {
			"app-service": { loadBalancer: { servers: [{ url: "http://app:3000" }] } },
		},
	},
};

const runtime = (overrides: Partial<Parameters<typeof checkTraefikRuntimeState>[0]> = {}) =>
	checkTraefikRuntimeState({
		expected,
		routers: [
			{
				name: "app-router-1@file",
				status: "enabled",
				service: "app-service@file",
				entryPoints: ["websecure"],
				middlewares: ["auth-app@file"],
				tls: { certResolver: "letsencrypt" },
			},
		],
		services: [{ name: "app-service@file" }],
		entryPoints: ["web", "websecure"],
		...overrides,
	});

describe("Traefik runtime verification", () => {
	it("accepts provider-qualified router and service names", () => {
		expect(runtime()).toEqual([]);
	});

	it("reports missing, disabled and misrouted resources", () => {
		expect(runtime({ routers: [] })).toContain("ROUTER_NOT_FOUND:app-router-1");
		expect(runtime({ routers: [{ name: "app-router-1@file", status: "disabled", service: "app-service@file" }] })).toContain("ROUTER_DISABLED:app-router-1");
		expect(runtime({ routers: [{ name: "app-router-1@file", status: "enabled", service: "other@file", entryPoints: ["websecure"], middlewares: ["auth-app"] }] })).toContain("ROUTER_WRONG_SERVICE:app-router-1");
		expect(runtime({ services: [] })).toContain("SERVICE_NOT_FOUND:app-service");
	});

	it("reports missing middleware attachment, inactive entrypoint and TLS", () => {
		expect(runtime({ routers: [{ name: "app-router-1@file", status: "enabled", service: "app-service@file", entryPoints: ["websecure"], middlewares: [], tls: {} }] })).toEqual(
			expect.arrayContaining(["MIDDLEWARE_NOT_ATTACHED:app-router-1:auth-app"]),
		);
		expect(runtime({ entryPoints: ["web"] })).toContain("ENTRYPOINT_NOT_ACTIVE:websecure");
		expect(runtime({ routers: [{ name: "app-router-1@file", status: "enabled", service: "app-service@file", entryPoints: ["websecure"], middlewares: ["auth-app"] }] })).toContain("TLS_NOT_ACTIVE:app-router-1");
	});

	it("reports removed routers that are still active", () => {
		const previous: FileConfig = { http: { routers: { "old-router": { rule: "Host(`old`)", service: "old-service" } } } };
		const issues = runtime({
			previous,
			routers: [
				{ name: "app-router-1@file", status: "enabled", service: "app-service@file", entryPoints: ["websecure"], middlewares: ["auth-app"], tls: {} },
				{ name: "old-router@file", status: "enabled" },
			],
		});
		expect(issues).toContain("REMOVED_ROUTER_STILL_ACTIVE:old-router");
	});
});

describe("last-known-good configuration management", () => {
	let cwd: string;
	let configPath: string;
	let snapshotPath: string;

	const nextConfig: FileConfig = {
		http: {
			routers: { "app-router-2": { rule: "Host(`new.example.com`)", service: "app-service" } },
			services: { "app-service": { loadBalancer: { servers: [{ url: "http://app:3000" }] } } },
		},
	};
	const previousConfig: FileConfig = {
		http: {
			routers: { "app-router-1": { rule: "Host(`old.example.com`)", service: "app-service" } },
			services: { "app-service": { loadBalancer: { servers: [{ url: "http://app:3000" }] } } },
		},
	};

	beforeEach(() => {
		cwd = fs.mkdtempSync(path.join(os.tmpdir(), "notploy-lkg-"));
		configPath = path.join(cwd, ".docker", "traefik", "dynamic", "app.yml");
		snapshotPath = `${configPath}.last-good`;
		fs.mkdirSync(path.dirname(configPath), { recursive: true });
		vi.spyOn(process, "cwd").mockReturnValue(cwd);
		fs.writeFileSync(configPath, JSON.stringify(previousConfig), "utf8");
	});

	afterEach(() => {
		vi.restoreAllMocks();
		fs.rmSync(cwd, { recursive: true, force: true });
	});

	it("does not update last-known-good when verification fails", async () => {
		await expect(
			applyTraefikConfig(nextConfig, "app", {
				verify: async () => { throw new Error("ROUTER_NOT_FOUND"); },
			}),
		).rejects.toThrow("ROUTER_NOT_FOUND");
		expect(parse(fs.readFileSync(configPath, "utf8"))).toEqual(previousConfig);
		expect(fs.existsSync(snapshotPath)).toBe(false);
		expect(fs.existsSync(`${configPath}.candidate`)).toBe(false);
	});

	it("updates last-known-good only after verification succeeds", async () => {
		const result = await applyTraefikConfig(nextConfig, "app", {
			verify: async () => undefined,
		});
		expect(result.lastKnownGoodUpdated).toBe(true);
		expect(parse(fs.readFileSync(snapshotPath, "utf8"))).toEqual(nextConfig);
	});

	it("serializes concurrent operations on the same resource", async () => {
		const events: string[] = [];
		const task = (name: string) =>
			withTraefikLock({ resource: "file:concurrent" }, async () => {
				events.push(`${name}:start`);
				await new Promise((resolve) => setTimeout(resolve, 20));
				events.push(`${name}:end`);
			});
		await Promise.all([task("a"), task("b")]);
		expect(events).toEqual(["a:start", "a:end", "b:start", "b:end"]);
	});
});
