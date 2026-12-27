import semver from "semver";
import { execAsync } from "../../utils/process/execAsync";
import { checkReleaseAssets } from "./catalog";
import { fetchReleaseCatalog } from "./catalog";
import {
	getNotployImageTag,
	NOTPLOY_IMAGE,
	normalizeVersion,
	toReleaseTag,
} from "./version";

/**
 * Backward-compatible update status API consumed by the SDK, CLI and desktop
 * clients. It stays stable-only; the channel-aware catalog lives in the new
 * update service modules.
 */

export type UpdateStatus =
	| "up_to_date"
	| "release_detected"
	| "waiting_for_assets"
	| "ready"
	| "downloading"
	| "installing"
	| "completed"
	| "failed";

export const UPDATE_PENDING_STATUSES: UpdateStatus[] = [
	"release_detected",
	"waiting_for_assets",
	"ready",
	"downloading",
	"installing",
];

export const UPDATE_INSTALLABLE_STATUS: UpdateStatus = "ready";

export interface IUpdateData {
	latestVersion: string | null;
	updateAvailable: boolean;
}

export const DEFAULT_UPDATE_DATA: IUpdateData = {
	latestVersion: null,
	updateAvailable: false,
};

export interface IUpdateStatusData extends IUpdateData {
	currentVersion: string;
	latestNormalizedVersion: string | null;
	status: UpdateStatus;
	assetsReady: boolean;
	missingAssets: string[];
	releaseUrl: string | null;
	publishedAt: string | null;
	checkedAt: string;
}

export const computeUpdateStatus = ({
	currentVersion,
	latestVersion,
	assetsReady,
}: {
	currentVersion: string;
	latestVersion: string | null;
	assetsReady?: boolean;
}): UpdateStatus => {
	if (!latestVersion) return "up_to_date";
	const current = semver.parse(currentVersion);
	const latest = semver.parse(latestVersion);
	if (!current || !latest || !semver.gt(latest, current)) {
		return "up_to_date";
	}
	if (assetsReady === undefined) return "release_detected";
	return assetsReady ? "ready" : "waiting_for_assets";
};

export const getUpdateStatus = async (
	currentVersion: string,
	channel: string = getNotployImageTag(),
): Promise<IUpdateStatusData> => {
	const checkedAt = new Date().toISOString();
	const normalizedCurrent = normalizeVersion(currentVersion) ?? currentVersion;
	const base: IUpdateStatusData = {
		currentVersion: normalizedCurrent,
		latestVersion: null,
		latestNormalizedVersion: null,
		updateAvailable: false,
		status: "up_to_date",
		assetsReady: false,
		missingAssets: [],
		releaseUrl: null,
		publishedAt: null,
		checkedAt,
	};
	// `canary` and `feature` installations change too often to be updated from a
	// dashboard, and docker-publish.yml does not publish those tags.
	if (["canary", "feature"].includes(channel)) {
		return base;
	}
	const current = semver.parse(normalizedCurrent);
	if (!current) return base;

	const snapshot = await fetchReleaseCatalog();
	const stable = snapshot.releases
		.filter((release) => release.channel === "stable" && !release.prerelease)
		.filter((release) => semver.valid(release.version))
		.sort((a, b) => semver.rcompare(a.version, b.version));
	const latestRelease = stable[0];
	if (!latestRelease) return base;

	const assetCheck = checkReleaseAssets(latestRelease.assets);
	const status = computeUpdateStatus({
		currentVersion: current.version,
		latestVersion: latestRelease.version,
		assetsReady: assetCheck.available,
	});
	return {
		currentVersion: current.version,
		latestVersion: latestRelease.tag,
		latestNormalizedVersion: latestRelease.version,
		updateAvailable: status !== "up_to_date",
		status,
		assetsReady: assetCheck.available,
		missingAssets: assetCheck.missing,
		releaseUrl: latestRelease.releaseUrl,
		publishedAt: latestRelease.publishedAt,
		checkedAt,
	};
};

export const getUpdateData = async (
	currentVersion: string,
	channel: string = getNotployImageTag(),
): Promise<IUpdateData> => {
	const status = await getUpdateStatus(currentVersion, channel);
	return {
		latestVersion: status.latestVersion,
		updateAvailable: status.updateAvailable,
	};
};

export const isUpdateInstallable = (status: IUpdateStatusData) =>
	status.status === UPDATE_INSTALLABLE_STATUS;

const IMAGE_TAG_REGEX = /^v\d+\.\d+\.\d+(?:-(?:alpha|beta|rc)\.\d+)?$/;

/**
 * Legacy Swarm updater kept for compatibility with existing callers. New code
 * goes through the durable Update Manager executor. Both roles move together
 * and the image is pulled first so a registry failure leaves the stack intact.
 */
export const updateNotployServices = async (rawTag: string): Promise<void> => {
	const tag = toReleaseTag(rawTag);
	if (!IMAGE_TAG_REGEX.test(tag)) {
		throw new Error(`Refusing to update to an invalid image tag: ${tag}`);
	}
	const image = `${NOTPLOY_IMAGE}:${tag}`;
	await execAsync(`docker pull ${image}`);
	const services: string[] = [];
	for (const name of ["notploy-api", "notploy"]) {
		try {
			await execAsync(`docker service inspect ${name}`);
			services.push(name);
		} catch {
			// Compose install or role not created yet: skip this service.
		}
	}
	if (services.length === 0) {
		throw new Error(
			"No Notploy Swarm services found. Use install.sh update or make update for this installation.",
		);
	}
	for (const service of services) {
		await execAsync(
			`docker service update --force --image ${image} --env-add RELEASE_TAG=${tag} ${service}`,
		);
	}
};
