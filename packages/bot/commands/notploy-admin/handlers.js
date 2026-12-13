/**
 * `/notploy-admin` handlers.
 *
 * Every handler re-validates authorization at runtime: administrator for
 * configuration, a configured staff role for ticket operations, and the
 * official guild for anything that writes outside Discord.
 */

import {
	EPHEMERAL,
	encodeCustomId,
	UserInputError,
} from "@notploy/discord-framework";
import {
	COLORS,
	embed,
	formatList,
	formatNumber,
	timestamp,
} from "@notploy/discord-framework/ui";
import {
	ActionRowBuilder,
	ButtonBuilder,
	ButtonStyle,
	PermissionFlagsBits,
	PermissionsBitField,
} from "discord.js";

import {
	FEATURE_MODULES,
	SETTINGS_DEFAULTS,
	TICKET_CATEGORIES,
	TICKET_PRIORITIES,
} from "../../config/bot.js";
import {
	isOfficialGuild,
	requireAdministrator,
	requireOfficialGuild,
	requireStaff,
} from "../../services/authorization.js";
import { categoryLabel, TicketServiceError } from "../../services/tickets.js";
import { CONFIG_KEYS_FOR_COMMAND } from "./keys.js";

export const PUBLIC_MODULES = Object.freeze(["docs", "github", "status"]);

const CONFIG_KEYS = CONFIG_KEYS_FOR_COMMAND;

const ARRAY_KEYS = new Set([
	"staffRoleIds",
	"maintainerRoleIds",
	"approvedRepositories",
	"releaseChannels",
	"enabledModules",
]);

const INTEGER_KEYS = new Set(["ticketLimit", "ticketRetentionDays"]);

const ID_KEYS = new Set([
	"supportCategoryId",
	"supportLogChannelId",
	"announcementChannelId",
	"githubChannelId",
	"statusChannelId",
	"releaseMentionRoleId",
]);

const officalOnly = (guildId, config) => isOfficialGuild(guildId, config);

function parseSettingValue(key, raw, { official }) {
	const value = String(raw ?? "").trim();
	const cleared =
		value === "" || ["none", "null", "clear"].includes(value.toLowerCase());

	if (INTEGER_KEYS.has(key)) {
		const parsed = Number.parseInt(value, 10);
		if (!Number.isFinite(parsed)) {
			throw new UserInputError(`Invalid integer for ${key}`, {
				userMessage: `\`${key}\` expects an integer.`,
			});
		}
		return parsed;
	}

	if (
		key === "notificationsEnabled" ||
		key === "releaseNotificationsEnabled" ||
		key === "statusNotificationsEnabled"
	) {
		if (["true", "on", "yes", "1"].includes(value.toLowerCase())) return true;
		if (["false", "off", "no", "0"].includes(value.toLowerCase())) return false;
		throw new UserInputError(`Invalid boolean for ${key}`, {
			userMessage: `\`${key}\` expects true or false.`,
		});
	}

	if (ID_KEYS.has(key)) {
		if (cleared) return null;
		if (!/^\d{17,20}$/.test(value)) {
			throw new UserInputError(`Invalid id for ${key}`, {
				userMessage: `\`${key}\` expects a Discord id, or \`none\` to clear it.`,
			});
		}
		return value;
	}

	if (ARRAY_KEYS.has(key)) {
		if (cleared) return [];
		const entries = value
			.split(",")
			.map((entry) => entry.trim())
			.filter(Boolean);
		if (key === "enabledModules") {
			const invalid = entries.filter(
				(entry) => !FEATURE_MODULES.includes(entry),
			);
			if (invalid.length) {
				throw new UserInputError(`Unknown module ${invalid.join(", ")}`, {
					userMessage: `Modules must be among: ${FEATURE_MODULES.join(", ")}.`,
				});
			}
			if (!official) {
				const refused = entries.filter(
					(entry) => !PUBLIC_MODULES.includes(entry),
				);
				if (refused.length) {
					throw new UserInputError(
						`Official-only modules: ${refused.join(", ")}`,
						{
							userMessage: `This server can only enable public modules: ${PUBLIC_MODULES.join(", ")}.`,
						},
					);
				}
			}
		}
		return entries;
	}

	if (key === "locale") {
		if (!["en", "fr"].includes(value.toLowerCase())) {
			throw new UserInputError("Invalid locale", {
				userMessage: "Locale must be `en` or `fr`.",
			});
		}
		return value.toLowerCase();
	}

	return cleared ? null : value;
}

