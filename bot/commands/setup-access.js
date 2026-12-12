import {
  ChannelType,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from "discord.js";

import { defineCommand, EPHEMERAL } from "@notploy/discord-framework";
import { buildAccessPanel } from "../access-panel.js";

const RULES_CHANNEL_ID = "1373618872514773092";
const VERIFIED_ROLE_ID = "1373672859876065420";
const PANEL_CHANNEL_PERMISSIONS = [
  PermissionFlagsBits.ViewChannel,
  PermissionFlagsBits.ReadMessageHistory,
  PermissionFlagsBits.SendMessages,
  PermissionFlagsBits.EmbedLinks,
];

async function fetchPanelMessage(channel, messageId) {
  if (!messageId) return null;
  try {
    return await channel.messages.fetch(messageId);
  } catch (error) {
    if (Number(error?.code) === 10008) return null;
    throw error;
  }
}

export default defineCommand({
  data: new SlashCommandBuilder()
    .setName("setup-access")
    .setDescription("Create or update this server's member verification panel.")
    .setDescriptionLocalizations({
      fr: "Initialiser ou mettre à jour le panneau de vérification des membres.",
    })
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false),
  category: "configuration",
  permissions: {
    user: [PermissionFlagsBits.ManageGuild],
    bot: [PermissionFlagsBits.ManageRoles],
  },
  availability: { guildOnly: true },
  execute: async (interaction, { services }) => {
    if (!interaction.inCachedGuild()) {
      await interaction.reply({
        content: "Cette commande doit être utilisée dans un serveur.",
        flags: EPHEMERAL,
      });
      return;
    }

    await interaction.deferReply({ flags: EPHEMERAL });

    const { guild, guildId } = interaction;
    const settings = services.settings.getAll(guildId);

    const channel = guild.channels.cache.get(RULES_CHANNEL_ID);
    if (
      !channel ||
      ![ChannelType.GuildText, ChannelType.GuildAnnouncement].includes(channel.type)
    ) {
      await interaction.editReply({
        content: `Le salon #rules configuré (${RULES_CHANNEL_ID}) est introuvable ou n’est pas textuel.`,
      });
      return;
    }

    const botMember = guild.members.me;
    if (!botMember) {
      await interaction.editReply({
        content: "Impossible de trouver le membre du bot dans ce serveur.",
      });
      return;
    }

    if (!channel.permissionsFor(botMember)?.has(PANEL_CHANNEL_PERMISSIONS)) {
      await interaction.editReply({
        content: "Dans #rules, le bot doit avoir les permissions Voir le salon, Lire l’historique, Envoyer des messages et Intégrer des liens.",
      });
      return;
    }

    const role = guild.roles.cache.get(VERIFIED_ROLE_ID);
    if (!role) {
      await interaction.editReply({
        content: `Le rôle @verified configuré (${VERIFIED_ROLE_ID}) est introuvable dans ce serveur.`,
      });
      return;
    }

    if (role.managed || role.editable === false) {
      await interaction.editReply({
        content: "Je ne peux pas gérer le rôle @verified. Place le rôle du bot au-dessus de ce rôle, puis relance `/setup-access`.",
      });
      return;
    }

    const panel = buildAccessPanel();
    const previousMessage =
      settings.verificationChannelId === channel.id
        ? await fetchPanelMessage(channel, settings.verificationMessageId)
        : null;
    const message = previousMessage
      ? await previousMessage.edit(panel)
      : await channel.send(panel);

    services.settings.update(
      guildId,
      {
        verifiedRoleId: role.id,
        verificationChannelId: channel.id,
        verificationMessageId: message.id,
      },
      { actorId: interaction.user.id },
    );

    await interaction.editReply({
      content: [
        "La vérification des membres est initialisée.",
        `• Rôle : **@${role.name}**`,
        `• Salon : ${channel}`,
        "• Le panneau a été publié ou mis à jour.",
        "",
        "Le bot n’a modifié aucun autre salon. Pour réserver des salons aux membres vérifiés, configure leurs permissions avec @everyone refusé et @verified autorisé.",
      ].join("\n"),
    });
  },
});
