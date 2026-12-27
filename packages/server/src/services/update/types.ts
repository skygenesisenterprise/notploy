export type ReleaseChannel = "stable" | "candidate" | "beta" | "alpha";

export type PlatformInstallationType = "swarm" | "compose" | "source" | "unknown";

export type ReleaseInstallability =
	| "ready"
	| "publishing"
	| "unavailable"
	| "incompatible"
	| "unverified"
	| "withdrawn"
	| "current"
	| "pinned";

export type UpdateOperationStatus =
	| "queued"
	| "checking"
	| "preflight"
	| "downloading"
	| "verifying"
	| "backing_up"
	| "migrating"
	| "installing"
	| "restarting"
	| "health_checking"
	| "completed"
	| "failed"
	| "rollback_pending"
	| "rolling_back"
	| "rolled_back"
	| "manual_intervention_required";

export type UpdateStage =
	| UpdateOperationStatus
	| "not_applicable"
	| "skipped";

export interface ReleaseAsset {
	name: string;
	downloadUrl: string | null;
	size: number | null;
}

export interface ReleaseManifest {
	schemaVersion: number;
	product: string;
	edition: string;
	version: string;
	tag: string;
	channel: ReleaseChannel;
	prerelease: boolean;
	commitSha: string | null;
	imageRepository: string;
	imageDigest: string | null;
	architectures: string[];
	requiredAssets: string[];
	supportedDatabaseVersions: string[] | null;
	migrationRequirements: "required" | "not_required" | "unknown";
	backupRecommendation: "required" | "recommended" | "unknown";
	rollbackCompatibility: "supported" | "not_supported" | "unknown";
	restartRequirements: string[] | null;
}

export interface ReleaseCompatibility {
	installationType: PlatformInstallationType;
	channelEligible: boolean;
	downgradeBlocked: boolean;
	majorTransition: boolean;
	pinned: boolean;
	artifactVerified: boolean;
	manifest: "present" | "missing";
	warnings: string[];
	blockers: UpdateErrorCode[];
}

export interface PlatformRelease {
	tag: string;
	version: string;
	channel: ReleaseChannel;
	prerelease: boolean;
	metadataConsistent: boolean;
	title: string | null;
	publishedAt: string | null;
	releaseUrl: string;
	releaseNotes: string | null;
	assets: ReleaseAsset[];
	imageRepository: string;
	imageTag: string;
	imageAvailable: boolean | null;
	imageDigest: string | null;
	compatibility: ReleaseCompatibility;
	installationStatus: ReleaseInstallability;
}

export interface InstalledVersion {
	version: string | null;
	normalizedVersion: string | null;
	releaseTag: string | null;
	channel: ReleaseChannel | null;
	commitSha: string | null;
	imageRepository: string | null;
	imageDigest: string | null;
	buildDate: string | null;
	installationType: PlatformInstallationType;
	edition: "self" | "cloud";
	development: boolean;
	warnings: string[];
}

export interface UpdatePreferences {
	channel: ReleaseChannel;
	updatePolicy: "manual" | "notify_only";
	pinnedVersion: string | null;
	automaticChecksEnabled: boolean;
	notificationsEnabled: boolean;
	automaticUpdatesEnabled: boolean;
	maintenanceWindow: string | null;
	backupBeforeUpdate: boolean;
	lastCheckedAt: string | null;
	lastSuccessfulCheckAt: string | null;
	nextCheckAt: string | null;
}

export type PreflightOutcome =
	| "passed"
	| "warning"
	| "failed"
	| "unknown"
	| "not_applicable";

export interface PreflightCheck {
	id: string;
	label: string;
	outcome: PreflightOutcome;
	blocking: boolean;
	detail: string;
}

export interface UpdatePlan {
	planId: string;
	createdAt: string;
	expiresAt: string;
	sourceVersion: string | null;
	targetVersion: string;
	targetTag: string;
	sourceImageDigest: string | null;
	targetImageDigest: string | null;
	installationType: PlatformInstallationType;
	channel: ReleaseChannel;
	managedServices: string[];
	restartExpected: boolean;
	databaseMigrations: "required" | "not_required" | "unknown";
	backupRequired: boolean;
	recoveryOptions: string[];
	preflight: PreflightCheck[];
	blocking: boolean;
}

export type UpdateErrorCode =
	| "UPDATE_SELF_ONLY"
	| "UPDATE_PERMISSION_DENIED"
	| "UPDATE_ALREADY_RUNNING"
	| "UPDATE_RELEASE_NOT_FOUND"
	| "UPDATE_RELEASE_NOT_READY"
	| "UPDATE_RELEASE_INCOMPATIBLE"
	| "UPDATE_ARTIFACT_UNAVAILABLE"
	| "UPDATE_ARTIFACT_CHANGED"
	| "UPDATE_CHANNEL_MISMATCH"
	| "UPDATE_VERSION_PINNED"
	| "UPDATE_DOWNGRADE_BLOCKED"
	| "UPDATE_PREFLIGHT_FAILED"
	| "UPDATE_BACKUP_FAILED"
	| "UPDATE_MIGRATION_FAILED"
	| "UPDATE_HEALTHCHECK_FAILED"
	| "UPDATE_RECOVERY_REQUIRED"
	| "UPDATE_PARTIAL_UPDATE"
	| "UPDATE_UNSUPPORTED_INSTALLATION"
	| "UPDATE_CATALOG_UNAVAILABLE"
	| "UPDATE_RELEASE_MANIFEST_INVALID"
	| "UPDATE_EXECUTOR_UNAVAILABLE"
	| "UPDATE_UNSAFE_INPUT";

export interface UpdateRecoveryOption {
	id: string;
	title: string;
	description: string;
	supported: boolean;
	requiresExplicitAuthorization: boolean;
}