function channelOf(interaction, name) {
	const channel = interaction.options.getChannel(name);
	if (!channel) return null;
	const guild = interaction.guild;
	const member = guild?.channels?.cache?.get(channel.id);
	if (!member) {
		throw new UserInputError(`Channel ${channel.id} is not in this guild`, {
			userMessage: "Select a channel that belongs to this server.",
		});
	}
	return member;
}

function roleOf(interaction, name) {
	const role = interaction.options.getRole(name);
	if (!role) return null;
	if (!interaction.guild?.roles?.cache?.get(role.id)) {
		throw new UserInputError(`Role ${role.id} is not in this guild`, {
			userMessage: "Select a role that belongs to this server.",
		});
	}
	return role;
}

function assertChannelPermissions(channel, permissions, label) {
	const me = channel?.guild?.members?.me ?? null;
	if (!me) return;
	const perms = channel.permissionsFor?.(me);
	if (!perms || typeof perms.has !== "function") return;
	if (!perms.has(permissions)) {
		throw new UserInputError(`Missing permissions in ${label}`, {
			userMessage: `I need ${new PermissionsBitField(permissions).toArray().join(", ")} in ${channel}.`,
		});
	}
}

/* -------------------------------------------------------------------------- */
/* setup                                                                      */
/* -------------------------------------------------------------------------- */

