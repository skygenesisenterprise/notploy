import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import { db } from "../../db";
import { execAsync } from "../../utils/process/execAsync";
import {
	checkReleaseArtifacts,
	type ReleaseArtifactReport,
} from "./artifacts";
import {
	fetchReleaseCatalog,
	type CatalogRelease,
	type ReleaseCatalogSnapshot,
} from "./catalog";
import { UpdateManagerError } from "./errors";
import { resolveInstalledVersion } from "./installed";
import { getActiveUpdateOperation, getUpdatePreferences } from "./operations";
import { evaluateReleaseEligibility } from "./policy";
import type {
	InstalledVersion,
	PreflightCheck,
	UpdatePlan,
	UpdatePreferences,
} from "./types";
import { isMajorTransition, NOTPLOY_IMAGE, parseReleaseTag } from "./version";

export const PLAN_TTL_MS = 10 * 60 * 1000;

export interface PlanOptions {
	packageVersion?: string | null;
	targetTag: string;
	overridePin?: boolean;
	refreshArtifacts?: boolean;
	installed?: InstalledVersion;
	preferences?: UpdatePreferences;
	catalog?: ReleaseCatalogSnapshot;
}

export interface ResolvedTarget {
	release: CatalogRelease;
	artifacts: ReleaseArtifactReport;
	installed: InstalledVersion;
	preferences: UpdatePreferences;
	catalog: ReleaseCatalogSnapshot;
}

export const findCatalogRelease = (
	catalog: ReleaseCatalogSnapshot,
	targetTag: string,
): CatalogRelease | null => {
	const parsed = parseReleaseTag(targetTag);
	if (!parsed) return null;
	return (
		catalog.releases.find((release) => release.tag === parsed.tag) ?? null
	);
};

export const resolveTargetRelease = async (
	targetTag: string,
	options: {
		packageVersion?: string | null;
		refreshArtifacts?: boolean;
		installed?: InstalledVersion;
		preferences?: UpdatePreferences;
		catalog?: ReleaseCatalogSnapshot;
	} = {},
): Promise<ResolvedTarget> => {
	const catalog = options.catalog ?? (await fetchReleaseCatalog());
	const release = findCatalogRelease(catalog, targetTag);
	if (!release) {
		throw new UpdateManagerError(
			"UPDATE_RELEASE_NOT_FOUND",
			`Release '${targetTag}' does not exist in the official Notploy catalog.`,
		);
	}
	const [artifacts, installed, preferences] = await Promise.all([
		checkReleaseArtifacts(release, { refresh: options.refreshArtifacts }),
		options.installed
			? Promise.resolve(options.installed)
			: resolveInstalledVersion({ packageVersion: options.packageVersion }),
		options.preferences
			? Promise.resolve(options.preferences)
			: getUpdatePreferences(),
	]);
	return { release, artifacts, installed, preferences, catalog };
};

const probeDocker = async (command: string): Promise<string | null> => {
	try {
		const { stdout } = await execAsync(command);
		return stdout.trim();
	} catch {
		return null;
	}
};

const detectManagedServices = async (): Promise<string[]> => {
	const services: string[] = [];
	for (const name of ["notploy", "notploy-api"]) {
		const result = await probeDocker(`docker service inspect ${name}`);
		if (result !== null) services.push(name);
	}
	return services;
};

