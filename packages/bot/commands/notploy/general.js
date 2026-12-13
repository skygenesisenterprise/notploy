/**
 * `/notploy` general subcommands.
 *
 * Public information only: identity, links, version, release and the public
 * ecosystem status. Runtime diagnostics live in `/notploy-admin health`.
 */

import {
	COLORS,
	embed,
	formatDuration,
	formatNumber,
	timestamp,
} from "@notploy/discord-framework/ui";

export async function about(interaction, { services }) {
	const { identity, config } = services;
	const client = interaction.client;

	await interaction.reply({
		embeds: [
			embed({
				title: `${identity.name} — official Discord application`,
				description: [
					`${identity.name} is the ${identity.description.toLowerCase()}`,
					"",
					`Maintained by **${identity.publisher}**. The application is the community bridge for support, documentation, GitHub activity and public status.`,
				].join("\n"),
				color: COLORS.brand,
				fields: [
					{ name: "Website", value: identity.website, inline: true },
					{ name: "Documentation", value: identity.docs, inline: true },
					{ name: "Status", value: identity.status, inline: true },
					{ name: "Templates", value: identity.templates, inline: true },
					{ name: "Repository", value: identity.repository, inline: true },
					{ name: "Issues", value: identity.issues, inline: true },
					{ name: "Version", value: config.version, inline: true },
					{
						name: "Uptime",
						value: formatDuration(client?.uptime ?? 0),
						inline: true,
					},
					{
						name: "Servers",
						value: formatNumber(client?.guilds?.cache?.size ?? 0),
						inline: true,
					},
				],
				footer: `${identity.publisher} — Notploy Discord application`,
			}),
		],
		allowedMentions: { parse: [] },
	});
}

export async function help(interaction, { services }) {
	const command = services.registry?.get("notploy");
	const definition = command?.json?.();
	const options = Array.isArray(definition?.options) ? definition.options : [];

	const general = options
		.filter((option) => option.type === 1)
		.map((option) => `\`/notploy ${option.name}\` — ${option.description}`);

	const fields = [];
	if (general.length) {
		fields.push({ name: "General", value: general.join("\n"), inline: false });
	}

	for (const group of options.filter((option) => option.type === 2)) {
		fields.push({
			name: group.name,
			value: (group.options ?? [])
				.map(
					(entry) =>
						`\`/notploy ${group.name} ${entry.name}\` — ${entry.description}`,
				)
				.join("\n"),
			inline: false,
		});
	}

	const admin = services.registry?.get("notploy-admin");
	if (admin) {
		fields.push({
			name: "Administration",
			value:
				"`/notploy-admin` — configuration, support panel, notifications and health (staff only).",
			inline: false,
		});
	}

	fields.push({
		name: "Documentation",
		value: `${services.identity.docs}/docs/core/get-started`,
		inline: false,
	});

	await interaction.reply({
		embeds: [
			embed({
				title: "Notploy help",
				description:
					"Everything the official application can do. All answers are public and read-only unless stated.",
				color: COLORS.info,
				fields: fields.slice(0, 25),
				footer: "Notploy — Sky Genesis Enterprise",
			}),
		],
		allowedMentions: { parse: [] },
	});
}

export async function links(interaction, { services }) {
	const { identity } = services;
	const rows = [
		["Website", identity.website],
		["Documentation", identity.docs],
		["Status", identity.status],
		["Templates", identity.templates],
		["Repository", identity.repository],
		["Issues", identity.issues],
		["Discussions", identity.discussions],
		["Contributing", identity.contributing],
		["Code of conduct", identity.conduct],
		["Security policy", identity.security],
	];

	await interaction.reply({
		embeds: [
			embed({
				title: "Official Notploy links",
				color: COLORS.info,
				fields: rows.map(([name, value]) => ({ name, value, inline: false })),
				footer: `${identity.publisher}`,
			}),
		],
		allowedMentions: { parse: [] },
	});
}

export async function version(interaction, { services }) {
	const { config, identity } = services;
	await interaction.reply({
		embeds: [
			embed({
				title: "Notploy Discord application",
				color: COLORS.info,
				fields: [
					{ name: "Application", value: identity.name, inline: true },
					{ name: "Version", value: config.version, inline: true },
					{ name: "Environment", value: config.environment, inline: true },
					{ name: "Commit", value: config.commitSha, inline: true },
					{ name: "Runtime", value: process.version, inline: true },
					{
						name: "Framework",
						value: "@notploy/discord-framework",
						inline: true,
					},
				],
				footer:
					"This is the bot version, not the version of your Notploy instance.",
			}),
		],
		allowedMentions: { parse: [] },
	});
}

