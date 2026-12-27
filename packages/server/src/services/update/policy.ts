import { channelAccepts } from "./channels";
import { UpdateManagerError } from "./errors";
import type {
	ReleaseChannel,
	UpdateErrorCode,
	UpdateErrorCode as ErrorCode,
	UpdatePreferences,
} from "./types";
import {
	isMajorTransition,
	isNewerVersion,
	isSameVersion,
	parseReleaseTag,
} from "./version";

export interface ReleaseLike {
	tag: string;
	version: string;
	channel: ReleaseChannel;
	prerelease: boolean;
}

export interface EligibilityInput {
	release: ReleaseLike;
	currentVersion: string | null;
	channel: ReleaseChannel;
	pinnedVersion: string | null;
	overridePin?: boolean;
	artifactReady?: boolean;
	imageAvailable?: boolean | null;
	architectureSupported?: boolean | null;
	installationType?: "swarm" | "compose" | "source" | "unknown";
	assetAvailable?: boolean;
}

export interface EligibilityResult {
	eligible: boolean;
	status:
		| "ready"
		| "publishing"
		| "unavailable"
		| "incompatible"
		| "unverified"
		| "withdrawn"
		| "current"
		| "pinned";
	blockers: ErrorCode[];
	warnings: string[];
	majorTransition: boolean;
	downgradeBlocked: boolean;
}

/**
 * Centralized installation eligibility. The frontend, API and CLI all call
 * this rule instead of rebuilding it in React.
 */
export const evaluateReleaseEligibility = (
	input: EligibilityInput,
): EligibilityResult => {
	const {
		release,
		currentVersion,
		channel,
		pinnedVersion,
		overridePin = false,
		artifactReady = false,
		imageAvailable,
		architectureSupported,
		installationType = "unknown",
		assetAvailable,
	} = input;
	const blockers: ErrorCode[] = [];
	const warnings: string[] = [];

	if (!parseReleaseTag(release.tag)) {
		return {
			eligible: false,
			status: "unavailable",
			blockers: ["UPDATE_RELEASE_NOT_FOUND"],
			warnings,
			majorTransition: false,
			downgradeBlocked: false,
		};
	}

	const same = currentVersion ? isSameVersion(release.version, currentVersion) : false;
	if (same) {
		return {
			eligible: false,
			status: "current",
			blockers: [],
			warnings,
			majorTransition: false,
			downgradeBlocked: false,
		};
	}

	const downgradeBlocked =
		Boolean(currentVersion) &&
		!isNewerVersion(release.version, currentVersion as string);
	if (downgradeBlocked) {
		blockers.push("UPDATE_DOWNGRADE_BLOCKED");
	}

	if (!channelAccepts(channel, release)) {
		blockers.push("UPDATE_CHANNEL_MISMATCH");
	}

	const pinned =
		Boolean(pinnedVersion) &&
		!isSameVersion(release.version, pinnedVersion as string) &&
		Boolean(currentVersion) &&
		isNewerVersion(release.version, currentVersion as string);
	if (pinned && !overridePin) {
		blockers.push("UPDATE_VERSION_PINNED");
		warnings.push(
			"This installation is pinned to a specific version. Unpin the version or explicitly override the pin to install another release.",
		);
	}

	if (installationType === "source") {
		blockers.push("UPDATE_UNSUPPORTED_INSTALLATION");
		warnings.push(
			"Source installations are updated manually. Follow the documented upgrade instructions.",
		);
	} else if (installationType === "compose") {
		blockers.push("UPDATE_UNSUPPORTED_INSTALLATION");
		warnings.push(
			"Docker Compose installations cannot be updated automatically from the dashboard. Follow the guided Compose update procedure.",
		);
	} else if (installationType === "unknown") {
		blockers.push("UPDATE_UNSUPPORTED_INSTALLATION");
	} else if (installationType === "swarm") {
		// Supported automated path.
	}

	if (assetAvailable === false) {
		blockers.push("UPDATE_RELEASE_NOT_READY");
	}
	if (imageAvailable === false) {
		blockers.push("UPDATE_ARTIFACT_UNAVAILABLE");
	}
	if (imageAvailable === null || imageAvailable === undefined) {
		blockers.push("UPDATE_ARTIFACT_UNAVAILABLE");
	}
	if (architectureSupported === false) {
		blockers.push("UPDATE_RELEASE_INCOMPATIBLE");
	}
	if (!artifactReady && imageAvailable !== false) {
		blockers.push("UPDATE_RELEASE_NOT_READY");
	}

	const majorTransition =
		Boolean(currentVersion) &&
		isMajorTransition(currentVersion as string, release.version);
	if (majorTransition) {
		warnings.push(
			"This is a major version transition. Review breaking changes before installing.",
		);
	}

	const uniqueBlockers = [...new Set(blockers)];
	const eligible = uniqueBlockers.length === 0;

	let status: EligibilityResult["status"] = "ready";
	if (!eligible) {
		if (uniqueBlockers.includes("UPDATE_DOWNGRADE_BLOCKED")) status = "withdrawn";
		else if (uniqueBlockers.includes("UPDATE_VERSION_PINNED")) status = "pinned";
		else if (uniqueBlockers.includes("UPDATE_CHANNEL_MISMATCH"))
			status = "incompatible";
		else if (
			uniqueBlockers.includes("UPDATE_ARTIFACT_UNAVAILABLE") &&
			imageAvailable === false
		)
			status = "publishing";
		else if (uniqueBlockers.includes("UPDATE_RELEASE_INCOMPATIBLE"))
			status = "incompatible";
		else if (
			uniqueBlockers.includes("UPDATE_ARTIFACT_UNAVAILABLE") ||
			uniqueBlockers.includes("UPDATE_RELEASE_NOT_READY")
		)
			status = "unverified";
		else status = "incompatible";
	}

	return {
		eligible,
		status,
		blockers: uniqueBlockers,
		warnings,
		majorTransition,
		downgradeBlocked,
	};
};

