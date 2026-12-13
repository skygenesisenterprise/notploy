import assert from "node:assert/strict";
import { test } from "node:test";

import { loadConfig } from "@notploy/discord-framework";

import { schema } from "../config/env.js";

const minimal = {
	DISCORD_NOTPLOY_TOKEN: "token",
	DISCORD_NOTPLOY_CLIENT_ID: "123456789012345678",
};

test("required credentials are enforced with the Notploy namespace", () => {
	const missing = loadConfig({ schema, env: {} });
	assert.equal(missing.ok, false);
	assert.ok(missing.missing.includes("DISCORD_NOTPLOY_TOKEN"));
	assert.ok(missing.missing.includes("DISCORD_NOTPLOY_CLIENT_ID"));
});

test("optional integrations default to disabled without failing startup", () => {
	const result = loadConfig({ schema, env: minimal });

	assert.equal(result.ok, true);
	assert.equal(result.values.githubReadToken, "");
	assert.equal(result.values.githubWriteToken, "");
	assert.equal(result.values.supportEnabled, true);
	assert.equal(result.values.releaseNotificationsEnabled, false);
	assert.equal(result.values.statusNotificationsEnabled, false);
	assert.equal(result.values.statusPageSlug, "notploy");
	assert.equal(result.values.healthPort, 3040);
	assert.equal(result.values.commandScope, "global");
	assert.equal(result.values.docsUrl, "https://docs.notploy.com");
});

test("the legacy shared token stays accepted as an alias", () => {
	const result = loadConfig({
		schema,
		env: { DISCORD_TOKEN: "t", DISCORD_APPLICATION_ID: "1" },
	});
	assert.equal(result.ok, true);
	assert.equal(result.values.token, "t");
	assert.equal(result.values.clientId, "1");
});

test("invalid values fall back to their documented default with a warning", () => {
	const result = loadConfig({
		schema,
		env: {
			...minimal,
			DISCORD_NOTPLOY_HEALTH_PORT: "99999",
			DISCORD_NOTPLOY_COMMAND_SCOPE: "everywhere",
			DISCORD_NOTPLOY_SUPPORT_ENABLED: "maybe",
		},
	});

	assert.equal(result.values.healthPort, 3040);
	assert.equal(result.values.commandScope, "global");
	assert.equal(result.values.supportEnabled, true);
	assert.ok(result.warnings.length >= 3);
	assert.equal(result.ok, false);
});

test("secrets are redacted from the configuration snapshot", () => {
	const result = loadConfig({
		schema,
		env: { ...minimal, DISCORD_NOTPLOY_GITHUB_READ_TOKEN: "ghp_secret" },
	});
	const redacted = result.redacted();
	assert.equal(redacted.githubReadToken, "[redacted]");
	assert.equal(redacted.token, "[redacted]");
	assert.equal(redacted.githubOwner, "skygenesisenterprise");
});
