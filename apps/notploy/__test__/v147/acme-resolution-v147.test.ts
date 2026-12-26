import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
	settingsRows: [] as Array<{
		id?: string;
		letsEncryptEmail?: string | null;
		serverIp?: string | null;
		createdAt?: Date | string | null;
		updatedAt?: Date | string | null;
	}>,
	serverRow: null as { ipAddress?: string; organizationId?: string } | null,
	remoteYaml: "",
	findMany: vi.fn(),
	findFirst: vi.fn(),
}));

vi.mock("@notploy/server/db", () => ({
	db: {
		query: {
			webServerSettings: {
				findMany: state.findMany,
				findFirst: state.findFirst,
			},
			server: {
				findFirst: async () => state.serverRow,
			},
		},
	},
}));

vi.mock("@notploy/server/utils/process/execAsync", () => ({
	execAsync: vi.fn(async () => ({ stdout: "", stderr: "" })),
	execAsyncRemote: vi.fn(async () => ({ stdout: state.remoteYaml, stderr: "" })),
	writeFileRemote: vi.fn(),
}));

import {
	AcmeConfigError,
	requireAcmeEmail,
	resolveAcmeEmail,
} from "@notploy/server/services/acme-config";

const localAddress = (() => {
	for (const entries of Object.values(os.networkInterfaces())) {
		for (const entry of entries ?? []) {
			if (entry.address) return entry.address;
		}
	}
	return "127.0.0.1";
})();

let root: string | undefined;

const writeStatic = (email?: string) => {
	root = mkdtempSync(join(tmpdir(), "np-v147-acme-"));
	vi.stubEnv("NOTPLOY_CONFIG_PATH", root);
	mkdirSync(join(root, "traefik"));
	writeFileSync(
		join(root, "traefik", "traefik.yml"),
		email
			? `certificatesResolvers:\n  letsencrypt:\n    acme:\n      email: ${email}\n      httpChallenge:\n        entryPoint: web\n`
			: "certificatesResolvers:\n  letsencrypt:\n    acme:\n      storage: /data/acme.json\n",
	);
};

const remoteStatic = (email?: string) =>
	email
		? `certificatesResolvers:\n  letsencrypt:\n    acme:\n      email: ${email}\n      httpChallenge:\n        entryPoint: web\n`
		: "certificatesResolvers:\n  letsencrypt:\n    acme:\n      storage: /data/acme.json\n";

beforeEach(() => {
	vi.clearAllMocks();
	state.settingsRows = [];
	state.serverRow = null;
	state.remoteYaml = remoteStatic();
	state.findMany.mockImplementation(async () => state.settingsRows);
	state.findFirst.mockImplementation(async () => state.settingsRows[0] ?? null);
	vi.stubEnv("NOTPLOY_REMOTE_ACME_INHERITANCE", "");
});

afterEach(() => {
	vi.unstubAllEnvs();
	if (root) rmSync(root, { recursive: true, force: true });
	root = undefined;
});

