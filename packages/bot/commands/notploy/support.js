/** `/notploy support` subcommands. */

import { EPHEMERAL, UserInputError } from "@notploy/discord-framework";
import { COLORS, embed, timestamp } from "@notploy/discord-framework/ui";

import { ticketModal } from "../../components/ticket-ui.js";
import { TICKET_OPEN_STATES } from "../../config/bot.js";
import {
	isStaffMember,
	requireOfficialGuild,
} from "../../services/authorization.js";
import { localDiagnosticsInstructions } from "../../services/diagnostics.js";
import { categoryLabel, TicketServiceError } from "../../services/tickets.js";

export async function open(interaction, { services }) {
	if (!interaction.guildId) {
		await interaction.reply({
			content: "Support tickets are only available inside the official server.",
			flags: EPHEMERAL,
		});
		return;
	}

	if (services.config.supportEnabled !== true) {
		throw new UserInputError("Support is disabled by configuration", {
			userMessage: "The support desk is disabled on this deployment.",
		});
	}

	requireOfficialGuild(
		interaction.guildId,
		services.config,
		"The support desk",
	);

	const category = interaction.options.getString("category") ?? "general";
	await interaction.showModal(ticketModal(category));
}

export async function list(interaction, { services }) {
	const tickets = services.tickets.listForUser(
		interaction.guildId,
		interaction.user.id,
	);

	if (tickets.length === 0) {
		await interaction.reply({
			embeds: [
				embed({
					title: "Your support tickets",
					description:
						"You have no ticket in this server. Open one with `/notploy support open`.",
					color: COLORS.info,
				}),
			],
			flags: EPHEMERAL,
		});
		return;
	}

	await interaction.reply({
		embeds: [
			embed({
				title: "Your support tickets",
				color: COLORS.info,
				fields: tickets.slice(0, 10).map((ticket) => ({
					name: `${ticket.reference} — ${ticket.subject}`,
					value: [
						`State: **${ticket.state}** · Category: ${categoryLabel(ticket.category)}${
							ticket.channelId ? ` · <#${ticket.channelId}>` : ""
						}`,
						`Updated ${timestamp(ticket.lastEventAt, "R")}${
							ticket.githubIssueUrl ? ` · ${ticket.githubIssueUrl}` : ""
						}`,
					].join("\n"),
					inline: false,
				})),
				footer: "Only you and support staff can read a ticket.",
			}),
		],
		flags: EPHEMERAL,
	});
}

function resolveOwnTicket(interaction, services, reference) {
	const ticket = services.ticketRepository.findForGuild(
		interaction.guildId,
		reference,
	);
	const settings = services.settings.getAll(interaction.guildId);
	const owner = ticket && ticket.ownerUserId === interaction.user.id;
	const staff = isStaffMember({ member: interaction.member, settings });

	if (!ticket || (!owner && !staff)) {
		throw new TicketServiceError(
			"not-found",
			`Ticket ${reference} not found or not accessible`,
			"No ticket with that reference is accessible to you.",
		);
	}
	return ticket;
}

export async function close(interaction, { services }) {
	const reference = interaction.options.getString("ticket", true);
	const ticket = resolveOwnTicket(interaction, services, reference);

	if (["closed", "resolved"].includes(ticket.state)) {
		throw new TicketServiceError(
			"already-closed",
			`Ticket ${ticket.reference} is already ${ticket.state}`,
			`**${ticket.reference}** is already ${ticket.state}.`,
		);
	}

	const updated = services.tickets.transition(ticket, "closed", {
		actorId: interaction.user.id,
		detail: "closed from the support command",
	});

	await interaction.reply({
		embeds: [
			embed({
				title: `${updated.reference} closed`,
				description: "You can reopen it later with `/notploy support reopen`.",
				color: COLORS.neutral,
				fields: [
					{ name: "State", value: updated.state, inline: true },
					{
						name: "Closed",
						value: timestamp(updated.closedAt, "R"),
						inline: true,
					},
				],
			}),
		],
		flags: EPHEMERAL,
	});
}

export async function reopen(interaction, { services }) {
	const reference = interaction.options.getString("ticket", true);
	const ticket = resolveOwnTicket(interaction, services, reference);

	const updated = services.tickets.transition(ticket, "open", {
		actorId: interaction.user.id,
		detail: "reopened from the support command",
	});

	await interaction.reply({
		embeds: [
			embed({
				title: `${updated.reference} reopened`,
				description:
					"Support staff can see it again. Add the new information in the ticket channel.",
				color: COLORS.info,
				fields: [{ name: "State", value: updated.state, inline: true }],
			}),
		],
		flags: EPHEMERAL,
	});
}

export async function diagnose(interaction, { services }) {
	const text = localDiagnosticsInstructions({
		docsUrl: services.identity.docs,
		supportUrl: services.identity.repository,
	});

	await interaction.reply({
		embeds: [
			embed({
				title: "Diagnostics and support bundles",
				description: text.slice(0, 4_000),
				color: COLORS.info,
				fields: [
					{
						name: "Open a ticket",
						value: "`/notploy support open`",
						inline: true,
					},
					{
						name: "Your tickets",
						value: "`/notploy support list` shows open and closed tickets.",
						inline: true,
					},
					{
						name: "Never include",
						value:
							"Passwords, private keys, API tokens, full environment files or unrestricted server access.",
						inline: false,
					},
				],
				footer: "The bot never connects to your instance.",
			}),
		],
		flags: EPHEMERAL,
	});
}

export const OPEN_STATES = TICKET_OPEN_STATES;

export default { open, list, close, reopen, diagnose };
