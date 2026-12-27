import semver from "semver";
import {
	checkReleaseArtifacts,
	type ReleaseArtifactReport,
} from "./artifacts";
import {
	fetchReleaseCatalog,
	type CatalogRelease,
	type ReleaseCatalogSnapshot,
} from "./catalog";
import { channelAccepts, RELEASE_CHANNELS, selectChannelCandidate } from "./channels";
import { UpdateManagerError } from "./errors";
import { resolveInstalledVersion } from "./installed";
import {
	getActiveUpdateOperation,
	getUpdatePreferences,
	recordUpdateCheck,
	updateUpdatePreferences,
	type UpdatePreferencesPatch,
} from "./operations";
import { evaluateReleaseEligibility, type EligibilityResult } from "./policy";
import { resolveTargetRelease } from "./preflight";
import { getRecoveryOptions } from "./recovery";
import type {
	InstalledVersion,
	PlatformRelease,
	ReleaseInstallability,
	UpdatePreferences,
	UpdateRecoveryOption,
} from "./types";
import { isSameVersion, parseReleaseTag } from "./version";
import { getUpdateOperationById, listUpdateOperationEvents } from "./operations";

export interface ClientRelease extends PlatformRelease {
	eligibility: EligibilityResult;
	artifact: {
		checked: boolean;
		ready: boolean;
		imageAvailable: boolean | null;
		imageDigest: string | null;
		architectures: string[];
		architectureSupported: boolean | null;
		manifestStatus: "present" | "missing" | "invalid";
		missingAssets: string[];
		error: string | null;
		signature: "not_verified";
	} | null;
	status: ReleaseInstallability;
	metadataConsistent: boolean;
}

const evaluateFor = (
	release: CatalogRelease,
	installed: InstalledVersion,
	preferences: UpdatePreferences,
	artifact: ReleaseArtifactReport | null,
	overridePin = false,
): EligibilityResult =>
	evaluateReleaseEligibility({
		release: {
			tag: release.tag,
			version: release.version,
			channel: release.channel,
			prerelease: release.prerelease,
		},
		currentVersion: installed.normalizedVersion,
		channel: preferences.channel,
		pinnedVersion: preferences.pinnedVersion,
		overridePin,
		artifactReady: artifact ? artifact.ready : undefined,
		imageAvailable: artifact ? artifact.imageAvailable : undefined,
		architectureSupported: artifact ? artifact.architectureSupported : undefined,
		installationType: installed.installationType,
		assetAvailable: artifact
			? artifact.assets.available
			: release.assets.some((asset) => asset.name === "install.sh"),
	});

const statusFromEligibility = (
	release: CatalogRelease,
	installed: InstalledVersion,
	eligibility: EligibilityResult,
): ReleaseInstallability => {
	if (
		installed.normalizedVersion &&
		isSameVersion(release.version, installed.normalizedVersion)
	) {
		return "current";
	}
	if (eligibility.eligible) return "ready";
	if (eligibility.blockers.includes("UPDATE_VERSION_PINNED")) return "pinned";
	if (eligibility.blockers.includes("UPDATE_DOWNGRADE_BLOCKED")) return "withdrawn";
	if (eligibility.blockers.includes("UPDATE_CHANNEL_MISMATCH")) return "incompatible";
	if (eligibility.blockers.includes("UPDATE_ARTIFACT_UNAVAILABLE")) {
		return eligibility.status === "publishing" ? "publishing" : "unverified";
	}
	if (eligibility.blockers.includes("UPDATE_RELEASE_NOT_READY")) return "publishing";
	if (eligibility.blockers.includes("UPDATE_RELEASE_INCOMPATIBLE")) return "incompatible";
	return "unverified";
};

const toClientRelease = (
	release: CatalogRelease,
	installed: InstalledVersion,
	preferences: UpdatePreferences,
	artifact: ReleaseArtifactReport | null,
): ClientRelease => {
	const eligibility = evaluateFor(release, installed, preferences, artifact);
	return {
		tag: release.tag,
		version: release.version,
		channel: release.channel,
		prerelease: release.prerelease,
		metadataConsistent: release.metadataConsistent,
		title: release.title,
		publishedAt: release.publishedAt,
		releaseUrl: release.releaseUrl,
		releaseNotes: release.releaseNotes,
		assets: release.assets,
		imageRepository: release.imageRepository,
		imageTag: release.imageTag,
		imageAvailable: artifact ? artifact.imageAvailable : null,
		imageDigest: artifact ? artifact.imageDigest : null,
		compatibility: {
			installationType: installed.installationType,
			channelEligible: channelAccepts(preferences.channel, release),
			downgradeBlocked: eligibility.downgradeBlocked,
			majorTransition: eligibility.majorTransition,
			pinned: eligibility.blockers.includes("UPDATE_VERSION_PINNED"),
			artifactVerified: artifact?.ready ?? false,
			manifest: artifact?.manifestStatus === "present" ? "present" : "missing",
			warnings: eligibility.warnings,
			blockers: eligibility.blockers,
		},
		installationStatus: statusFromEligibility(release, installed, eligibility),
		status: statusFromEligibility(release, installed, eligibility),
		eligibility,
		artifact: artifact
			? {
					checked: true,
					ready: artifact.ready,
					imageAvailable: artifact.imageAvailable,
					imageDigest: artifact.imageDigest,
					architectures: artifact.architectures,
					architectureSupported: artifact.architectureSupported,
					manifestStatus: artifact.manifestStatus,
					missingAssets: artifact.assets.missing,
					error: artifact.error,
					signature: "not_verified",
				}
			: null,
	};
};

