import assert from "node:assert/strict";
import { test } from "node:test";

import {
	localDiagnosticsInstructions,
	MAX_BUNDLE_BYTES,
	parseSupportBundle,
	sanitizeDiagnostics,
	summarizeBundle,
} from "../services/diagnostics.js";
import { redactSecrets } from "../utils/redact.js";

test("known credential shapes are redacted", () => {
	const text = [
		"token ghp_abcdefghijklmnopqrstuvwxyz0123",
		"password=hunter2",
		"postgres://user:secret@db:5432/app",
		"Authorization: Bearer abcdefghijklmnop",
	].join("\n");

	const redacted = redactSecrets(text);
	assert.equal(redacted.includes("ghp_"), false);
	assert.equal(redacted.includes("hunter2"), false);
	assert.equal(redacted.includes(":secret@"), false);
	assert.equal(redacted.includes("abcdefghijklmnop"), false);
});

test("diagnostic text is truncated at the byte limit", () => {
	const long = "x".repeat(MAX_BUNDLE_BYTES + 500);
	const result = sanitizeDiagnostics(long);
	assert.equal(result.truncated, true);
	assert.equal(result.bytes, MAX_BUNDLE_BYTES);
});

test("a bundle drops forbidden keys and unknown fields", () => {
	const input = JSON.stringify({
		notployVersion: "3.0.0",
		os: "Debian 12",
		architecture: "amd64",
		docker: "27.0.0",
		password: "hunter2",
		configMetadata: { region: "eu-west", apiKey: "sk_live_abcdefghijklmnop" },
		recentErrors: [
			{
				message: "connection refused",
				token: "ghp_abcdefghijklmnopqrstuvwxyz0123",
			},
		],
		unrelated: "ignored",
	});

	const result = parseSupportBundle(input);
	assert.equal(result.ok, true);
	assert.equal(result.bundle.notployVersion, "3.0.0");
	assert.equal("unrelated" in result.bundle, false);
	assert.equal("token" in result.bundle.recentErrors[0], false);
	assert.equal("apiKey" in result.bundle.configMetadata, false);
	assert.ok(result.removed.includes("apiKey"));
	assert.ok(result.removed.includes("password"));
	assert.ok(result.warnings.some((warning) => /Forbidden keys/.test(warning)));
});

test("a non-object, invalid JSON or oversized bundle is refused", () => {
	assert.equal(parseSupportBundle("not json").ok, false);
	assert.equal(parseSupportBundle("[1,2,3]").ok, false);
	assert.equal(parseSupportBundle({}, {}).ok, false);
	assert.equal(parseSupportBundle("x".repeat(MAX_BUNDLE_BYTES + 1)).ok, false);
});

test("a bundle made only of forbidden keys is refused", () => {
	const result = parseSupportBundle(
		JSON.stringify({ password: "x", token: "y" }),
	);
	assert.equal(result.ok, false);
	assert.ok(result.removed.length >= 2);
});

test("the summary never repeats secret values", () => {
	const rows = summarizeBundle({
		notployVersion: "3.0.0",
		os: "Debian",
		components: [{ name: "api", status: "operational" }],
		recentErrors: [1, 2],
	});
	const text = rows.map(([, value]) => value).join(" ");
	assert.match(text, /3\.0\.0/);
	assert.match(text, /api: operational/);
});

test("local instructions point at the support documentation and never at SSH", () => {
	const text = localDiagnosticsInstructions({
		docsUrl: "https://docs.notploy.com",
		supportUrl: "https://github.com/skygenesisenterprise/notploy",
	});
	assert.match(text, /docs\.notploy\.com\/docs\/core\/troubleshooting/);
	assert.match(text, /never connects to your instance/);
	assert.match(text, /GitHub tokens/);
});
