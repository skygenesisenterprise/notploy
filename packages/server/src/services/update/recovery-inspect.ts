import type { InstanceUpdateOperation } from "../../db/schema";
import {
	digestMatchesExpected,
	inspectServiceRuntime,
	parseImageReference,
	type DockerCommandRunner,
	type ServiceRuntime,
} from "./health";
import { NOTPLOY_IMAGE, normalizeVersion } from "./version";

export interface StaleOperationAssessment {
	status:
		| "completed"
		| "rolled_back"
		| "failed"
		| "manual_intervention_required";
	detail: string;
	metadata?: Record<string, unknown> | null;
}

const releaseTagForVersion = (version: string | null): string | null => {
	if (!version) return null;
	const trimmed = version.trim();
	if (!trimmed) return null;
	return trimmed.startsWith("v") ? trimmed : `v${trimmed}`;
};

const versionFromTag = (tag: string | null): string | null => {
	if (!tag) return null;
	return normalizeVersion(tag);
};

const defaultRunner: DockerCommandRunner = async (command) => {
	const { execAsync } = await import("../../utils/process/execAsync");
	const { stdout } = await execAsync(command, { timeoutMs: 30_000 });
	return stdout.trim();
};

/**
 * Inspect the real platform services after an executor lease expired and decide
 * whether the operation can be closed safely. Blind replay is never proposed.
 */
export const assessStaleUpdateOperation = async (
	operation: InstanceUpdateOperation,
	services: string[],
	options: { runner?: DockerCommandRunner } = {},
): Promise<StaleOperationAssessment> => {
	const runner = options.runner ?? defaultRunner;
	const targetTag = releaseTagForVersion(operation.targetVersion);
	const sourceTag = releaseTagForVersion(operation.sourceVersion);
	const targetDigest = operation.targetImageDigest;
	const sourceDigest = operation.sourceImageDigest;
	const acceptedTarget = new Set<string>(
		targetDigest && /^sha256:[0-9a-f]{64}$/.test(targetDigest)
			? [targetDigest]
			: [],
	);

	const runtimes: ServiceRuntime[] = [];
	for (const service of services) {
		const runtime = await inspectServiceRuntime(service, { runner });
		if (runtime.exists) runtimes.push(runtime);
	}
	const observed: Record<string, unknown> = {};
	for (const runtime of runtimes) {
		let runningTasks = 0;
		for (const task of runtime.tasks) {
			const desired = task.desiredState.trim().toLowerCase();
			const current = task.currentState.trim().toLowerCase();
			if ((desired === "" || desired === "running") && current.startsWith("running"))
				runningTasks += 1;
		}
		observed[runtime.service] = {
			serviceImage: runtime.serviceImage,
			updateState: runtime.rawUpdateState || "none",
			releaseTag: runtime.releaseTag,
			runningReplicas: runningTasks,
			expectedReplicas: runtime.expectedReplicas,
		};
	}
	const metadata = {
		expected: {
			targetVersion: operation.targetVersion,
			targetTag,
			targetImageDigest: targetDigest,
			sourceVersion: operation.sourceVersion,
			sourceTag,
			sourceImageDigest: sourceDigest,
		},
		observed,
	};

	if (runtimes.length === 0) {
		return {
			status: "manual_intervention_required",
			detail:
				"No Notploy platform service could be inspected. The previous installation outcome remains unknown.",
			metadata,
		};
	}

	const targetMatches = (runtime: ServiceRuntime): boolean => {
		const digestOk =
			Boolean(targetDigest) &&
			digestMatchesExpected(
				runtime.serviceImage,
				NOTPLOY_IMAGE,
				targetDigest as string,
				acceptedTarget,
			);
		const tagOk =
			Boolean(targetTag) &&
			runtime.releaseTag !== null &&
			runtime.releaseTag === targetTag;
		const serviceVersionOk =
			Boolean(targetTag) &&
			runtime.serviceImage !== null &&
			versionFromTag(runtime.serviceImage) === operation.targetVersion;
		if (targetDigest) {
			// When an immutable target digest was recorded, require it. The
			// mutable tag alone is never enough.
			return digestOk && (runtime.releaseTag ? tagOk : true);
		}
		return tagOk || serviceVersionOk;
	};
	const sourceMatches = (runtime: ServiceRuntime): boolean => {
		const digestOk =
			Boolean(sourceDigest) &&
			digestMatchesExpected(
				runtime.serviceImage,
				NOTPLOY_IMAGE,
				sourceDigest as string,
				new Set(sourceDigest ? [sourceDigest] : []),
			);
		const tagOk =
			Boolean(sourceTag) &&
			runtime.releaseTag !== null &&
			runtime.releaseTag === sourceTag;
		const serviceVersionOk =
			Boolean(operation.sourceVersion) &&
			runtime.serviceImage !== null &&
			versionFromTag(runtime.serviceImage) === operation.sourceVersion;
		if (sourceDigest) {
			if (digestOk) return true;
			const observed = runtime.serviceImage
				? parseImageReference(runtime.serviceImage)
				: null;
			// A tag-only source service cannot prove the digest itself; accept
			// the recorded source release tag only when no conflicting digest is
			// present. A different digest is always rejected.
			if (observed?.digest) return false;
			return tagOk || serviceVersionOk;
		}
		return tagOk || serviceVersionOk;
	};
	const tasksHealthy = (runtime: ServiceRuntime): boolean => {
		const expected = runtime.expectedReplicas;
		if (expected === null || expected <= 0) return false;
		const running = runtime.tasks.filter((task) => {
			const desired = task.desiredState.trim().toLowerCase();
			const current = task.currentState.trim().toLowerCase();
			return (
				(desired === "" || desired === "running") &&
				current.startsWith("running")
			);
		}).length;
		return running === expected;
	};

	const allTarget = runtimes.every(targetMatches);
	const allSource = runtimes.every(sourceMatches);
	const allTasksHealthy = runtimes.every(tasksHealthy);
	const states = runtimes.map((runtime) => runtime.updateState);
	const anyInFlight = states.some(
		(state) => state === "updating" || state === "rollback_started",
	);

	if (allTarget && allTasksHealthy && !anyInFlight) {
		return {
			status: "completed",
			detail: `All managed services (${runtimes
				.map((runtime) => runtime.service)
				.join(", ")}) run the intended target release and expected running tasks.`,
			metadata,
		};
	}
	if (
		states.every((state) => state === "rollback_completed") &&
		allSource &&
		allTasksHealthy
	) {
		return {
			status: "rolled_back",
			detail:
				"Docker rolled back all managed services to the previous release after the executor lease expired.",
			metadata,
		};
	}
	if (allSource && allTasksHealthy && !anyInFlight) {
		return {
			status: "failed",
			detail:
				"All managed services remain on the source release; no partial target installation was detected.",
			metadata,
		};
	}
	return {
		status: "manual_intervention_required",
		detail: `The platform is in an ambiguous or partial update state (services: ${runtimes
			.map(
				(runtime) =>
					`${runtime.service} image=${runtime.serviceImage ?? "unknown"} state=${runtime.rawUpdateState || "none"}`,
			)
			.join("; ")}). Verify the installed version and service health manually before retrying.`,
		metadata,
	};
};
