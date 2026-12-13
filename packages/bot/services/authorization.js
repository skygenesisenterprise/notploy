/**
 * Runtime authorization.
 *
 * Discord's own command permissions only hide a command; every handler calls
 * these helpers again. A missing guild, a missing member or an unreadable role
 * list is a refusal, never an approval.
 */

import { PermissionError, UserInputError } from "@notploy/discord-framework";
import { PermissionFlagsBits } from "discord.js";

function roleIdsOf(member) {
	const cache = member?.roles?.cache;
	if (!cache) return [];
	if (Array.isArray(cache)) return cache.map((role) => role.id ?? role);
	if (typeof cache.keys === "function") return [...cache.keys()];
	return [];
}

export function rolesOf(member) {
	return roleIdsOf(member);
}

export function hasAdministrator(member) {
	const permissions = member?.permissions ?? member?.memberPermissions;
	if (!permissions || typeof permissions.has !== "function") return false;
	try {
		return Boolean(permissions.has(PermissionFlagsBits.Administrator));
	} catch {
		return false;
	}
}

export function isStaffMember({ member, settings }) {
	if (!member || !settings) return false;
	if (hasAdministrator(member)) return true;
	const roles = roleIdsOf(member);
	return (settings.staffRoleIds ?? []).some((roleId) => roles.includes(roleId));
}

export function isMaintainerMember({ member, settings }) {
	if (!member || !settings) return false;
	if (hasAdministrator(member)) return true;
	const roles = roleIdsOf(member);
	const allowed = new Set([
		...(settings.maintainerRoleIds ?? []),
		...(settings.staffRoleIds ?? []),
	]);
	return roles.some((roleId) => allowed.has(roleId));
}

/**
 * Refuse unless the interaction happens in a guild and the member holds a staff
 * (or maintainer) role. Refusal is a `PermissionError`, which the router shows
 * as-is and logs at `warn`.
 */
export function requireStaff(
	interaction,
	services,
	{ maintainer = false } = {},
) {
	if (!interaction?.guildId) {
		throw new UserInputError("Staff actions require a guild", {
			userMessage: "This action is only available inside a server.",
		});
	}
	const settings = services.settings.getAll(interaction.guildId);
	const member = interaction.member;
	const allowed = maintainer
		? isMaintainerMember({ member, settings })
		: isStaffMember({ member, settings });

	if (!allowed) {
		throw new PermissionError("Member is not support staff in this guild", {
			userMessage: "You need a configured support role for this action.",
		});
	}
	return settings;
}

export function requireAdministrator(interaction) {
	const member = interaction?.member;
	const permissions = member?.permissions ?? interaction?.memberPermissions;
	let allowed = false;
	try {
		allowed = Boolean(permissions?.has?.(PermissionFlagsBits.Administrator));
	} catch {
		allowed = false;
	}
	if (!allowed) {
		throw new PermissionError("Member is not an administrator", {
			userMessage: "This command requires the Administrator permission.",
		});
	}
}

/**
 * Write operations and official support are restricted to the configured
 * official guild, and fail closed when no guild is configured.
 */
export function isOfficialGuild(guildId, config) {
	const official = String(config?.officialGuildId ?? "");
	return official !== "" && official === String(guildId ?? "");
}

export function requireOfficialGuild(guildId, config, action = "This action") {
	if (!isOfficialGuild(guildId, config)) {
		throw new PermissionError(`${action} is reserved to the official guild`, {
			userMessage: `${action} is only available in the official Notploy server.`,
		});
	}
}
