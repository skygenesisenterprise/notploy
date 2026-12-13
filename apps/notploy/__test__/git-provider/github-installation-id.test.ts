import { describe, expect, it, vi } from "vitest";

/**
 * `GET /user/installations/NaN/repositories` is answered by GitHub with HTTP
 * 400 - exactly the failure that made the Project Services repository selector
 * unable to load repositories for an official connection whose installation
 * column held a value that is not an installation id.
 */
vi.mock("@notploy/server/services/github", () => ({
	findGithubById: vi.fn(),
}));
vi.mock("@notploy/server/services/github-device-flow", () => ({
	getGithubUserToken: vi.fn(),
}));
vi.mock("@octokit/auth-app", () => ({ createAppAuth: vi.fn() }));

import { normalizeGithubInstallationId } from "@notploy/server/utils/providers/github";

describe("normalizeGithubInstallationId", () => {
	it("keeps a real installation id", () => {
		expect(normalizeGithubInstallationId("123456")).toBe(123456);
	});

	it("ignores surrounding whitespace", () => {
		expect(normalizeGithubInstallationId("  42 ")).toBe(42);
	});

	it.each([
		["empty", ""],
		["blank", "   "],
		["missing", null],
		["undefined", undefined],
		["not a number", "installation-42"],
		["exponent notation", "1e6"],
		["negative", "-7"],
		["zero", "0"],
		["fraction", "12.5"],
	])("returns null for %s", (_label, value) => {
		expect(normalizeGithubInstallationId(value)).toBeNull();
	});

	it("never produces NaN, which would build a 400 request", () => {
		const value = normalizeGithubInstallationId("not-an-installation");

		expect(value).not.toBeNaN();
		expect(value).toBeNull();
	});
});
