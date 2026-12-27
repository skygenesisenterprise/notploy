import { docker } from "../../constants";
import { UpdateManagerError } from "./errors";
import {
	appendUpdateEvent,
	getUpdateOperationById,
	renewUpdateOperationLease,
	transitionUpdateOperation,
} from "./operations";
import {
	assertSafeImageReference,
	isOfficialNotployImage,
	parseImageReference,
} from "./health";
import { NOTPLOY_IMAGE } from "./version";

/**
 * Independent Swarm update executor dispatch.
 *
 * The API never runs a long-lived update inside its own process. It creates a
 * temporary, single-replica Swarm service cloned from `notploy-api` (same
 * official image, secrets, mounts and networks) with a one-shot
 * `update-executor` entrypoint. Updating `notploy` and `notploy-api` therefore
 * does not kill the process that performs the update. The temporary service
 * self-removes after finishing, and stale marker services are cleaned up only
 * when their operation is terminal or its lease expired.
 */

export const UPDATE_EXECUTOR_LABEL = "notploy.update.executor";
export const UPDATE_EXECUTOR_OPERATION_LABEL = "notploy.update.operation";
export const UPDATE_EXECUTOR_SERVICE_PREFIX = "notploy-update-executor-";
export const UPDATE_EXECUTOR_SOURCE_SERVICE = "notploy-api";

const OPERATION_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
const SERVICE_NAME_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9_.-]*[A-Za-z0-9])?$/;
const DOCKER_SOCKET_TARGET = "/var/run/docker.sock";

export const isValidUpdateOperationId = (value: string): boolean =>
	OPERATION_ID_PATTERN.test(value);

export const updateExecutorServiceName = (operationId: string): string => {
	if (!isValidUpdateOperationId(operationId)) {
		throw new UpdateManagerError(
			"UPDATE_UNSAFE_INPUT",
			"Invalid update operation identity.",
		);
	}
	const name = `${UPDATE_EXECUTOR_SERVICE_PREFIX}${operationId}`.slice(0, 60);
	if (!SERVICE_NAME_PATTERN.test(name)) {
		throw new UpdateManagerError(
			"UPDATE_UNSAFE_INPUT",
			"Invalid update executor service name.",
		);
	}
	return name;
};

export interface ExecutorDispatchSourceSpec {
	Name?: string;
	Labels?: Record<string, string> | null;
	Mode?: Record<string, unknown>;
	TaskTemplate?: {
		ContainerSpec?: {
			Image?: string;
			Args?: string[] | null;
			Command?: string[] | null;
			Env?: string[] | null;
			Mounts?: Array<{ Type?: string; Target?: string }> | null;
		};
		RestartPolicy?: Record<string, unknown>;
		[key: string]: unknown;
	} | null;
	UpdateConfig?: unknown;
	RollbackConfig?: unknown;
	EndpointSpec?: unknown;
	[key: string]: unknown;
}

const cloneSpec = <T>(value: T): T =>
	JSON.parse(JSON.stringify(value)) as T;

const stripEnvKey = (env: string[], keys: string[]): string[] =>
	env.filter((entry) => {
		const key = entry.slice(0, entry.indexOf("=") > 0 ? entry.indexOf("=") : entry.length);
		return !keys.includes(key);
	});

/**
 * Build the CreateService spec for a temporary executor from the inspected
 * `notploy-api` service spec. Pure function: it performs every security check
 * and never publishes ports or copies update/rollback configuration.
 */
