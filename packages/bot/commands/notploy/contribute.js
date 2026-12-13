/** `/notploy contribute` subcommands. */

import { EPHEMERAL } from "@notploy/discord-framework";
import { COLORS, embed } from "@notploy/discord-framework/ui";

export async function guide(interaction, { services }) {
	const { identity } = services;
	await interaction.reply({
		embeds: [
			embed({
				title: "Contribute to Notploy",
				description:
					"Notploy is open source. Read the contribution guide before opening a pull request.",
				color: COLORS.info,
				fields: [
					{ name: "Contributing", value: identity.contributing, inline: false },
					{ name: "Code of conduct", value: identity.conduct, inline: false },
					{
						name: "Good first issues",
						value: `${identity.issues}?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22`,
						inline: false,
					},
					{
						name: "Documentation contribution",
						value: `${identity.docs}/docs/core/develop/contributing`,
						inline: false,
					},
				],
				footer: "Sky Genesis Enterprise",
			}),
		],
	});
}

export async function bug(interaction, { services }) {
	const { identity } = services;
	await interaction.reply({
		embeds: [
			embed({
				title: "Report a bug",
				description: [
					"Two options, in order of preference:",
					"",
					"**1. Use the support desk** — `/notploy support open` with the Bug report category. A maintainer can turn it into a GitHub issue after review.",
					`**2. Open the issue yourself** — ${identity.issues}`,
					"",
					"Include the Notploy version, the installation type, the expected and actual behaviour, and the reproduction steps. Never paste secrets.",
				].join("\n"),
				color: COLORS.warning,
				fields: [
					{
						name: "Bug report template",
						value: `${identity.repository}/issues/new?template=bug_report.yml`,
						inline: false,
					},
					{
						name: "Search existing issues first",
						value: `${identity.issues}?q=is%3Aissue`,
						inline: false,
					},
				],
				footer: "Notploy contributions",
			}),
		],
	});
}

export async function feature(interaction, { services }) {
	const { identity } = services;
	await interaction.reply({
		embeds: [
			embed({
				title: "Suggest a feature",
				description: [
					"Describe the problem before the solution: what are you trying to do, and what blocks you?",
					"",
					"Use `/notploy support open` with the Feature request category, or open the issue directly.",
				].join("\n"),
				color: COLORS.info,
				fields: [
					{
						name: "Feature request template",
						value: `${identity.repository}/issues/new?template=feature_request.yml`,
						inline: false,
					},
					{ name: "Discussions", value: identity.discussions, inline: false },
				],
				footer: "Notploy contributions",
			}),
		],
		allowedMentions: { parse: [] },
	});
}

export async function security(interaction, { services }) {
	const { identity } = services;
	await interaction.reply({
		embeds: [
			embed({
				title: "Report a security vulnerability",
				description: [
					"**Do not open a public issue or a public support ticket.**",
					"",
					"Use the private GitHub advisory form. It is the only channel that reaches the security maintainers directly.",
				].join("\n"),
				color: COLORS.danger,
				fields: [
					{
						name: "Private advisory",
						value: identity.securityAdvisory,
						inline: false,
					},
					{ name: "Security policy", value: identity.security, inline: false },
					{
						name: "Disclosure process",
						value: `${identity.docs}/docs/core/vulnerability-disclosure`,
						inline: false,
					},
				],
				footer: "Never include credentials in a report.",
			}),
		],
		flags: EPHEMERAL,
	});
}

export default { guide, bug, feature, security };
