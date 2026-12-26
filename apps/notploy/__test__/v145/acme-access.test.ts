import { beforeEach, expect, it, vi } from "vitest";
import { settingsRouter } from "@/server/api/routers/settings";

const mocks = vi.hoisted(() => ({
	cloud: vi.fn(),
	server: vi.fn(),
	reconcile: vi.fn(),
	instanceAdmin: vi.fn(),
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
vi.mock("@notploy/server/services/instance-admin", () => ({
	isInstanceAdmin: mocks.instanceAdmin,
}));

const caller = (role: string) =>
	settingsRouter.createCaller({
		session: { activeOrganizationId: "org" },
		user: { id: "user", email: "user@example.org", role },
	} as never);
const instanceCaller = (role = "member") => {
	mocks.instanceAdmin.mockResolvedValue(true);
	return caller(role);
};
const email = "ops@example.org";
beforeEach(() => {
	vi.resetAllMocks();
	mocks.instanceAdmin.mockResolvedValue(false);
	mocks.server.mockResolvedValue({ organizationId: "org" });
	mocks.reconcile.mockResolvedValue({ state: "configured", email });
});

it("blocks non-admin access before looking up a server", async () => {
	await expect(caller("member").getAcmeEmailStatus({ serverId: "remote" }))
		.rejects.toMatchObject({ code: "FORBIDDEN" });
	await expect(caller("member").updateAcmeEmail({ letsEncryptEmail: email }))
		.rejects.toMatchObject({ code: "FORBIDDEN" });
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

it("rejects organization owners without the instance flag on global ACME settings", async () => {
	const owner = caller("owner");
	await expect(owner.updateAcmeEmail({ letsEncryptEmail: email }))
		.rejects.toMatchObject({ code: "FORBIDDEN" });
	await expect(owner.updateServerIp({ serverIp: "198.51.100.10" }))
		.rejects.toMatchObject({ code: "FORBIDDEN" });
	expect(mocks.reconcile).not.toHaveBeenCalled();
});

it("allows a verified instance administrator even when the organization role is member", async () => {
	const admin = instanceCaller("member");
	await admin.updateAcmeEmail({ letsEncryptEmail: email });
	expect(mocks.reconcile).toHaveBeenCalledWith(email, null);
});
