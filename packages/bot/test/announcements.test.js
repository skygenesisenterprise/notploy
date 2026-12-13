import assert from "node:assert/strict";
import { test } from "node:test";

import { createDeliveryRepository } from "../repositories/deliveries.js";
import {
	classifyRelease,
	createAnnouncementService,
} from "../services/announcements.js";
import {
	createTestDatabase,
	fakeChannel,
	fakeGuild,
	GUILD_ID,
} from "./helpers.js";

const STABLE = {
	id: "1",
	tag: "v3.0.0",
	name: "3.0.0",
	url: "https://github.com/skygenesisenterprise/notploy/releases/tag/v3.0.0",
	draft: false,
	prerelease: false,
	publishedAt: "2026-01-01T00:00:00Z",
	summary: "First stable release",
};
const BETA = { ...STABLE, id: "2", tag: "v3.1.0-beta.1", prerelease: true };
const CANARY = { ...STABLE, id: "3", tag: "v3.2.0-canary.4", prerelease: true };

test("release channels are derived from the tag and the prerelease flag", () => {
	assert.equal(classifyRelease(STABLE), "stable");
	assert.equal(classifyRelease(BETA), "beta");
	assert.equal(classifyRelease(CANARY), "canary");
	assert.equal(
		classifyRelease({ tag: "v1.0.0-rc1", prerelease: false }),
		"beta",
	);
});

function build({ settings, send, releases = [STABLE] } = {}) {
	const { db } = createTestDatabase();
	const deliveries = createDeliveryRepository({ db });
	const notifications = [];
	const guildSettings = {
		notificationsEnabled: true,
		releaseNotificationsEnabled: true,
		releaseChannels: ["stable"],
		announcementChannelId: "100000000000000040",
		statusChannelId: null,
		releaseMentionRoleId: null,
		...settings,
	};

	const service = createAnnouncementService({
		config: {
			docsUrl: "https://docs.notploy.com",
			statusUrl: "https://status.notploy.com",
		},
		settings: { getAll: () => guildSettings, list: () => [GUILD_ID] },
		github: {
			hasRead: true,
			defaultRepository: "skygenesisenterprise/notploy",
			allowedRepositories: () => new Set(["skygenesisenterprise/notploy"]),
			releases: async () => ({
				repository: "skygenesisenterprise/notploy",
				items: releases,
			}),
		},
		status: null,
		deliveries,
		metrics: { inc: (name) => notifications.push(name) },
		logger: { info() {}, warn() {}, error() {} },
		sleep: async () => {},
		send: send ?? (async () => {}),
	});

	const channel = fakeChannel({ id: "100000000000000040" });
	const guild = fakeGuild({ channels: [channel] });
	const client = { guilds: { cache: new Map([[GUILD_ID, guild]]) } };
	return { service, deliveries, channel, client, notifications };
}

test("a stable release is announced once and a repeat poll is deduplicated", async () => {
	const sent = [];
	const { service, client } = build({
		send: async (_channel, payload) => sent.push(payload),
	});

	const first = await service.pollReleases(client);
	assert.equal(first.delivered, 1);
	assert.equal(sent.length, 1);
	assert.equal(sent[0].allowedMentions.parse.length, 0);

	const second = await service.pollReleases(client);
	assert.equal(second.delivered, 0);
	assert.equal(second.duplicates, 1);
	assert.equal(sent.length, 1);
});

test("release channel filters are honoured", async () => {
	const sent = [];
	const { service, client } = build({
		releases: [STABLE, BETA, CANARY],
		settings: { releaseChannels: ["beta", "canary"] },
		send: async (_channel, payload) => sent.push(payload),
	});

	const report = await service.pollReleases(client);
	assert.equal(report.delivered, 2);
	assert.equal(sent.length, 2);
});

test("a configured mention role is the only permitted mention", async () => {
	const sent = [];
	const { service, client } = build({
		settings: { releaseMentionRoleId: "100000000000000050" },
		send: async (_channel, payload) => sent.push(payload),
	});

	await service.pollReleases(client);
	assert.deepEqual(sent[0].allowedMentions, {
		parse: [],
		roles: ["100000000000000050"],
	});
});

test("a missing announcement channel skips the guild", async () => {
	const { service, client } = build({
		settings: { announcementChannelId: null },
	});
	const report = await service.pollReleases(client);
	assert.equal(report.delivered, 0);
	assert.equal(report.skipped, 1);
});

test("a failed delivery is recorded and does not announce twice", async () => {
	let attempts = 0;
	const { service, client, deliveries } = build({
		send: async () => {
			attempts += 1;
			throw new Error("Discord unavailable");
		},
	});

	const report = await service.pollReleases(client);
	assert.equal(report.failed, 1);
	assert.equal(attempts, 2, "the delivery is retried once");

	const rows = deliveries.recent(GUILD_ID, 10);
	assert.equal(rows[0].status, "failed");

	const second = await service.pollReleases(client);
	assert.equal(second.delivered, 0);
	assert.equal(second.duplicates, 1);
});

test("notifications disabled at guild level stop the poll", async () => {
	const { service, client } = build({
		settings: { releaseNotificationsEnabled: false },
	});
	const report = await service.pollReleases(client);
	assert.equal(report.skipped, 1);
	assert.equal(report.delivered, 0);
});

test("status incidents are announced and their recovery is reported", async () => {
	const sent = [];
	const { db } = createTestDatabase();
	const deliveries = createDeliveryRepository({ db });
	let incidents = [
		{
			title: "Deploy API latency",
			severity: "major",
			state: "investigating",
			updatedAt: "2026-01-01T00:00:00Z",
		},
	];

	const service = createAnnouncementService({
		config: {
			docsUrl: "https://docs.notploy.com",
			statusUrl: "https://status.notploy.com",
		},
		settings: {
			getAll: () => ({
				notificationsEnabled: true,
				statusNotificationsEnabled: true,
				statusChannelId: "100000000000000041",
				releaseNotificationsEnabled: false,
			}),
			list: () => [GUILD_ID],
		},
		github: { hasRead: false },
		status: {
			overview: async () => ({
				available: true,
				url: "https://status.notploy.com",
				incidents,
			}),
		},
		deliveries,
		metrics: { inc() {} },
		logger: { info() {}, warn() {}, error() {} },
		sleep: async () => {},
		send: async (_channel, payload) => sent.push(payload),
	});

	const channel = fakeChannel({ id: "100000000000000041" });
	const guild = fakeGuild({ channels: [channel] });
	const client = { guilds: { cache: new Map([[GUILD_ID, guild]]) } };

	const first = await service.pollStatus(client);
	assert.equal(first.delivered, 1);

	incidents = [];
	const second = await service.pollStatus(client);
	assert.equal(second.recovered, 1);
	assert.equal(sent.length, 2);
	assert.match(sent[1].embeds[0].data.title, /resolved/);
});