const catalogStatus = (
	snapshot: ReleaseCatalogSnapshot,
): "ok" | "stale" | "error" => {
	if (!snapshot.error) return "ok";
	return snapshot.releases.length > 0 ? "stale" : "error";
};

export interface UpdatesOverview {
	installed: InstalledVersion;
	preferences: UpdatePreferences;
	channels: typeof RELEASE_CHANNELS;
	latestEligible: ClientRelease | null;
	candidateTag: string | null;
	updateAvailable: boolean;
	aheadOfChannel: boolean;
	pinnedBlocked: boolean;
	activeOperation: Awaited<ReturnType<typeof getActiveUpdateOperation>>;
	lastOperation: Awaited<ReturnType<typeof listLatestOperation>>;
	catalog: {
		status: "ok" | "stale" | "error";
		error: string | null;
		fetchedAt: string | null;
		lastSuccessfulCheckAt: string | null;
	};
}

const listLatestOperation = async () => {
	const { listUpdateHistory } = await import("./operations");
	const rows = await listUpdateHistory(1);
	return rows[0] ?? null;
};

export const getUpdatesOverview = async (options: {
	packageVersion?: string | null;
	refresh?: boolean;
	preferences?: UpdatePreferences;
	installed?: InstalledVersion;
} = {}): Promise<UpdatesOverview> => {
	const preferences = options.preferences ?? (await getUpdatePreferences());
	const installed =
		options.installed ??
		(await resolveInstalledVersion({ packageVersion: options.packageVersion }));
	const snapshot = await fetchReleaseCatalog({ refresh: options.refresh });
	if (options.refresh) {
		await recordUpdateCheck(!snapshot.error);
	}
	const refreshedPreferences =
		options.refresh && !preferences.lastSuccessfulCheckAt
			? await getUpdatePreferences()
			: preferences;

	const candidate = selectChannelCandidate(
		snapshot.releases,
		refreshedPreferences.channel,
		installed.normalizedVersion,
	);
	let latestEligible: ClientRelease | null = null;
	let updateAvailable = false;
	let pinnedBlocked = false;
	if (candidate) {
		const artifact = await checkReleaseArtifacts(candidate.release);
		latestEligible = toClientRelease(
			candidate.release,
			installed,
			refreshedPreferences,
			artifact,
		);
		updateAvailable = candidate.updateAvailable && latestEligible.eligibility.eligible;
		pinnedBlocked =
			candidate.updateAvailable &&
			latestEligible.eligibility.blockers.includes("UPDATE_VERSION_PINNED");
	}
	const [activeOperation, lastOperation] = await Promise.all([
		getActiveUpdateOperation(),
		listLatestOperation(),
	]);
	return {
		installed,
		preferences: refreshedPreferences,
		channels: RELEASE_CHANNELS,
		latestEligible,
		candidateTag: candidate?.release.tag ?? null,
		updateAvailable,
		aheadOfChannel: candidate?.aheadOfChannel ?? false,
		pinnedBlocked,
		activeOperation,
		lastOperation,
		catalog: {
			status: catalogStatus(snapshot),
			error: snapshot.error,
			fetchedAt: snapshot.fetchedAt
				? new Date(snapshot.fetchedAt).toISOString()
				: null,
			lastSuccessfulCheckAt: snapshot.lastSuccessfulFetchAt
				? new Date(snapshot.lastSuccessfulFetchAt).toISOString()
				: null,
		},
	};
};

export type ReleaseFilter =
	| "eligible"
	| "all"
	| "stable"
	| "candidate"
	| "beta"
	| "alpha";

export interface ListReleasesInput {
	filter?: ReleaseFilter;
	page?: number;
	pageSize?: number;
	packageVersion?: string | null;
	refresh?: boolean;
	checkArtifacts?: boolean;
}