export const runPreflightChecks = async (
	target: ResolvedTarget,
	options: { overridePin?: boolean; services?: string[] } = {},
): Promise<PreflightCheck[]> => {
	const { release, artifacts, installed, preferences } = target;
	const checks: PreflightCheck[] = [];
	const add = (
		id: string,
		label: string,
		outcome: PreflightCheck["outcome"],
		detail: string,
		blocking = true,
	) => {
		checks.push({ id, label, outcome, blocking, detail });
	};

	const eligibility = evaluateReleaseEligibility({
		release: {
			tag: release.tag,
			version: release.version,
			channel: release.channel,
			prerelease: release.prerelease,
		},
		currentVersion: installed.normalizedVersion,
		channel: preferences.channel,
		pinnedVersion: preferences.pinnedVersion,
		overridePin: options.overridePin,
		artifactReady: artifacts.ready,
		imageAvailable: artifacts.imageAvailable,
		architectureSupported: artifacts.architectureSupported,
		installationType: installed.installationType,
		assetAvailable: artifacts.assets.available,
	});

	const hasBlocker = (code: string) => eligibility.blockers.includes(code as never);

	// 1. Release existence / channel / policy
	add(
		"release_exists",
		"Release exists in the official catalog",
		"passed",
		`${release.tag} (${release.channel})`,
	);
	add(
		"release_channel",
		"Release is allowed by the configured channel",
		hasBlocker("UPDATE_CHANNEL_MISMATCH") ? "failed" : "passed",
		hasBlocker("UPDATE_CHANNEL_MISMATCH")
			? `The configured channel '${preferences.channel}' does not allow ${release.tag}.`
			: `Channel '${preferences.channel}' allows ${release.tag}.`,
	);
	add(
		"version_pin",
		"No version pin blocks this release",
		hasBlocker("UPDATE_VERSION_PINNED") ? "failed" : "passed",
		hasBlocker("UPDATE_VERSION_PINNED")
			? `The installation is pinned to ${preferences.pinnedVersion}. Unpin or explicitly override the pin.`
			: preferences.pinnedVersion
				? `Pinned to ${preferences.pinnedVersion} (not blocking this release).`
				: "No version pin is configured.",
	);
	add(
		"no_downgrade",
		"Target is newer than the installed version",
		hasBlocker("UPDATE_DOWNGRADE_BLOCKED") ? "failed" : "passed",
		hasBlocker("UPDATE_DOWNGRADE_BLOCKED")
			? `Installing ${release.tag} over ${installed.normalizedVersion ?? "unknown"} would be a downgrade.`
			: `${installed.normalizedVersion ?? "unknown"} → ${release.version}.`,
	);

	// 2. Artifacts
	add(
		"release_assets",
		"Required release assets are published",
		artifacts.assets.available ? "passed" : "failed",
		artifacts.assets.available
			? `Assets: ${artifacts.assets.assets.join(", ") || "none"}`
			: `Missing assets: ${artifacts.assets.missing.join(", ")}`,
	);
	if (artifacts.manifestStatus === "present") {
		add(
			"release_manifest",
			"Release manifest validates",
			"passed",
			"release-manifest.json is present and valid.",
		);
	} else if (artifacts.manifestStatus === "missing") {
		add(
			"release_manifest",
			"Release manifest validates",
			"warning",
			"Legacy release without release-manifest.json; compatibility fields are unknown.",
			false,
		);
	} else {
		add(
			"release_manifest",
			"Release manifest validates",
			"failed",
			"release-manifest.json is present but invalid or inconsistent.",
		);
	}
	if (artifacts.digestConflict) {
		add(
			"image_digest",
			"Image digest is verified",
			"failed",
			"Release manifest digest differs from the registry manifest digest.",
		);
	} else if (artifacts.imageDigestVerified) {
		add(
			"image_digest",
			"Image digest is verified",
			"passed",
			`${artifacts.imageDigest}`,
		);
	} else {
		add(
			"image_digest",
			"Image digest is verified",
			"unknown",
			"The immutable image digest could not be resolved.",
		);
	}
	add(
		"image_manifest",
		"Official image manifest is available",
		artifacts.imageAvailable === true
			? "passed"
			: artifacts.imageAvailable === false
				? "failed"
				: "unknown",
		artifacts.imageAvailable === true
			? artifacts.imageReference
			: (artifacts.error ??
				`Image ${artifacts.imageReference} is not published yet.`),
	);
	add(
		"image_architecture",
		"Image supports the host architecture",
		artifacts.architectureSupported === true
			? "passed"
			: artifacts.architectureSupported === false
				? "failed"
				: "unknown",
		artifacts.architectureSupported === true
			? `Host ${artifacts.hostArchitecture} supported (${artifacts.architectures.join(", ")}).`
			: `Could not confirm support for host architecture ${artifacts.hostArchitecture}.`,
	);

	// 3. Installation type / capabilities
	if (installed.installationType === "swarm") {
		add(
			"installation_type",
			"Installation type supports automated updates",
			"passed",
			"Docker Swarm installation.",
		);
	} else if (installed.installationType === "compose") {
		add(
			"installation_type",
			"Installation type supports automated updates",
			"failed",
			"Docker Compose installations require the guided Compose update procedure.",
		);
	} else if (installed.installationType === "source") {
		add(
			"installation_type",
			"Installation type supports automated updates",
			"failed",
			"Source installations are updated manually using the documented instructions.",
		);
	} else {
		add(
			"installation_type",
			"Installation type supports automated updates",
			"unknown",
			"The installation type could not be detected.",
		);
	}

	const dockerVersion = await probeDocker(
		"docker version --format '{{.Server.Version}}'",
	);
	add(
		"docker_engine",
		"Docker Engine is accessible",
		dockerVersion ? "passed" : "failed",
		dockerVersion
			? `Docker Engine ${dockerVersion}.`
			: "The Docker daemon could not be reached.",
	);

	if (installed.installationType === "swarm") {
		const swarmManager = await probeDocker(
			"docker info --format '{{.Swarm.ControlAvailable}}'",
		);
		add(
			"swarm_manager",
			"Swarm manager capability is available",
			swarmManager === "true" ? "passed" : "failed",
			swarmManager === "true"
				? "This node is a Swarm manager."
				: "This node cannot manage Swarm services.",
		);
		const services =
			options.services !== undefined
				? options.services
				: await detectManagedServices();
		add(
			"managed_services",
			"Notploy platform services are identifiable",
			services.length > 0 ? "passed" : "failed",
			services.length > 0
				? `Managed services: ${services.join(", ")}.`
				: "Neither notploy nor notploy-api Swarm services were found.",
		);
		if (services.length === 1) {
			add(
				"managed_services_subset",
				"Platform services completeness",
				"warning",
				`Only ${services[0]} was found; the other platform role is absent and will not be created.`,
				false,
			);
		}
	} else {
		add(
			"swarm_manager",
			"Swarm manager capability is available",
			"not_applicable",
			"Swarm is not used by this installation type.",
			false,
		);
		add(
			"managed_services",
			"Notploy platform services are identifiable",
			"not_applicable",
			"Platform Swarm services are not managed for this installation type.",
			false,
		);
	}

	// 4. Database reachability
	let databaseReachable = false;
	try {
		await db.execute(sql`SELECT 1`);
		databaseReachable = true;
	} catch {
		databaseReachable = false;
	}
	add(
		"postgres",
		"PostgreSQL is reachable",
		databaseReachable ? "passed" : "failed",
		databaseReachable
			? "Database answered SELECT 1."
			: "PostgreSQL did not answer the connectivity check.",
	);

	// 5. Concurrency
	const active = await getActiveUpdateOperation();
	add(
		"active_operation",
		"No conflicting update operation is running",
		active ? "failed" : "passed",
		active
			? `Operation ${active.id} is already ${active.status}.`
			: "No active update operation.",
	);

	// 6. Backup / migration / storage
	add(
		"backup",
		"Pre-update backup availability",
		preferences.backupBeforeUpdate ? "warning" : "warning",
		preferences.backupBeforeUpdate
			? "Backup before update is recommended, but no verified pre-update database backup is created automatically by this executor. Create and verify a backup before starting a release that includes database migrations."
			: "Pre-update backup is disabled in update preferences. Make sure you have an independent verified backup.",
		false,
	);
	add(
		"storage",
		"Required storage availability",
		"unknown",
		"Available disk space is not verified automatically by preflight; verify free space for the image and database before updating.",
		false,
	);

	if (eligibility.warnings.length > 0 && !hasBlocker("UPDATE_VERSION_PINNED")) {
		// Informational warnings are surfaced by the plan but do not add a
		// blocking check.
	}
	return checks;
};

