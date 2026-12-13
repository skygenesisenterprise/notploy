/**
 * Official Support Center panel.
 *
 * The panel is a single persisted message per guild. Publishing is idempotent:
 * the stored message is edited when it still exists, recreated when it was
 * deleted, and the old message is removed when the target channel changes. No
 * channel or role id is hardcoded.
 */

import { encodeCustomId, UserInputError } from "@notploy/discord-framework";
import { COLORS, embed } from "@notploy/discord-framework/ui";
import {
	ActionRowBuilder,
	ButtonBuilder,
	ButtonStyle,
	ChannelType,
	PermissionFlagsBits,
} from "discord.js";

export const SUPPORT_BUTTONS = Object.freeze([
	{
		action: "install",
		label: "Installation",
		category: "installation",
		style: ButtonStyle.Primary,
	},
	{
		action: "technical",
		label: "Technical support",
		category: "deployments",
		style: ButtonStyle.Primary,
	},
	{
		action: "bug",
		label: "Bug report",
		category: "bug",
		style: ButtonStyle.Secondary,
	},
	{
		action: "feature",
		label: "Feature request",
		category: "feature",
		style: ButtonStyle.Secondary,
	},
]);

export const SUPPORT_LINKS = Object.freeze([
	{ action: "docs", label: "Documentation" },
	{ action: "status", label: "Service status" },
	{ action: "releases", label: "Latest release" },
	{ action: "security", label: "Report a vulnerability" },
]);

const PANEL_PERMISSIONS = [
	PermissionFlagsBits.ViewChannel,
	PermissionFlagsBits.SendMessages,
	PermissionFlagsBits.EmbedLinks,
	PermissionFlagsBits.ReadMessageHistory,
];

const TEXT_CHANNELS = [ChannelType.GuildText, ChannelType.GuildAnnouncement];

export function ticketButtonId(action) {
	return encodeCustomId({ namespace: "support", action });
}

