import { beforeEach, describe, expect, it, vi } from "vitest";

// Mock the permission + server helpers the wss authorizer composes.
const mockHasPermission = vi.hoisted(() => vi.fn());
const mockCheckServiceAccess = vi.hoisted(() => vi.fn());
const mockFindServiceAccessTarget = vi.hoisted(() => vi.fn());
vi.mock("@notploy/server/services/permission", () => ({
	hasPermission: mockHasPermission,
	checkServiceAccess: mockCheckServiceAccess,
	findServiceAccessTarget: mockFindServiceAccessTarget,
}));

const mockGetAccessibleServerIds = vi.hoisted(() => vi.fn());
const mockGetConfig = vi.hoisted(() => vi.fn());
const mockIsInstanceAdmin = vi.hoisted(() => vi.fn());
vi.mock("@notploy/server", () => ({
	getAccessibleServerIds: mockGetAccessibleServerIds,
	getConfig: mockGetConfig,
}));
vi.mock("@notploy/server/services/instance-admin", () => ({
	isInstanceAdmin: mockIsInstanceAdmin,
}));

import {
	canAccessDockerOverWss,
	canAccessTerminalOverWss,
} from "@/server/wss/authorize";

const USER = { id: "user-1" };
const SESSION = { activeOrganizationId: "org-1" };

beforeEach(() => {
	vi.clearAllMocks();
	mockHasPermission.mockResolvedValue(false);
	mockGetAccessibleServerIds.mockResolvedValue(new Set());
	mockCheckServiceAccess.mockResolvedValue(undefined);
	mockFindServiceAccessTarget.mockResolvedValue({
		projectId: "project-1",
		organizationId: "org-1",
		serverId: null,
		appName: "app-1",
	});
	mockGetConfig.mockResolvedValue({
		Name: "/app-1-web-1",
		Config: {
			Hostname: "abc123",
			Labels: { "com.docker.compose.project": "app-1" },
		},
	});
});

describe("canAccessDockerOverWss", () => {
	it("denies when there is no user or session", async () => {
		expect(await canAccessDockerOverWss(null, SESSION)).toBe(false);
		expect(await canAccessDockerOverWss(USER, null)).toBe(false);
	});

	it("denies a non-instance-admin the local Docker overview", async () => {
		mockHasPermission.mockResolvedValue(true);
		mockIsInstanceAdmin.mockResolvedValue(false);
		expect(await canAccessDockerOverWss(USER, SESSION)).toBe(false);
		expect(await canAccessDockerOverWss(USER, SESSION, "local")).toBe(false);
		expect(mockHasPermission).not.toHaveBeenCalled();
	});

	it("allows the local Docker overview only to an instance administrator", async () => {
		mockIsInstanceAdmin.mockResolvedValue(true);
		expect(await canAccessDockerOverWss(USER, SESSION)).toBe(true);
		expect(await canAccessDockerOverWss(USER, SESSION, "local")).toBe(true);
	});

	it("denies a remote server the caller cannot access, even with docker permission", async () => {
		mockHasPermission.mockResolvedValue(true);
		mockGetAccessibleServerIds.mockResolvedValue(new Set(["other-server"]));
		expect(await canAccessDockerOverWss(USER, SESSION, "srv-1")).toBe(false);
	});

	it("allows a remote server the caller can access", async () => {
		mockHasPermission.mockResolvedValue(true);
		mockGetAccessibleServerIds.mockResolvedValue(new Set(["srv-1"]));
		expect(await canAccessDockerOverWss(USER, SESSION, "srv-1")).toBe(true);
	});

	it("denies when the container belongs to a service the caller cannot access", async () => {
		mockCheckServiceAccess.mockRejectedValue(new Error("no access"));
		expect(
			await canAccessDockerOverWss(USER, SESSION, null, "svc-1", {
				containerId: "cid-1",
			}),
		).toBe(false);
	});

	it("denies a service id without a named container or app", async () => {
		expect(await canAccessDockerOverWss(USER, SESSION, null, "svc-1")).toBe(
			false,
		);
		expect(mockGetConfig).not.toHaveBeenCalled();
	});

	it("allows service access to its own container without docker permission or server access", async () => {
		mockHasPermission.mockResolvedValue(false);
		mockGetAccessibleServerIds.mockResolvedValue(new Set());
		mockFindServiceAccessTarget.mockResolvedValue({
			projectId: "project-1",
			organizationId: "org-1",
			serverId: "srv-remote",
			appName: "app-1",
		});
		mockGetConfig.mockResolvedValue({
			Name: "/app-1-web-1",
			Config: {
				Labels: { "com.docker.compose.project": "app-1" },
			},
		});
		expect(
			await canAccessDockerOverWss(USER, SESSION, "srv-remote", "svc-1", {
				containerId: "cid-1",
			}),
		).toBe(true);
		expect(mockGetConfig).toHaveBeenCalledWith("cid-1", "srv-remote");
		expect(mockHasPermission).not.toHaveBeenCalled();
		expect(mockGetAccessibleServerIds).not.toHaveBeenCalled();
	});

	it("denies an arbitrary control-plane container through a service id", async () => {
		mockGetConfig.mockResolvedValue({
			Name: "/notploy",
			Config: { Hostname: "notploy", Labels: {} },
		});
		expect(
			await canAccessDockerOverWss(USER, SESSION, null, "svc-1", {
				containerId: "control-plane-container",
			}),
		).toBe(false);
	});

	it("denies a container owned by another app", async () => {
		mockGetConfig.mockResolvedValue({
			Name: "/other-app-web-1",
			Config: { Labels: { "com.docker.compose.project": "other-app" } },
		});
		expect(
			await canAccessDockerOverWss(USER, SESSION, null, "svc-1", {
				containerId: "other-container",
			}),
		).toBe(false);
	});

	it("denies a service on a different server or another organization", async () => {
		mockFindServiceAccessTarget.mockResolvedValue({
			projectId: "project-1",
			organizationId: "org-1",
			serverId: "srv-remote",
			appName: "app-1",
		});
		expect(
			await canAccessDockerOverWss(USER, SESSION, "other-server", "svc-1", {
				containerId: "cid-1",
			}),
		).toBe(false);
		expect(
			await canAccessDockerOverWss(USER, SESSION, null, "svc-1", {
				containerId: "cid-1",
			}),
		).toBe(false);

		mockFindServiceAccessTarget.mockResolvedValue({
			projectId: "project-2",
			organizationId: "org-2",
			serverId: null,
			appName: "app-1",
		});
		expect(
			await canAccessDockerOverWss(USER, SESSION, null, "svc-1", {
				containerId: "cid-1",
			}),
		).toBe(false);
	});

	it("scopes stats and swarm logs to the service appName", async () => {
		expect(
			await canAccessDockerOverWss(USER, SESSION, null, "svc-1", {
				appName: "app-1.service.1.task",
			}),
		).toBe(true);
		expect(
			await canAccessDockerOverWss(USER, SESSION, null, "svc-1", {
				appName: "other-app",
			}),
		).toBe(false);
		expect(
			await canAccessDockerOverWss(USER, SESSION, null, "svc-1", {
				runType: "swarm",
				serviceName: "app-1_web",
			}),
		).toBe(true);
		expect(
			await canAccessDockerOverWss(USER, SESSION, null, "svc-1", {
				runType: "swarm",
				serviceName: "other_web",
			}),
		).toBe(false);
	});
});