export async function setup(interaction, { services }) {
	requireAdministrator(interaction);
	if (!interaction.guild) {
		throw new UserInputError("Setup requires a guild", {
			userMessage: "Run this command inside a server.",
		});
	}

	const official = officalOnly(interaction.guildId, services.config);
	const patch = {};

	const category = channelOf(interaction, "category");
	if (category) {
		if (!official) {
			throw new UserInputError("Support desk is official-only", {
				userMessage:
					"The support desk is only available in the official Notploy server.",
			});
		}
		assertChannelPermissions(
			category,
			[PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ManageChannels],
			"the support category",
		);
		patch.supportCategoryId = category.id;
	}

	const panelChannel = channelOf(interaction, "panel-channel");
	if (panelChannel) {
		if (!official) {
			throw new UserInputError("Support panel is official-only", {
				userMessage:
					"The support panel is only available in the official Notploy server.",
			});
		}
		patch.supportPanelTarget = panelChannel.id;
	}

	const staffRole = roleOf(interaction, "staff-role");
	if (staffRole) {
		if (!official) {
			throw new UserInputError("Staff roles are official-only", {
				userMessage: "Staff roles only exist in the official Notploy server.",
			});
		}
		const current = new Set(
			services.settings.get(interaction.guildId, "staffRoleIds"),
		);
		current.add(staffRole.id);
		patch.staffRoleIds = [...current];
	}

	const maintainerRole = roleOf(interaction, "maintainer-role");
	if (maintainerRole) {
		if (!official) {
			throw new UserInputError("Maintainer roles are official-only", {
				userMessage:
					"Maintainer roles only exist in the official Notploy server.",
			});
		}
		const current = new Set(
			services.settings.get(interaction.guildId, "maintainerRoleIds"),
		);
		current.add(maintainerRole.id);
		patch.maintainerRoleIds = [...current];
	}

	for (const [option, key, label] of [
		[
			"announcement-channel",
			"announcementChannelId",
			"the announcement channel",
		],
		["status-channel", "statusChannelId", "the status channel"],
		["github-channel", "githubChannelId", "the GitHub activity channel"],
		["support-log", "supportLogChannelId", "the support log channel"],
	]) {
		const channel = channelOf(interaction, option);
		if (!channel) continue;
		if (!official) {
			throw new UserInputError(`${key} is official-only`, {
				userMessage:
					"Notification channels are only available in the official Notploy server.",
			});
		}
		assertChannelPermissions(
			channel,
			[PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages],
			label,
		);
		patch[key] = channel.id;
	}

	const ticketLimit = interaction.options.getInteger("ticket-limit");
	if (ticketLimit !== null) patch.ticketLimit = ticketLimit;
	const retention = interaction.options.getInteger("retention-days");
	if (retention !== null) patch.ticketRetentionDays = retention;

	const module = interaction.options.getString("module");
	if (module) {
		const current = new Set(
			services.settings.get(interaction.guildId, "enabledModules"),
		);
		current.add(module);
		if (!official) {
			const refused = [...current].filter(
				(entry) => !PUBLIC_MODULES.includes(entry),
			);
			if (refused.length) {
				throw new UserInputError(
					`Official-only modules: ${refused.join(", ")}`,
					{
						userMessage: `This server can only enable ${PUBLIC_MODULES.join(", ")}.`,
					},
				);
			}
		}
		patch.enabledModules = [...current];
	}

	const panelTarget = patch.supportPanelTarget;
	delete patch.supportPanelTarget;

	if (Object.keys(patch).length === 0 && !panelTarget) {
		await interaction.reply({
			embeds: [
				embed({
					title: "Nothing to change",
					description:
						"Provide at least one option. Use `/notploy-admin config` to inspect the current values.",
					color: COLORS.warning,
				}),
			],
			flags: EPHEMERAL,
		});
		return;
	}

	const applied = Object.keys(patch).length
		? services.settings.update(interaction.guildId, patch, {
				actorId: interaction.user.id,
			})
		: services.settings.getAll(interaction.guildId);

	let panel = null;
	if (panelTarget) {
		panel = await services.support.publish({
			guild: interaction.guild,
			channelId: panelTarget,
			actorId: interaction.user.id,
		});
	}

	const fields = Object.entries(patch).map(([key, value]) => ({
		name: key,
		value: Array.isArray(value)
			? formatList(value, { empty: "none" })
			: String(value ?? "none"),
		inline: true,
	}));
	if (panel) {
		fields.push({
			name: "Support panel",
			value: `${panel.action} in <#${panel.channelId}>`,
			inline: false,
		});
	}
	if (!official) {
		fields.push({
			name: "Restricted server",
			value: `Only public modules are available here: ${PUBLIC_MODULES.join(", ")}.`,
			inline: false,
		});
	}

	void applied;

	await interaction.reply({
		embeds: [
			embed({
				title: "Guild configuration updated",
				color: COLORS.success,
				fields,
				footer: "Validate the effective permissions with /notploy-admin health",
			}),
		],
		flags: EPHEMERAL,
	});
}

/* -------------------------------------------------------------------------- */
/* config                                                                     */
/* -------------------------------------------------------------------------- */

