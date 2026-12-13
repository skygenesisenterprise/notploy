import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";

import {
	createCommandRegistry,
	loadCommands,
} from "@notploy/discord-framework";

import { BOT } from "../config/bot.js";
import { botRoot } from "./helpers.js";

async function loadCatalogue() {
	const registry = createCommandRegistry({ bot: BOT });
	const loaded = await loadCommands({
		dir: path.join(botRoot, "commands"),
		registry,
	});
	return { registry, loaded };
}

test("the catalogue loads without skipped modules", async () => {
	const { loaded } = await loadCatalogue();
	assert.deepEqual(loaded.skipped, []);
	assert.deepEqual(loaded.loaded.sort(), ["notploy", "notploy-admin"]);
});

test("no inherited Console command remains", async () => {
	const { registry } = await loadCatalogue();
	const names = registry.list().map((command) => command.name);
	for (const legacy of [
		"setup-access",
		"userinfo",
		"serverinfo",
		"roleinfo",
		"channelinfo",
		"avatar",
		"membercount",
		"ping",
		"invite",
		"config",
		"language",
	]) {
		assert.equal(names.includes(legacy), false, `${legacy} must be removed`);
	}
});

test("/notploy uses valid nesting and stays inside Discord limits", async () => {
	const { registry } = await loadCatalogue();
	const definition = registry.get("notploy").json();
	const options = definition.options;

	const subcommands = options.filter((option) => option.type === 1);
	const groups = options.filter((option) => option.type === 2);

	assert.equal(groups.length, 4);
	assert.deepEqual(groups.map((group) => group.name).sort(), [
		"contribute",
		"docs",
		"github",
		"support",
	]);

	const total =
		subcommands.length +
		groups.reduce((sum, group) => sum + group.options.length, 0);
	assert.ok(total <= 25, `expected at most 25 subcommands, got ${total}`);
	assert.equal(total, 25);

	for (const option of [
		...subcommands,
		...groups.flatMap((group) => group.options),
	]) {
		assert.ok(
			option.description && option.description.length > 0,
			`${option.name} needs a description`,
		);
	}

	for (const group of groups) {
		for (const option of group.options) {
			assert.equal(
				option.type,
				1,
				`${group.name}/${option.name} must be a subcommand`,
			);
		}
	}
});

test("/notploy-admin exposes the six administrative subcommands", async () => {
	const { registry } = await loadCatalogue();
	const definition = registry.get("notploy-admin").json();
	const names = definition.options.map((option) => option.name);

	assert.deepEqual(names.sort(), [
		"config",
		"health",
		"notifications",
		"panel",
		"setup",
		"support",
	]);
	for (const option of definition.options) {
		assert.equal(option.type, 1);
	}
});

test("commands are namespaced and admin stays guild-scoped", async () => {
	const { registry } = await loadCatalogue();
	for (const command of registry.list()) {
		assert.match(command.name, /^notploy(-admin)?$/);
		assert.equal(command.metadata.bot, BOT);
	}

	// Public commands may answer in DMs; administrative ones never do.
	assert.equal(registry.get("notploy-admin").availability.guildOnly, true);
	assert.equal(registry.get("notploy").availability.guildOnly, false);
});
