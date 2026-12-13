import { resolveGithubAppMode as resolveServerGithubAppMode } from "@notploy/server/utils/providers/github-official";
import { describe, expect, it } from "vitest";
import { resolveGithubAppAction, resolveGithubAppMode } from "@/utils/github-utils";

/**
 * The Add GitHub Provider dialog cannot import @notploy/server (node-only
 * modules), so it mirrors `resolveGithubAppMode`. The mode decides whether the
 * official App or a custom manifest is used, and a drift between the two
 * implementations would create a stray private App on github.com.
 */
const ENDPOINTS = [
	"https://github.com",
	"github.com",
	"https://www.github.com",
	"https://GITHUB.COM",
	"https://github.com/",
	"  https://github.com  ",
	"",
	"https://acme.ghe.com",
	"https://github.corp.acme.com",
	"https://github.com.evil.com",
	"https://metadata",
	"esto no es una url",
];

describe("client and server agree on the GitHub App mode", () => {
	it.each(ENDPOINTS)("%j", (endpoint) => {
		expect(resolveGithubAppMode({ endpoint })).toBe(
			resolveServerGithubAppMode({ endpoint }),
		);
	});

	it("selects the official App on github.com", () => {
		expect(resolveGithubAppMode({ endpoint: "https://github.com" })).toBe(
			"official",
		);
		expect(resolveGithubAppMode({ endpoint: "" })).toBe("official");
	});

	it("selects the custom App on GitHub Enterprise hosts", () => {
		expect(resolveGithubAppMode({ endpoint: "https://acme.ghe.com" })).toBe(
			"custom",
		);
		expect(
			resolveGithubAppMode({ endpoint: "https://github.corp.acme.com" }),
		).toBe("custom");
	});
});

describe("GitHub App creation action", () => {
	it("offers the official installation on github.com", () => {
		expect(
			resolveGithubAppAction({
				endpoint: "https://github.com",
				metadata: { status: "success", available: true },
			}),
		).toEqual({ kind: "install" });
	});

	it("shows only a loading state while the metadata loads", () => {
		// The custom creation action must not appear: on github.com it would
		// create a private App instead of installing the Notploy one.
		expect(
			resolveGithubAppAction({
				endpoint: "https://github.com",
				metadata: { status: "loading" },
			}),
		).toEqual({ kind: "loading" });
	});

	it("reports an actionable error when the metadata request fails", () => {
		const action = resolveGithubAppAction({
			endpoint: "github.com",
			metadata: { status: "error" },
		});

		expect(action.kind).toBe("error");
		if (action.kind !== "error") throw new Error("expected an error action");
		expect(action.message).toContain("github.com");
		expect(action.message).toContain("try again");
	});

	it("does not fall back to a custom App when the official one is unavailable", () => {
		const action = resolveGithubAppAction({
			endpoint: "https://github.com",
			metadata: { status: "success", available: false },
		});

		expect(action.kind).toBe("error");
	});

	it("offers the custom manifest flow on GitHub Enterprise hosts", () => {
		// A GHES host ignores the official metadata: its App is always custom.
		expect(
			resolveGithubAppAction({
				endpoint: "https://acme.ghe.com",
				metadata: { status: "loading" },
			}),
		).toEqual({ kind: "create" });
		expect(
			resolveGithubAppAction({
				endpoint: "https://acme.ghe.com",
				metadata: { status: "error" },
			}),
		).toEqual({ kind: "create" });
		expect(
			resolveGithubAppAction({
				endpoint: "https://github.corp.acme.com",
				metadata: { status: "success", available: true },
			}),
		).toEqual({ kind: "create" });
	});

	it("starts neither flow on an invalid endpoint", () => {
		expect(
			resolveGithubAppAction({
				endpoint: "http://acme.ghe.com",
				metadata: { status: "loading" },
			}).kind,
		).toBe("error");
		expect(
			resolveGithubAppAction({
				endpoint: "esto no es una url",
				metadata: { status: "success", available: true },
			}).kind,
		).toBe("error");
	});
});