export const listReleasesForClient = async (input: ListReleasesInput = {}) => {
	const preferences = await getUpdatePreferences();
	const installed = await resolveInstalledVersion({
		packageVersion: input.packageVersion,
	});
	const snapshot = await fetchReleaseCatalog({ refresh: input.refresh });
	if (input.refresh) await recordUpdateCheck(!snapshot.error);
	const filter = input.filter ?? "eligible";
	const pageSize = Math.min(Math.max(input.pageSize ?? 10, 1), 25);
	const page = Math.min(Math.max(input.page ?? 1, 1), 100);

	const filtered = snapshot.releases
		.filter((release) => {
			if (filter === "all") return true;
			if (filter === "eligible")
				return channelAccepts(preferences.channel, release);
			return release.channel === filter;
		})
		.sort((a, b) => {
			const left = semver.parse(a.version);
			const right = semver.parse(b.version);
			if (!left || !right) return 0;
			return semver.rcompare(left, right);
		});

	const total = filtered.length;
	const start = (page - 1) * pageSize;
	const pageReleases = filtered.slice(start, start + pageSize);

	// Bounded lazy artifact checks: only the newest candidate rows that could be
	// installed are checked against the registry. Historical rows stay
	// unverified instead of fanning out one request per release.
	const artifactLimit = input.checkArtifacts === false ? 0 : 5;
	const checkTargets = pageReleases
		.filter((release) => {
			if (
				installed.normalizedVersion &&
				isSameVersion(release.version, installed.normalizedVersion)
			) {
				return false;
			}
			if (!channelAccepts(preferences.channel, release)) return false;
			const parsedRelease = semver.parse(release.version);
			const parsedInstalled = installed.normalizedVersion
				? semver.parse(installed.normalizedVersion)
				: null;
			if (
				parsedRelease &&
				parsedInstalled &&
				semver.lte(parsedRelease, parsedInstalled)
			) {
				return false;
			}
			return true;
		})
		.slice(0, artifactLimit);

	const artifactsByTag = new Map<string, ReleaseArtifactReport>();
	await Promise.all(
		checkTargets.map(async (release) => {
			artifactsByTag.set(release.tag, await checkReleaseArtifacts(release));
		}),
	);

	const releases = pageReleases.map((release) =>
		toClientRelease(
			release,
			installed,
			preferences,
			artifactsByTag.get(release.tag) ?? null,
		),
	);
	return {
		releases,
		page,
		pageSize,
		total,
		hasMore: start + pageReleases.length < total,
		filter,
		channel: preferences.channel,
		catalog: {
			status: catalogStatus(snapshot),
			error: snapshot.error,
			fetchedAt: snapshot.fetchedAt
				? new Date(snapshot.fetchedAt).toISOString()
				: null,
		},
		installed,
		preferences,
	};
};

export const getReleaseForClient = async (
	targetTag: string,
	options: {
		packageVersion?: string | null;
		refreshArtifacts?: boolean;
		overridePin?: boolean;
	} = {},
) => {
	const target = await resolveTargetRelease(targetTag, {
		packageVersion: options.packageVersion,
		refreshArtifacts: options.refreshArtifacts,
	});
	const client = toClientRelease(
		target.release,
		target.installed,
		target.preferences,
		target.artifacts,
	);
	if (options.overridePin) {
		const eligibility = evaluateFor(
			target.release,
			target.installed,
			target.preferences,
			target.artifacts,
			true,
		);
		client.eligibility = eligibility;
		client.status = statusFromEligibility(
			target.release,
			target.installed,
			eligibility,
		);
		client.installationStatus = client.status;
	}
	return {
		release: client,
		artifact: target.artifacts,
		installed: target.installed,
		preferences: target.preferences,
	};
};

export const updatePreferencesFromApi = async (
	patch: UpdatePreferencesPatch,
	options: { packageVersion?: string | null } = {},
) => {
	if (patch.channel && !["stable", "candidate", "beta", "alpha"].includes(patch.channel)) {
		throw new UpdateManagerError("UPDATE_UNSAFE_INPUT", "Unsupported release channel.");
	}
	if (patch.automaticUpdatesEnabled === true) {
		throw new UpdateManagerError(
			"UPDATE_UNSAFE_INPUT",
			"Automatic platform upgrades are not supported. Use manual updates after reviewing compatibility.",
		);
	}
	if (patch.pinnedVersion && patch.pinnedVersion !== null) {
		const parsed = parseReleaseTag(patch.pinnedVersion);
		if (!parsed) {
			throw new UpdateManagerError(
				"UPDATE_UNSAFE_INPUT",
				"Cannot pin an invalid version.",
			);
		}
		const snapshot = await fetchReleaseCatalog();
		const exists = snapshot.releases.some((release) => release.tag === parsed.tag);
		if (!exists) {
			throw new UpdateManagerError(
				"UPDATE_RELEASE_NOT_FOUND",
				`Release '${patch.pinnedVersion}' does not exist in the official catalog.`,
			);
		}
	}
	const preferences = await updateUpdatePreferences(patch);
	return {
		preferences,
		overview: await getUpdatesOverview({
			packageVersion: options.packageVersion,
			preferences,
		}),
	};
};

