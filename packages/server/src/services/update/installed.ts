import { execAsync } from "../../utils/process/execAsync";
import { isManagedCloud } from "../instance-identity";
import type { PlatformInstallationType, InstalledVersion } from "./types";
import {
	classifyVersion,
	getNotployImageTag,
	normalizeVersion,
	parseReleaseTag,
	NOTPLOY_IMAGE,
} from "./version";

export interface InstalledVersionOptions {
	/** Version declared by the running application package. */
	packageVersion?: string | null;
	/** Test/override hook for installation type detection. */
	installationType?: PlatformInstallationType;
	/** Test/override hook for the edition. */
	edition?: "self" | "cloud";
}

const isPlaceholderTag = (tag: string | null | undefined): boolean => {
	if (!tag) return false;
	return ["latest", "canary", "feature", "main", "master", "dev", "development"].includes(
		tag.toLowerCase(),
	);
};

/**
 * Detects how this Notploy installation is deployed. Only reads Docker state:
 * `swarm` when `notploy` is a Swarm service, `compose` when a standalone
 * container belongs to a Compose project, `source` when explicitly declared or
 * no container exists while a source checkout is configured, `unknown` otherwise.
 */
export const detectInstallationType = async (): Promise<PlatformInstallationType> => {
	const override = process.env.NOTPLOY_INSTALLATION_TYPE?.trim().toLowerCase();
	if (
		override === "swarm" ||
		override === "compose" ||
		override === "source" ||
		override === "unknown"
	) {
		return override;
	}
	if (process.env.NOTPLOY_SOURCE_INSTALL === "true") return "source";
	try {
		await execAsync("docker service inspect notploy");
		return "swarm";
	} catch {
		// Not a Swarm service; check for a Compose-managed container.
	}
	try {
		const { stdout } = await execAsync(
			"docker inspect --format '{{index .Config.Labels \"com.docker.compose.project\"}}' notploy",
		);
		if (stdout.trim()) return "compose";
	} catch {
		// No identifiable container.
	}
	return "unknown";
};

/**
 * Authoritative installed version discovery.
 *
 * Deterministic precedence:
 * 1. `RELEASE_TAG` (set by install.sh / the update executor) when it is a
 *    valid platform release tag;
 * 2. `NOTPLOY_VERSION` when it is a valid platform release tag;
 * 3. the running package version (exact release identity when no tag env is set);
 * 4. otherwise an explicit unknown/development state.
 *
 * Mutable aliases (`latest`, `canary`, `feature`) are never reported as an
 * exact installed semantic version.
 */
export const resolveInstalledVersion = async (
	options: InstalledVersionOptions = {},
): Promise<InstalledVersion> => {
	const warnings: string[] = [];
	const edition =
		options.edition ?? (isManagedCloud() ? "cloud" : ("self" as const));
	const installationType =
		options.installationType ?? (await detectInstallationType());

	const releaseTagEnv = process.env.RELEASE_TAG?.trim() || null;
	const versionEnv = process.env.NOTPLOY_VERSION?.trim() || null;
	const packageVersion = options.packageVersion?.trim() || null;
	const commitSha =
		process.env.NOTPLOY_COMMIT_SHA?.trim() ||
		process.env.GITHUB_SHA?.trim() ||
		null;
	const buildDate = process.env.NOTPLOY_BUILD_DATE?.trim() || null;
	const imageDigest = process.env.NOTPLOY_IMAGE_DIGEST?.trim() || null;

	let tagCandidate: string | null = null;
	let parsed = null as ReturnType<typeof parseReleaseTag>;
	if (releaseTagEnv && !isPlaceholderTag(releaseTagEnv)) {
		parsed = parseReleaseTag(releaseTagEnv);
		if (parsed) tagCandidate = parsed.tag;
		else warnings.push(`RELEASE_TAG '${releaseTagEnv}' is not a valid release tag.`);
	}
	if (!parsed && versionEnv && !isPlaceholderTag(versionEnv)) {
		parsed = parseReleaseTag(versionEnv);
		if (parsed) tagCandidate = parsed.tag;
		else warnings.push(`NOTPLOY_VERSION '${versionEnv}' is not a valid release tag.`);
	}
	if (!parsed && packageVersion && !isPlaceholderTag(packageVersion)) {
		const normalized = normalizeVersion(packageVersion);
		if (normalized) {
			parsed = parseReleaseTag(`v${normalized}`);
			if (parsed) tagCandidate = parsed.tag;
		}
	}

	if (
		parsed &&
		packageVersion &&
		!isPlaceholderTag(packageVersion) &&
		normalizeVersion(packageVersion) &&
		normalizeVersion(packageVersion) !== parsed.version
	) {
		warnings.push(
			`Package version ${packageVersion} differs from the release tag ${tagCandidate}. The release tag is authoritative for the installed image.`,
		);
	}

	const rawTag = releaseTagEnv ?? versionEnv ?? getNotployImageTag();
	const isDevelopment = !parsed;
	const aliasChannel =
		rawTag && isPlaceholderTag(rawTag) ? rawTag : null;
	if (isDevelopment) {
		warnings.push(
			aliasChannel
				? `This instance runs the mutable '${aliasChannel}' image alias; the exact installed version is unknown.`
				: "The exact installed version cannot be established. This instance is treated as a development or unknown build, not as up to date.",
		);
	}

	const channel = parsed
		? classifyVersion(parsed.version)?.channel ?? null
		: null;

	return {
		version: parsed?.version ?? null,
		normalizedVersion: parsed?.version ?? null,
		releaseTag: tagCandidate,
		channel,
		commitSha,
		imageRepository: NOTPLOY_IMAGE,
		imageDigest,
		buildDate,
		installationType,
		edition,
		development: isDevelopment,
		warnings,
	};
};