export async function config(interaction, { services }) {
	requireAdministrator(interaction);
	const guildId = interaction.guildId;
	const key = interaction.options.getString("key");
	const raw = interaction.options.getString("value");
	const reset = interaction.options.getBoolean("reset") === true;

	if (!key && !reset) {
		const values = services.settings.getAll(guildId);
		const fields = Object.entries(values).map(([name, value]) => ({
			name,
			value: Array.isArray(value)
				? formatList(value, { empty: "none" })
				: String(value ?? "none"),
			inline: true,
		}));

		await interaction.reply({
			embeds: [
				embed({
					title: "Notploy configuration",
					description: `Locale: ${values.locale}. Values are per server and stored in this application's database.`,
					color: COLORS.info,
					fields,
					footer: "Use /notploy-admin config key:<name> value:<value>",
				}),
			],
			flags: EPHEMERAL,
		});
		return;
	}

	if (reset) {
		if (key) {
			services.settings.reset(guildId, key);
		} else {
			services.settings.reset(guildId);
		}
		services.audit.record({
			guildId,
			actorId: interaction.user.id,
			action: "config.reset",
			target: key ?? "all",
		});
		await interaction.reply({
			embeds: [
				embed({
					title: "Configuration reset",
					description: key
						? `\`${key}\` is back to its default.`
						: "All settings are back to their defaults.",
					color: COLORS.success,
				}),
			],
			flags: EPHEMERAL,
		});
		return;
	}

	if (!CONFIG_KEYS.includes(key)) {
		throw new UserInputError(`Unknown setting ${key}`, {
			userMessage: `Unknown setting. Known keys: ${CONFIG_KEYS.join(", ")}.`,
		});
	}

	const official = officalOnly(guildId, services.config);
	const forbidden = !official && !["locale", "enabledModules"].includes(key);
	if (forbidden) {
		throw new UserInputError(`Setting ${key} is official-only`, {
			userMessage:
				"Only the locale and public modules can be changed in this server.",
		});
	}

	const value = parseSettingValue(key, raw ?? "", { official });
	const updated = services.settings.update(
		guildId,
		{ [key]: value },
		{ actorId: interaction.user.id },
	);
	services.audit.record({
		guildId,
		actorId: interaction.user.id,
		action: "config.update",
		target: key,
		detail: Array.isArray(value) ? value.join(",") : String(value),
	});

	await interaction.reply({
		embeds: [
			embed({
				title: "Setting updated",
				color: COLORS.success,
				fields: [
					{ name: "Key", value: key, inline: true },
					{
						name: "Value",
						value: Array.isArray(updated[key])
							? formatList(updated[key], { empty: "none" })
							: String(updated[key] ?? "none"),
						inline: true,
					},
				],
			}),
		],
		flags: EPHEMERAL,
	});
}

/* -------------------------------------------------------------------------- */
/* panel                                                                      */
/* -------------------------------------------------------------------------- */

export async function panel(interaction, { services }) {
	const settings = requireStaff(interaction, services, { maintainer: true });
	requireOfficialGuild(
		interaction.guildId,
		services.config,
		"The support panel",
	);
	void settings;

	const action = interaction.options.getString("action", true);

	if (action === "preview") {
		const payload = services.support.preview();
		await interaction.reply({ ...payload, flags: EPHEMERAL });
		return;
	}

	if (action === "remove") {
		const result = await services.support.remove({
			guild: interaction.guild,
			actorId: interaction.user.id,
		});
		services.audit.record({
			guildId: interaction.guildId,
			actorId: interaction.user.id,
			action: "panel.remove",
			detail: result.removed ? "removed" : "nothing to remove",
		});
		await interaction.reply({
			embeds: [
				embed({
					title: result.removed ? "Support panel removed" : "No support panel",
					description: result.removed
						? `The panel in <#${result.channelId}> was deleted. The saved reference is cleared.`
						: "No panel is currently recorded for this server.",
					color: result.removed ? COLORS.success : COLORS.warning,
				}),
			],
			flags: EPHEMERAL,
		});
		return;
	}

	const channel = channelOf(interaction, "channel");
	if (!channel) {
		throw new UserInputError("Publish requires a channel", {
			userMessage: "Select the channel that should host the panel.",
		});
	}

	const result = await services.support.publish({
		guild: interaction.guild,
		channelId: channel.id,
		actorId: interaction.user.id,
	});
	services.audit.record({
		guildId: interaction.guildId,
		actorId: interaction.user.id,
		action: "panel.publish",
		target: channel.id,
		detail: result.action,
	});

	await interaction.reply({
		embeds: [
			embed({
				title: `Support panel ${result.action}`,
				description: `The panel is live in <#${result.channelId}> (message ${result.messageId}).`,
				color: COLORS.success,
				fields: [
					{ name: "Action", value: result.action, inline: true },
					{ name: "Channel", value: `<#${result.channelId}>`, inline: true },
				],
			}),
		],
		flags: EPHEMERAL,
	});
}

/* -------------------------------------------------------------------------- */
/* notifications                                                              */
/* -------------------------------------------------------------------------- */

