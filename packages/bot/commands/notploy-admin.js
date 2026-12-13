/**
 * `/notploy-admin` — restricted command namespace.
 *
 * Discord's own permissions only hide the command. Every handler runs
 * `requireAdministrator`, `requireStaff` or `requireOfficialGuild` again.
 */

import { defineCommand, UserInputError } from "@notploy/discord-framework";
import { SlashCommandBuilder } from "discord.js";
import {
	FEATURE_MODULES,
	TICKET_CATEGORIES,
	TICKET_PRIORITIES,
} from "../config/bot.js";
import {
	config,
	health,
	notifications,
	panel,
	setup,
	support,
} from "./notploy-admin/handlers.js";
import { CONFIG_KEYS_FOR_COMMAND } from "./notploy-admin/keys.js";

const HANDLERS = Object.freeze({
	setup,
	config,
	panel,
	notifications,
	support,
	health,
});

const fr = (text) => ({ fr: text });

const SUPPORT_ACTIONS = Object.freeze([
	"list",
	"claim",
	"assign",
	"priority",
	"category",
	"link-issue",
	"request-info",
	"escalate",
	"resolve",
	"close",
	"reopen",
	"issue",
	"delete",
	"purge",
]);

const NOTIFICATION_ACTIONS = Object.freeze([
	"list",
	"enable",
	"disable",
	"release-on",
	"release-off",
	"status-on",
	"status-off",
	"add-repository",
	"remove-repository",
]);