export const buildExecutorServiceSpec = (
	sourceSpec: ExecutorDispatchSourceSpec,
	operationId: string,
): Record<string, unknown> => {
	const name = updateExecutorServiceName(operationId);
	const spec = cloneSpec(sourceSpec) as ExecutorDispatchSourceSpec;
	const container = spec.TaskTemplate?.ContainerSpec;
	const image = container?.Image ?? "";
	if (!image || !isOfficialNotployImage(image)) {
		throw new UpdateManagerError(
			"UPDATE_ARTIFACT_CHANGED",
			`The source platform service does not run the official Notploy image (${NOTPLOY_IMAGE}); refusing to dispatch an independent executor.`,
		);
	}
	const parsedImage = parseImageReference(image);
	if (!parsedImage || parsedImage.repository !== NOTPLOY_IMAGE) {
		throw new UpdateManagerError(
			"UPDATE_ARTIFACT_CHANGED",
			"The source platform image repository is not the official Notploy repository.",
		);
	}
	// Validate the image reference for shell/JSON safety too.
	assertSafeImageReference(image);
	const mounts = Array.isArray(container?.Mounts) ? container.Mounts : [];
	if (!mounts.some((mount) => mount?.Target === DOCKER_SOCKET_TARGET)) {
		throw new UpdateManagerError(
			"UPDATE_UNSUPPORTED_INSTALLATION",
			`The source platform service ${UPDATE_EXECUTOR_SOURCE_SERVICE} does not mount ${DOCKER_SOCKET_TARGET}; an independent executor cannot be dispatched.`,
		);
	}
	if (!spec.TaskTemplate || !container) {
		throw new UpdateManagerError(
			"UPDATE_UNSUPPORTED_INSTALLATION",
			"The source platform service spec is incomplete.",
		);
	}
	const env = stripEnvKey(
		Array.isArray(container.Env)
			? container.Env.filter((entry): entry is string => typeof entry === "string")
			: [],
		[
			"NOTPLOY_UPDATE_OPERATION_ID",
			"NOTPLOY_UPDATE_EXECUTOR_SERVICE",
			"NOTPLOY_ROLE",
			"NOTPLOY_COMMAND",
			"NOTPLOY_RUN_MIGRATIONS",
			"NOTPLOY_SKIP_MIGRATIONS",
			"NOTPLOY_SKIP_IDENTITY",
		],
	);
	env.push(
		"NOTPLOY_ROLE=update-executor",
		`NOTPLOY_UPDATE_OPERATION_ID=${operationId}`,
		`NOTPLOY_UPDATE_EXECUTOR_SERVICE=${name}`,
		"NOTPLOY_RUN_MIGRATIONS=0",
		"NOTPLOY_SKIP_MIGRATIONS=1",
		"NOTPLOY_SKIP_IDENTITY=1",
	);
	container.Env = env;
	container.Args = ["update-executor", operationId];
	// Never carry a custom command override from the source service.
	delete container.Command;

	spec.Name = name;
	spec.Labels = {
		[UPDATE_EXECUTOR_LABEL]: "true",
		[UPDATE_EXECUTOR_OPERATION_LABEL]: operationId,
	};
	spec.Mode = { Replicated: { Replicas: 1 } };
	// One-shot task: no Swarm restart loop and no published ports.
	spec.TaskTemplate.RestartPolicy = {
		Condition: "none",
		Delay: 0,
		MaxAttempts: 0,
	};
	delete spec.UpdateConfig;
	delete spec.RollbackConfig;
	delete spec.EndpointSpec;
	return spec as Record<string, unknown>;
};

export interface DispatchResult {
	serviceName: string;
	serviceId: string | null;
	alreadyRunning: boolean;
}

const findExecutorService = async (
	operationId: string,
): Promise<{ ID?: string; Spec?: { Name?: string } } | null> => {
	try {
		const services = await docker.listServices({
			filters: {
				label: [
					`${UPDATE_EXECUTOR_LABEL}=true`,
					`${UPDATE_EXECUTOR_OPERATION_LABEL}=${operationId}`,
				],
			},
		});
		const match = services.find(
			(service) =>
				service.Spec?.Labels?.[UPDATE_EXECUTOR_OPERATION_LABEL] === operationId &&
				service.Spec?.Labels?.[UPDATE_EXECUTOR_LABEL] === "true",
		);
		return match ?? null;
	} catch {
		return null;
	}
};