export async function notifications(interaction, { services }) {
	requireStaff(interaction, services, { maintainer: true });
	requireOfficialGuild(interaction.guildId, services.config, "Notifications");

	const guildId = interaction.guildId;
	const action = interaction.options.getString("action", true);
	const patch = {};

	if (action === "list") {
		const values = services.settings.getAll(guildId);
		await interaction.reply({
			embeds: [
				embed({
					title: "Notification settings",
					color: COLORS.info,
					fields: [
						{
							name: "Notifications",
							value: values.notificationsEnabled ? "enabled" : "disabled",
							inline: true,
						},
						{
							name: "Releases",
							value: `${values.releaseNotificationsEnabled ? "enabled" : "disabled"} (${formatList(values.releaseChannels, { empty: "stable" })})`,
							inline: true,
						},
						{
							name: "Status",
							value: values.statusNotificationsEnabled ? "enabled" : "disabled",
							inline: true,
						},
						{
							name: "Announcements",
							value: values.announcementChannelId
								? `<#${values.announcementChannelId}>`
								: "none",
							inline: true,
						},
						{
							name: "Status channel",
							value: values.statusChannelId
								? `<#${values.statusChannelId}>`
								: "none",
							inline: true,
						},
						{
							name: "Mention role",
							value: values.releaseMentionRoleId
								? `<@&${values.releaseMentionRoleId}>`
								: "none",
							inline: true,
						},
						{
							name: "Approved repositories",
							value: formatList(values.approvedRepositories, {
								empty: services.github.defaultRepository,
							}),
							inline: false,
						},
						{
							name: "Recent deliveries",
							value: formatList(
								services.deliveries
									.recent(guildId, 5)
									.map(
										(entry) =>
											`${entry.kind} ${entry.eventId} — ${entry.status}`,
									),
								{ empty: "none" },
							),
							inline: false,
						},
					],
				}),
			],
			flags: EPHEMERAL,
		});
		return;
	}

	if (action === "enable") patch.notificationsEnabled = true;
	if (action === "disable") patch.notificationsEnabled = false;
	if (action === "release-on") patch.releaseNotificationsEnabled = true;
	if (action === "release-off") patch.releaseNotificationsEnabled = false;
	if (action === "status-on") patch.statusNotificationsEnabled = true;
	if (action === "status-off") patch.statusNotificationsEnabled = false;

	const channel = channelOf(interaction, "channel");
	const target = interaction.options.getString("target") ?? "announcements";
	if (channel) {
		if (target === "status") patch.statusChannelId = channel.id;
		else if (target === "github") patch.githubChannelId = channel.id;
		else patch.announcementChannelId = channel.id;
		assertChannelPermissions(
			channel,
			[
				PermissionFlagsBits.ViewChannel,
				PermissionFlagsBits.SendMessages,
				PermissionFlagsBits.EmbedLinks,
			],
			"the notification channel",
		);
	}

	const role = roleOf(interaction, "role");
	if (role) patch.releaseMentionRoleId = role.id;

	const repositories = interaction.options.getString("repositories");
	if (repositories) {
		const entries = repositories
			.split(",")
			.map((entry) => entry.trim())
			.filter(Boolean);
		const current = new Set(
			services.settings.get(guildId, "approvedRepositories"),
		);
		for (const entry of entries) {
			if (
				!/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]{1,100}$/.test(
					entry,
				)
			) {
				throw new UserInputError(`Invalid repository ${entry}`, {
					userMessage: `\`${entry}\` is not a valid \`owner/name\` repository.`,
				});
			}
			if (action === "remove-repository") current.delete(entry);
			else current.add(entry);
		}
		patch.approvedRepositories = [...current];
	}

	const releaseChannels = interaction.options.getString("release-channels");
	if (releaseChannels) {
		patch.releaseChannels = releaseChannels
			.split(",")
			.map((entry) => entry.trim())
			.filter(Boolean);
	}

	if (Object.keys(patch).length === 0) {
		throw new UserInputError("Nothing to change", {
			userMessage:
				"This action needs a value: channel, role, repositories or release channels.",
		});
	}

	services.settings.update(guildId, patch, { actorId: interaction.user.id });
	services.audit.record({
		guildId,
		actorId: interaction.user.id,
		action: `notifications.${action}`,
		detail: Object.keys(patch).join(","),
	});

	await interaction.reply({
		embeds: [
			embed({
				title: "Notification settings updated",
				color: COLORS.success,
				fields: Object.entries(patch).map(([key, value]) => ({
					name: key,
					value: Array.isArray(value)
						? formatList(value, { empty: "none" })
						: String(value ?? "none"),
					inline: true,
				})),
			}),
		],
		flags: EPHEMERAL,
	});
}

