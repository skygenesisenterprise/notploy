import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startCompose } from "@notploy/server/services/compose";
import { composeRouter } from "@/server/api/routers/compose";
import { expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	find: vi.fn(), save: vi.fn(), permission: vi.fn(), audit: vi.fn(),
}));
vi.mock("@/server/api/root", () => ({}));
vi.mock("@notploy/server/lib/auth", () => ({}));
vi.mock("@/server/queues/queueSetup", () => ({}));
vi.mock("@/server/api/utils/audit", () => ({ audit: mocks.audit }));
vi.mock("@notploy/server/services/permission", () => ({
	checkServicePermissionAndAccess: mocks.permission,
}));
vi.mock("@notploy/server/db", () => ({
	db: {
		query: { compose: { findFirst: mocks.find } },
		update: () => ({
			set: (row: unknown) => {
				mocks.save(row);
				return { where: () => ({ returning: async () => [row] }) };
			},
		}),
	},
}));

it("stops a Compose project with a custom file and after checkout removal", async () => {
	const root = mkdtempSync(join(tmpdir(), "np compose "));
	const appName = `np-${randomUUID()}`;
	const code = join(root, "compose", appName, "code");
	const composePath = "custom stack.yml";
	const caller = composeRouter.createCaller({
		session: { activeOrganizationId: "test" }, user: { role: "admin" },
	} as never);
	const file = join(code, composePath);
	const docker = (...args: string[]) =>
		execFileSync("docker", args, { encoding: "utf8" }).trim();
	const running = () =>
		docker("ps", "-q", "--filter", `label=com.docker.compose.project=${appName}`);
	vi.stubEnv("NOTPLOY_CONFIG_PATH", root);
	mocks.find.mockResolvedValue({
		appName, composePath, sourceType: "git", composeType: "docker-compose",
	});
	try {
		mkdirSync(code, { recursive: true });
		writeFileSync(file, `services:
  app:
    image: busybox:latest
    network_mode: none
    command: ["sleep", "180"]
    stop_grace_period: 1s
`);
		for (const missing of [false, true]) {
			await startCompose(appName);
			expect(running()).not.toBe("");
			if (missing) rmSync(code, { recursive: true });
			expect(await caller.stop({ composeId: appName })).toBe(true);
			expect(mocks.permission).toHaveBeenCalledWith(expect.anything(), appName, {
				deployment: ["create"],
			});
			expect(mocks.audit).toHaveBeenCalledWith(expect.anything(),
				expect.objectContaining({ action: "stop", resourceId: appName }));
			expect(running()).toBe("");
			expect(mocks.save).toHaveBeenLastCalledWith({ composeStatus: "idle" });
		}
	} finally {
		vi.unstubAllEnvs();
		rmSync(root, { recursive: true, force: true });
		const ids = docker("ps", "-aq", "--filter", `label=com.docker.compose.project=${appName}`);
		if (ids) docker("rm", "-f", ...ids.split("\n"));
	}
}, 60000);
