/**
 * Interactive components of the Notploy application.
 *
 * Every handler re-checks the guild, the ticket, the viewer and the permissions.
 * A versioned custom id is not an authorization: it only names the action.
 */

import {
	EPHEMERAL,
	encodeCustomId,
	UserInputError,
} from "@notploy/discord-framework";
import { COLORS, embed } from "@notploy/discord-framework/ui";
import { ActionRowBuilder, ButtonBuilder, ButtonStyle } from "discord.js";

import {
	detailsModal,
	openTicketChannel,
	ticketControls,
	ticketEmbed,
	ticketModal,
} from "./components/ticket-ui.js";
import {
	isStaffMember,
	requireOfficialGuild,
	requireStaff,
} from "./services/authorization.js";
import { SUPPORT_BUTTONS } from "./services/support.js";
import { categoryOf, TicketServiceError } from "./services/tickets.js";

const CATEGORY_BY_ACTION = Object.freeze(
	Object.fromEntries(
		SUPPORT_BUTTONS.map((button) => [button.action, button.category]),
	),
);

const SECONDARY_KEYS = Object.freeze([
	"installationType",
	"operatingSystem",
	"workload",
	"steps",
	"diagnostics",
]);

/** Cheap in-process throttle: one ticket modal submission per user per 30 s. */
const CREATION_WINDOW_MS = 30_000;
const recentCreations = new Map();

function throttleCreation(userId, now = Date.now()) {
	const previous = recentCreations.get(userId) ?? 0;
	if (now - previous < CREATION_WINDOW_MS) return false;
	recentCreations.set(userId, now);
	if (recentCreations.size > 5_000) recentCreations.clear();
	return true;
}

function ticketFor(services, interaction, rawId) {
	const id = Number(rawId);
	if (!Number.isInteger(id) || id <= 0) {
		throw new TicketServiceError(
			"invalid-id",
			"Invalid ticket id",
			"This ticket is no longer available.",
		);
	}
	const ticket = services.ticketRepository.findById(id);
	if (!ticket || ticket.guildId !== interaction.guildId) {
		throw new TicketServiceError(
			"not-found",
			`Ticket ${id} does not exist in ${interaction.guildId}`,
			"This ticket is no longer available.",
		);
	}
	return ticket;
}

function assertCanView(services, interaction, ticket) {
	const settings = services.settings.getAll(ticket.guildId);
	const roleIds = [...(interaction.member?.roles?.cache?.keys?.() ?? [])];
	const allowed = services.tickets.canView(ticket, {
		userId: interaction.user.id,
		roleIds,
		guildId: ticket.guildId,
	});
	if (!allowed && !isStaffMember({ member: interaction.member, settings })) {
		throw new TicketServiceError(
			"forbidden",
			`User cannot view ticket ${ticket.reference}`,
			"You cannot access this ticket.",
		);
	}
}

function readFields(interaction, keys) {
	const values = {};
	for (const key of keys) {
		try {
			values[key] = interaction.fields.getTextInputValue(key);
		} catch {
			values[key] = null;
		}
	}
	return values;
}