export const dispatchUpdateExecutor = async (
	operationId: string,
): Promise<DispatchResult> => {
	if (!isValidUpdateOperationId(operationId)) {
		throw new UpdateManagerError(
			"UPDATE_UNSAFE_INPUT",
			"Invalid update operation identity.",
		);
	}
	const serviceName = updateExecutorServiceName(operationId);
	const existing = await findExecutorService(operationId);
	if (existing) {
		return {
			serviceName: existing.Spec?.Name ?? serviceName,
			serviceId: existing.ID ?? null,
			alreadyRunning: true,
		};
	}
	let source: { Spec?: ExecutorDispatchSourceSpec } | null = null;
	try {
		source = (await docker
			.getService(UPDATE_EXECUTOR_SOURCE_SERVICE)
			.inspect()) as { Spec?: ExecutorDispatchSourceSpec };
	} catch (error) {
		throw new UpdateManagerError(
			"UPDATE_EXECUTOR_UNAVAILABLE",
			`Could not inspect ${UPDATE_EXECUTOR_SOURCE_SERVICE} to dispatch the independent executor: ${
				error instanceof Error ? error.message : String(error)
			}`,
		);
	}
	if (!source?.Spec) {
		throw new UpdateManagerError(
			"UPDATE_EXECUTOR_UNAVAILABLE",
			`${UPDATE_EXECUTOR_SOURCE_SERVICE} has no service specification.`,
		);
	}
	let spec: Record<string, unknown>;
	try {
		spec = buildExecutorServiceSpec(source.Spec, operationId);
	} catch (error) {
		if (error instanceof UpdateManagerError) throw error;
		throw new UpdateManagerError(
			"UPDATE_EXECUTOR_UNAVAILABLE",
			`Could not build the independent executor specification: ${
				error instanceof Error ? error.message : String(error)
			}`,
		);
	}
	try {
		const created = (await (
			docker.createService as (
				options: Record<string, unknown>,
			) => Promise<{ ID?: string }>
		)(spec)) as { ID?: string };
		await appendUpdateEvent({
			operationId,
			stage: "queued",
			message: `Independent update executor ${serviceName} dispatched.`,
			metadata: { executorService: serviceName },
		});
		return {
			serviceName,
			serviceId: created?.ID ?? null,
			alreadyRunning: false,
		};
	} catch (error) {
		throw new UpdateManagerError(
			"UPDATE_EXECUTOR_UNAVAILABLE",
			`Could not dispatch the independent update executor: ${
				error instanceof Error ? error.message : String(error)
			}`,
		);
	}
};

/**
 * Remove temporary executor services left behind by a crashed task. Active
 * operations with a valid lease keep their executor; only terminal or missing
 * operations, or expired leases, are cleaned up.
 */
export const cleanupUpdateExecutorServices = async (
	now: Date = new Date(),
): Promise<string[]> => {
	let removed: string[] = [];
	let services: Array<{
		ID?: string;
		Spec?: { Name?: string; Labels?: Record<string, string> };
	}> = [];
	try {
		services = await docker.listServices({
			filters: { label: [`${UPDATE_EXECUTOR_LABEL}=true`] },
		});
	} catch {
		return removed;
	}
	for (const service of services) {
		const labels = service.Spec?.Labels ?? {};
		if (labels[UPDATE_EXECUTOR_LABEL] !== "true") continue;
		const name = service.Spec?.Name ?? "";
		if (!name.startsWith(UPDATE_EXECUTOR_SERVICE_PREFIX)) continue;
		const operationId = labels[UPDATE_EXECUTOR_OPERATION_LABEL];
		if (!operationId || !isValidUpdateOperationId(operationId)) continue;
		let remove = false;
		const operation = await getUpdateOperationById(operationId);
		if (!operation) remove = true;
		else if (
			operation.status === "completed" ||
			operation.status === "failed" ||
			operation.status === "rolled_back" ||
			operation.status === "manual_intervention_required"
		)
			remove = true;
		else if (operation.leaseUntil && operation.leaseUntil.getTime() < now.getTime())
			remove = true;
		if (!remove) continue;
		try {
			await docker.getService(name).remove();
			removed = [...removed, name];
		} catch {
			// Service already removed or no longer accessible.
		}
	}
	return removed;
};

export const selfRemoveExecutorService = async (
	serviceName: string,
): Promise<void> => {
	if (!serviceName.startsWith(UPDATE_EXECUTOR_SERVICE_PREFIX)) return;
	if (!SERVICE_NAME_PATTERN.test(serviceName)) return;
	try {
		await docker.getService(serviceName).remove();
	} catch {
		// Best effort: the executor task may already be stopping.
	}
};

export const markDispatchFailure = async (
	operationId: string,
	error: UpdateManagerError,
): Promise<void> => {
	const operation = await getUpdateOperationById(operationId);
	if (!operation) return;
	if (
		operation.status === "completed" ||
		operation.status === "failed" ||
		operation.status === "rolled_back" ||
		operation.status === "manual_intervention_required"
	) {
		return;
	}
	try {
		await transitionUpdateOperation({
			id: operationId,
			expectedStatuses: [operation.status as never],
			next: "failed",
			message: error.message,
			level: "error",
			metadata: error.details ?? null,
			patch: { errorCode: error.code, errorMessage: error.message },
		});
	} catch {
		// The operation may have moved concurrently; keep the original state.
	}
};

export const touchExecutorLease = async (
	operationId: string,
	owner: string,
	leaseMs: number,
): Promise<boolean> => renewUpdateOperationLease(operationId, owner, leaseMs);
