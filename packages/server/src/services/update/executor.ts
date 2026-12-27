import { randomUUID } from "node:crypto";
import { execAsync } from "../../utils/process/execAsync";
import {
	dispatchUpdateExecutor,
	markDispatchFailure,
	UPDATE_EXECUTOR_SERVICE_PREFIX,
} from "./dispatch";
import { UpdateManagerError, updateErrorMessage } from "./errors";
import {
	type DockerCommandRunner,
	inspectServiceRuntime,
	parseImageReference,
	verifyPlatformServices,
} from "./health";
import {
	appendUpdateEvent,
	claimUpdateOperationLease,
	createUpdateOperation,
	getUpdateOperationById,
	getUpdatePreferences,
	renewUpdateOperationLease,
	transitionUpdateOperation,
} from "./operations";
import { assertReleaseInstallable } from "./policy";
import {
	buildUpdatePlan,
	PLAN_TTL_MS,
} from "./preflight";
import type { UpdateOperationStatus } from "./types";
import {
	isMajorTransition,
	NOTPLOY_IMAGE,
	parseReleaseTag,
} from "./version";

const DEFAULT_LEASE_MS = Math.max(
	Number(process.env.NOTPLOY_UPDATE_LEASE_MS ?? 120_000) || 120_000,
	30_000,
);
const HEALTH_TIMEOUT_MS = Math.max(
	Number(process.env.NOTPLOY_UPDATE_HEALTH_TIMEOUT_MS ?? 60_000) || 60_000,
	1_000,
);
const HEALTH_POLL_MS = Math.max(
	Number(process.env.NOTPLOY_UPDATE_HEALTH_POLL_MS ?? 1_500) || 1_500,
	50,
);
export const MANAGED_SWARM_SERVICES = ["notploy", "notploy-api"] as const;

