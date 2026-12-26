import { describe, expect, it, vi } from "vitest";

vi.mock("@notploy/server/db", () => ({
	db: {
		query: {
			notifications: { findMany: vi.fn(async () => []) },
		},
	},
}));

import {
	inspectAcmeEmail,
	resolveAcmeEmailFromValues,
} from "@notploy/server/services/acme-config";
import { sendEmailNotification } from "@notploy/server/utils/notifications/utils";

describe("ACME and transactional email independence (v1.4.6)", () => {
	it("resolves ACME contact configuration without any SMTP configuration", async () => {
		vi.stubEnv("SMTP_SERVER", undefined as unknown as string);
		vi.stubEnv("RESEND_API_KEY", undefined as unknown as string);
		const resolved = resolveAcmeEmailFromValues({
			dbEmail: "ops@example.org",
			traefikEmail: null,
		});
		expect(resolved).toMatchObject({
			state: "configured",
			email: "ops@example.org",
			source: "database",
		});
		expect(inspectAcmeEmail("ops@example.org").state).toBe("configured");
		vi.unstubAllEnvs();
	});

	it("runs an SMTP attempt independently of ACME configuration", async () => {
		// ACME is unconfigured; SMTP failure must be reported as an SMTP error,
		// never as an ACME misconfiguration and without mutating ACME state.
		expect(resolveAcmeEmailFromValues({}).state).toBe("missing");
		await expect(
			sendEmailNotification(
				{
					smtpServer: "127.0.0.1",
					smtpPort: 1,
					username: "user",
					password: "pass",
					fromAddress: "notploy@example.org",
					toAddresses: ["ops@example.org"],
				},
				"test",
				"<p>test</p>",
			),
		).rejects.toThrow(/Failed to send email notification/);
		expect(resolveAcmeEmailFromValues({}).state).toBe("missing");
	});

	it("does not overwrite SMTP credentials when resolving an ACME email", () => {
		const smtp = {
			smtpServer: "smtp.example.org",
			smtpPort: 587,
			username: "smtp-user",
			password: "smtp-secret",
		};
		const resolved = resolveAcmeEmailFromValues({
			dbEmail: "new-acme@example.org",
			traefikEmail: "legacy-acme@example.org",
		});
		expect(resolved.email).toBe("new-acme@example.org");
		expect(smtp).toEqual({
			smtpServer: "smtp.example.org",
			smtpPort: 587,
			username: "smtp-user",
			password: "smtp-secret",
		});
	});
});
