/** `/notploy github` subcommands — read-only public GitHub information. */

import { EPHEMERAL } from "@notploy/discord-framework";
import {
	COLORS,
	embed,
	formatList,
	timestamp,
	truncate,
} from "@notploy/discord-framework/ui";

function repositoryOption(interaction, services) {
	return (
		interaction.options.getString("repository") ??
		services.github.defaultRepository
	);
}

function issueFields(issue) {
	return [
		{ name: "State", value: issue.state, inline: true },
		{
			name: "Author",
			value: issue.author ? `@${issue.author}` : "unknown",
			inline: true,
		},
		{
			name: "Labels",
			value: formatList(issue.labels, { empty: "None" }),
			inline: true,
		},
		{
			name: "Assignees",
			value: formatList(
				issue.assignees.map((login) => `@${login}`),
				{ empty: "None" },
			),
			inline: true,
		},
		{
			name: "Last update",
			value: issue.updatedAt ? timestamp(issue.updatedAt, "R") : "unknown",
			inline: true,
		},
		{ name: "GitHub", value: issue.url || "—", inline: false },
	];
}

export async function issue(interaction, { services }) {
	const repository = repositoryOption(interaction, services);
	const number = interaction.options.getInteger("number", true);
	const result = await services.github.issue({
		guildId: interaction.guildId,
		repository,
		number,
	});

	await interaction.reply({
		embeds: [
			embed({
				title: `#${result.issue.number} ${result.issue.title}`,
				description: result.issue.body
					? truncate(result.issue.body, 1_500)
					: null,
				color: result.issue.state === "open" ? COLORS.success : COLORS.neutral,
				fields: issueFields(result.issue),
				footer: result.repository,
			}),
		],
		allowedMentions: { parse: [] },
	});
}

export async function pullRequest(interaction, { services }) {
	const repository = repositoryOption(interaction, services);
	const number = interaction.options.getInteger("number", true);
	const result = await services.github.pullRequest({
		guildId: interaction.guildId,
		repository,
		number,
	});

	await interaction.reply({
		embeds: [
			embed({
				title: `#${result.pullRequest.number} ${result.pullRequest.title}`,
				description: result.pullRequest.body
					? truncate(result.pullRequest.body, 1_500)
					: null,
				color: result.pullRequest.merged
					? COLORS.success
					: result.pullRequest.state === "open"
						? COLORS.info
						: COLORS.neutral,
				fields: [
					{
						name: "State",
						value: result.pullRequest.merged
							? "merged"
							: result.pullRequest.state,
						inline: true,
					},
					{
						name: "Draft",
						value: result.pullRequest.draft ? "yes" : "no",
						inline: true,
					},
					...issueFields(result.pullRequest).slice(1),
				],
				footer: result.repository,
			}),
		],
		allowedMentions: { parse: [] },
	});
}

export async function search(interaction, { services }) {
	const repository = repositoryOption(interaction, services);
	const query = interaction.options.getString("query", true);
	const result = await services.github.search({
		guildId: interaction.guildId,
		repository,
		query,
	});

	if (result.items.length === 0) {
		await interaction.reply({
			embeds: [
				embed({
					title: `No match in ${result.repository}`,
					description: `Nothing public matches **${query}**.`,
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
				title: `Search: ${query}`,
				description: `${result.total} public match(es) in ${result.repository}.`,
				color: COLORS.info,
				fields: result.items.map((item) => ({
					name: `#${item.number} ${item.title}`,
					value: [
						item.state,
						item.url,
						item.updatedAt ? `updated ${timestamp(item.updatedAt, "R")}` : "",
					]
						.filter(Boolean)
						.join(" · "),
					inline: false,
				})),
				footer: "GitHub is the source of truth for issue state.",
			}),
		],
		allowedMentions: { parse: [] },
	});
}

export async function release(interaction, { services }) {
	const repository = repositoryOption(interaction, services);
	const result = await services.github.releases({
		guildId: interaction.guildId,
		repository,
	});

	if (result.items.length === 0) {
		await interaction.reply({
			embeds: [
				embed({
					title: `No published release in ${result.repository}`,
					description: "Draft releases are never announced.",
					color: COLORS.warning,
				}),
			],
			allowedMentions: { parse: [] },
		});
		return;
	}

	const latest = result.items[0];
	await interaction.reply({
		embeds: [
			embed({
				title: `${latest.name || latest.tag}`,
				description: latest.summary
					? truncate(latest.summary, 2_000)
					: "No release notes were published.",
				color: latest.prerelease ? COLORS.warning : COLORS.success,
				fields: [
					{ name: "Version", value: latest.tag, inline: true },
					{
						name: "Channel",
						value: latest.prerelease ? "beta" : "stable",
						inline: true,
					},
					{
						name: "Published",
						value: latest.publishedAt
							? timestamp(latest.publishedAt, "R")
							: "unknown",
						inline: true,
					},
					{ name: "Release notes", value: latest.url, inline: false },
					{
						name: "Other recent releases",
						value: formatList(
							result.items
								.slice(1, 5)
								.map((entry) => `${entry.tag} — ${entry.url}`),
							{ empty: "None" },
						),
						inline: false,
					},
				],
				footer: result.repository,
			}),
		],
		allowedMentions: { parse: [] },
	});
}

export async function roadmap(interaction, { services }) {
	const repository = repositoryOption(interaction, services);
	const result = await services.github.roadmap({
		guildId: interaction.guildId,
		repository,
	});

	if (result.items.length === 0) {
		await interaction.reply({
			embeds: [
				embed({
					title: "Public roadmap",
					description: `No open milestone is published in ${result.repository}. Issues remain the source of truth: ${services.identity.issues}`,
					color: COLORS.info,
				}),
			],
			allowedMentions: { parse: [] },
		});
		return;
	}

	await interaction.reply({
		embeds: [
			embed({
				title: "Public roadmap",
				description: `Open milestones in ${result.repository}.`,
				color: COLORS.info,
				fields: result.items.map((milestone) => ({
					name: milestone.title,
					value: [
						`${milestone.openIssues} open · ${milestone.closedIssues} closed`,
						milestone.dueOn
							? `due ${timestamp(milestone.dueOn, "D")}`
							: "no due date",
						milestone.url,
					].join(" · "),
					inline: false,
				})),
				footer: "Milestones come from GitHub.",
			}),
		],
		allowedMentions: { parse: [] },
		flags: EPHEMERAL,
	});
}

export default { issue, "pull-request": pullRequest, search, release, roadmap };