describe("ACME effective configuration (v1.4.7)", () => {
	it("selects the valid record across multiple Web Server settings rows", async () => {
		writeStatic("ops@example.org");
		state.settingsRows = [
			{ id: "ws-legacy-empty", letsEncryptEmail: null },
			{ id: "ws-placeholder", letsEncryptEmail: "test@example.com" },
			{ id: "ws-valid", letsEncryptEmail: "ops@example.org" },
		];

		const resolved = await resolveAcmeEmail(null, "");

		expect(resolved).toMatchObject({
			state: "configured",
			email: "ops@example.org",
			source: "database",
			scope: "local",
			provenance: "instance-settings",
			inheritedFrom: null,
		});
		expect(resolved.sources).toEqual(
			expect.arrayContaining([
				"instance-settings:ws-legacy-empty",
				"instance-settings:ws-valid",
				"traefik-static:local",
			]),
		);
	});

	it("never lets an empty frontend payload hide a stored instance email", async () => {
		writeStatic("ops@example.org");
		state.settingsRows = [
			{ id: "ws-empty", letsEncryptEmail: "" },
			{ id: "ws-valid", letsEncryptEmail: "ops@example.org" },
		];
		for (const provided of [undefined, null, "", "   "]) {
			const resolved = await resolveAcmeEmail(null, provided);
			expect(resolved).toMatchObject({
				state: "configured",
				email: "ops@example.org",
				targetServerId: null,
			});
		}
	});

	it("reports conflicting multiple settings rows and uses the documented most-recently-updated priority", async () => {
		writeStatic("one@example.org");
		state.settingsRows = [
			{
				id: "ws-1",
				letsEncryptEmail: "one@example.org",
				createdAt: new Date("2026-01-01T00:00:00Z"),
				updatedAt: new Date("2026-01-01T00:00:00Z"),
			},
			{
				id: "ws-2",
				letsEncryptEmail: "two@example.org",
				createdAt: new Date("2026-01-02T00:00:00Z"),
				updatedAt: new Date("2026-02-01T00:00:00Z"),
			},
		];
		const resolved = await resolveAcmeEmail(null);
		expect(resolved.state).toBe("conflicting");
		expect(resolved.email).toBe("two@example.org");
		expect(resolved.message).toContain("Multiple Web Server configurations");
		await expect(requireAcmeEmail(null)).resolves.toBe("two@example.org");
	});

	it("uses the oldest identical row and ignores an empty legacy row", async () => {
		writeStatic("ops@example.org");
		state.settingsRows = [
			{
				id: "ws-empty",
				letsEncryptEmail: "",
				createdAt: new Date("2025-01-01T00:00:00Z"),
			},
			{
				id: "ws-old",
				letsEncryptEmail: "ops@example.org",
				createdAt: new Date("2026-01-01T00:00:00Z"),
			},
			{
				id: "ws-new",
				letsEncryptEmail: "ops@example.org",
				createdAt: new Date("2026-02-01T00:00:00Z"),
			},
		];
		const resolved = await resolveAcmeEmail(null);
		expect(resolved).toMatchObject({
			state: "configured",
			email: "ops@example.org",
		});
	});

	it("fails closed for remote inheritance when the server row cannot be read", async () => {
		writeStatic("instance@example.org");
		state.settingsRows = [
			{ id: "ws-valid", letsEncryptEmail: "instance@example.org" },
		];
		state.serverRow = null;
		state.remoteYaml = remoteStatic();
		vi.stubEnv("NOTPLOY_REMOTE_ACME_INHERITANCE", "instance");

		const resolved = await resolveAcmeEmail("missing-server");

		expect(resolved.state).toBe("missing");
		expect(resolved.email).toBeNull();
		expect(resolved.sources).toContain("remote-policy:inheritance-unavailable");
	});

	it("never treats a server from another organization as local or inheritable", async () => {
		writeStatic("instance@example.org");
		state.settingsRows = [
			{ id: "ws-valid", letsEncryptEmail: "instance@example.org" },
		];
		// Same IP as the local host, but owned by another organization.
		state.serverRow = {
			ipAddress: localAddress,
			organizationId: "org-other",
		};
		state.remoteYaml = remoteStatic();
		vi.stubEnv("NOTPLOY_REMOTE_ACME_INHERITANCE", "instance");

		const resolved = await resolveAcmeEmail(
			"foreign-server",
			undefined,
			"org-main",
		);

		expect(resolved.state).toBe("missing");
		expect(resolved.scope).toBe("remote");
		expect(resolved.sources).toContain("server:foreign-server:organization-mismatch");
		expect(resolved.sources).not.toContain("instance-settings:ws-valid");
	});

	it("resolves the main server even when it is registered as a managed server row", async () => {
		writeStatic("ops@example.org");
		state.settingsRows = [
			{ id: "ws-empty", letsEncryptEmail: "" },
			{ id: "ws-valid", letsEncryptEmail: "ops@example.org" },
		];
		state.serverRow = {
			ipAddress: localAddress,
			organizationId: "org-main",
		};
		const resolved = await resolveAcmeEmail("main-server", null);
		expect(resolved).toMatchObject({
			state: "configured",
			email: "ops@example.org",
			source: "database",
			targetServerId: "main-server",
			scope: "local",
			provenance: "instance-settings",
		});
		expect(resolved.sources).toContain("server:main-server:local-ip");
	});

	it("uses a remote server's own Traefik email and provenance", async () => {
		writeStatic("instance@example.org");
		state.settingsRows = [
			{ id: "ws-valid", letsEncryptEmail: "instance@example.org" },
		];
		state.serverRow = {
			ipAddress: "203.0.113.50",
			organizationId: "org-remote",
		};
		state.remoteYaml = remoteStatic("remote@example.org");

		const resolved = await resolveAcmeEmail("remote-1");

		expect(resolved).toMatchObject({
			state: "configured",
			email: "remote@example.org",
			source: "traefik",
			databaseEmail: null,
			targetServerId: "remote-1",
			scope: "remote",
			provenance: "remote-traefik",
		});
		expect(resolved.sources).toEqual(
			expect.arrayContaining([
				"server:remote-1:remote-ip",
				"traefik-static:server:remote-1",
			]),
		);
	});

	it("keeps remote servers isolated by default when they have no local email", async () => {
		writeStatic("instance@example.org");
		state.settingsRows = [
			{ id: "ws-valid", letsEncryptEmail: "instance@example.org" },
		];
		state.serverRow = {
			ipAddress: "203.0.113.50",
			organizationId: "org-remote",
		};
		state.remoteYaml = remoteStatic();
		vi.stubEnv("NOTPLOY_REMOTE_ACME_INHERITANCE", "");

		const resolved = await resolveAcmeEmail("remote-1");

		expect(resolved.state).toBe("missing");
		expect(resolved.email).toBeNull();
		expect(resolved.scope).toBe("remote");
		expect(resolved.sources).toContain("remote-policy:isolated");
	});

	it("inherits the instance email for a remote server only with explicit policy", async () => {
		writeStatic("instance@example.org");
		state.settingsRows = [
			{ id: "ws-empty", letsEncryptEmail: "" },
			{ id: "ws-valid", letsEncryptEmail: "instance@example.org" },
		];
		state.serverRow = {
			ipAddress: "203.0.113.50",
			organizationId: "org-remote",
		};
		state.remoteYaml = remoteStatic();
		vi.stubEnv("NOTPLOY_REMOTE_ACME_INHERITANCE", "instance");

		const resolved = await resolveAcmeEmail("remote-1");

		expect(resolved).toMatchObject({
			state: "configured",
			email: "instance@example.org",
			source: "database",
			targetServerId: "remote-1",
			scope: "remote",
			provenance: "inherited-instance",
			inheritedFrom: "instance",
		});
		expect(resolved.sources).toContain("instance-settings:ws-valid");
	});

	it("fails closed for remote inheritance when the remote configuration cannot be read", async () => {
		writeStatic("instance@example.org");
		state.settingsRows = [
			{ id: "ws-valid", letsEncryptEmail: "instance@example.org" },
		];
		state.serverRow = {
			ipAddress: "203.0.113.50",
			organizationId: "org-remote",
		};
		state.remoteYaml = "";
		vi.stubEnv("NOTPLOY_REMOTE_ACME_INHERITANCE", "instance");

		const resolved = await resolveAcmeEmail("remote-1");

		expect(resolved.state).toBe("missing");
		expect(resolved.email).toBeNull();
		expect(resolved.sources).toContain("remote-policy:inheritance-unavailable");
	});

	it("does not replace an invalid remote configuration with inherited settings", async () => {
		writeStatic("instance@example.org");
		state.settingsRows = [
			{ id: "ws-valid", letsEncryptEmail: "instance@example.org" },
		];
		state.serverRow = {
			ipAddress: "203.0.113.50",
			organizationId: "org-remote",
		};
		state.remoteYaml = remoteStatic("not-an-email");
		vi.stubEnv("NOTPLOY_REMOTE_ACME_INHERITANCE", "instance");

		const resolved = await resolveAcmeEmail("remote-1");

		expect(resolved.state).toBe("invalid");
		expect(resolved.email).toBeNull();
	});

	it("throws a structured AcmeConfigError with target and checked sources", async () => {
		writeStatic();
		state.settingsRows = [{ id: "ws-empty", letsEncryptEmail: "" }];

		let caught: unknown;
		try {
			await requireAcmeEmail(null);
		} catch (error) {
			caught = error;
		}

		expect(caught).toBeInstanceOf(AcmeConfigError);
		const error = caught as AcmeConfigError;
		expect(error.code).toBe("ACME_EMAIL_NOT_CONFIGURED");
		expect(error.targetServerId).toBeNull();
		expect(error.scope).toBe("local");
		expect(error.state).toBe("missing");
		expect(error.sources).toEqual(
			expect.arrayContaining([
				"instance-settings:ws-empty",
				"traefik-static:local",
			]),
		);
		expect(error.message).toContain("target=local");
		expect(error.message).toContain("state=missing");
		expect(error.message).not.toContain("ops@example.org");
	});

	it("reports invalid email with dedicated code and no silent fallback", async () => {
		writeStatic();
		state.settingsRows = [
			{ id: "ws-invalid", letsEncryptEmail: "not-an-email" },
		];
		await expect(requireAcmeEmail(null)).rejects.toMatchObject({
			code: "ACME_EMAIL_INVALID",
			scope: "local",
		});
	});
});
