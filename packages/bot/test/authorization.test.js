import assert from "node:assert/strict";
import { test } from "node:test";

import { PermissionError, UserInputError } from "@notploy/discord-framework";

import {
	isMaintainerMember,
	isOfficialGuild,
	isStaffMember,
	requireOfficialGuild,
	requireStaff,
	rolesOf,
} from "../services/authorization.js";
import {
	createTestDatabase,
	createTestSettings,
	fakeMember,
	GUILD_ID,
	STAFF_ROLE_ID,
} from "./helpers.js";

function services() {
	const { db } = createTestDatabase();
	return { settings: createTestSettings(db) };
}

test("staff and maintainer checks read configured roles only", () => {
	const { settings } = services();
	const staffSettings = settings.getAll(GUILD_ID);

	assert.equal(
		isStaffMember({
			member: fakeMember({ roles: [STAFF_ROLE_ID] }),
			settings: staffSettings,
		}),
		true,
	);
	assert.equal(
		isStaffMember({
			member: fakeMember({ roles: ["999"] }),
			settings: staffSettings,
		}),
		false,
	);
	assert.equal(isStaffMember({ member: null, settings: staffSettings }), false);
	assert.equal(
		isMaintainerMember({
			member: fakeMember({ roles: [STAFF_ROLE_ID] }),
			settings: staffSettings,
		}),
		true,
	);
});

test("an administrator is always staff", () => {
	const { settings } = services();
	const member = {
		...fakeMember(),
		permissions: { has: () => true },
	};
	assert.equal(
		isStaffMember({ member, settings: settings.getAll(GUILD_ID) }),
		true,
	);
});

test("requireStaff fails closed outside a guild or without a role", () => {
	const { settings } = services();

	assert.throws(
		() => requireStaff({ guildId: null, member: null }, { settings }),
		(error) => error instanceof UserInputError,
	);

	assert.throws(
		() =>
			requireStaff(
				{
					guildId: GUILD_ID,
					member: fakeMember({ roles: ["999"] }),
					user: { id: "1" },
				},
				{ settings },
			),
		(error) =>
			error instanceof PermissionError &&
			/support role/.test(error.userMessage),
	);

	const allowed = requireStaff(
		{
			guildId: GUILD_ID,
			member: fakeMember({ roles: [STAFF_ROLE_ID] }),
			user: { id: "1" },
		},
		{ settings },
	);
	assert.equal(allowed.locale, "en");
});

test("the official guild is a hard requirement, not a default", () => {
	assert.equal(isOfficialGuild(GUILD_ID, { officialGuildId: "" }), false);
	assert.equal(isOfficialGuild(GUILD_ID, { officialGuildId: GUILD_ID }), true);
	assert.throws(
		() => requireOfficialGuild(GUILD_ID, { officialGuildId: "" }, "Support"),
		(error) => error instanceof PermissionError,
	);
	assert.equal(
		requireOfficialGuild(GUILD_ID, { officialGuildId: GUILD_ID }, "Support"),
		undefined,
	);
});

test("role extraction tolerates Map, array and missing caches", () => {
	assert.deepEqual(rolesOf(fakeMember({ roles: ["1", "2"] })), ["1", "2"]);
	assert.deepEqual(rolesOf({ roles: { cache: [{ id: "3" }] } }), ["3"]);
	assert.deepEqual(rolesOf({}), []);
});