/** Throws a structured UpdateManagerError when a release cannot be installed. */
export const assertReleaseInstallable = (input: EligibilityInput): void => {
	const result = evaluateReleaseEligibility(input);
	if (result.eligible) return;
	const code = result.blockers[0] ?? "UPDATE_RELEASE_NOT_READY";
	const messages: Record<UpdateErrorCode, string> = {
		UPDATE_SELF_ONLY:
			"Update management is only available on Notploy Self installations.",
		UPDATE_PERMISSION_DENIED:
			"Instance administrator privileges are required.",
		UPDATE_ALREADY_RUNNING:
			"Another platform update operation is already running.",
		UPDATE_RELEASE_NOT_FOUND: "The selected release does not exist.",
		UPDATE_RELEASE_NOT_READY:
			"The selected release is not ready to install (artifacts are still being published).",
		UPDATE_RELEASE_INCOMPATIBLE:
			"The selected release is not compatible with this installation.",
		UPDATE_ARTIFACT_UNAVAILABLE:
			"The container image for the selected release is not available.",
		UPDATE_ARTIFACT_CHANGED:
			"The container image changed after preflight; refusing to install an unverified artifact.",
		UPDATE_CHANNEL_MISMATCH:
			"The selected release is not allowed by the configured release channel.",
		UPDATE_VERSION_PINNED:
			"This installation is pinned to another version. Unpin or explicitly override the pin.",
		UPDATE_DOWNGRADE_BLOCKED:
			"Automatic downgrades are blocked. Use a dedicated recovery procedure.",
		UPDATE_PREFLIGHT_FAILED: "Preflight checks failed.",
		UPDATE_BACKUP_FAILED: "The pre-update backup failed.",
		UPDATE_MIGRATION_FAILED: "Database migration failed.",
		UPDATE_HEALTHCHECK_FAILED: "Health verification failed after the update.",
		UPDATE_RECOVERY_REQUIRED:
			"The update was interrupted and requires recovery assessment.",
		UPDATE_PARTIAL_UPDATE:
			"Only part of the Notploy services were updated. Manual assessment is required.",
		UPDATE_UNSUPPORTED_INSTALLATION:
			"This installation type does not support automated updates from the dashboard.",
		UPDATE_CATALOG_UNAVAILABLE:
			"The release catalog is unavailable and no cached data is available.",
		UPDATE_RELEASE_MANIFEST_INVALID:
			"The release manifest is invalid or inconsistent with the release.",
		UPDATE_EXECUTOR_UNAVAILABLE:
			"The independent update executor could not be dispatched.",
		UPDATE_UNSAFE_INPUT: "The update input is invalid or unsafe.",
	};
	throw new UpdateManagerError(code, messages[code], {
		blockers: result.blockers,
		warnings: result.warnings,
		status: result.status,
	});
};

export const isPinnedBlocking = (
	preferences: Pick<UpdatePreferences, "pinnedVersion">,
	targetVersion: string,
	currentVersion: string | null,
): boolean => {
	if (!preferences.pinnedVersion) return false;
	if (isSameVersion(preferences.pinnedVersion, targetVersion)) return false;
	return Boolean(
		currentVersion && isNewerVersion(targetVersion, currentVersion),
	);
};
