import path from "node:path";
import { fileURLToPath } from "node:url";

import {
	createMemoryDatabase,
	createSettingsStore,
	runMigrations,
} from "@notploy/discord-framework";

import { BOT, SETTINGS_DEFAULTS, SETTINGS_VALIDATORS } from "../config/bot.js";

export const botRoot = path.resolve(
	path.dirname(fileURLToPath(import.meta.url)),
	"..",
);

export const GUILD_ID = "100000000000000001";
export const OTHER_GUILD_ID = "100000000000000002";
export const USER_ID = "100000000000000003";
export const OTHER_USER_ID = "100000000000000004";
export const STAFF_ROLE_ID = "100000000000000005";
export const MAINTAINER_ROLE_ID = "100000000000000006";
export const SUPPORT_CATEGORY_ID = "100000000000000007";

export function createTestDatabase() {
	const db = createMemoryDatabase();
	const migrations = runMigrations(db, path.join(botRoot, "migrations"));
	return { db, migrations };
}

export function createTestSettings(db, overrides = {}) {
	const settings = createSettingsStore({
		db,
		bot: BOT,
		defaults: SETTINGS_DEFAULTS,
		validators: SETTINGS_VALIDATORS,
	});

	settings.update(GUILD_ID, {
		supportCategoryId: SUPPORT_CATEGORY_ID,
		staffRoleIds: [STAFF_ROLE_ID],
		maintainerRoleIds: [MAINTAINER_ROLE_ID],
		...overrides,
	});

	return settings;
}

export function fakeMember({ id = USER_ID, roles = [] } = {}) {
	const cache = new Map(roles.map((roleId) => [roleId, { id: roleId }]));
	return {
		id,
		roles: { cache },
		permissions: { has: () => false },
	};
}

export function fakeChannel({
	id = "100000000000000020",
	type = 0,
	guild = null,
} = {}) {
	const sent = [];
	let stored = null;
	return {
		id,
		type,
		guild,
		name: `channel-${id}`,
		sent,
		permissionsFor: () => ({ has: () => true }),
		toString: () => `<#${id}>`,
		messages: {
			fetch: async (messageId) => {
				if (stored && stored.id === messageId) return stored;
				throw Object.assign(new Error("Unknown Message"), { code: 10008 });
			},
		},
		send: async (payload) => {
			sent.push(payload);
			stored = {
				id: `message-${sent.length}`,
				payload,
				deleted: false,
				edit: async (next) => {
					stored.payload = next;
					return stored;
				},
				delete: async () => {
					stored.deleted = true;
					return stored;
				},
			};
			return stored;
		},
		get lastMessage() {
			return stored;
		},
	};
}

export function fakeGuild({
	id = GUILD_ID,
	channels = [],
	everyoneId = "100000000000000099",
} = {}) {
	const cache = new Map(channels.map((channel) => [channel.id, channel]));
	return {
		id,
		name: "Test Guild",
		channels: { cache },
		roles: { everyone: { id: everyoneId }, cache: new Map() },
		members: { me: { id: "100000000000000098" } },
	};
}