export async function status(interaction, { services }) {
	const overview = await services.status.overview();

	const fields = [];
	if (overview.available) {
		fields.push({
			name: "Overall",
			value: `${overview.status}${overview.stale ? " (stale)" : ""}`,
			inline: true,
		});
		fields.push({
			name: "Last retrieval",
			value: timestamp(overview.fetchedAt, "R"),
			inline: true,
		});
		fields.push({ name: "Page", value: overview.url, inline: false });

		if (overview.components.length) {
			fields.push({
				name: "Components",
				value: overview.components
					.map((component) => `${component.name}: ${component.status}`)
					.join("\n"),
				inline: false,
			});
		}
		if (overview.incidents.length) {
			fields.push({
				name: "Active incidents",
				value: overview.incidents
					.map(
						(incident) =>
							`${incident.title} (${incident.severity}, ${incident.state})`,
					)
					.join("\n"),
				inline: false,
			});
		}
		if (overview.maintenances.length) {
			fields.push({
				name: "Scheduled maintenance",
				value: overview.maintenances
					.map(
						(maintenance) =>
							`${maintenance.title} (${maintenance.state}${
								maintenance.startAt
									? `, starts ${timestamp(maintenance.startAt, "R")}`
									: ""
							})`,
					)
					.join("\n"),
				inline: false,
			});
		}
	} else {
		fields.push({
			name: "Public status",
			value: `Unavailable right now (${overview.reason}). Open ${overview.url} for the live page.`,
			inline: false,
		});
		fields.push({
			name: "Last retrieval",
			value: timestamp(overview.fetchedAt, "R"),
			inline: true,
		});
	}

	fields.push({
		name: "Discord application",
		value: "Online — it is answering this command.",
		inline: false,
	});

	await interaction.reply({
		embeds: [
			embed({
				title: "Notploy ecosystem status",
				description:
					"Public information from the official status platform. Private incidents and infrastructure details are never shown.",
				color:
					overview.status === "operational" ? COLORS.success : COLORS.warning,
				fields,
				footer: "Notploy status",
			}),
		],
		allowedMentions: { parse: [] },
	});
}

export async function install(interaction, { services }) {
	const { identity, documentation } = services;
	const topic = documentation.topic("installation");

	await interaction.reply({
		embeds: [
			embed({
				title: "Install Notploy",
				description: [
					"The application does not run installation commands for you.",
					`Follow the official guide: ${topic?.url ?? `${identity.docs}/docs/core/installation`}`,
					"",
					"Check the prerequisites first, then choose the method that matches your environment.",
				].join("\n"),
				color: COLORS.info,
				fields: [
					{
						name: "Prerequisites",
						value: documentation.topic("prerequisites")?.url ?? identity.docs,
						inline: false,
					},
					{ name: "Documentation", value: identity.docs, inline: true },
					{ name: "Templates", value: identity.templates, inline: true },
					{
						name: "Support",
						value: "Run `/notploy support open` if you get stuck.",
						inline: false,
					},
				],
				footer: "Notploy installation",
			}),
		],
		allowedMentions: { parse: [] },
	});
}

export async function update(interaction, { services }) {
	const { identity, documentation, github, config } = services;
	const upgrade = documentation.topic("upgrade");

	let latest = null;
	if (github.hasRead) {
		try {
			const result = await github.releases({
				guildId: interaction.guildId,
				repository: github.defaultRepository,
				perPage: 1,
			});
			latest = result.items[0] ?? null;
		} catch {
			latest = null;
		}
	}

	await interaction.reply({
		embeds: [
			embed({
				title: "Update Notploy",
				description:
					"Back up your instance before an upgrade, then follow the official procedure.",
				color: COLORS.info,
				fields: [
					{
						name: "Upgrade guide",
						value:
							upgrade?.url ??
							`${identity.docs}/docs/core/upgrade-backup-restore`,
						inline: false,
					},
					{
						name: "Latest published release",
						value: latest
							? `${latest.tag}${latest.publishedAt ? ` — ${timestamp(latest.publishedAt, "f")}` : ""}\n${latest.url}`
							: github.hasRead
								? "No published release could be read right now."
								: "GitHub lookups are disabled on this deployment.",
						inline: false,
					},
					{ name: "Bot version", value: config.version, inline: true },
					{
						name: "Releases",
						value: `${identity.repository}/releases`,
						inline: true,
					},
				],
				footer: "Notploy upgrades",
			}),
		],
		allowedMentions: { parse: [] },
	});
}

export async function templates(interaction, { services }) {
	const { identity, documentation } = services;
	await interaction.reply({
		embeds: [
			embed({
				title: "Notploy templates",
				description: "Ready-to-deploy blueprints maintained with the platform.",
				color: COLORS.info,
				fields: [
					{
						name: "Template gallery",
						value: identity.templates,
						inline: false,
					},
					{
						name: "Documentation",
						value: `${identity.docs}/docs/templates/gallery`,
						inline: false,
					},
					{
						name: "Templates overview",
						value: documentation.topic("applications")?.url ?? identity.docs,
						inline: false,
					},
				],
				footer: "Notploy templates",
			}),
		],
		allowedMentions: { parse: [] },
	});
}

export default {
	about,
	help,
	links,
	version,
	status,
	install,
	update,
	templates,
};
