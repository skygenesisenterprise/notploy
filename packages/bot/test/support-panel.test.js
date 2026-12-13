import assert from "node:assert/strict";
import { test } from "node:test";

import { IDENTITY } from "../config/bot.js";
import { createPanelRepository } from "../repositories/panels.js";
import { createSupportService } from "../services/support.js";
import {
	createTestDatabase,
	fakeChannel,
	fakeGuild,
	GUILD_ID,
} from "./helpers.js";

function buildPanel({ channels = [] } = {}) {
	const { db } = createTestDatabase();
	const panels = createPanelRepository({ db });
	const guild = fakeGuild({ channels });
	const service = createSupportService({
		panels,
		config: {
			docsUrl: "https://docs.notploy.com",
			statusUrl: "https://status.notploy.com",
			repositoryUrl: IDENTITY.repository,
			securityUrl: IDENTITY.security,
		},
		identity: IDENTITY,
		github: { defaultRepository: "skygenesisenterprise/notploy" },
		logger: { info() {}, warn() {}, error() {} },
		metrics: { inc() {} },
	});
	return { service, panels, guild, channels };
}

test("the panel carries ticket actions and official links", () => {
	const { service } = buildPanel();
	const payload = service.preview();

	assert.equal(payload.embeds.length, 1);
	assert.equal(payload.components.length, 2);
	assert.equal(payload.components[0].components.length, 4);
	assert.equal(payload.components[1].components.length, 4);
	assert.deepEqual(payload.allowedMentions, { parse: [] });

	const json = payload.components[0].toJSON().components;
	assert.deepEqual(
		json.map((button) => button.label),
		["Installation", "Technical support", "Bug report", "Feature request"],
	);
	for (const button of json) {
		assert.match(button.custom_id, /^console:v1:support:/);
	}

	const links = payload.components[1].toJSON().components;
	assert.ok(
		links.every((button) => button.style === 5),
		"second row must be link buttons",
	);
});

test("publishing twice edits the same message", async () => {
	const channel = fakeChannel({ id: "100000000000000030" });
	const { service, panels, guild } = buildPanel({ channels: [channel] });

	const first = await service.publish({
		guild,
		channelId: channel.id,
		actorId: "1",
	});
	assert.equal(first.action, "created");
	assert.equal(channel.sent.length, 1);

	const second = await service.publish({
		guild,
		channelId: channel.id,
		actorId: "1",
	});
	assert.equal(second.action, "updated");
	assert.equal(channel.sent.length, 1);
	assert.equal(panels.get(GUILD_ID).messageId, second.messageId);
});

test("a deleted panel is recreated instead of duplicated", async () => {
	const channel = fakeChannel({ id: "100000000000000031" });
	const { service, guild } = buildPanel({ channels: [channel] });

	await service.publish({ guild, channelId: channel.id });
	channel.lastMessage.deleted = true;
	// Simulate Discord: the stored message id no longer resolves.
	channel.messages.fetch = async () => {
		throw Object.assign(new Error("Unknown Message"), { code: 10008 });
	};

	const result = await service.publish({ guild, channelId: channel.id });
	assert.equal(result.action, "recreated");
	assert.equal(channel.sent.length, 2);
});

test("a non-text channel is refused", async () => {
	const voice = fakeChannel({ id: "100000000000000032", type: 2 });
	const { service, guild } = buildPanel({ channels: [voice] });

	await assert.rejects(
		() => service.publish({ guild, channelId: voice.id }),
		/not a text channel/,
	);
});

test("removing clears the persisted reference", async () => {
	const channel = fakeChannel({ id: "100000000000000033" });
	const { service, panels, guild } = buildPanel({ channels: [channel] });

	await service.publish({ guild, channelId: channel.id });
	const result = await service.remove({ guild });

	assert.equal(result.removed, true);
	assert.equal(panels.get(GUILD_ID), null);
	assert.equal(channel.lastMessage.deleted, true);
});
