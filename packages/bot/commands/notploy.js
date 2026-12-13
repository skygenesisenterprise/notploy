/**
 * `/notploy` — the public Notploy assistant.
 *
 * One namespaced command avoids collisions with other Sky Genesis Enterprise
 * applications. Discord allows 25 subcommands per command: this catalogue has
 * exactly 25 (8 general + 4 groups of 3 to 5).
 */

import { defineCommand, UserInputError } from "@notploy/discord-framework";
import { SlashCommandBuilder } from "discord.js";
import { TICKET_CATEGORIES } from "../config/bot.js";
import contribute from "./notploy/contribute.js";
import documentation from "./notploy/docs.js";
import general from "./notploy/general.js";
import github from "./notploy/github.js";
import support from "./notploy/support.js";

const GROUPS = Object.freeze({
	docs: documentation,
	support,
	github,
	contribute,
});

const fr = (text) => ({ fr: text });

function buildCommand() {
	const builder = new SlashCommandBuilder()
		.setName("notploy")
		.setDescription(
			"Notploy product assistant: documentation, support, GitHub and status.",
		)
		.setDescriptionLocalizations(
			fr("Assistant Notploy : documentation, support, GitHub et statut."),
		)
		.setDMPermission(false);

	builder
		.addSubcommand((subcommand) =>
			subcommand
				.setName("about")
				.setDescription(
					"What Notploy and its official Discord application are.",
				)
				.setDescriptionLocalizations(
					fr(
						"Présentation de Notploy et de son application Discord officielle.",
					),
				),
		)
		.addSubcommand((subcommand) =>
			subcommand
				.setName("help")
				.setDescription("List every command of the application.")
				.setDescriptionLocalizations(
					fr("Lister toutes les commandes de l'application."),
				),
		)
		.addSubcommand((subcommand) =>
			subcommand
				.setName("links")
				.setDescription("Official Notploy links.")
				.setDescriptionLocalizations(fr("Liens officiels de Notploy.")),
		)
		.addSubcommand((subcommand) =>
			subcommand
				.setName("version")
				.setDescription("Version of the Discord application.")
				.setDescriptionLocalizations(fr("Version de l'application Discord.")),
		)
		.addSubcommand((subcommand) =>
			subcommand
				.setName("status")
				.setDescription("Public Notploy ecosystem status.")
				.setDescriptionLocalizations(
					fr("Statut public de l'écosystème Notploy."),
				),
		)
		.addSubcommand((subcommand) =>
			subcommand
				.setName("install")
				.setDescription("Where to find the official installation guide.")
				.setDescriptionLocalizations(
					fr("Où trouver le guide d'installation officiel."),
				),
		)
		.addSubcommand((subcommand) =>
			subcommand
				.setName("update")
				.setDescription(
					"Where to find the upgrade guide and the latest release.",
				)
				.setDescriptionLocalizations(
					fr("Où trouver le guide de mise à jour et la dernière version."),
				),
		)
		.addSubcommand((subcommand) =>
			subcommand
				.setName("templates")
				.setDescription("Official Notploy templates.")
				.setDescriptionLocalizations(fr("Modèles officiels Notploy.")),
		);

	builder.addSubcommandGroup((group) =>
		group
			.setName("docs")
			.setDescription("Search the official documentation.")
			.setDescriptionLocalizations(
				fr("Rechercher dans la documentation officielle."),
			)
			.addSubcommand((subcommand) =>
				subcommand
					.setName("search")
					.setDescription("Search documentation topics by keyword.")
					.addStringOption((option) =>
						option
							.setName("query")
							.setDescription(
								"Keywords, for example 'backup s3' or 'remote server'",
							)
							.setRequired(true)
							.setMinLength(2)
							.setMaxLength(120),
					),
			)
			.addSubcommand((subcommand) =>
				subcommand
					.setName("topic")
					.setDescription("Show one documentation topic.")
					.addStringOption((option) =>
						option
							.setName("topic")
							.setDescription("Documentation topic")
							.setRequired(true)
							.setAutocomplete(true),
					),
			)
			.addSubcommand((subcommand) =>
				subcommand
					.setName("getting-started")
					.setDescription("The recommended documentation reading order."),
			),
	);

	builder.addSubcommandGroup((group) =>
		group
			.setName("support")
			.setDescription("Official Notploy support desk.")
			.setDescriptionLocalizations(fr("Support officiel Notploy."))
			.addSubcommand((subcommand) => {
				subcommand
					.setName("open")
					.setDescription("Open a private support ticket.")
					.setDescriptionLocalizations(fr("Ouvrir un ticket de support privé."))
					.addStringOption((option) => {
						option
							.setName("category")
							.setDescription("Kind of request")
							.setDescriptionLocalizations(fr("Type de demande"));
						return option.addChoices(
							...TICKET_CATEGORIES.map((category) => ({
								name: category.label.en,
								value: category.key,
							})),
						);
					});
				return subcommand;
			})
			.addSubcommand((subcommand) =>
				subcommand
					.setName("list")
					.setDescription("List your support tickets.")
					.setDescriptionLocalizations(fr("Lister vos tickets de support.")),
			)
			.addSubcommand((subcommand) =>
				subcommand
					.setName("close")
					.setDescription("Close one of your tickets.")
					.addStringOption((option) =>
						option
							.setName("ticket")
							.setDescription("Ticket reference, for example NP-000042")
							.setRequired(true)
							.setAutocomplete(true),
					),
			)
			.addSubcommand((subcommand) =>
				subcommand
					.setName("reopen")
					.setDescription("Reopen one of your tickets.")
					.addStringOption((option) =>
						option
							.setName("ticket")
							.setDescription("Ticket reference, for example NP-000042")
							.setRequired(true)
							.setAutocomplete(true),
					),
			)
			.addSubcommand((subcommand) =>
				subcommand
					.setName("diagnose")
					.setDescription("How to collect a safe diagnostic bundle.")
					.setDescriptionLocalizations(
						fr("Comment collecter un diagnostic sûr."),
					),
			),
	);

	builder.addSubcommandGroup((group) =>
		group
			.setName("github")
			.setDescription("Public GitHub information.")
			.setDescriptionLocalizations(fr("Informations publiques GitHub."))
			.addSubcommand((subcommand) =>
				subcommand
					.setName("issue")
					.setDescription("Show a public GitHub issue.")
					.addIntegerOption((option) =>
						option
							.setName("number")
							.setDescription("Issue number")
							.setRequired(true)
							.setMinValue(1),
					)
					.addStringOption((option) =>
						option
							.setName("repository")
							.setDescription(
								"Repository (owner/name); defaults to the official one",
							)
							.setMaxLength(120),
					),
			)
			.addSubcommand((subcommand) =>
				subcommand
					.setName("pull-request")
					.setDescription("Show a public pull request.")
					.addIntegerOption((option) =>
						option
							.setName("number")
							.setDescription("Pull request number")
							.setRequired(true)
							.setMinValue(1),
					)
					.addStringOption((option) =>
						option
							.setName("repository")
							.setDescription(
								"Repository (owner/name); defaults to the official one",
							)
							.setMaxLength(120),
					),
			)
			.addSubcommand((subcommand) =>
				subcommand
					.setName("search")
					.setDescription("Search public issues in an approved repository.")
					.addStringOption((option) =>
						option
							.setName("query")
							.setDescription("Search terms")
							.setRequired(true)
							.setMinLength(2)
							.setMaxLength(120),
					)
					.addStringOption((option) =>
						option
							.setName("repository")
							.setDescription(
								"Repository (owner/name); defaults to the official one",
							)
							.setMaxLength(120),
					),
			)
			.addSubcommand((subcommand) =>
				subcommand
					.setName("release")
					.setDescription("Latest published releases.")
					.addStringOption((option) =>
						option
							.setName("repository")
							.setDescription(
								"Repository (owner/name); defaults to the official one",
							)
							.setMaxLength(120),
					),
			)
			.addSubcommand((subcommand) =>
				subcommand
					.setName("roadmap")
					.setDescription("Public milestones of the official repository.")
					.addStringOption((option) =>
						option
							.setName("repository")
							.setDescription(
								"Repository (owner/name); defaults to the official one",
							)
							.setMaxLength(120),
					),
			),
	);

	builder.addSubcommandGroup((group) =>
		group
			.setName("contribute")
			.setDescription("Contribute to Notploy.")
			.setDescriptionLocalizations(fr("Contribuer à Notploy."))
			.addSubcommand((subcommand) =>
				subcommand
					.setName("guide")
					.setDescription("Contribution guide and code of conduct."),
			)
			.addSubcommand((subcommand) =>
				subcommand.setName("bug").setDescription("How to report a bug."),
			)
			.addSubcommand((subcommand) =>
				subcommand
					.setName("feature")
					.setDescription("How to suggest a feature."),
			)
			.addSubcommand((subcommand) =>
				subcommand
					.setName("security")
					.setDescription("How to report a vulnerability privately."),
			),
	);

	return builder;
}

