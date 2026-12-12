import { SlashCommandBuilder } from "discord.js";

import { defineCommand } from "@notploy/discord-framework";
import { statusRefreshRow } from "../components.js";

export default defineCommand({
  data: new SlashCommandBuilder()
    .setName("status")
    .setDescription("Show Console runtime status and health.")
    .setDescriptionLocalizations({ fr: "Afficher l'état et la santé de Console." })
    .setDMPermission(false),
  category: "utility",
  cooldown: { seconds: 5 },
  execute: async (interaction, { services }) => {
    services.metrics.inc("status_command_total");
    await interaction.reply({
      embeds: [services.status.render(interaction.client)],
      components: [statusRefreshRow()],
    });
  },
});
