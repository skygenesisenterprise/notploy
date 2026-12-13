/**
 * Ticket presentation helpers.
 *
 * Builds the embed, the staff buttons, the two creation modals and the private
 * channel. Only presentation lives here: limits, duplicates and transitions are
 * decided by the ticket service.
 */

import { encodeCustomId } from "@notploy/discord-framework";
import {
	COLORS,
	embed,
	timestamp,
	truncate,
} from "@notploy/discord-framework/ui";
import {
	ActionRowBuilder,
	ButtonBuilder,
	ButtonStyle,
	ChannelType,
	ModalBuilder,
	PermissionFlagsBits,
	TextInputBuilder,
	TextInputStyle,
} from "discord.js";

import { categoryLabel, categoryOf } from "../services/tickets.js";

export const TICKET_REQUIRED_PERMISSIONS = [
	PermissionFlagsBits.ViewChannel,
	PermissionFlagsBits.SendMessages,
	PermissionFlagsBits.EmbedLinks,
	PermissionFlagsBits.ReadMessageHistory,
	PermissionFlagsBits.ManageChannels,
];

/** Modal 1: the problem itself. Modal 2: the environment and diagnostics. */
export const PRIMARY_FIELDS = Object.freeze([
	{
		key: "subject",
		label: "Short title",
		style: TextInputStyle.Short,
		required: true,
		max: 120,
	},
	{
		key: "description",
		label: "Problem description",
		style: TextInputStyle.Paragraph,
		required: true,
		max: 2_000,
	},
	{
		key: "expected",
		label: "Expected behaviour",
		style: TextInputStyle.Paragraph,
		required: false,
		max: 1_000,
	},
	{
		key: "actual",
		label: "Actual behaviour",
		style: TextInputStyle.Paragraph,
		required: false,
		max: 1_000,
	},
	{
		key: "version",
		label: "Notploy version (if known)",
		style: TextInputStyle.Short,
		required: false,
		max: 64,
	},
]);

export const SECONDARY_FIELDS = Object.freeze([
	{
		key: "installationType",
		label: "Installation type",
		style: TextInputStyle.Short,
		required: false,
		max: 100,
	},
	{
		key: "operatingSystem",
		label: "Operating system",
		style: TextInputStyle.Short,
		required: false,
		max: 100,
	},
	{
		key: "workload",
		label: "Workload (application, database…)",
		style: TextInputStyle.Short,
		required: false,
		max: 100,
	},
	{
		key: "steps",
		label: "Reproduction steps",
		style: TextInputStyle.Paragraph,
		required: false,
		max: 1_000,
	},
	{
		key: "diagnostics",
		label: "Sanitized diagnostics (JSON, optional)",
		style: TextInputStyle.Paragraph,
		required: false,
		max: 4_000,
	},
]);

export function ticketModal(category) {
	const entry = categoryOf(category);
	const modal = new ModalBuilder()
		.setCustomId(
			encodeCustomId({
				namespace: "support",
				action: "create",
				value: category,
			}),
		)
		.setTitle(truncate(`Notploy — ${entry?.label.en ?? "Support"}`, 45));

	modal.addComponents(
		...PRIMARY_FIELDS.map((field) =>
			new ActionRowBuilder().addComponents(
				new TextInputBuilder()
					.setCustomId(field.key)
					.setLabel(truncate(field.label, 45))
					.setStyle(field.style)
					.setRequired(field.required)
					.setMaxLength(field.max),
			),
		),
	);

	return modal;
}

export function detailsModal(ticketId) {
	const modal = new ModalBuilder()
		.setCustomId(
			encodeCustomId({
				namespace: "support",
				action: "details",
				value: String(ticketId),
			}),
		)
		.setTitle("Add environment and diagnostics");

	modal.addComponents(
		...SECONDARY_FIELDS.map((field) =>
			new ActionRowBuilder().addComponents(
				new TextInputBuilder()
					.setCustomId(field.key)
					.setLabel(truncate(field.label, 45))
					.setStyle(field.style)
					.setRequired(field.required)
					.setMaxLength(field.max),
			),
		),
	);

	return modal;
}

const STATE_COLORS = Object.freeze({
	open: COLORS.info,
	"waiting-support": COLORS.warning,
	"in-progress": COLORS.info,
	"waiting-user": COLORS.warning,
	escalated: COLORS.danger,
	resolved: COLORS.success,
	closed: COLORS.neutral,
});