export const pinVersion = async (
	version: string,
	options: { packageVersion?: string | null } = {},
) => {
	const parsed = parseReleaseTag(version);
	if (!parsed) {
		throw new UpdateManagerError(
			"UPDATE_UNSAFE_INPUT",
			"Cannot pin an invalid version.",
		);
	}
	const snapshot = await fetchReleaseCatalog();
	const release = snapshot.releases.find((item) => item.tag === parsed.tag);
	if (!release) {
		throw new UpdateManagerError(
			"UPDATE_RELEASE_NOT_FOUND",
			`Release '${version}' does not exist in the official catalog.`,
		);
	}
	const preferences = await updateUpdatePreferences({ pinnedVersion: release.tag });
	return {
		preferences,
		overview: await getUpdatesOverview({
			packageVersion: options.packageVersion,
			preferences,
		}),
	};
};

export const unpinVersion = async (
	options: { packageVersion?: string | null } = {},
) => {
	const preferences = await updateUpdatePreferences({ pinnedVersion: null });
	return {
		preferences,
		overview: await getUpdatesOverview({
			packageVersion: options.packageVersion,
			preferences,
		}),
	};
};

export const serializeOperation = (
	operation: NonNullable<Awaited<ReturnType<typeof getUpdateOperationById>>>,
) => ({
	id: operation.id,
	sourceVersion: operation.sourceVersion,
	targetVersion: operation.targetVersion,
	sourceImageDigest: operation.sourceImageDigest,
	targetImageDigest: operation.targetImageDigest,
	targetCommitSha: operation.targetCommitSha,
	channel: operation.channel,
	installationType: operation.installationType,
	status: operation.status,
	currentStage: operation.currentStage,
	progress: operation.progress,
	requestedBy: operation.requestedBy,
	backupId: operation.backupId,
	idempotencyKey: operation.idempotencyKey,
	executionOwner: operation.executionOwner,
	leaseUntil: operation.leaseUntil,
	errorCode: operation.errorCode,
	errorMessage: operation.errorMessage,
	startedAt: operation.startedAt,
	completedAt: operation.completedAt,
	createdAt: operation.createdAt,
	updatedAt: operation.updatedAt,
});

export const getOperationWithEvents = async (id: string) => {
	const operation = await getUpdateOperationById(id);
	if (!operation) {
		throw new UpdateManagerError(
			"UPDATE_RELEASE_NOT_FOUND",
			"Update operation not found.",
		);
	}
	const events = await listUpdateOperationEvents(id);
	return { operation: serializeOperation(operation), events };
};

export const getRecoveryAssessment = async (options: {
	packageVersion?: string | null;
	operationId?: string | null;
} = {}): Promise<{
	options: UpdateRecoveryOption[];
	operation: ReturnType<typeof serializeOperation> | null;
}> => {
	const installed = await resolveInstalledVersion({
		packageVersion: options.packageVersion,
	});
	let operation = null;
	if (options.operationId) {
		operation = await getUpdateOperationById(options.operationId);
		if (!operation) {
			throw new UpdateManagerError(
				"UPDATE_RELEASE_NOT_FOUND",
				"Update operation not found.",
			);
		}
	} else {
		const rows = await (await import("./operations")).listUpdateHistory(1);
		operation = rows[0] ?? null;
	}
	let manifestMigration: "required" | "not_required" | "unknown" = "unknown";
	if (operation) {
		const snapshot = await fetchReleaseCatalog();
		const release = snapshot.releases.find(
			(item) => item.version === operation.targetVersion,
		);
		if (release) {
			const artifact = await checkReleaseArtifacts(release);
			manifestMigration = artifact.manifest?.migrationRequirements ?? "unknown";
		}
	}
	const optionsList = getRecoveryOptions({
		installationType: installed.installationType,
		architectureSupported: null,
		majorTransition: false,
		prerelease: installed.channel !== null && installed.channel !== "stable",
		hasBackup: Boolean(operation?.backupId),
		sourceDigest: operation?.sourceImageDigest ?? installed.imageDigest ?? null,
		manifestMigration,
	});
	return {
		options: optionsList,
		operation: operation ? serializeOperation(operation) : null,
	};
};
