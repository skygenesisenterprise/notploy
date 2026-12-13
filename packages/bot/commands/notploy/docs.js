/** `/notploy docs` subcommands: search, topic and getting started. */

import { COLORS, embed } from "@notploy/discord-framework/ui";

export async function search(interaction, { services }) {
	const query = interaction.options.getString("query", true);
	const results = services.documentation.search(query);

	if (results.length === 0) {
		await interaction.reply({
			embeds: [
				embed({
					title: "No documentation result",
					description: [
						`Nothing in the reviewed documentation index matches **${query}**.`,
						"",
						`Browse the documentation: ${services.identity.docs}`,
						"Ask a question with `/notploy support open` if it is still unclear.",
					].join("\n"),
					color: COLORS.warning,
					footer: "Notploy documentation",
				}),
			],
			allowedMentions: { parse: [] },
		});
		return;
	}

	await interaction.reply({
		embeds: [
			embed({
				title: `Documentation: ${query}`,
				description: results
					.map(
						(result, index) =>
							`**${index + 1}. ${result.title}**\n${result.summary}\n${result.url}`,
					)
					.join("\n\n"),
				color: COLORS.info,
				footer: "Official documentation pages only",
			}),
		],
		allowedMentions: { parse: [] },
	});
}

export async function topic(interaction, { services }) {
	const key = interaction.options.getString("topic", true);
	const entry = services.documentation.topic(key);

	if (!entry) {
		await interaction.reply({
			embeds: [
				embed({
					title: "Unknown documentation topic",
					description: `Use \`/notploy docs topic\` and pick one of the listed topics. Full documentation: ${services.identity.docs}`,
					color: COLORS.warning,
				}),
			],
			allowedMentions: { parse: [] },
		});
		return;
	}

	await interaction.reply({
		embeds: [
			embed({
				title: entry.title,
				description: entry.summary,
				color: COLORS.info,
				fields: [
					{ name: "Level", value: entry.level, inline: true },
					{ name: "Page", value: entry.url, inline: false },
					{
						name: "More",
						value: `${services.identity.docs}/docs/core/troubleshooting`,
						inline: false,
					},
				],
				footer: "Notploy documentation",
			}),
		],
		allowedMentions: { parse: [] },
	});
}

export async function gettingStarted(interaction, { services }) {
	const steps = services.documentation.gettingStarted();

	await interaction.reply({
		embeds: [
			embed({
				title: "Getting started with Notploy",
				description: "Read these pages in order. Each one links to the next.",
				color: COLORS.info,
				fields: steps.map((step, index) => ({
					name: `${index + 1}. ${step.title}`,
					value: `${step.summary}\n${step.url}`,
					inline: false,
				})),
				footer: "Notploy documentation",
			}),
		],
		allowedMentions: { parse: [] },
	});
}

export default { search, topic, "getting-started": gettingStarted };
