import { beforeEach, expect, it, vi } from "vitest";
import { settingsRouter } from "@/server/api/routers/settings";

const mocks = vi.hoisted(() => ({
	cloud: vi.fn(),
	server: vi.fn(),
	reconcile: vi.fn(),
}));
vi.mock("@/server/api/root", () => ({}));
vi.mock("@notploy/server/lib/auth", () => ({}));
vi.mock("@/server/api/utils/audit", () => ({ audit: vi.fn() }));
vi.mock("@/server/queues/queueSetup", () => ({}));
vi.mock("@notploy/server", async (load) => ({
	...(await load<object>()),
	isManagedCloud: mocks.cloud,
	findServerById: mocks.server,
}));
vi.mock("@notploy/server/services/acme-reconcile", () => ({
	reconcileAcmeEmail: mocks.reconcile,
}));

const caller = (role: string) =>
	settingsRouter.createCaller({
		session: { activeOrganizationId: "org" },
		user: { role },
	} as never);
const email = "ops@example.org";
beforeEach(() => {
	vi.resetAllMocks();
	mocks.server.mockResolvedValue({ organizationId: "org" });
	mocks.reconcile.mockResolvedValue({ state: "configured", email });
});

it("blocks non-admin access before looking up a server", async () => {
	await expect(caller("member").getAcmeEmailStatus({ serverId: "remote" }))
		.rejects.toMatchObject({ code: "UNAUTHORIZED" });
	await expect(caller("member").updateAcmeEmail({ letsEncryptEmail: email }))
		.rejects.toMatchObject({ code: "UNAUTHORIZED" });
	expect(mocks.server).not.toHaveBeenCalled();
	expect(mocks.reconcile).not.toHaveBeenCalled();
});

it("blocks cross-organization reads and writes", async () => {
	mocks.server.mockResolvedValue({ organizationId: "another" });
	const admin = caller("admin");
	await expect(admin.getAcmeEmailStatus({ serverId: "remote" }))
		.rejects.toMatchObject({ code: "FORBIDDEN" });
	await expect(admin.updateAcmeEmail({ serverId: "remote", letsEncryptEmail: email }))
		.rejects.toMatchObject({ code: "FORBIDDEN" });
	expect(mocks.reconcile).not.toHaveBeenCalled();
});

it("protects the cloud host while allowing an owned remote target", async () => {
	mocks.cloud.mockReturnValue(true);
	const owner = caller("owner");
	await expect(owner.updateAcmeEmail({ letsEncryptEmail: email }))
		.rejects.toMatchObject({ code: "FORBIDDEN" });
	expect(mocks.reconcile).not.toHaveBeenCalled();
	await owner.updateAcmeEmail({ serverId: "remote", letsEncryptEmail: email });
	expect(mocks.reconcile).toHaveBeenCalledWith(email, "remote");
});