export function ticketEmbed(ticket, { ownerTag = null } = {}) {
	const fields = [
		{ name: "Reference", value: ticket.reference, inline: true },
		{ name: "Category", value: categoryLabel(ticket.category), inline: true },
		{ name: "State", value: ticket.state, inline: true },
		{ name: "Priority", value: ticket.priority, inline: true },
		{
			name: "Assigned",
			value: ticket.assignedUserId
				? `<@${ticket.assignedUserId}>`
				: "Unassigned",
			inline: true,
		},
		{ name: "Opened", value: timestamp(ticket.createdAt, "R"), inline: true },
	];

	if (ticket.version)
		fields.push({
			name: "Notploy version",
			value: ticket.version,
			inline: true,
		});
	if (ticket.installationType) {
		fields.push({
			name: "Installation",
			value: ticket.installationType,
			inline: true,
		});
	}
	if (ticket.operatingSystem) {
		fields.push({
			name: "Operating system",
			value: ticket.operatingSystem,
			inline: true,
		});
	}
	if (ticket.workload)
		fields.push({ name: "Workload", value: ticket.workload, inline: true });
	if (ticket.expected)
		fields.push({ name: "Expected", value: truncate(ticket.expected, 1_000) });
	if (ticket.actual)
		fields.push({ name: "Actual", value: truncate(ticket.actual, 1_000) });
	if (ticket.steps)
		fields.push({ name: "Reproduction", value: truncate(ticket.steps, 1_000) });
	if (ticket.githubIssueUrl) {
		fields.push({ name: "GitHub issue", value: ticket.githubIssueUrl });
	}
	if (ticket.resolution)
		fields.push({
			name: "Resolution",
			value: truncate(ticket.resolution, 1_000),
		});

	return embed({
		title: `${ticket.reference} — ${ticket.subject}`,
		description: truncate(ticket.body, 3_000),
		color: STATE_COLORS[ticket.state] ?? COLORS.brand,
		fields,
		footer: ownerTag ? `Opened by ${ownerTag}` : "Notploy support",
	});
}

export function ticketControls(ticket) {
	const open = !["closed", "resolved"].includes(ticket.state);
	return new ActionRowBuilder().addComponents(
		new ButtonBuilder()
			.setCustomId(
				encodeCustomId({
					namespace: "support",
					action: "claim",
					value: String(ticket.id),
				}),
			)
			.setLabel("Claim")
			.setStyle(ButtonStyle.Primary)
			.setDisabled(!open || Boolean(ticket.assignedUserId)),
		new ButtonBuilder()
			.setCustomId(
				encodeCustomId({
					namespace: "support",
					action: "details",
					value: String(ticket.id),
				}),
			)
			.setLabel("Add details")
			.setStyle(ButtonStyle.Secondary)
			.setDisabled(!open),
		new ButtonBuilder()
			.setCustomId(
				encodeCustomId({
					namespace: "support",
					action: "close",
					value: String(ticket.id),
				}),
			)
			.setLabel("Close ticket")
			.setStyle(ButtonStyle.Danger)
			.setDisabled(!open),
	);
}

/**
 * Create the private space of a ticket: a private thread in a forum, or a
 * private text channel under the configured category.
 */
export async function openTicketChannel({ guild, settings, ticket, topic }) {
	const parent = guild.channels?.cache?.get(settings.supportCategoryId);
	if (!parent) {
		throw new Error("Configured support channel is missing");
	}

	const botMember = guild.members?.me;
	const ownerId = ticket.ownerUserId;
	const staff = [
		...(settings.staffRoleIds ?? []),
		...(settings.maintainerRoleIds ?? []),
	];
	const permissions = [];

	const overwrites = [
		{
			id: guild.roles?.everyone?.id ?? guild.id,
			deny: [PermissionFlagsBits.ViewChannel],
		},
		{
			id: ownerId,
			allow: [
				PermissionFlagsBits.ViewChannel,
				PermissionFlagsBits.SendMessages,
				PermissionFlagsBits.ReadMessageHistory,
				PermissionFlagsBits.AttachFiles,
			],
		},
	];
	for (const roleId of staff) {
		overwrites.push({
			id: roleId,
			allow: [
				PermissionFlagsBits.ViewChannel,
				PermissionFlagsBits.SendMessages,
				PermissionFlagsBits.ReadMessageHistory,
				PermissionFlagsBits.AttachFiles,
				PermissionFlagsBits.ManageMessages,
			],
		});
	}
	if (botMember?.id) {
		overwrites.push({
			id: botMember.id,
			allow: [
				PermissionFlagsBits.ViewChannel,
				PermissionFlagsBits.SendMessages,
				PermissionFlagsBits.ReadMessageHistory,
				PermissionFlagsBits.EmbedLinks,
				PermissionFlagsBits.ManageChannels,
				PermissionFlagsBits.ManageThreads,
			],
		});
	}
	void permissions;

	if (parent.type === ChannelType.GuildForum) {
		const thread = await parent.threads.create({
			name: `ticket-${ticket.reference.toLowerCase()}`,
			message: {
				embeds: [ticketEmbed(ticket)],
				components: [ticketControls(ticket)],
				allowedMentions: { parse: [] },
			},
			appliedTags: [],
		});
		return { channelId: thread.id, threadId: thread.id, thread };
	}

	const channel = await guild.channels.create({
		name: `ticket-${ticket.reference.toLowerCase()}`,
		type: ChannelType.GuildText,
		parent: parent.id,
		topic: truncate(topic ?? `Support ticket ${ticket.reference}`, 200),
		permissionOverwrites: overwrites,
	});

	await channel.send({
		embeds: [ticketEmbed(ticket)],
		components: [ticketControls(ticket)],
		allowedMentions: { parse: [] },
	});

	return { channelId: channel.id, threadId: null, channel };
}