export const buildUpdatePlan = async (
	options: PlanOptions,
): Promise<{ plan: UpdatePlan; target: ResolvedTarget }> => {
	const target = await resolveTargetRelease(options.targetTag, {
		packageVersion: options.packageVersion,
		refreshArtifacts: options.refreshArtifacts,
		installed: options.installed,
		preferences: options.preferences,
		catalog: options.catalog,
	});
	const preflight = await runPreflightChecks(target, {
		overridePin: options.overridePin,
	});
	const blocking = preflight.some(
		(check) =>
			check.blocking &&
			(check.outcome === "failed" || check.outcome === "unknown"),
	);
	const { release, artifacts, installed, preferences } = target;
	const parsed = parseReleaseTag(release.tag);
	const managedServices = await detectManagedServices().catch(() => []);
	const migrationRequirement = artifacts.manifest?.migrationRequirements ?? "unknown";
	const createdAt = new Date();
	const expiresAt = new Date(createdAt.getTime() + PLAN_TTL_MS);
	const planId = createHash("sha256")
		.update(
			[
				installed.normalizedVersion ?? "unknown",
				release.tag,
				release.version,
				artifacts.imageDigest ?? "no-digest",
				installed.installationType,
				preferences.channel,
				preferences.pinnedVersion ?? "unpinned",
				migrationRequirement,
			].join("|"),
		)
		.digest("hex")
		.slice(0, 32);

	const plan: UpdatePlan = {
		planId,
		createdAt: createdAt.toISOString(),
		expiresAt: expiresAt.toISOString(),
		sourceVersion: installed.normalizedVersion,
		targetVersion: release.version,
		targetTag: release.tag,
		sourceImageDigest: installed.imageDigest,
		targetImageDigest: artifacts.imageDigest,
		installationType: installed.installationType,
		channel: preferences.channel,
		managedServices:
			managedServices.length > 0
				? managedServices
				: installed.installationType === "swarm"
					? ["notploy", "notploy-api"]
					: [],
		restartExpected: true,
		databaseMigrations: migrationRequirement,
		backupRequired: preferences.backupBeforeUpdate,
		recoveryOptions: [],
		preflight,
		blocking,
	};
	plan.recoveryOptions = (await import("./recovery")).getRecoveryOptionSummaries(
		{
			installationType: installed.installationType,
			architectureSupported: artifacts.architectureSupported,
			majorTransition: Boolean(
				installed.normalizedVersion &&
					isMajorTransition(installed.normalizedVersion, release.version),
			),
			prerelease: parsed?.prerelease ?? false,
			hasBackup: false,
			sourceDigest: installed.imageDigest,
			manifestMigration: migrationRequirement,
		},
	).map((option) => option.id);
	return { plan, target };
};

export const assertPlanStillValid = (
	plan: UpdatePlan,
	options: { targetTag: string; sourceVersion: string | null; targetImageDigest: string | null; installationType: string },
): void => {
	const now = Date.now();
	if (new Date(plan.expiresAt).getTime() < now) {
		throw new UpdateManagerError(
			"UPDATE_PREFLIGHT_FAILED",
			"The update plan expired. Review the update again before starting.",
		);
	}
	if (
		plan.targetTag !== options.targetTag ||
		plan.sourceVersion !== options.sourceVersion ||
		plan.targetImageDigest !== options.targetImageDigest ||
		plan.installationType !== options.installationType
	) {
		throw new UpdateManagerError(
			"UPDATE_ARTIFACT_CHANGED",
			"The installation or release changed after the plan was created. Review the update again.",
		);
	}
};

export const notployImageReference = (digest: string | null, tag: string) =>
	digest ? `${NOTPLOY_IMAGE}@${digest}` : `${NOTPLOY_IMAGE}:${tag}`;