describe("canAccessTerminalOverWss", () => {
	it("denies the local host terminal to an organization owner or admin without instance privileges", async () => {
		mockIsInstanceAdmin.mockResolvedValue(false);
		expect(await canAccessTerminalOverWss(USER, SESSION, "local")).toBe(false);
		expect(mockHasPermission).not.toHaveBeenCalled();
	});

	it("allows the local host terminal only to an instance administrator", async () => {
		mockIsInstanceAdmin.mockResolvedValue(true);
		expect(await canAccessTerminalOverWss(USER, SESSION, "local")).toBe(true);
	});

	it("gates a remote server terminal on server access", async () => {
		mockHasPermission.mockResolvedValue(true);
		mockGetAccessibleServerIds.mockResolvedValue(new Set(["srv-1"]));
		expect(await canAccessTerminalOverWss(USER, SESSION, "srv-1")).toBe(true);
		expect(await canAccessTerminalOverWss(USER, SESSION, "srv-2")).toBe(false);
		// the remote path must never fall through to the local instance branch
		expect(mockIsInstanceAdmin).not.toHaveBeenCalled();
	});

	it("denies a remote server terminal without the server.terminal permission", async () => {
		// Reaching a server (to deploy on it) must not imply a root shell on it.
		mockGetAccessibleServerIds.mockResolvedValue(new Set(["srv-1"]));
		mockHasPermission.mockResolvedValue(false);
		expect(await canAccessTerminalOverWss(USER, SESSION, "srv-1")).toBe(false);
		expect(mockHasPermission).toHaveBeenCalledWith(
			{ user: { id: USER.id }, session: { activeOrganizationId: "org-1" } },
			{ server: ["terminal"] },
		);
	});

	it("allows a remote server terminal with the server.terminal permission", async () => {
		mockGetAccessibleServerIds.mockResolvedValue(new Set(["srv-1"]));
		mockHasPermission.mockResolvedValue(true);
		expect(await canAccessTerminalOverWss(USER, SESSION, "srv-1")).toBe(true);
	});

	it("does not check permissions for a server the caller cannot access", async () => {
		mockGetAccessibleServerIds.mockResolvedValue(new Set(["srv-1"]));
		mockHasPermission.mockResolvedValue(true);
		expect(await canAccessTerminalOverWss(USER, SESSION, "srv-2")).toBe(false);
		expect(mockHasPermission).not.toHaveBeenCalled();
	});
});