export function createSupportService({
	panels,
	config,
	identity,
	logger,
	metrics,
}) {
	if (!panels)
		throw new Error("createSupportService requires a panel repository.");

	const urls = {
		docs: `${identity.docs ?? config.docsUrl}/docs/core/troubleshooting`,
		status: config.statusUrl ?? identity.status,
		releases: `${identity.repository ?? config.repositoryUrl}/releases`,
		security: config.securityUrl ?? identity.security,
	};

	function panelPayload() {
		const description = [
			"Welcome to the official **Notploy** support desk.",
			"",
			"Notploy is an open-source deployment and infrastructure platform. Support here covers installation, upgrades, deployments, databases, networking and Git integrations.",
			"",
			"**Before you open a ticket**",
			"• Search the documentation and the existing issues.",
			"• Check the public status page for an ongoing incident.",
			"• Never paste passwords, private keys, API tokens or full environment files.",
		].join("\n");

		const panel = embed({
			title: "Notploy Support Center",
			description,
			color: COLORS.brand,
			fields: [
				{
					name: "What to include",
					value: [
						"• Short, specific title",
						"• Notploy version and installation type",
						"• Operating system and workload",
						"• Expected and actual behaviour",
						"• Reproduction steps",
						"• Sanitized diagnostics, if relevant",
					].join("\n"),
					inline: true,
				},
				{
					name: "How tickets work",
					value: [
						"• A private ticket is created for you",
						"• Only you and support staff can read it",
						"• Staff may link a GitHub issue",
						"• Closed tickets are removed after the retention period",
					].join("\n"),
					inline: true,
				},
				{
					name: "Security reports",
					value: `Do not open a public ticket for a vulnerability. Use the private advisory form: ${urls.security}`,
					inline: false,
				},
			],
			footer: "Notploy — Sky Genesis Enterprise",
		});

		const actions = new ActionRowBuilder().addComponents(
			SUPPORT_BUTTONS.map((button) =>
				new ButtonBuilder()
					.setCustomId(ticketButtonId(button.action))
					.setLabel(button.label)
					.setStyle(button.style),
			),
		);

		const links = new ActionRowBuilder().addComponents(
			new ButtonBuilder()
				.setLabel(SUPPORT_LINKS[0].label)
				.setStyle(ButtonStyle.Link)
				.setURL(urls.docs),
			new ButtonBuilder()
				.setLabel(SUPPORT_LINKS[1].label)
				.setStyle(ButtonStyle.Link)
				.setURL(urls.status),
			new ButtonBuilder()
				.setLabel(SUPPORT_LINKS[2].label)
				.setStyle(ButtonStyle.Link)
				.setURL(urls.releases),
			new ButtonBuilder()
				.setLabel(SUPPORT_LINKS[3].label)
				.setStyle(ButtonStyle.Link)
				.setURL(urls.security),
		);

		return {
			embeds: [panel],
			components: [actions, links],
			allowedMentions: { parse: [] },
		};
	}

	function resolveChannel(guild, channelId) {
		const channel = guild?.channels?.cache?.get(channelId);
		if (!channel || !TEXT_CHANNELS.includes(channel.type)) {
			throw new UserInputError(
				`Channel ${channelId} is not a text channel of this guild`,
				{
					userMessage: "Select a text channel that belongs to this server.",
				},
			);
		}
		const botMember = guild.members?.me;
		const permissions = channel.permissionsFor?.(botMember);
		if (
			permissions &&
			typeof permissions.has === "function" &&
			!permissions.has(PANEL_PERMISSIONS)
		) {
			throw new UserInputError("Missing panel permissions", {
				userMessage:
					"I need View Channel, Send Messages, Embed Links and Read Message History in that channel.",
			});
		}
		return channel;
	}

	async function fetchStored(guild, stored) {
		if (!stored) return null;
		const channel = guild?.channels?.cache?.get(stored.channelId);
		if (!channel) return null;
		try {
			return await channel.messages.fetch(stored.messageId);
		} catch (error) {
			if (Number(error?.code) === 10008) return null;
			throw error;
		}
	}

	/**
	 * Publish or refresh the panel.
	 * @returns {Promise<{action: "created"|"updated"|"recreated", channelId: string, messageId: string}>}
	 */
	async function publish({ guild, channelId, actorId = null }) {
		const channel = resolveChannel(guild, channelId);
		const stored = panels.get(guild.id);
		const payload = panelPayload();

		if (stored && stored.channelId !== channel.id) {
			// The panel moved: remove the old message so two panels never coexist.
			const previous = await fetchStored(guild, stored);
			await previous?.delete?.().catch(() => {});
		}

		const existing =
			stored && stored.channelId === channel.id
				? await fetchStored(guild, stored)
				: null;

		if (existing) {
			const message = await existing.edit(payload);
			const updated = panels.save({
				guildId: guild.id,
				channelId: channel.id,
				messageId: message.id ?? existing.id,
				actorId,
			});
			metrics?.inc?.("support_panel_updates_total");
			logger?.info?.("support panel updated", {
				guildId: guild.id,
				channelId: channel.id,
			});
			return {
				action: "updated",
				channelId: updated.channelId,
				messageId: updated.messageId,
			};
		}

		const message = await channel.send(payload);
		const saved = panels.save({
			guildId: guild.id,
			channelId: channel.id,
			messageId: message.id,
			actorId,
		});
		metrics?.inc?.(
			stored
				? "support_panel_recreations_total"
				: "support_panel_publications_total",
		);
		logger?.info?.("support panel published", {
			guildId: guild.id,
			channelId: channel.id,
		});
		return {
			action: stored ? "recreated" : "created",
			channelId: saved.channelId,
			messageId: saved.messageId,
		};
	}

	async function remove({ guild, actorId = null }) {
		const stored = panels.get(guild.id);
		if (!stored) return { removed: false, channelId: null };
		const message = await fetchStored(guild, stored).catch(() => null);
		await message?.delete?.().catch(() => {});
		panels.remove(guild.id);
		logger?.info?.("support panel removed", { guildId: guild.id, actorId });
		return { removed: true, channelId: stored.channelId };
	}

	function preview() {
		return panelPayload();
	}

	return {
		panelPayload,
		publish,
		remove,
		preview,
		urls,
		status: () => panels.list(),
	};
}
