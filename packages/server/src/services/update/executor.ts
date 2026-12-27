import { randomUUID } from "node:crypto";
import { execAsync } from "../../utils/process/execAsync";
import { UpdateManagerError, updateErrorMessage } from "./errors";
import {
	assertPlanStillValid,
	buildUpdatePlan,
	PLAN_TTL_MS,
	runPreflightChecks,
} from "./preflight";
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
const HEALTH_POLL_MS = 1_500;
export const MANAGED_SWARM_SERVICES = ["notploy", "notploy-api"] as const;

export interface StartUpdateInput {
	packageVersion?: string | null;
	targetTag: string;
	idempotencyKey?: string | null;
	requestedBy?: string | null;
	overridePin?: boolean;
	acknowledgePrerelease?: boolean;
	acknowledgeMajor?: boolean;
	planId?: string | null;
	/** Test hook: avoid spawning the detached execution worker. */
	deferExecution?: boolean;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const currentStatus = (status: string): UpdateOperationStatus =>
	status as UpdateOperationStatus;

/**
 * Authorizes and plans a platform update, then creates the durable operation
 * and starts the executor in the background. Nothing is installed before all
 * eligibility checks and acknowledgments pass.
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
	});

	if (!input.deferExecution) {
		const id = operation.id;
		void executeUpdateOperation(id).catch((error) => {
			console.error(
				`Update executor failed for ${id}: ${updateErrorMessage(error)}`,
			);
		});
	}
	return { operation, plan };
};

const runDocker = async (command: string): Promise<string> => {
	const { stdout } = await execAsync(command);
	return stdout.trim();
};

const inspectManagedServices = async (): Promise<string[]> => {
	const found: string[] = [];
	for (const service of MANAGED_SWARM_SERVICES) {
		try {
			await runDocker(`docker service inspect ${service}`);
			found.push(service);
		} catch {
			// Service role absent: subset installations are supported.
		}
	}
	return found;
};

const verifyServiceHealth = async (services: string[]): Promise<{
	healthy: boolean;
	detail: string;
}> => {
	const deadline = Date.now() + HEALTH_TIMEOUT_MS;
	let detail = "Services not checked yet.";
	while (Date.now() < deadline) {
		let allHealthy = true;
		const parts: string[] = [];
		for (const service of services) {
			try {
				const state = await runDocker(
					`docker service inspect --format '{{.UpdateStatus.State}}' ${service}`,
				);
				const running = await runDocker(
					`docker service ps --filter desired-state=running --format '{{.CurrentState}}' ${service}`,
				);
				const runningStates = running
					.split("\n")
					.map((line) => line.trim())
					.filter(Boolean);
				const hasRunning =
					runningStates.length === 0 ||
					runningStates.some((line) => /^Running\b/.test(line));
				const updateOk =
					state === "" ||
					state === "completed" ||
					state === "rollback_completed";
				if (!hasRunning || !updateOk) {
					allHealthy = false;
				}
				parts.push(`${service}: update=${state || "none"}, running=${runningStates.join("|") || "unknown"}`);
			} catch (error) {
				allHealthy = false;
				parts.push(`${service}: ${updateErrorMessage(error)}`);
			}
		}
		detail = parts.join("; ");
		if (allHealthy) return { healthy: true, detail };
		await sleep(HEALTH_POLL_MS);
	}
	return { healthy: false, detail };
};

/**
 * Durable executor for a single platform update operation.
 *
 * Ownership is enforced with a database lease; every state change is an
 * optimistic transition, so duplicate workers or stale executors cannot move
 * the operation forward. The official image is pulled and verified by digest
 * before any service is modified. `notploy` (dashboard) is updated before
 * `notploy-api` (API/migrations) so the API is the last role to restart.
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
	const renew = async () => {
		await renewUpdateOperationLease(operationId, owner, DEFAULT_LEASE_MS);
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
	try {
		// --- preflight (revalidation at execution time) -----------------------
		await move("preflight", {
			message: "Revalidating the selected release and installation capabilities.",
		});
		const preferences = await getUpdatePreferences();
		const { plan, target } = await buildUpdatePlan({
			targetTag: current.targetVersion.startsWith("v")
				? current.targetVersion
				: `v${current.targetVersion}`,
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
		await move("preflight", {
			message: `Preflight passed for ${release.tag}.`,
			level: "success",
			metadata: { targetTag: release.tag, targetDigest: artifacts.imageDigest },
		});

		// --- download ---------------------------------------------------------
		const imageRef = `${NOTPLOY_IMAGE}@${artifacts.imageDigest}`;
		await move("downloading", {
			message: `Downloading verified image ${imageRef}.`,
		});
		try {
			await runDocker(`docker pull ${imageRef}`);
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
			const repoDigests = await runDocker(
				`docker image inspect --format '{{json .RepoDigests}}' ${NOTPLOY_IMAGE}@${artifacts.imageDigest}`,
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
		const services = await inspectManagedServices();
		if (services.length === 0) {
			throw new UpdateManagerError(
				"UPDATE_UNSUPPORTED_INSTALLATION",
				"No Notploy Swarm services were found. Use the documented procedure for this installation type.",
			);
		}
		if (installed.installationType !== "swarm") {
			throw new UpdateManagerError(
				"UPDATE_UNSUPPORTED_INSTALLATION",
				"Automated installation is only supported for Docker Swarm installations.",
			);
		}
		await move("installing", {
			message: `Updating platform services (${services.join(", ")}).`,
			metadata: { services },
		});
		// Dashboard first, API last: the API owns migrations and credentials, so
		// it must be the last role to restart.
		const ordered = [
			...services.filter((name) => name !== "notploy-api"),
			...services.filter((name) => name === "notploy-api"),
		];
		for (const service of ordered) {
			try {
				await runDocker(
					`docker service update --with-registry-auth --force --image ${imageRef} --env-add RELEASE_TAG=${release.tag} ${service}`,
				);
				updatedServices.push(service);
			} catch (error) {
				throw new UpdateManagerError(
					updatedServices.length > 0
						? "UPDATE_PARTIAL_UPDATE"
						: "UPDATE_HEALTHCHECK_FAILED",
					`Failed to update service ${service}: ${updateErrorMessage(error)}`,
					{ updatedServices, failedService: service },
				);
			}
		}

		// --- restarting / health ---------------------------------------------
		await move("restarting", {
			message: `Services restarted: ${updatedServices.join(", ")}.`,
			metadata: { updatedServices },
		});
		await move("health_checking", {
			message: "Checking the health of the updated platform services.",
		});
		const health = await verifyServiceHealth(updatedServices);
		if (!health.healthy) {
			const code =
				plan.databaseMigrations === "required"
					? "UPDATE_MIGRATION_FAILED"
					: "UPDATE_HEALTHCHECK_FAILED";
			throw new UpdateManagerError(
				code,
				`Post-update health verification failed: ${health.detail}`,
				{ updatedServices },
			);
		}
		await move("completed", {
			message: `Update to ${release.tag} completed. Verify the installed version after reconnecting.`,
			level: "success",
			metadata: { updatedServices, targetDigest: artifacts.imageDigest },
		});
	} catch (error) {
		if (error instanceof UpdateManagerError) {
			await fail(error.code, error.message, error.details);
		} else {
			await fail(
				"UPDATE_HEALTHCHECK_FAILED",
				updateErrorMessage(error),
				updatedServices.length > 0 ? { updatedServices } : undefined,
			);
		}
	}
};

export const PLAN_EXPIRY_MS = PLAN_TTL_MS;
