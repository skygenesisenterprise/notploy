import semver from "semver";
import type { ReleaseChannel } from "./types";

export interface ReleaseChannelDefinition {
	id: ReleaseChannel;
	label: string;
	description: string;
	warning: string | null;
	accepts: ReleaseChannel[];
}

export const RELEASE_CHANNELS: readonly ReleaseChannelDefinition[] = [
	{
		id: "stable",
		label: "Stable",
		description: "Recommended for production installations.",
		warning: null,
		accepts: ["stable"],
	},
	{
		id: "candidate",
		label: "Release Candidate",
		description:
			"Includes release candidates intended for preproduction testing.",
		warning:
			"Prerelease versions may contain unresolved issues. Use them on a testing or staging instance.",
		accepts: ["stable", "candidate"],
	},
	{
		id: "beta",
		label: "Beta",
		description: "Includes beta versions and release candidates.",
		warning:
			"Prerelease versions may contain unresolved issues. Use them on a testing or staging instance.",
		accepts: ["stable", "candidate", "beta"],
	},
	{
		id: "alpha",
		label: "Alpha",
		description: "Includes early development releases.",
		warning:
			"Prerelease versions may contain unresolved issues. Use them on a testing or staging instance.",
		accepts: ["stable", "candidate", "beta", "alpha"],
	},
];

export const DEFAULT_RELEASE_CHANNEL: ReleaseChannel = "stable";

export const getChannelDefinition = (
	channel: ReleaseChannel,
): ReleaseChannelDefinition =>
	RELEASE_CHANNELS.find((definition) => definition.id === channel) ??
	RELEASE_CHANNELS[0]!;

export const channelAccepts = (
	channel: ReleaseChannel,
	release: {
		channel: ReleaseChannel;
		prerelease: boolean;
	},
): boolean => {
	const definition = getChannelDefinition(channel);
	if (release.channel === "stable") {
		// A stable version flagged as a GitHub prerelease by mistake is never
		// proposed to Stable installations.
		return !release.prerelease;
	}
	return definition.accepts.includes(release.channel);
};

export interface ChannelCandidate<T extends { version: string; tag: string }> {
	release: T;
	updateAvailable: boolean;
	/**
	 * true when the installed version is ahead of every release accepted by the
	 * channel (for example a beta installation switched to Stable). The installed
	 * version is kept; no downgrade is ever proposed.
	 */
	aheadOfChannel: boolean;
}

/**
 * Select the best eligible release for a channel, never downgrading the
 * installed version. Returns `null` when no release matches the channel.
 */
export const selectChannelCandidate = <
	T extends { version: string; tag: string; channel: ReleaseChannel; prerelease: boolean },
>(
	releases: T[],
	channel: ReleaseChannel,
	currentVersion: string | null,
): ChannelCandidate<T> | null => {
	const eligible = releases
		.filter((release) => channelAccepts(channel, release))
		.sort((a, b) => {
			const left = semver.parse(a.version);
			const right = semver.parse(b.version);
			if (!left || !right) return 0;
			return semver.rcompare(left, right);
		});
	const latestEligible = eligible[0];
	if (!latestEligible) return null;
	const current = currentVersion ? semver.parse(currentVersion) : null;
	if (!current) {
		return { release: latestEligible, updateAvailable: false, aheadOfChannel: false };
	}
	const newer = eligible.find((release) => {
		const parsed = semver.parse(release.version);
		return Boolean(parsed && semver.gt(parsed, current));
	});
	if (newer) {
		return {
			release: newer,
			updateAvailable: true,
			aheadOfChannel: false,
		};
	}
	// No eligible release is newer than the installed version. If the installed
	// version is itself a prerelease or is greater than the latest eligible
	// release, report it as ahead of the channel instead of silently downgrading.
	const installedParsed = current;
	const latestParsed = semver.parse(latestEligible.version);
	const ahead =
		installedParsed.prerelease.length > 0
			? true
			: Boolean(latestParsed && semver.gt(installedParsed, latestParsed));
	return {
		release: latestEligible,
		updateAvailable: false,
		aheadOfChannel:
			ahead &&
			Boolean(latestParsed && semver.gte(installedParsed, latestParsed)),
	};
};