function buildCommand() {
	const builder = new SlashCommandBuilder()
		.setName("notploy-admin")
		.setDescription(
			"Notploy configuration, support operations, notifications and health.",
		)
		.setDescriptionLocalizations(
			fr("Configuration, support, notifications et santé de Notploy."),
		)
		.setDMPermission(false);

	builder.addSubcommand((subcommand) =>
		subcommand
			.setName("setup")
			.setDescription(
				"Configure the support desk, staff roles and notification channels.",
			)
			.addChannelOption((option) =>
				option
					.setName("category")
					.setDescription("Category or forum that receives private tickets"),
			)
			.addChannelOption((option) =>
				option
					.setName("panel-channel")
					.setDescription("Channel that hosts the Support Center panel"),
			)
			.addChannelOption((option) =>
				option
					.setName("support-log")
					.setDescription("Channel that receives ticket activity"),
			)
			.addChannelOption((option) =>
				option
					.setName("announcement-channel")
					.setDescription("Channel for release announcements"),
			)
			.addChannelOption((option) =>
				option
					.setName("status-channel")
					.setDescription("Channel for public status announcements"),
			)
			.addChannelOption((option) =>
				option
					.setName("github-channel")
					.setDescription("Channel for GitHub activity"),
			)
			.addRoleOption((option) =>
				option
					.setName("staff-role")
					.setDescription("Role allowed to handle tickets"),
			)
			.addRoleOption((option) =>
				option
					.setName("maintainer-role")
					.setDescription("Role allowed to escalate and create issues"),
			)
			.addIntegerOption((option) =>
				option
					.setName("ticket-limit")
					.setDescription("Open tickets allowed per member")
					.setMinValue(1)
					.setMaxValue(25),
			)
			.addIntegerOption((option) =>
				option
					.setName("retention-days")
					.setDescription("Days a closed ticket is kept before deletion")
					.setMinValue(1)
					.setMaxValue(3650),
			)
			.addStringOption((option) =>
				option
					.setName("module")
					.setDescription("Feature module to enable")
					.addChoices(
						...FEATURE_MODULES.map((module) => ({
							name: module,
							value: module,
						})),
					),
			),
	);

	builder.addSubcommand((subcommand) =>
		subcommand
			.setName("config")
			.setDescription("View or change one setting of this server.")
			.addStringOption((option) =>
				option
					.setName("key")
					.setDescription("Setting to change; omit to view everything")
					.addChoices(
						...CONFIG_KEYS_FOR_COMMAND.map((key) => ({
							name: key,
							value: key,
						})),
					),
			)
			.addStringOption((option) =>
				option
					.setName("value")
					.setDescription(
						"New value; use 'none' to clear an id, or a comma-separated list",
					),
			)
			.addBooleanOption((option) =>
				option
					.setName("reset")
					.setDescription("Reset one key, or everything when key is omitted"),
			),
	);

	builder.addSubcommand((subcommand) =>
		subcommand
			.setName("panel")
			.setDescription(
				"Publish, preview or remove the official Support Center panel.",
			)
			.addStringOption((option) =>
				option
					.setName("action")
					.setDescription("What to do")
					.setRequired(true)
					.addChoices(
						{ name: "publish", value: "publish" },
						{ name: "preview", value: "preview" },
						{ name: "remove", value: "remove" },
					),
			)
			.addChannelOption((option) =>
				option.setName("channel").setDescription("Target channel for publish"),
			),
	);

	builder.addSubcommand((subcommand) =>
		subcommand
			.setName("notifications")
			.setDescription("Configure release, status and repository notifications.")
			.addStringOption((option) =>
				option
					.setName("action")
					.setDescription("What to do")
					.setRequired(true)
					.addChoices(
						...NOTIFICATION_ACTIONS.map((action) => ({
							name: action,
							value: action,
						})),
					),
			)
			.addChannelOption((option) =>
				option
					.setName("channel")
					.setDescription("Channel to use for the selected target"),
			)
			.addStringOption((option) =>
				option
					.setName("target")
					.setDescription("Which channel this is")
					.addChoices(
						{ name: "announcements", value: "announcements" },
						{ name: "status", value: "status" },
						{ name: "github", value: "github" },
					),
			)
			.addRoleOption((option) =>
				option
					.setName("role")
					.setDescription("Role mentioned by release notifications"),
			)
			.addStringOption((option) =>
				option
					.setName("repositories")
					.setDescription(
						"Comma-separated owner/name repositories to add or remove",
					),
			)
			.addStringOption((option) =>
				option
					.setName("release-channels")
					.setDescription(
						"Comma-separated release channels: stable, beta, canary",
					),
			),
	);

	builder.addSubcommand((subcommand) =>
		subcommand
			.setName("support")
			.setDescription("Ticket operations for support staff.")
			.addStringOption((option) =>
				option
					.setName("action")
					.setDescription("Operation")
					.setRequired(true)
					.addChoices(
						...SUPPORT_ACTIONS.map((action) => ({
							name: action,
							value: action,
						})),
					),
			)
			.addStringOption((option) =>
				option
					.setName("ticket")
					.setDescription("Ticket reference, for example NP-000042")
					.setAutocomplete(true),
			)
			.addUserOption((option) =>
				option
					.setName("user")
					.setDescription("Staff member to assign the ticket to"),
			)
			.addStringOption((option) =>
				option
					.setName("priority")
					.setDescription("New priority")
					.addChoices(
						...TICKET_PRIORITIES.map((priority) => ({
							name: priority,
							value: priority,
						})),
					),
			)
			.addStringOption((option) =>
				option
					.setName("category")
					.setDescription("New category")
					.addChoices(
						...TICKET_CATEGORIES.map((category) => ({
							name: category.label.en,
							value: category.key,
						})),
					),
			)
			.addIntegerOption((option) =>
				option
					.setName("issue-number")
					.setDescription("GitHub issue number to link")
					.setMinValue(1),
			)
			.addStringOption((option) =>
				option
					.setName("repository")
					.setDescription("Repository (owner/name) for the issue"),
			)
			.addStringOption((option) =>
				option.setName("summary").setDescription("Resolution summary"),
			)
			.addBooleanOption((option) =>
				option
					.setName("confirm")
					.setDescription("Explicit confirmation for a sensitive action"),
			),
	);

	builder.addSubcommand((subcommand) =>
		subcommand
			.setName("health")
			.setDescription(
				"Runtime diagnostics and integration status (staff only).",
			),
	);

	return builder;
}

export default defineCommand({
	data: buildCommand(),
	category: "configuration",
	cooldown: { seconds: 1 },
	availability: { guildOnly: true },
	execute: async (interaction, context) => {
		const name = interaction.options.getSubcommand(true);
		const handler = HANDLERS[name];

		if (typeof handler !== "function") {
			throw new UserInputError(`No handler for /notploy-admin ${name}`, {
				userMessage: "This administrative subcommand is not available.",
			});
		}

		await handler(interaction, context);
	},
});
