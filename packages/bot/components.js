/** Console interactive components (buttons only). */

import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  PermissionFlagsBits,
} from "discord.js";

import { encodeCustomId, EPHEMERAL } from "@notploy/discord-framework";

export const STATUS_REFRESH_ID = encodeCustomId({ namespace: "status", action: "refresh" });

export function statusRefreshRow() {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(STATUS_REFRESH_ID)
      .setLabel("Refresh")
      .setStyle(ButtonStyle.Secondary),
  );
}

export function registerComponents({ components, services }) {
  components.registerButton("status", async (interaction, context) => {
    if (context.id.action !== "refresh") return;

    const started = Date.now();
    await interaction.update({
      embeds: [services.status.render(interaction.client)],
      components: [statusRefreshRow()],
    });
    services.metrics.observe("status_refresh_ms", Date.now() - started);
  });

  components.registerButton("access", async (interaction, context) => {
    if (context.id.action !== "verify") return;

    if (!interaction.inCachedGuild()) {
      await interaction.reply({
        content: "La vérification doit être effectuée dans le serveur.",
        flags: EPHEMERAL,
      });
      return;
    }

    const settings = services.settings.getAll(interaction.guildId);
    if (
      !settings.verifiedRoleId ||
      !settings.verificationChannelId ||
      interaction.channelId !== settings.verificationChannelId
    ) {
      await interaction.reply({
        content: "Ce panneau n’est plus configuré. Demande à l’équipe de relancer `/setup-access`.",
        flags: EPHEMERAL,
      });
      return;
    }

    const role = interaction.guild.roles.cache.get(settings.verifiedRoleId);
    const botMember = interaction.guild.members.me;
    if (!role) {
      await interaction.reply({
        content: "Le rôle de vérification est introuvable. L’équipe doit relancer `/setup-access`.",
        flags: EPHEMERAL,
      });
      return;
    }

    if (
      !botMember?.permissions.has(PermissionFlagsBits.ManageRoles) ||
      role.managed ||
      role.editable === false
    ) {
      await interaction.reply({
        content: "Le bot ne peut pas attribuer le rôle @verified. Vérifie sa permission Gérer les rôles et la position de son rôle.",
        flags: EPHEMERAL,
      });
      return;
    }

    if (interaction.member.roles.cache.has(role.id)) {
      await interaction.reply({
        content: "Ton accès est déjà vérifié. Bienvenue dans l’espace membre !",
        flags: EPHEMERAL,
      });
      return;
    }

    await interaction.member.roles.add(role, "Member accepted the server rules via the verification panel.");
    await interaction.reply({
      content: "Vérification validée : le rôle @verified t’a été attribué. Bienvenue dans la communauté !",
      flags: EPHEMERAL,
    });
  });
}