export default defineCommand({
	data: buildCommand(),
	category: "support",
	cooldown: { seconds: 2 },
	availability: { guildOnly: false },
	autocomplete: async (interaction, { services }) => {
		const group = interaction.options.getSubcommandGroup(false);
		const name = interaction.options.getSubcommand(false);
		const focused = String(
			interaction.options.getFocused(true)?.value ?? "",
		).toLowerCase();

		if (group === "docs" && name === "topic") {
			const choices = services.documentation
				.keys()
				.filter(
					(entry) =>
						entry.key.includes(focused) ||
						entry.title.toLowerCase().includes(focused),
				)
				.slice(0, 25)
				.map((entry) => ({ name: entry.title, value: entry.key }));
			await interaction.respond(choices);
			return;
		}

		if (group === "support" && (name === "close" || name === "reopen")) {
			if (!interaction.guildId) {
				await interaction.respond([]);
				return;
			}
			const tickets = services.tickets
				.listForUser(interaction.guildId, interaction.user.id)
				.filter((ticket) => ticket.reference.toLowerCase().includes(focused))
				.slice(0, 25)
				.map((ticket) => ({
					name: `${ticket.reference} — ${ticket.subject}`.slice(0, 100),
					value: ticket.reference,
				}));
			await interaction.respond(tickets);
			return;
		}

		await interaction.respond([]);
	},
	execute: async (interaction, context) => {
		const group = interaction.options.getSubcommandGroup(false);
		const name = interaction.options.getSubcommand(true);
		const handlers = group ? GROUPS[group] : general;
		const handler = handlers?.[name];

		if (typeof handler !== "function") {
			throw new UserInputError(
				`No handler for /notploy ${group ?? ""} ${name}`.trim(),
				{
					userMessage: "This subcommand is not available.",
				},
			);
		}

		try {
			await handler(interaction, context);
		} catch (error) {
			// Expected refusals already carry a user-facing message; anything else is
			// logged by the router and answered generically.
			if (interaction.deferred && !interaction.replied) {
				await interaction
					.editReply({
						content: error?.userMessage ?? "The command failed.",
					})
					.catch(() => {});
				return;
			}
			throw error;
		}
	},
});
