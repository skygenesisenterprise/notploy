import assert from "node:assert/strict";
import { test } from "node:test";

import {
	createCommandRegistry,
	createComponentRegistry,
	loadCommands,
} from "@notploy/discord-framework";

import { registerComponents } from "../components.js";
import { BOT, IDENTITY } from "../config/bot.js";
import { createServices } from "../services/index.js";
import { botRoot } from "./helpers.js";

const config = {
	bot: BOT,
	botRoot,
	dataDir: "",
	databasePath: ":memory:",
	version: "3.0.0",
	environment: "test",
	logLevel: "error",
	commandScope: "none",
	commandGuildId: "",
	healthPort: 0,
	officialGuildId: "",
	docsUrl: "https://docs.notploy.com",
	statusUrl: "https://status.notploy.com",
	websiteUrl: "https://notploy.com",
	templatesUrl: "https://templates.notploy.com",
	repositoryUrl: IDENTITY.repository,
	issuesUrl: IDENTITY.issues,
	securityUrl: IDENTITY.security,
	securityAdvisoryUrl: IDENTITY.securityAdvisory,
	statusPageSlug: "notploy",
	statusRefreshSeconds: 60,
	githubOwner: "skygenesisenterprise",
	githubRepository: "notploy",
	githubReadToken: "",
	githubWriteToken: "",
	githubApprovedRepositories: [],
	githubCacheSeconds: 0,
	supportEnabled: true,
	releaseNotificationsEnabled: false,
	statusNotificationsEnabled: false,
	releasePollSeconds: 600,
	releaseChannels: ["stable"],
	ticketLimit: 3,
	ticketRetentionDays: 90,
	communityApiUrl: "",
	communityApiToken: "",
	eventUrl: "",
	eventSecret: "",
};

const logger = {
	debug() {},
	info() {},
	warn() {},
	error() {},
};

test("services compose without credentials and report their state", async () => {
	const registry = createCommandRegistry({ bot: BOT });
	const services = await createServices({ config, logger, registry });

	const health = services.health();
	assert.equal(health.database, true);
	assert.deepEqual(health.github, { read: false, write: false });
	assert.equal(health.reporting.configured, false);
	assert.equal(health.scheduler.running, false);

	assert.deepEqual(services.documentation.keys().length > 0, true);
	assert.equal(services.support.preview().embeds.length, 1);

	services.close();
});

test("components register once and reject a duplicate namespace", () => {
	const components = createComponentRegistry({ bot: BOT });
	const services = {
		config: { supportEnabled: true, officialGuildId: "" },
		logger: { debug() {}, info() {}, warn() {}, error() {} },
		metrics: { inc() {} },
		settings: { getAll: () => ({}) },
		tickets: { canView: () => true },
		ticketRepository: { findById: () => null },
	};

	registerComponents({ components, services });
	assert.equal(components.size, 2);
	assert.ok(components.list().every((entry) => entry.namespace === "support"));
	assert.ok(components.get("button", "support"));
	assert.ok(components.get("modal", "support"));

	assert.throws(() => registerComponents({ components, services }));
});

test("the loaded catalogue registers into a fresh registry", async () => {
	const registry = createCommandRegistry({ bot: BOT });
	const loaded = await loadCommands({ dir: `${botRoot}/commands`, registry });
	assert.equal(loaded.skipped.length, 0);
	assert.equal(registry.size, 2);
});
