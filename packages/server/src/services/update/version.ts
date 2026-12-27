import semver from "semver";
import type { ReleaseChannel } from "./types";

/** Repository publishing the Notploy releases. */
export const NOTPLOY_GITHUB_REPOSITORY = "skygenesisenterprise/notploy";

/** Official Self platform image published by docker-publish.yml. */
export const NOTPLOY_IMAGE = `ghcr.io/${NOTPLOY_GITHUB_REPOSITORY}`;

export const NOTPLOY_IMAGE_REPOSITORY_PATH =
	"skygenesisenterprise/notploy" as string;

/** Assets an installation needs to be able to run. */
export const REQUIRED_RELEASE_ASSETS = ["install.sh"] as const;

/**
 * Strict platform release tag. Supports stable (`v1.4.8`), prerelease
 * (`v1.4.9-rc.1`, `v1.5.0-beta.2`, `v2.0.0-alpha.1`) and the historical
 * `-app` / `-cloud` edition suffixes. Anything else (other components such as
 * `-mcp`, `-browser`, arbitrary refs) is rejected as a platform release.
 */
const RELEASE_TAG_REGEX =
	/^v?(\d+\.\d+\.\d+(?:-(?:alpha|beta|rc)\.(\d+))?(?:-(?:app|cloud))?)(?:\+([0-9A-Za-z.-]+))?$/;

/** Docker/OCI image tag: no build metadata, no legacy suffix, no shell chars. */
const IMAGE_TAG_REGEX = /^v\d+\.\d+\.\d+(?:-(?:alpha|beta|rc)(?:\.\d+)?)?$/;

export interface ParsedReleaseTag {
	/** Canonical release tag usable as an image tag (`v1.4.9-rc.1`). */
	tag: string;
	/** Semantic version (`1.4.9-rc.1`), build metadata kept when present. */
	version: string;
	/** Bare stable core (`1.4.9`). */
	core: string;
	channel: ReleaseChannel;
	prerelease: boolean;
	prereleaseIdentifier: string | null;
	legacySuffix: "app" | "cloud" | null;
	buildMetadata: string | null;
	imageTag: string;
}

const CHANNEL_BY_PRERELEASE: Record<string, ReleaseChannel> = {
	rc: "candidate",
	beta: "beta",
	alpha: "alpha",
};

export const isReleaseChannel = (value: unknown): value is ReleaseChannel =>
	value === "stable" ||
	value === "candidate" ||
	value === "beta" ||
	value === "alpha";

export const releaseChannelLabel = (channel: ReleaseChannel): string => {
	switch (channel) {
		case "candidate":
			return "Release Candidate";
		case "beta":
			return "Beta";
		case "alpha":
			return "Alpha";
		default:
			return "Stable";
	}
};

/** Classify a normalized version (without leading `v`) into a channel. */
export const classifyVersion = (
	version: string,
): { channel: ReleaseChannel; prereleaseIdentifier: string | null } | null => {
	const parsed = semver.parse(version);
	if (!parsed) return null;
	if (parsed.prerelease.length === 0) {
		return { channel: "stable", prereleaseIdentifier: null };
	}
	const identifier = String(parsed.prerelease[0]);
	const channel = CHANNEL_BY_PRERELEASE[identifier];
	if (!channel) return null;
	// Only `alpha.N`, `beta.N`, `rc.N` are supported platform prereleases.
	// Anything else is a malformed identifier.
	if (parsed.prerelease.length !== 2) return null;
	if (typeof parsed.prerelease[1] !== "number") return null;
	return { channel, prereleaseIdentifier: identifier };
};

export const parseReleaseTag = (rawTag: string): ParsedReleaseTag | null => {
	if (typeof rawTag !== "string") return null;
	const trimmed = rawTag.trim();
	if (!trimmed || trimmed.length > 160) return null;
	// Reject anything that looks like a shell fragment, URL or path.
	if (/[\s/;|&$`"'<>\\]/.test(trimmed)) return null;
	const match = RELEASE_TAG_REGEX.exec(trimmed);
	if (!match) return null;

	const [, versionPart, , buildMetadata] = match;
	if (!versionPart) return null;
	const legacyMatch = /^(.*)-(app|cloud)$/.exec(versionPart);
	const legacySuffix = (legacyMatch?.[2] as "app" | "cloud" | undefined) ?? null;
	const semverPart = legacyMatch?.[1] ?? versionPart;
	if (!semverPart) return null;
	const parsed = semver.parse(semverPart);
	if (!parsed) return null;

	const classification = classifyVersion(parsed.version);
	if (!classification) return null;
	if (classification.channel === "stable" && parsed.prerelease.length > 0)
		return null;

	const imageTag = `v${parsed.major}.${parsed.minor}.${parsed.patch}${
		parsed.prerelease.length > 0 ? `-${parsed.prerelease.join(".")}` : ""
	}`;
	const tag = `v${semverPart}${buildMetadata ? `+${buildMetadata}` : ""}`;
	const normalizedVersion = parsed.version;
	return {
		tag,
		version: normalizedVersion,
		core: `${parsed.major}.${parsed.minor}.${parsed.patch}`,
		channel: classification.channel,
		prerelease: parsed.prerelease.length > 0,
		prereleaseIdentifier: classification.prereleaseIdentifier,
		legacySuffix,
		buildMetadata: buildMetadata ?? null,
		imageTag,
	};
};

/** True when the tag is a safe, exact OCI image tag for the official image. */
export const isValidImageTag = (tag: string): boolean =>
	typeof tag === "string" && IMAGE_TAG_REGEX.test(tag);

/**
 * Normalize any version-ish string into a clean semver version (`1.0.1`).
 * Preserves prerelease identifiers and strips legacy `-app`/`-cloud` suffixes.
 */
export const normalizeVersion = (version: string): string | null => {
	if (!version) return null;
	const cleaned = String(version)
		.trim()
		.replace(/-(?:app|cloud)(?=\+|$)/i, "");
	const match = cleaned.match(
		/(\d+\.\d+\.\d+(?:-(?:alpha|beta|rc)(?:\.\d+)?)?(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?)/,
	);
	if (!match) return null;
	const parsed = semver.parse(match[1]);
	return parsed ? parsed.version : null;
};

/** Convert a bare version into the published release tag when it is a platform release. */
export const toReleaseTag = (version: string): string => {
	const parsed = parseReleaseTag(version.trim());
	return parsed ? parsed.tag : version.trim();
};

export const compareVersions = (a: string, b: string): number => {
	const left = semver.parse(a);
	const right = semver.parse(b);
	if (!left || !right) return 0;
	return semver.compare(left, right);
};

export const isNewerVersion = (target: string, current: string): boolean => {
	const left = semver.parse(target);
	const right = semver.parse(current);
	return Boolean(left && right && semver.gt(left, right));
};

export const isSameVersion = (a: string, b: string): boolean => {
	const left = semver.parse(a);
	const right = semver.parse(b);
	return Boolean(left && right && left.compare(right) === 0);
};

export const isMajorTransition = (from: string, to: string): boolean => {
	const left = semver.parse(from);
	const right = semver.parse(to);
	return Boolean(left && right && right.major > left.major);
};

export const getNotployImageTag = (): string => {
	return (
		process.env.RELEASE_TAG?.trim() ||
		process.env.NOTPLOY_VERSION?.trim() ||
		"latest"
	);
};
