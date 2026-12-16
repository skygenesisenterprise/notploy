import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { writeAppTraefikConfig } from "@notploy/server/utils/traefik/application";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	execAsyncRemote: vi.fn(),
	writeFileRemote: vi.fn(),
}));

vi.mock("@notploy/server/services/traefik-runtime", () => ({
	getTraefikRuntimeOverview: vi.fn(async () => ({
		status: "unavailable",
		runtimeAvailable: false,
		routers: [],
		services: [],
		entryPoints: [],
	})),
}));

vi.mock("@notploy/server/utils/process/execAsync", async (importOriginal) => {
	const actual =
		await importOriginal<
			typeof import("@notploy/server/utils/process/execAsync")
		>();
	return {
		...actual,
		execAsyncRemote: mocks.execAsyncRemote,
		writeFileRemote: mocks.writeFileRemote,
	};
});

describe("writeAppTraefikConfig", () => {
	let cwd: string;
	let dynamicPath: string;
	let remoteContent: string | null;

	beforeEach(() => {
		vi.stubEnv("NOTPLOY_TRAEFIK_CONVERGE_MS", "0");
		cwd = fs.mkdtempSync(path.join(os.tmpdir(), "notploy-traefik-"));
		dynamicPath = path.join(cwd, ".docker", "traefik", "dynamic");
		fs.mkdirSync(dynamicPath, { recursive: true });
		vi.spyOn(process, "cwd").mockReturnValue(cwd);
		vi.clearAllMocks();
		remoteContent = null;
		mocks.execAsyncRemote.mockImplementation(async (_serverId, command) => {
			if (command.startsWith("cat ")) return { stdout: remoteContent ?? "", stderr: "" };
			if (command.startsWith("rm -f ")) remoteContent = null;
			return { stdout: "", stderr: "" };
		});
		mocks.writeFileRemote.mockImplementation(async (_serverId, _remotePath, content) => {
			remoteContent = content;
		});
	});

	afterEach(() => {
		vi.unstubAllEnvs();
		vi.restoreAllMocks();
		fs.rmSync(cwd, { recursive: true, force: true });
	});

	// Regression test for #5189: Traefik's file provider rejects a standalone
	// `routers: {}` / `services: {}` map and aborts its watcher for every
	// dynamic config once it hits one, so an app with no domains must never
	// get an on-disk config file at all.
	it("removes the file instead of writing empty routers/services", async () => {
		const appName = "no-domain-app";
		const configPath = path.join(dynamicPath, `${appName}.yml`);
		fs.writeFileSync(configPath, "stale content", "utf8");

		await writeAppTraefikConfig(
			{ http: { routers: {}, services: {} } },
			appName,
		);

		expect(fs.existsSync(configPath)).toBe(false);
	});

	it("writes the file when routers/services are present", async () => {
		const appName = "with-domain-app";
		const configPath = path.join(dynamicPath, `${appName}.yml`);

		await writeAppTraefikConfig(
			{
				http: {
					routers: {
						[`${appName}-router-1`]: {
							rule: "Host(`x`)",
							service: `${appName}-service`,
						},
					},
					services: {},
				},
			},
			appName,
		);

		expect(fs.existsSync(configPath)).toBe(true);
	});

	it("removes the remote file instead of writing empty routers/services", async () => {
		remoteContent = "stale content";

		await writeAppTraefikConfig(
			{ http: { routers: {}, services: {} } },
			"no-domain-app",
			"server-id",
		);

		expect(mocks.writeFileRemote).not.toHaveBeenCalled();
		const commands = mocks.execAsyncRemote.mock.calls.map(([, command]) => command);
		expect(commands.some((command) => /^rm -f /.test(command) && command.includes("no-domain-app.yml"))).toBe(true);
	});

	it("writes the remote file when routers/services are present", async () => {
		await writeAppTraefikConfig(
			{
				http: {
					routers: {
						"with-domain-app-router-1": {
							rule: "Host(`x`)",
							service: "with-domain-app-service",
						},
					},
					services: {},
				},
			},
			"with-domain-app",
			"server-id",
		);

		expect(mocks.writeFileRemote).toHaveBeenCalledOnce();
		const [serverId, remotePath, content] =
			mocks.writeFileRemote.mock.calls[0] ?? [];
		expect(serverId).toBe("server-id");
		expect(remotePath).toContain("with-domain-app.yml");
		expect(content).toContain("with-domain-app-router-1");
	});
});