/* -------------------------------------------------------------------------- */
/* support operations                                                         */
/* -------------------------------------------------------------------------- */

function ticketOf(interaction, services) {
	const reference = interaction.options.getString("ticket", true);
	const ticket = services.ticketRepository.findForGuild(
		interaction.guildId,
		reference,
	);
	if (!ticket) {
		throw new TicketServiceError(
			"not-found",
			`Ticket ${reference} does not exist in ${interaction.guildId}`,
			"No ticket with that reference exists in this server.",
		);
	}
	return ticket;
}

export async function support(interaction, { services }) {
	requireStaff(interaction, services);
	requireOfficialGuild(
		interaction.guildId,
		services.config,
		"Support operations",
	);

	const guildId = interaction.guildId;
	const action = interaction.options.getString("action", true);

	if (action === "list") {
		const metrics = services.tickets.metrics(guildId);
		const tickets = services.tickets.listForGuild(guildId, [
			"open",
			"waiting-support",
			"in-progress",
			"waiting-user",
			"escalated",
		]);
		await interaction.reply({
			embeds: [
				embed({
					title: "Support queue",
					description: `${metrics.total} ticket(s) recorded. ${metrics.unassigned} unassigned and open.`,
					color: COLORS.info,
					fields: [
						{
							name: "Open tickets",
							value: formatList(
								tickets.map(
									(ticket) =>
										`${ticket.reference} · ${ticket.state} · ${categoryLabel(ticket.category)} · ${ticket.subject}`,
								),
								{ empty: "none", limit: 15 },
							),
							inline: false,
						},
						{
							name: "By state",
							value:
								Object.entries(metrics.byState)
									.map(([state, count]) => `${state}: ${count}`)
									.join("\n") || "none",
							inline: false,
						},
					],
				}),
			],
			flags: EPHEMERAL,
		});
		return;
	}

	if (action === "purge") {
		const result = services.tickets.purgeExpired(guildId);
		await interaction.reply({
			embeds: [
				embed({
					title: "Retention applied",
					description: `${result.removed} ticket(s) removed (retention: ${result.retentionDays} days).`,
					color: COLORS.success,
				}),
			],
			flags: EPHEMERAL,
		});
		return;
	}

	const ticket = ticketOf(interaction, services);
	let updated = ticket;

	switch (action) {
		case "claim":
			updated = services.tickets.claim(ticket, interaction.user.id);
			break;
		case "assign": {
			const user = interaction.options.getUser("user", true);
			updated = services.tickets.assign(ticket, user.id, interaction.user.id);
			break;
		}
		case "priority": {
			const priority = interaction.options.getString("priority", true);
			updated = services.tickets.setPriority(
				ticket,
				priority,
				interaction.user.id,
			);
			break;
		}
		case "category": {
			const category = interaction.options.getString("category", true);
			updated = services.tickets.setCategory(
				ticket,
				category,
				interaction.user.id,
			);
			break;
		}
		case "request-info":
			updated = services.tickets.transition(ticket, "waiting-user", {
				actorId: interaction.user.id,
				detail: "additional information requested",
			});
			break;
		case "escalate":
			requireStaff(interaction, services, { maintainer: true });
			updated = services.tickets.transition(ticket, "escalated", {
				actorId: interaction.user.id,
				detail: "escalated to maintainers",
			});
			break;
		case "resolve": {
			const summary = interaction.options.getString("summary") ?? "resolved";
			updated = services.tickets.transition(ticket, "resolved", {
				actorId: interaction.user.id,
				detail: summary,
				resolution: summary,
			});
			break;
		}
		case "close":
			updated = services.tickets.transition(ticket, "closed", {
				actorId: interaction.user.id,
			});
			break;
		case "reopen":
			updated = services.tickets.transition(ticket, "open", {
				actorId: interaction.user.id,
			});
			break;
		case "link-issue": {
			const number = interaction.options.getInteger("issue-number", true);
			const repository =
				interaction.options.getString("repository") ??
				services.github.defaultRepository;
			updated = services.tickets.linkIssue(
				ticket,
				{ number, url: `https://github.com/${repository}/issues/${number}` },
				interaction.user.id,
			);
			break;
		}
		case "issue": {
			requireStaff(interaction, services, { maintainer: true });
			const confirm = interaction.options.getBoolean("confirm") === true;
			const repository =
				interaction.options.getString("repository") ??
				services.github.defaultRepository;

			if (ticket.githubIssueUrl) {
				throw new TicketServiceError(
					"already-linked",
					`Ticket ${ticket.reference} already links ${ticket.githubIssueUrl}`,
					`**${ticket.reference}** already links ${ticket.githubIssueUrl}.`,
				);
			}
			if (!services.tickets.hasApproval(ticket)) {
				await requestPublishApproval(interaction, services, ticket);
				return;
			}
			if (!confirm) {
				throw new TicketServiceError(
					"staff-approval-required",
					"Staff approval is required",
					"Run the same action again with `confirm:true` to confirm the publication.",
				);
			}

			const result = await services.github.createIssueFromTicket({
				guildId,
				ticket,
				repository,
				kind: ticket.category === "feature" ? "feature" : "bug",
				actorId: interaction.user.id,
			});

			await interaction.reply({
				embeds: [
					embed({
						title: result.duplicate
							? "Issue already created"
							: "GitHub issue created",
						description: result.issue.url,
						color: COLORS.success,
						fields: [{ name: "Ticket", value: ticket.reference, inline: true }],
					}),
				],
				flags: EPHEMERAL,
			});
			return;
		}
		case "delete": {
			requireStaff(interaction, services, { maintainer: true });
			if (interaction.options.getBoolean("confirm") !== true) {
				throw new TicketServiceError(
					"confirmation-required",
					"Deletion requires confirmation",
					"Run the action again with `confirm:true`. Deletion cannot be undone.",
				);
			}
			services.tickets.delete(guildId, ticket.id, interaction.user.id);
			await interaction.reply({
				embeds: [
					embed({
						title: "Ticket deleted",
						description: `**${ticket.reference}** and its history were removed.`,
						color: COLORS.success,
					}),
				],
				flags: EPHEMERAL,
			});
			return;
		}
		default:
			throw new UserInputError(`Unknown support action ${action}`, {
				userMessage: "That support action does not exist.",
			});
	}

	await interaction.reply({
		embeds: [
			embed({
				title: `${updated.reference} — ${updated.state}`,
				color: COLORS.success,
				fields: [
					{
						name: "Category",
						value: categoryLabel(updated.category),
						inline: true,
					},
					{ name: "Priority", value: updated.priority, inline: true },
					{
						name: "Assigned",
						value: updated.assignedUserId
							? `<@${updated.assignedUserId}>`
							: "unassigned",
						inline: true,
					},
					{
						name: "Updated",
						value: timestamp(updated.updatedAt, "R"),
						inline: true,
					},
				],
			}),
		],
		flags: EPHEMERAL,
	});
}

