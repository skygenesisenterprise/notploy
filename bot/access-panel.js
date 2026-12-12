import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
} from "discord.js";

import { encodeCustomId } from "@notploy/discord-framework";

const SERVER_ICON_URL =
  "https://cdn.discordapp.com/icons/1369779785273839749/7c85dabba1608bca58cae6bf7bf8939f.webp";

export const ACCESS_VERIFY_CUSTOM_ID = encodeCustomId({
  namespace: "access",
  action: "verify",
});

export function buildAccessPanel() {
  const welcome = new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle("Accueil et vérification • Sky Genesis Enterprise™")
    .setThumbnail(SERVER_ICON_URL)
    .setDescription(
      [
        "Bienvenue dans l’espace officiel de vérification du serveur.",
        "",
        "Ce panneau centralise les informations essentielles pour rejoindre la communauté dans de bonnes conditions et recevoir l’accès membre.",
        "",
        "Prenez quelques instants pour lire les indications et le règlement avant de lancer la vérification. Une fois celle-ci terminée, le bot vous attribuera automatiquement le rôle **@verified**.",
      ].join("\n"),
    )
    .addFields(
      {
        name: "Ce que permet la vérification",
        value: [
          "• Attribution du rôle @verified",
          "• Accès aux salons réservés aux membres vérifiés",
          "• Confirmation de votre acceptation du règlement",
          "• Déblocage de l’expérience communautaire complète",
        ].join("\n"),
      },
      {
        name: "Avant de cliquer",
        value: [
          "• Lisez l’ensemble du règlement.",
          "• Vérifiez que votre pseudo et votre profil respectent les attentes.",
          "• N’utilisez pas plusieurs comptes ou moyens de contournement.",
          "• En cas de doute, contactez l’équipe.",
        ].join("\n"),
      },
      {
        name: "Parcours de vérification",
        value: [
          "1. Prenez connaissance du règlement.",
          "2. Cliquez sur **Vérifier mon accès**.",
          "3. Le bot vous attribue le rôle de vérification.",
          "4. Accédez ensuite aux espaces membres.",
          "5. Respectez les règles et consignes de modération.",
        ].join("\n"),
      },
    )
    .setFooter({ text: "Sky Genesis Enterprise • Vérification" });

  const rules = new EmbedBuilder()
    .setColor(0x2b2d31)
    .setTitle("Règlement à accepter")
    .setDescription(
      [
        "**1.** Respectez tous les membres et l’équipe de modération.",
        "**2.** Aucun spam, flood, raid ou publicité non autorisée.",
        "**3.** Utilisez chaque salon pour le sujet qui lui correspond.",
        "**4.** Les contenus haineux, violents ou malveillants sont interdits.",
        "**5.** Ne partagez jamais d’informations sensibles ou privées.",
        "**6.** Les pseudos, avatars et statuts doivent rester appropriés.",
        "**7.** Les décisions de modération doivent être respectées.",
        "**8.** Toute fraude, phishing ou tentative de contournement est interdite.",
        "**9.** Les bots, scripts et automatisations non autorisés sont interdits.",
        "**10.** En restant sur le serveur, vous acceptez l’ensemble de ces règles.",
      ].join("\n"),
    )
    .addFields(
      {
        name: "Engagement de vérification",
        value: "En cliquant sur le bouton, vous confirmez avoir lu, compris et accepté les règles. Cette vérification marque votre engagement à respecter le cadre fixé par l’équipe.",
      },
      {
        name: "Ce qui est attendu après vérification",
        value: [
          "• Adoptez un comportement respectueux et constructif.",
          "• Utilisez les bons salons selon les sujets.",
          "• Évitez le spam et les perturbations volontaires.",
          "• Signalez un problème plutôt que de l’alimenter.",
        ].join("\n"),
      },
      {
        name: "Rappels de modération",
        value: [
          "• Une infraction peut entraîner un avertissement, une limitation ou une exclusion.",
          "• Les contournements de sanction sont interdits.",
          "• Les décisions de modération doivent être respectées.",
          "• Les cas sensibles peuvent être traités directement par le staff.",
        ].join("\n"),
      },
      {
        name: "Informations complémentaires",
        value: "La vérification filtre l’accès initial et protège l’espace communautaire contre les usages abusifs ou automatisés.",
      },
      {
        name: "En cas de problème",
        value: [
          "• Vérifiez que Discord a bien pris en compte votre action.",
          "• Patientez quelques secondes avant de réessayer.",
          "• Contactez le staff ou ouvrez un ticket si le problème persiste.",
        ].join("\n"),
      },
      {
        name: "Pourquoi ce système existe",
        value: [
          "• Structurer l’arrivée des nouveaux membres.",
          "• Rappeler clairement le cadre du serveur.",
          "• Limiter les abus, raids et accès non souhaités.",
          "• Garantir une meilleure qualité d’échange.",
        ].join("\n"),
      },
    )
    .setFooter({ text: "L’équipe Sky Genesis Enterprise" });

  const verifyButton = new ButtonBuilder()
    .setCustomId(ACCESS_VERIFY_CUSTOM_ID)
    .setLabel("Vérifier mon accès")
    .setStyle(ButtonStyle.Success);

  return {
    embeds: [welcome, rules],
    components: [new ActionRowBuilder().addComponents(verifyButton)],
    allowedMentions: { parse: [] },
  };
}