export function registerComponents({ components, services }) {
	/* ------------------------------------------------------------------ */
	/* Panel buttons                                                       */
	/* ------------------------------------------------------------------ */

	components.registerButton("support", async (interaction, context) => {
		const { action, value } = context.id;

		if (action in CATEGORY_BY_ACTION) {
			if (!interaction.guildId || !interaction.inCachedGuild?.()) {
				throw new UserInputError("The support desk requires a guild", {
					userMessage: "Open a ticket inside the server.",
				});
			}
			requireOfficialGuild(
				interaction.guildId,
				services.config,
				"The support desk",
			);
			await interaction.showModal(ticketModal(CATEGORY_BY_ACTION[action]));
			services.metrics.inc("support_modal_opened_total", {
				category: CATEGORY_BY_ACTION[action],
			});
			return;
		}

		if (action === "approve" || action === "decline") {
			const ticket = ticketFor(services, interaction, value);
			if (interaction.user.id !== ticket.ownerUserId) {
				throw new TicketServiceError(
					"not-owner",
					`User ${interaction.user.id} cannot approve ${ticket.reference}`,
					"Only the person who opened this ticket can answer.",
				);
			}

			if (action === "approve") {
				services.tickets.approvePublish(ticket, interaction.user.id);
				await interaction.update({
					content:
						"Publication approved. A maintainer can now create the GitHub issue.",
					components: [],
					embeds: [],
				});
				await interaction.followUp({
					content: `You approved publication of **${ticket.reference}**.`,
					flags: EPHEMERAL,
				});
			} else {
				services.ticketRepository.addEvent({
					ticketId: ticket.id,
					type: "publish-declined",
					actorId: interaction.user.id,
				});
				await interaction.update({
					content: "Publication declined. Nothing was sent to GitHub.",
					components: [],
					embeds: [],
				});
			}
			return;
		}

		if (action === "claim") {
			requireStaff(interaction, services);
			const ticket = ticketFor(services, interaction, value);
			const updated = services.tickets.claim(ticket, interaction.user.id);
			await interaction.update({
				embeds: [ticketEmbed(updated)],
				components: [ticketControls(updated)],
			});
			await interaction.followUp({
				content: `You claimed **${updated.reference}**.`,
				flags: EPHEMERAL,
			});
			return;
		}

		if (action === "close") {
			const ticket = ticketFor(services, interaction, value);
			const settings = services.settings.getAll(ticket.guildId);
			const owner = ticket.ownerUserId === interaction.user.id;
			const staff = isStaffMember({ member: interaction.member, settings });
			if (!owner && !staff) {
				throw new TicketServiceError(
					"forbidden",
					`User ${interaction.user.id} cannot close ${ticket.reference}`,
					"You cannot close this ticket.",
				);
			}
			const updated = services.tickets.transition(ticket, "closed", {
				actorId: interaction.user.id,
				detail: "closed from the ticket message",
			});
			await interaction.update({
				embeds: [ticketEmbed(updated)],
				components: [ticketControls(updated)],
			});
			return;
		}

		if (action === "details") {
			const ticket = ticketFor(services, interaction, value);
			assertCanView(services, interaction, ticket);
			if (!interaction.inCachedGuild?.()) {
				throw new UserInputError("Details require a guild", {
					userMessage: "Open the ticket inside the server.",
				});
			}
			await interaction.showModal(detailsModal(ticket.id));
			return;
		}

		services.logger.debug("unhandled support button", { action });
	});

	/* ------------------------------------------------------------------ */
	/* Modals                                                              */
	/* ------------------------------------------------------------------ */

	components.registerModal("support", async (interaction, context) => {
		const { action, value } = context.id;

		if (action === "create") {
			if (!interaction.guildId || !interaction.inCachedGuild?.()) {
				throw new UserInputError("Tickets require a guild", {
					userMessage: "Open a ticket inside the server.",
				});
			}
			requireOfficialGuild(
				interaction.guildId,
				services.config,
				"The support desk",
			);

			if (services.config.supportEnabled !== true) {
				throw new TicketServiceError(
					"disabled",
					"Support is disabled by configuration",
					"The support desk is disabled on this deployment.",
				);
			}

			if (!throttleCreation(interaction.user.id)) {
				throw new TicketServiceError(
					"throttled",
					"Ticket creation throttled",
					"You just opened a ticket. Wait a moment before creating another one.",
				);
			}

			const settings = services.settings.getAll(interaction.guildId);
			if (!settings.supportCategoryId) {
				throw new TicketServiceError(
					"not-configured",
					"The support category is not configured",
					"The support desk is not configured yet. Ask an administrator to run `/notploy-admin setup`.",
				);
			}

			const category = categoryOf(value) ? value : "general";
			const values = readFields(interaction, [
				"subject",
				"description",
				"expected",
				"actual",
				"version",
			]);

			await interaction.deferReply({ flags: EPHEMERAL });

			const ticket = services.tickets.createTicket({
				guildId: interaction.guildId,
				ownerUserId: interaction.user.id,
				category,
				subject: values.subject,
				body: values.description,
				values,
				actorId: interaction.user.id,
			});
			services.metrics.inc("tickets_created_total", { category });

			let failure = null;
			try {
				const space = await openTicketChannel({
					guild: interaction.guild,
					settings,
					ticket,
					topic: `${ticket.reference} — ${ticket.subject}`,
				});
				services.ticketRepository.update(ticket.id, {
					channelId: space.channelId,
					threadId: space.threadId,
				});
			} catch (error) {
				failure = error;
				services.metrics.inc("ticket_channel_failures_total");
				services.logger.error("ticket channel creation failed", {
					ticket: ticket.reference,
					guildId: interaction.guildId,
					err: error,
				});
			}

			const lines = [
				`Your ticket **${ticket.reference}** is open.`,
				failure
					? "The private channel could not be created. A staff member has been notified in the logs and can still see the ticket."
					: "A private channel was created for you.",
				"",
				"Add the environment and diagnostics with the **Add details** button if you have them.",
				"Never paste passwords, tokens or private keys.",
			];

			await interaction.editReply({
				embeds: [
					embed({
						title: `${ticket.reference} created`,
						description: lines.join("\n"),
						color: COLORS.success,
						fields: [
							{ name: "Category", value: ticket.category, inline: true },
							{ name: "State", value: ticket.state, inline: true },
						],
					}),
				],
				components: [
					new ActionRowBuilder().addComponents(
						new ButtonBuilder()
							.setCustomId(
								encodeCustomId({
									namespace: "support",
									action: "details",
									value: String(ticket.id),
								}),
							)
							.setLabel("Add details")
							.setStyle(ButtonStyle.Secondary),
					),
				],
			});
			return;
		}

		if (action === "details") {
			const ticket = ticketFor(services, interaction, value);
			assertCanView(services, interaction, ticket);
			const values = readFields(interaction, SECONDARY_KEYS);
			const updated = services.tickets.attachDetails(
				ticket,
				values,
				interaction.user.id,
			);

			await interaction.reply({
				embeds: [
					embed({
						title: `${updated.reference} updated`,
						description:
							"Your details were saved. Only you and support staff can read them.",
						color: COLORS.success,
					}),
				],
				flags: EPHEMERAL,
			});
			return;
		}

		services.logger.debug("unhandled support modal", { action });
	});
}