/**
 * Ask the requester to approve publication, in their own ticket channel. The
 * approval is stored as a ticket event and can only be given by that user.
 */
async function requestPublishApproval(interaction, services, ticket) {
	const channel = interaction.guild.channels?.cache?.get(
		ticket.channelId ?? ticket.threadId ?? "",
	);
	if (!channel) {
		throw new TicketServiceError(
			"no-channel",
			`Ticket ${ticket.reference} has no accessible channel`,
			"This ticket has no accessible channel. Post the approval request manually.",
		);
	}

	await channel.send({
		content: `<@${ticket.ownerUserId}> a maintainer wants to publish this report as a GitHub issue. Review the summary in this ticket, then choose:`,
		allowedMentions: { parse: [], users: [ticket.ownerUserId] },
		components: [
			new ActionRowBuilder().addComponents(
				new ButtonBuilder()
					.setCustomId(
						encodeCustomId({
							namespace: "support",
							action: "approve",
							value: String(ticket.id),
						}),
					)
					.setLabel("Approve publication")
					.setStyle(ButtonStyle.Success),
				new ButtonBuilder()
					.setCustomId(
						encodeCustomId({
							namespace: "support",
							action: "decline",
							value: String(ticket.id),
						}),
					)
					.setLabel("Do not publish")
					.setStyle(ButtonStyle.Secondary),
			),
		],
	});

	await interaction.reply({
		embeds: [
			embed({
				title: "Approval requested",
				description: `<@${ticket.ownerUserId}> must approve publication in <#${channel.id}> before an issue is created.`,
				color: COLORS.info,
				fields: [
					{
						name: "Preview",
						value: services.github.buildIssuePreview(ticket, {
							kind: ticket.category === "feature" ? "feature" : "bug",
						}).title,
						inline: false,
					},
				],
			}),
		],
		flags: EPHEMERAL,
	});
}

