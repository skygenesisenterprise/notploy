import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { env } from "node:process";
import { expect, it, vi } from "vitest";

vi.mock("@/server/api/root", () => ({}));
vi.mock("@notploy/server/lib/auth", () => ({}));
vi.mock("@/server/api/utils/audit", () => ({ audit: vi.fn() }));
vi.mock("@/server/queues/queueSetup", () => ({}));
vi.mock("@notploy/server", async (load) => ({
	...await load<object>(),
	syncDomainToInternalDns: async () => ({ status: "no-provider" }),
}));

const docker = (...args: string[]) =>
	execFileSync("docker", args, { encoding: "utf8" }).trim();

// NOTPLOY_DOCKER_TEST=1 pnpm test run dashboard.integration
it.runIf(env.NOTPLOY_DOCKER_TEST === "1")("assignDomainServer survives a throttled file reload", async () => {
	const root = mkdtempSync(join(tmpdir(), "dashboard-"));
	const dynamic = join(root, ".docker/traefik/dynamic");
	const migration = readFileSync("drizzle/0133_striped_the_order.sql", "utf8").split(";")[0];
	const containers: string[] = [];
	try {
		vi.stubEnv("NOTPLOY_CONFIG_PATH", join(root, ".docker"));
		vi.stubEnv("NOTPLOY_TRAEFIK_CONVERGE_MS", undefined);
		const pg = docker("run", "-d", "--rm", "-p", "127.0.0.1::5432", "-e", "POSTGRES_PASSWORD=test", "postgres:16-alpine");
		containers.push(pg);
		const endpoint = docker("port", pg, "5432/tcp");
		vi.doUnmock("@notploy/server/db");
		vi.doMock("@notploy/server/db/constants", () => ({ dbUrl: `postgres://postgres:test@${endpoint}/postgres` }));
		docker("exec", pg, "sh", "-c", "timeout 15 sh -c 'until pg_isready -h 127.0.0.1; do sleep .1; done'");
		docker("exec", pg, "psql", "-U", "postgres", "-c", `
			CREATE TYPE "certificateType" AS ENUM ('none','letsencrypt','custom');
			${migration};
			ALTER TABLE "webServerSettings" ADD "tlsPlan" jsonb, ADD "customCertResolver" text,
				ADD "remoteServersOnly" boolean, ADD "enforceSSO" boolean,
				ADD "buildsConcurrency" integer, ADD "whitelabelingConfig" jsonb;
		`);
		let id = "";
		vi.doMock("@notploy/server/utils/servers/remote-docker", () => ({
			getRemoteDocker: async () => ({
				getContainer: () => ({ inspect: async () => JSON.parse(docker("inspect", id))[0] }),
			}),
		}));
		vi.doMock("@notploy/server/utils/process/execAsync", async () => {
			const real = await vi.importActual<typeof import("@notploy/server/utils/process/execAsync")>("@notploy/server/utils/process/execAsync");
			return { ...real, execAsync: (cmd: string) => real.execAsync(cmd.replace("notploy-traefik", id)) };
		});
		const { settingsRouter } = await import("@/server/api/routers/settings");
		const { createDefaultMiddlewares, createDefaultServerTraefikConfig } = await import("@notploy/server/setup/traefik-setup");
		vi.spyOn(process, "cwd").mockReturnValue(root);
		createDefaultServerTraefikConfig();
		createDefaultMiddlewares();
		id = docker("run", "-d", "--rm", "-v", `${dynamic}:/etc/notploy/traefik/dynamic:ro`,
			"traefik:v3.6.25", "--api.insecure=true", "--entrypoints.traefik.address=127.0.0.1:8080",
			"--entrypoints.web.address=:80", "--entrypoints.websecure.address=:443",
			"--providers.file.directory=/etc/notploy/traefik/dynamic", "--providers.file.watch=true");
		containers.push(id);
		const routers = () => docker("exec", id, "wget", "-qO-", "http://127.0.0.1:8080/api/http/routers");
		await vi.waitFor(() => expect(routers()).toContain("notploy-router-app@file"), { timeout: 5000 });
		// assignDomainServer is an instance-level procedure. Provide an explicit
		// operator allow-list grant for this throwaway database fixture.
		vi.stubEnv("NOTPLOY_INSTANCE_ADMIN_IDS", "dashboard-integration-admin");
		const caller = settingsRouter.createCaller({ session: { activeOrganizationId: "test" }, user: { id: "dashboard-integration-admin", email: "admin@example.org", role: "admin" } } as never);
		const host = "dashboard.example.com";
		expect(await caller.assignDomainServer({ host, https: false })).toMatchObject({ host, https: false });
		const start = Date.now();
		expect(await caller.assignDomainServer({ host, https: true })).toMatchObject({ host, https: true });
		const elapsed = Date.now() - start;
		process.stdout.write(`HTTPS convergence: ${elapsed} ms\n`);
		expect(elapsed).toBeLessThan(5000);
		expect(JSON.parse(routers())).toEqual(expect.arrayContaining([
			expect.objectContaining({ name: "notploy-router-app@file", status: "enabled",
				middlewares: ["redirect-to-https@file"], entryPoints: ["web"] }),
			expect.objectContaining({ name: "notploy-router-app-secure@file", status: "enabled",
				rule: `Host(\`${host}\`)`, entryPoints: ["websecure"], service: expect.stringMatching(/^notploy-service-app(@file)?$/),
				tls: expect.any(Object) }),
		]));
		const file = join(dynamic, "notploy.yml");
		const before = readFileSync(file, "utf8");
		vi.stubEnv("NOTPLOY_TRAEFIK_CONVERGE_MS", "700");
		await expect(caller.assignDomainServer({ host: "console.notploy.lan", https: false })).rejects.toMatchObject({ code: "TIMEOUT" });
		expect(readFileSync(file, "utf8")).toEqual(before);
		const persisted = () => docker("exec", pg, "psql", "-U", "postgres", "-Atc", 'SELECT host, https FROM "webServerSettings"');
		expect(persisted()).toBe(`${host}|t`);
		vi.stubEnv("NOTPLOY_TRAEFIK_CONVERGE_MS", undefined);

		// A real rejection is different from observing the previous generation.
		const { applyTraefikConfig, loadOrCreateConfig } = await import("@notploy/server/utils/traefik/application");
		const rejected = loadOrCreateConfig("notploy");
		rejected.http!.routers!["notploy-router-app-secure"]!.middlewares = ["missing-auth@file"];
		await expect(applyTraefikConfig(rejected, "notploy", { requireRuntime: true }))
			.rejects.toThrow(/TRAEFIK_REJECTED: .*ROUTER_DISABLED:notploy-router-app-secure/);
		expect(readFileSync(file, "utf8")).toEqual(before);

		// Failure after runtime acceptance must also restore last-known-good.
		docker("exec", pg, "psql", "-U", "postgres", "-c", `ALTER TABLE "webServerSettings" ADD CHECK (host <> 'blocked.example.com')`);
		await expect(caller.assignDomainServer({ host: "blocked.example.com" })).rejects.toMatchObject({
			code: "SERVICE_UNAVAILABLE", message: expect.stringContaining("Could not save dashboard settings"),
		});
		expect(persisted()).toBe(`${host}|t`);
		expect(readFileSync(file, "utf8")).toEqual(before);
		expect(readFileSync(`${file}.last-good`, "utf8")).toEqual(before);

		const local = "console.notploy.lan";
		expect(await caller.assignDomainServer({ host: local, https: false })).toMatchObject({ host: local, https: false });
		expect(persisted()).toBe(`${local}|f`);
		rmSync(join(dynamic, "middlewares.yml"));
		await expect(caller.assignDomainServer({ host: local, https: true })).rejects.toMatchObject({
			code: "PRECONDITION_FAILED", message: expect.stringContaining("redirect-to-https"),
		});
		expect(persisted()).toBe(`${local}|f`);

		// Crash between replacing the dynamic file and committing PostgreSQL.
		const { getWebServerSettings, recoverDashboardAssignment } = await import("@notploy/server/services/web-server-settings");
		const row = await getWebServerSettings();
		const route = readFileSync(file, "utf8");
		const journal = join(dynamic, "../.dashboard.pending");
		writeFileSync(journal, JSON.stringify({
			revision: JSON.stringify([row!.id, local, false, "none", null, null, null]),
			route, good: route, staticConfig: null,
		}));
		writeFileSync(file, before);
		await recoverDashboardAssignment();
		expect(readFileSync(file, "utf8")).toEqual(route);
	} finally {
		vi.restoreAllMocks();
		vi.unstubAllEnvs();
		if (containers.length) docker("rm", "-f", ...containers);
		rmSync(root, { recursive: true, force: true });
	}
}, 60000);