export interface StartUpdateInput {
	packageVersion?: string | null;
	targetTag: string;
	idempotencyKey?: string | null;
	requestedBy?: string | null;
	overridePin?: boolean;
	acknowledgePrerelease?: boolean;
	acknowledgeMajor?: boolean;
	acknowledgeManualRecovery?: boolean;
	planId?: string | null;
	/** Test hook: persist the operation without dispatching an executor. */
	deferExecution?: boolean;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const currentStatus = (status: string): UpdateOperationStatus =>
	status as UpdateOperationStatus;

const targetTagForVersion = (targetVersion: string): string => {
	if (targetVersion.startsWith("v")) return targetVersion;
	return `v${targetVersion}`;
};

/**
 * Authorizes and plans a platform update, persists the durable operation and
 * dispatches an independent Swarm executor service. The API process never
 * executes the update itself, so replacing `notploy` and `notploy-api` does not
 * interrupt the operation.
 */
export const startUpdateOperation = async (input: StartUpdateInput) => {
	const parsedTag = parseReleaseTag(input.targetTag);
	if (!parsedTag) {
		throw new UpdateManagerError(
			"UPDATE_UNSAFE_INPUT",
			"Refusing to install an invalid or unsafe release tag.",
		);
	}
	const preferences = await getUpdatePreferences();
	if (preferences.automaticUpdatesEnabled === true) {
		// Automatic upgrades are never enabled for platform updates in this
		// release; reject inconsistent stored state rather than honoring it.
		throw new UpdateManagerError(
			"UPDATE_UNSAFE_INPUT",
			"Automatic platform upgrades are not supported. Update preferences must be explicit.",
		);
	}
	const { plan, target } = await buildUpdatePlan({
		packageVersion: input.packageVersion,
		targetTag: parsedTag.tag,
		overridePin: input.overridePin,
	});
	const { release, artifacts, installed } = target;

	const eligibility = {
		release,
		currentVersion: installed.normalizedVersion,
		channel: preferences.channel,
		pinnedVersion: preferences.pinnedVersion,
		overridePin: input.overridePin,
		artifactReady: artifacts.ready,
		imageAvailable: artifacts.imageAvailable,
		architectureSupported: artifacts.architectureSupported,
		installationType: installed.installationType,
		assetAvailable: artifacts.assets.available,
	};
	assertReleaseInstallable(eligibility);
	if (plan.blocking) {
		throw new UpdateManagerError(
			"UPDATE_PREFLIGHT_FAILED",
			"Preflight checks failed. Resolve the blocking issues before starting the update.",
			{
				checks: plan.preflight
					.filter(
						(check) =>
							check.blocking &&
							(check.outcome === "failed" || check.outcome === "unknown"),
					)
					.map((check) => ({ id: check.id, detail: check.detail })),
			},
		);
	}
	if (parsedTag.prerelease && !input.acknowledgePrerelease) {
		throw new UpdateManagerError(
			"UPDATE_UNSAFE_INPUT",
			"Explicit acknowledgment is required to install a prerelease version.",
		);
	}
	if (
		installed.normalizedVersion &&
		isMajorTransition(installed.normalizedVersion, release.version) &&
		!input.acknowledgeMajor
	) {
		throw new UpdateManagerError(
			"UPDATE_UNSAFE_INPUT",
			"Explicit acknowledgment is required for a major version transition.",
		);
	}
	if (input.planId && input.planId !== plan.planId) {
		throw new UpdateManagerError(
			"UPDATE_ARTIFACT_CHANGED",
			"The update plan is stale. Review the update again before starting.",
		);
	}
	if (!artifacts.ready || !artifacts.imageDigest) {
		throw new UpdateManagerError(
			"UPDATE_ARTIFACT_UNAVAILABLE",
			"The selected image could not be verified before starting the update.",
		);
	}

	const operation = await createUpdateOperation({
		targetVersion: release.version,
		targetTag: release.tag,
		targetImageDigest: artifacts.imageDigest,
		targetCommitSha: artifacts.manifest?.commitSha ?? null,
		channel: preferences.channel,
		installationType: installed.installationType,
		sourceVersion: installed.normalizedVersion,
		sourceImageDigest: installed.imageDigest,
		requestedBy: input.requestedBy,
		idempotencyKey: input.idempotencyKey ?? null,
		manualRecoveryAcknowledged: input.acknowledgeManualRecovery,
	});

	if (!input.deferExecution) {
		try {
			await dispatchUpdateExecutor(operation.id);
		} catch (error) {
			const failure =
				error instanceof UpdateManagerError
					? error
					: new UpdateManagerError(
							"UPDATE_EXECUTOR_UNAVAILABLE",
							updateErrorMessage(error),
						);
			await markDispatchFailure(operation.id, failure);
			throw failure;
		}
	}
	return { operation, plan };
};

const runDockerCommand = async (command: string): Promise<string> => {
	const { stdout } = await execAsync(command, { timeoutMs: 120_000 });
	return stdout.trim();
};

const dockerRunner: DockerCommandRunner = async (command) => {
	if (!/^docker (?:service|image|node|ps|exec)\b/.test(command)) {
		throw new Error("Refusing to run a non-Docker command in the executor.");
	}
	return runDockerCommand(command);
};

const inspectManagedServices = async (): Promise<string[]> => {
	const found: string[] = [];
	for (const service of MANAGED_SWARM_SERVICES) {
		try {
			const runtime = await inspectServiceRuntime(service, {
				runner: dockerRunner,
			});
			if (runtime.exists) found.push(service);
		} catch {
			// Service role absent: subset installations are supported.
		}
	}
	return found;
};

const healthMetadata = (report: {
	expected: Record<string, unknown>;
	observed: Record<string, unknown>;
}) => ({
	expected: report.expected,
	observed: report.observed,
});

/**
 * Durable executor for a single platform update operation.
 *
 * Ownership is enforced with a database lease renewed by a heartbeat; every
 * state change is an optimistic transition, so duplicate workers or stale
 * executors cannot move the operation forward. The official image is pulled
 * and verified by digest before any service is modified. `notploy` (dashboard)
 * is updated before `notploy-api` (API/migrations) so the API is the last role
 * to restart. Completion requires target digest verification, expected running
 * replicas and application readiness on every updated service; Docker rollback
 * is reported as `rolled_back`, never as success.
 */
export const executeUpdateOperation = async (
	operationId: string,
	owner = `executor-${process.pid}-${randomUUID()}`,
): Promise<void> => {
	const initial = await getUpdateOperationById(operationId);
	if (!initial) {
		throw new UpdateManagerError(
			"UPDATE_RELEASE_NOT_FOUND",
			"Update operation not found.",
		);
	}
	if (
		initial.status === "completed" ||
		initial.status === "failed" ||
		initial.status === "rolled_back" ||
		initial.status === "manual_intervention_required"
	) {
		return;
	}
	const claimed = await claimUpdateOperationLease(
		operationId,
		owner,
		DEFAULT_LEASE_MS,
	);
	if (!claimed) {
		throw new UpdateManagerError(
			"UPDATE_ALREADY_RUNNING",
			"Another executor owns this update operation.",
		);
	}

	let current = claimed;
	let leaseLost = false;
	const heartbeatMs = Math.max(
		5_000,
		Math.min(Math.floor(DEFAULT_LEASE_MS / 3), 30_000),
	);
	const heartbeat = setInterval(() => {
		void renewUpdateOperationLease(operationId, owner, DEFAULT_LEASE_MS)
			.then((ok) => {
				if (!ok) leaseLost = true;
			})
			.catch(() => {
				// A temporary database interruption must not kill the task; the
				// next transition is fenced by owner and expected status anyway.
			});
	}, heartbeatMs);
	heartbeat.unref?.();

	const renew = async () => {
		const ok = await renewUpdateOperationLease(
			operationId,
			owner,
			DEFAULT_LEASE_MS,
		);
		if (!ok) {
			leaseLost = true;
			throw new UpdateManagerError(
				"UPDATE_ALREADY_RUNNING",
				"The execucutor lost ownership of this update operation.",
			);
		}
	};
	const move = async (
		next: UpdateOperationStatus,
		options: {
			message?: string;
			level?: "info" | "warning" | "error" | "success";
			metadata?: Record<string, unknown> | null;
			patch?: Parameters<typeof transitionUpdateOperation>[0]["patch"];
		} = {},
	) => {
		await renew();
		current = await transitionUpdateOperation({
			id: operationId,
			owner,
			expectedStatuses: [currentStatus(current.status)],
			next,
			message: options.message,
			level: options.level,
			metadata: options.metadata,
			patch: options.patch,
		});
		return current;
	};
	const fail = async (
		code: UpdateManagerError["code"],
		message: string,
		metadata?: Record<string, unknown>,
	) => {
		if (
			currentStatus(current.status) === "failed" ||
			currentStatus(current.status) === "completed" ||
			currentStatus(current.status) === "rolled_back" ||
			currentStatus(current.status) === "manual_intervention_required"
		) {
			return;
		}
		try {
			await transitionUpdateOperation({
				id: operationId,
				owner,
				expectedStatuses: [currentStatus(current.status)],
				next:
					code === "UPDATE_PARTIAL_UPDATE"
						? "manual_intervention_required"
						: "failed",
				message,
				level: "error",
				metadata,
				patch: { errorCode: code, errorMessage: message },
			});
		} catch (error) {
			console.error(
				`Could not mark update ${operationId} as failed: ${updateErrorMessage(error)}`,
			);
		}
	};

	let updatedServices: string[] = [];
	const sourceImageRefs: Record<string, string | null> = {};
	try {
		// --- preflight (revalidation at execution time) -----------------------
		await move("preflight", {
			message: "Revalidating the selected release and installation capabilities.",
		});
		const preferences = await getUpdatePreferences();
		const { plan, target } = await buildUpdatePlan({
			targetTag: targetTagForVersion(current.targetVersion),
			overridePin: Boolean(preferences.pinnedVersion),
			refreshArtifacts: false,
		});
		const { release, artifacts, installed } = target;
		if (release.version !== current.targetVersion) {
			throw new UpdateManagerError(
				"UPDATE_ARTIFACT_CHANGED",
				"The target release changed after the operation was created.",
			);
		}
		if (
			current.sourceVersion &&
			installed.normalizedVersion !== current.sourceVersion
		) {
			throw new UpdateManagerError(
				"UPDATE_ARTIFACT_CHANGED",
				`The source platform version changed after the operation was created. Expected ${current.sourceVersion}, observed ${installed.normalizedVersion ?? "unknown"}.`,
			);
		}
		if (
			current.targetImageDigest &&
			artifacts.imageDigest &&
			current.targetImageDigest !== artifacts.imageDigest
		) {
			throw new UpdateManagerError(
				"UPDATE_ARTIFACT_CHANGED",
				"The image digest changed after the operation was created.",
			);
		}
		if (!artifacts.ready || !artifacts.imageDigest) {
			throw new UpdateManagerError(
				"UPDATE_ARTIFACT_UNAVAILABLE",
				"The selected image could not be verified before installation.",
			);
		}
		if (installed.installationType !== "swarm") {
			throw new UpdateManagerError(
				"UPDATE_UNSUPPORTED_INSTALLATION",
				"Automated independent execution is only supported for Docker Swarm installations.",
			);
		}
		const blockingCheck = plan.preflight.find(
			(check) =>
				check.blocking &&
				(check.outcome === "failed" || check.outcome === "unknown") &&
				check.id !== "active_operation",
		);
		if (blockingCheck) {
			throw new UpdateManagerError(
				"UPDATE_PREFLIGHT_FAILED",
				`Preflight failed: ${blockingCheck.label} — ${blockingCheck.detail}`,
			);
		}

		// Reload the actual managed services and verify the source identity
		// before any container/service is replaced.
		const services = await inspectManagedServices();
		if (services.length === 0) {
			throw new UpdateManagerError(
				"UPDATE_UNSUPPORTED_INSTALLATION",
				"No Notploy Swarm services were found. Use the documented procedure for this installation type.",
			);
		}
		const sourceTag = current.sourceVersion
			? targetTagForVersion(current.sourceVersion)
			: null;
		for (const service of services) {
			const runtime = await inspectServiceRuntime(service, {
				runner: dockerRunner,
			});
			if (!runtime.exists || !runtime.snapshot) {
				throw new UpdateManagerError(
					"UPDATE_RECOVERY_REQUIRED",
					`Could not verify the source state of service ${service} before installation.`,
				);
			}
			sourceImageRefs[service] = runtime.serviceImage;
			if (sourceTag && runtime.releaseTag && runtime.releaseTag !== sourceTag) {
				throw new UpdateManagerError(
					"UPDATE_ARTIFACT_CHANGED",
					`Service ${service} reports source release ${runtime.releaseTag}, expected ${sourceTag}.`,
				);
			}
			if (current.sourceImageDigest && runtime.serviceImage) {
				const observed = parseImageReference(runtime.serviceImage);
				if (observed?.digest && observed.digest !== current.sourceImageDigest) {
					throw new UpdateManagerError(
						"UPDATE_ARTIFACT_CHANGED",
						`Service ${service} runs source image ${runtime.serviceImage}, expected digest ${current.sourceImageDigest}.`,
					);
				}
			}
		}
		await move("preflight", {
			message: `Preflight passed for ${release.tag}.`,
			level: "success",
			metadata: {
				targetTag: release.tag,
				targetDigest: artifacts.imageDigest,
				services,
				sourceImageRefs,
			},
		});

		// --- download ---------------------------------------------------------
		const imageRef = `${NOTPLOY_IMAGE}@${artifacts.imageDigest}`;
		await move("downloading", {
			message: `Downloading verified image ${imageRef}.`,
		});
		try {
			await runDockerCommand(`docker pull ${imageRef}`);
		} catch (error) {
			throw new UpdateManagerError(
				"UPDATE_ARTIFACT_UNAVAILABLE",
				`Could not pull the verified image: ${updateErrorMessage(error)}`,
			);
		}

		// --- verify local image identity -------------------------------------
		await move("verifying", {
			message: "Verifying the local image matches the verified digest.",
		});
		try {
			const repoDigests = await runDockerCommand(
				`docker image inspect --format '{{json .RepoDigests}}' ${imageRef}`,
			);
			if (!repoDigests.includes(artifacts.imageDigest)) {
				throw new UpdateManagerError(
					"UPDATE_ARTIFACT_CHANGED",
					"The pulled image digest does not match the verified digest.",
				);
			}
		} catch (error) {
			if (error instanceof UpdateManagerError) throw error;
			throw new UpdateManagerError(
				"UPDATE_ARTIFACT_CHANGED",
				`Could not verify the pulled image: ${updateErrorMessage(error)}`,
			);
		}
		await move("verifying", {
			message: `Verified image digest ${artifacts.imageDigest}.`,
			level: "success",
		});

		// --- backup stage (honest, no fake backup) ---------------------------
		if (preferences.backupBeforeUpdate) {
			await move("backing_up", {
				message:
					"No verified pre-update database backup was created automatically by this executor. The operation proceeds with recovery guidance available.",
				level: "warning",
			});
		}
		await move("migrating", {
			message:
				"Database migrations, when required, run when the updated notploy-api service starts.",
		});

		// --- installing -------------------------------------------------------
		for (const service of services) sourceImageRefs[service] ??= null;
		await move("installing", {
			message: `Updating platform services (${services.join(", ")}).`,
			metadata: { services, sourceImageRefs },
		});
		// Dashboard first, API last: the API owns migrations and credentials, so
		// it must be the last role to restart.
		const ordered = [
			...services.filter((name) => name !== "notploy-api"),
			...services.filter((name) => name === "notploy-api"),
		];
		for (const service of ordered) {
			try {
				await runDockerCommand(
					`docker service update --with-registry-auth --force --image ${imageRef} --env-add RELEASE_TAG=${release.tag} ${service}`,
				);
				updatedServices.push(service);
			} catch (error) {
				throw new UpdateManagerError(
					updatedServices.length > 0
						? "UPDATE_PARTIAL_UPDATE"
						: "UPDATE_HEALTHCHECK_FAILED",
					`Failed to update service ${service}: ${updateErrorMessage(error)}`,
					{
						updatedServices,
						failedService: service,
						sourceImageRefs,
						targetDigest: artifacts.imageDigest,
					},
				);
			}
		}

		// --- restarting / health ---------------------------------------------
		await move("restarting", {
			message: `Services restarted: ${updatedServices.join(", ")}.`,
			metadata: { updatedServices },
		});
		await move("health_checking", {
			message:
				"Verifying Docker update state, target image digests, running replicas and application readiness.",
		});
		const health = await verifyPlatformServices({
			services: updatedServices,
			expectedImageRef: imageRef,
			expectedRepository: NOTPLOY_IMAGE,
			expectedDigest: artifacts.imageDigest,
			targetTag: release.tag,
			targetVersion: release.version,
			sourceImageDigest:
				current.sourceImageDigest ?? installed.imageDigest ?? null,
			sourceImageRefs,
			probeReadiness: process.env.NOTPLOY_UPDATE_PROBE_READINESS !== "0",
			runner: dockerRunner,
			timeoutMs: HEALTH_TIMEOUT_MS,
			pollMs: HEALTH_POLL_MS,
			onRollbackStarted: async () => {
				if (currentStatus(current.status) === "health_checking") {
					await move("rolling_back", {
						message:
							"Docker reported rollback_started for a platform service. Waiting for rollback completion; the update will not be reported as successful.",
						level: "warning",
					});
				}
			},
		});
		if (health.status === "completed") {
			await move("completed", {
				message: `Update to ${release.tag} completed. All platform services were verified on the target digest.`,
				level: "success",
				metadata: {
					updatedServices,
					targetTag: release.tag,
					targetDigest: artifacts.imageDigest,
					...healthMetadata(health),
				},
			});
		} else if (health.status === "rolled_back") {
			await move("rolled_back", {
				message: `Docker rolled back the platform update. ${health.detail}`,
				level: "warning",
				metadata: {
					updatedServices,
					targetTag: release.tag,
					targetDigest: artifacts.imageDigest,
					...healthMetadata(health),
				},
				patch: {
					errorCode: "UPDATE_RECOVERY_REQUIRED",
					errorMessage:
						"Docker rolled back the update; the target version was not installed. The previous image was restored.",
				},
			});
		} else if (health.status === "manual_intervention_required") {
			const partial = /partial/i.test(health.detail);
			await move("manual_intervention_required", {
				message: `Update requires manual verification: ${health.detail}`,
				level: "error",
				metadata: {
					updatedServices,
					targetDigest: artifacts.imageDigest,
					...healthMetadata(health),
				},
				patch: {
					errorCode: partial
						? "UPDATE_PARTIAL_UPDATE"
						: "UPDATE_RECOVERY_REQUIRED",
					errorMessage: `Update requires manual verification: ${health.detail}`,
				},
			});
		} else {
			const code =
				plan.databaseMigrations === "required"
					? "UPDATE_MIGRATION_FAILED"
					: "UPDATE_HEALTHCHECK_FAILED";
			throw new UpdateManagerError(
				code,
				`Post-update verification failed: ${health.detail}`,
				{
					updatedServices,
					targetDigest: artifacts.imageDigest,
					...healthMetadata(health),
				},
			);
		}
	} catch (error) {
		if (leaseLost) {
			console.error(
				`Update executor lost ownership of ${operationId}; no further state change was applied.`,
			);
		}
		if (error instanceof UpdateManagerError) {
			await fail(error.code, error.message, error.details);
		} else {
			await fail(
				"UPDATE_HEALTHCHECK_FAILED",
				updateErrorMessage(error),
				updatedServices.length > 0 ? { updatedServices } : undefined,
			);
		}
	} finally {
		clearInterval(heartbeat);
	}
};

export const PLAN_EXPIRY_MS = PLAN_TTL_MS;
export { UPDATE_EXECUTOR_SERVICE_PREFIX };
