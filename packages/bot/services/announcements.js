/**
 * Release and public-status announcements.
 *
 * Polling replaces a webhook service: the bot already talks to GitHub, so a
 * scheduled read keeps the deployment free of extra infrastructure. Every
 * announcement is keyed by a persistent event id, so a restart, a retry or a
 * second process cannot post it twice.
 */

import {
	COLORS,
	embed,
	timestamp,
	truncate,
} from "@notploy/discord-framework/ui";

const CANARY = /(canary|nightly|alpha)/i;
const BETA = /(beta|rc\d*|preview)/i;

/** Stable, beta or canary — decided from the tag, then the prerelease flag. */
export function classifyRelease(release) {
	const label = `${release?.tag ?? ""} ${release?.name ?? ""}`;
	if (CANARY.test(label)) return "canary";
	if (release?.prerelease === true || BETA.test(label)) return "beta";
	return "stable";
}

export function releaseEmbed({ release, product = "Notploy", docsUrl }) {
	const channel = classifyRelease(release);
	const fields = [
		{ name: "Version", value: release.tag || "—", inline: true },
		{ name: "Channel", value: channel, inline: true },
		{
			name: "Published",
			value: release.publishedAt ? timestamp(release.publishedAt, "f") : "—",
			inline: true,
		},
	];
	if (release.summary) {
		fields.push({
			name: "Summary",
			value: truncate(release.summary, 1_000),
			inline: false,
		});
	}
	if (release.url) {
		fields.push({ name: "Release notes", value: release.url, inline: false });
	}

	return embed({
		title: `${product} ${release.tag}`.trim(),
		description:
			release.name && release.name !== release.tag ? release.name : null,
		color:
			channel === "stable"
				? COLORS.success
				: channel === "beta"
					? COLORS.info
					: COLORS.warning,
		fields,
		footer: `${product} releases${
			docsUrl ? ` • ${docsUrl}/docs/core/upgrade-backup-restore` : ""
		}`,
	});
}

export function incidentEmbed({ incident, statusUrl }) {
	return embed({
		title: `Notploy status: ${incident.title}`,
		description: `Severity **${incident.severity}** · state **${incident.state}**`,
		color: incident.severity === "critical" ? COLORS.danger : COLORS.warning,
		fields: [
			{
				name: "Updated",
				value: incident.updatedAt ? timestamp(incident.updatedAt, "R") : "—",
				inline: true,
			},
			{ name: "Public page", value: statusUrl, inline: false },
		],
		footer: "Notploy status",
	});
}

