import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parse } from "yaml";
import type { FileConfig } from "@notploy/server/utils/traefik/file-types";
import { applyTraefikConfig, checkTraefikRuntimeState, convergenceMs } from "@notploy/server/utils/traefik/application";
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
				provider: "file",
				status: "enabled",
				rule: "Host(`app.example.com`)",
				service: "app-service@file",
				entryPoints: ["websecure"],
				middlewares: ["auth-app@file"],
				tls: { certResolver: "letsencrypt" },
			},
		],
		services: [
			{
				name: "app-service@file",
				provider: "file",
				status: "enabled",
				servers: ["http://app:3000"],
			},
		],
		entryPoints: ["web", "websecure"],
		...overrides,
	});

describe("Traefik runtime verification", () => {
	it.each([
		[undefined, 5000], ["", 5000], [" \t", 5000], ["bad", 5000],
		["-10", 5000], ["Infinity", 5000], [" 1200 ", 1200], ["0", 0], ["20000", 15000],
	] as const)("uses a bounded window for %s", (value, ms) => {
		vi.stubEnv("NOTPLOY_TRAEFIK_CONVERGE_MS", value);
		try { expect(convergenceMs()).toBe(ms); } finally { vi.unstubAllEnvs(); }
	});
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

	it("updates last-known-good only after runtime verification succeeds", async () => {
		const result = await applyTraefikConfig(nextConfig, "app", {
			verify: async () => ({ runtimeVerified: true }),
		});
		expect(result.lastKnownGoodUpdated).toBe(true);
		expect(parse(fs.readFileSync(snapshotPath, "utf8"))).toEqual(nextConfig);
	});

	it("preserves previous last-known-good when runtime verification is unavailable", async () => {
		await applyTraefikConfig(previousConfig, "app", {
			verify: async () => ({ runtimeVerified: true }),
		});
		const before = parse(fs.readFileSync(snapshotPath, "utf8"));
		const result = await applyTraefikConfig(nextConfig, "app", {
			verify: async () => ({ runtimeVerified: false, status: "runtime-verification-unavailable" }),
		});
		expect(result.lastKnownGoodUpdated).toBe(false);
		expect(parse(fs.readFileSync(snapshotPath, "utf8"))).toEqual(before);
		expect(parse(fs.readFileSync(configPath, "utf8"))).toEqual(nextConfig);
	});

	it("preserves middleware-only and TLS-only configurations", async () => {
		const middlewareConfig: FileConfig = {
			http: { middlewares: { "redirect-to-https": { redirectScheme: { scheme: "https" } } } },
		};
		await applyTraefikConfig(middlewareConfig, "app", { verify: async () => ({ runtimeVerified: true }) });
		expect(parse(fs.readFileSync(configPath, "utf8"))).toEqual(middlewareConfig);
		const tlsConfig: FileConfig = {
			tls: { options: { modern: { minVersion: "TLSv1.2" } } },
		};
		await applyTraefikConfig(tlsConfig, "app", { verify: async () => ({ runtimeVerified: true }) });
		expect(parse(fs.readFileSync(configPath, "utf8"))).toEqual(tlsConfig);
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

	it("keeps mutual exclusion after a waiting lock acquisition times out", async () => {
		const events: string[] = [];
		let releaseFirst!: () => void;
		const firstDone = new Promise<void>((resolve) => { releaseFirst = resolve; });
		const first = withTraefikLock({ resource: "file:timeout" }, async () => {
			events.push("first:start");
			await firstDone;
			events.push("first:end");
		});
		await new Promise((resolve) => setTimeout(resolve, 5));
		await expect(
			withTraefikLock({ resource: "file:timeout", timeoutMs: 5 }, async () => {
				events.push("waiter:start");
			}),
		).rejects.toThrow("TRAEFIK_LOCK_TIMEOUT");
		const third = withTraefikLock({ resource: "file:timeout" }, async () => {
			events.push("third:start");
		});
		await new Promise((resolve) => setTimeout(resolve, 10));
		expect(events).toEqual(["first:start"]);
		releaseFirst();
		await Promise.all([first, third]);
		expect(events).toEqual(["first:start", "first:end", "third:start"]);
	});
});
