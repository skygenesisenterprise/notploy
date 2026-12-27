import { beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
	process.env.IS_CLOUD = "true";
});

vi.mock("@/server/api/root", () => ({}));

import { db } from "@notploy/server/db";
import { settingsRouter } from "@/server/api/routers/settings";
import { updatesRouter } from "@/server/api/routers/updates";

const context = (userId: string) =>
	({
		user: {
			id: userId,
			email: `${userId}@example.org`,
			role: "admin",
			isInstanceAdmin: false,
			viaApiKey: false,
		},
		session: {
			id: `session-${userId}`,
			userId,
			activeOrganizationId: "cloud-org",
		},
		db,
		req: {} as never,
		res: {} as never,
	}) as never;

beforeEach(() => {
	vi.clearAllMocks();
	vi.stubEnv("IS_CLOUD", "true");
	vi.stubEnv("NOTPLOY_INSTANCE_ADMIN_EMAILS", "");
	vi.stubEnv("NOTPLOY_INSTANCE_ADMIN_IDS", "cloud-admin");
	const fetchMock = vi.fn(() => {
		throw new Error("Cloud must not poll the release catalog");
	});
	vi.stubGlobal("fetch", fetchMock);
});

describe("Update Manager Cloud boundaries", () => {
	it("never grants update management capability on Cloud", async () => {
		const caller = updatesRouter.createCaller(context("cloud-admin"));
		await expect(caller.access()).resolves.toEqual({
			canManage: false,
			edition: "cloud",
		});
	});

	it("denies all update router procedures on Cloud even with an operator grant", async () => {
		const caller = updatesRouter.createCaller(context("cloud-admin"));
		for (const call of [
			() => caller.getOverview(),
			() => caller.getSettings(),
			() => caller.updateSettings({ channel: "beta" }),
			() => caller.listReleases({}),
			() => caller.checkForUpdates(),
			() => caller.runPreflight({ tag: "v1.4.9" }),
			() => caller.createPlan({ tag: "v1.4.9" }),
			() => caller.start({ tag: "v1.4.9" }),
			() => caller.getHistory({}),
			() => caller.getEvents({ operationId: "op" }),
			() => caller.pinVersion({ version: "v1.4.8" }),
			() => caller.unpinVersion(),
			() => caller.getRecoveryOptions({ operationId: "op" }),
		]) {
			await expect(call()).rejects.toMatchObject({
				code: "PRECONDITION_FAILED",
				message: expect.stringContaining("UPDATE_SELF_ONLY"),
			});
		}
	});

	it("denies legacy settings update procedures on Cloud", async () => {
		const caller = settingsRouter.createCaller(context("cloud-admin"));
		await expect(caller.getUpdateStatus()).rejects.toMatchObject({
			code: "PRECONDITION_FAILED",
		});
		await expect(caller.getUpdateData()).rejects.toMatchObject({
			code: "PRECONDITION_FAILED",
		});
		await expect(caller.updateServer()).rejects.toMatchObject({
			code: "PRECONDITION_FAILED",
		});
	});

	it("keeps Cloud version metadata readable without release polling", async () => {
		const caller = settingsRouter.createCaller(context("cloud-member"));
		const version = await caller.getNotployVersion();
		expect(typeof version).toBe("string");
		expect(version.length).toBeGreaterThan(0);
		expect(globalThis.fetch).toHaveBeenCalledTimes(0);
	});
});
