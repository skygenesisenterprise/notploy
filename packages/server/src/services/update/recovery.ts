import type { UpdateRecoveryOption } from "./types";

export interface RecoveryContext {
	installationType: "swarm" | "compose" | "source" | "unknown";
	architectureSupported: boolean | null;
	majorTransition: boolean;
	prerelease: boolean;
	hasBackup: boolean;
	sourceDigest: string | null;
	manifestMigration: "required" | "not_required" | "unknown";
}

/**
 * Recovery assessment shown before and after an update. Options are explicit
 * about what is supported: no automatic rollback or automatic database restore
 * is offered unless the corresponding workflow exists and is verified.
 */
export const getRecoveryOptions = (
	context: RecoveryContext,
): UpdateRecoveryOption[] => {
	const options: UpdateRecoveryOption[] = [
		{
			id: "verify_installed_version",
			title: "Verify the installed version",
			description:
				"Check the running service image and RELEASE_TAG on the host with `docker service inspect notploy notploy-api`. The dashboard reports the authoritative source once it reconnects.",
			supported: context.installationType === "swarm",
			requiresExplicitAuthorization: false,
		},
		{
			id: "service_logs",
			title: "Inspect platform service logs",
			description:
				"Use `docker service logs notploy-api` and `docker service logs notploy` to diagnose startup, migration or health failures. Logs are never fetched automatically.",
			supported: context.installationType === "swarm",
			requiresExplicitAuthorization: false,
		},
		{
			id: "retry_update",
			title: "Retry the update after verification",
			description:
				"Once the platform is healthy and the cause is resolved, review the update again and start a new operation. Operations are not replayed blindly.",
			supported: context.installationType === "swarm",
			requiresExplicitAuthorization: false,
		},
		{
			id: "image_rollback_manual",
			title: "Manual image rollback",
			description:
				context.sourceDigest
					? context.manifestMigration === "not_required"
						? "The release manifest declares no database migration. A manual rollback to the recorded source image digest is possible, but must be performed explicitly on the host."
						: "Returning to the previous image is not guaranteed to be compatible with newer database migrations. Do not roll back the image without restoring a matching database backup."
					: "No source image digest was recorded. A safe image rollback cannot be planned; inspect the previous release and back up the database before any manual action.",
			supported: false,
			requiresExplicitAuthorization: true,
		},
		{
			id: "database_restore_manual",
			title: "Restore a verified database backup",
			description: context.hasBackup
				? "A backup is recorded for this operation. Database restoration is destructive and requires explicit authorization and a maintenance window. It is not triggered automatically."
				: "No verified backup is recorded for this operation. Do not restore an older database dump over newer data without an explicit recovery plan.",
			supported: false,
			requiresExplicitAuthorization: true,
		},
		{
			id: "guided_manual_update",
			title:
				context.installationType === "compose"
					? "Guided Compose update"
					: context.installationType === "source"
						? "Guided source update"
						: "Manual host recovery",
			description:
				context.installationType === "compose"
					? "Update the Compose stack on the host with `docker compose pull && docker compose up -d` using the release image tag, after backing up the database."
					: context.installationType === "source"
						? "Check out the selected release tag, rebuild/install dependencies and restart the services using your documented process."
						: "Follow the upgrade and rollback runbook for your installation type. The dashboard never restores data or removes application workloads automatically.",
			supported: true,
			requiresExplicitAuthorization: false,
		},
	];
	return options;
};

export const getRecoveryOptionSummaries = (context: RecoveryContext) =>
	getRecoveryOptions(context);