/* -------------------------------------------------------------------------- */
/* health                                                                     */
/* -------------------------------------------------------------------------- */

export async function health(interaction, { services }) {
	requireStaff(interaction, services, { maintainer: true });
	const snapshot = services.health();
	const metrics = services.tickets.metrics(interaction.guildId);
	const uptime = interaction.client?.uptime ?? 0;

	await interaction.reply({
		embeds: [
			embed({
				title: "Notploy application health",
				description: "Runtime diagnostics are restricted to support staff.",
				color: snapshot.database ? COLORS.success : COLORS.danger,
				fields: [
					{
						name: "Database",
						value: snapshot.database ? "OK" : "unavailable",
						inline: true,
					},
					{
						name: "Uptime",
						value: `${Math.round(uptime / 1000)} s`,
						inline: true,
					},
					{
						name: "Gateway",
						value:
							interaction.client?.ws?.ping != null
								? `${Math.round(interaction.client.ws.ping)} ms`
								: "unknown",
						inline: true,
					},
					{
						name: "Memory (RSS)",
						value: `${Math.round(process.memoryUsage().rss / 1024 / 1024)} MB`,
						inline: true,
					},
					{
						name: "GitHub read",
						value: snapshot.github.read ? "configured" : "disabled",
						inline: true,
					},
					{
						name: "GitHub write",
						value: snapshot.github.write ? "configured" : "disabled",
						inline: true,
					},
					{
						name: "Status source",
						value: snapshot.status.configured
							? `${snapshot.status.page}`
							: "disabled",
						inline: true,
					},
					{
						name: "Scheduler",
						value: `${snapshot.scheduler.running ? "running" : "stopped"} (${snapshot.scheduler.tasks} task(s))`,
						inline: true,
					},
					{
						name: "Support panels",
						value: String(snapshot.support.panels),
						inline: true,
					},
					{
						name: "Community reporting",
						value: snapshot.reporting.configured ? "configured" : "disabled",
						inline: true,
					},
					{
						name: "Tickets",
						value:
							Object.entries(metrics.byState)
								.map(([state, count]) => `${state}: ${formatNumber(count)}`)
								.join("\n") || "none",
						inline: false,
					},
				],
				footer: "Never share this embed outside the staff team.",
			}),
		],
		flags: EPHEMERAL,
	});
}

export const PRIORITIES = TICKET_PRIORITIES;
export const CATEGORIES = TICKET_CATEGORIES;
export const DEFAULTS = SETTINGS_DEFAULTS;