export function createAnnouncementService({
	config,
	settings,
	github,
	status,
	deliveries,
	metrics = null,
	logger = null,
	sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
	send = (channel, payload) => channel.send(payload),
} = {}) {
	function guildList(client) {
		const cache = client?.guilds?.cache;
		if (!cache) return [];
		return typeof cache.values === "function"
			? [...cache.values()]
			: [...cache];
	}

	async function deliver(channel, payload, { attempts = 2 } = {}) {
		let lastError = null;
		for (let attempt = 1; attempt <= attempts; attempt += 1) {
			try {
				await send(channel, payload);
				return { ok: true, attempt };
			} catch (error) {
				lastError = error;
				if (attempt < attempts) await sleep(500 * attempt);
			}
		}
		return { ok: false, attempt: attempts, error: lastError };
	}

	function mentionPayload(roleId) {
		return roleId
			? { allowedMentions: { parse: [], roles: [roleId] } }
			: { allowedMentions: { parse: [] } };
	}

	async function pollReleases(client) {
		const report = {
			guilds: 0,
			delivered: 0,
			duplicates: 0,
			failed: 0,
			skipped: 0,
		};
		if (!github?.hasRead) return { ...report, reason: "github-read-disabled" };

		for (const guild of guildList(client)) {
			const values = settings.getAll(guild.id);
			if (!values.notificationsEnabled || !values.releaseNotificationsEnabled) {
				report.skipped += 1;
				continue;
			}
			const channel = values.announcementChannelId
				? guild.channels?.cache?.get(values.announcementChannelId)
				: null;
			if (!channel) {
				report.skipped += 1;
				logger?.warn?.("release notifications skipped: no channel", {
					guildId: guild.id,
				});
				continue;
			}

			report.guilds += 1;
			const accepted = new Set(values.releaseChannels ?? ["stable"]);
			const repositories = [...github.allowedRepositories(guild.id)];

			for (const repository of repositories) {
				let releases;
				try {
					releases = await github.releases({
						guildId: guild.id,
						repository,
						perPage: 5,
					});
				} catch (error) {
					logger?.warn?.("release poll failed", {
						guildId: guild.id,
						repository,
						err: error,
					});
					continue;
				}

				for (const release of releases.items) {
					const channelKind = classifyRelease(release);
					if (!accepted.has(channelKind)) continue;

					const eventId = `${repository}:${release.id}`;
					const claim = deliveries.claim({
						guildId: guild.id,
						kind: "release",
						eventId,
						detail: channelKind,
					});
					if (!claim.claimed) {
						report.duplicates += 1;
						continue;
					}

					const payload = {
						embeds: [releaseEmbed({ release, docsUrl: config.docsUrl })],
						...mentionPayload(values.releaseMentionRoleId),
					};
					const result = await deliver(channel, payload);
					if (result.ok) {
						report.delivered += 1;
						deliveries.mark({
							guildId: guild.id,
							kind: "release",
							eventId,
							status: "delivered",
							detail: release.url,
						});
						metrics?.inc?.("release_announcements_total");
					} else {
						report.failed += 1;
						deliveries.mark({
							guildId: guild.id,
							kind: "release",
							eventId,
							status: "failed",
							detail: result.error?.message ?? "delivery failed",
						});
						metrics?.inc?.("release_announcements_failed_total");
						logger?.error?.("release announcement failed", {
							guildId: guild.id,
							repository,
							tag: release.tag,
						});
					}
				}
			}
		}

		return report;
	}

	async function pollStatus(client) {
		const report = {
			guilds: 0,
			delivered: 0,
			duplicates: 0,
			failed: 0,
			recovered: 0,
		};
		if (!status) return report;

		for (const guild of guildList(client)) {
			const values = settings.getAll(guild.id);
			if (!values.notificationsEnabled || !values.statusNotificationsEnabled)
				continue;
			const channel = values.statusChannelId
				? guild.channels?.cache?.get(values.statusChannelId)
				: null;
			if (!channel) continue;

			report.guilds += 1;
			const overview = await status.overview();
			if (!overview.available) continue;

			const activeIds = new Set();

			for (const incident of overview.incidents) {
				const eventId = `${incident.title}:${incident.updatedAt ?? "unknown"}`;
				activeIds.add(eventId);
				const claim = deliveries.claim({
					guildId: guild.id,
					kind: "status",
					eventId,
				});
				if (!claim.claimed) {
					report.duplicates += 1;
					continue;
				}
				const result = await deliver(channel, {
					embeds: [incidentEmbed({ incident, statusUrl: overview.url })],
					...mentionPayload(null),
				});
				if (result.ok) {
					report.delivered += 1;
					deliveries.mark({
						guildId: guild.id,
						kind: "status",
						eventId,
						status: "active",
						detail: incident.title,
					});
					metrics?.inc?.("status_announcements_total");
				} else {
					report.failed += 1;
					deliveries.mark({
						guildId: guild.id,
						kind: "status",
						eventId,
						status: "failed",
					});
				}
			}

			// An incident we announced and that is no longer active is a recovery.
			for (const record of deliveries.listByKind(guild.id, "status", [
				"active",
			])) {
				if (activeIds.has(record.eventId)) continue;
				deliveries.mark({
					guildId: guild.id,
					kind: "status",
					eventId: record.eventId,
					status: "recovered",
				});
				const result = await deliver(channel, {
					embeds: [
						embed({
							title: "Notploy status: incident resolved",
							description: `The incident **${record.eventId.split(":")[0]}** is no longer active on the public status page.\n${overview.url}`,
							color: COLORS.success,
							footer: "Notploy status",
						}),
					],
					...mentionPayload(null),
				});
				if (result.ok) report.recovered += 1;
			}
		}

		return report;
	}

	return { pollReleases, pollStatus, classifyRelease, guildList };
}

export { BETA, CANARY };
