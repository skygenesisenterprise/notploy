import { NOTPLOY_IMAGE, normalizeVersion } from "./version";

/**
 * Structured Docker/platform verification for the update executor.
 *
 * Docker update states are interpreted explicitly; an empty or unknown state
 * never establishes success. Running tasks are verified from structured JSON,
 * never from "at least one Running line" or an empty task list. The expected
 * image identity (official repository + immutable digest) and the observed
 * service/task images are compared with trusted Docker metadata.
 */

export type DockerUpdateStateKind =
	| "updating"
	| "completed"
	| "paused"
	| "rollback_started"
	| "rollback_completed"
	| "rollback_paused"
	| "unknown";

export interface DockerCommandRunner {
	(command: string): Promise<string>;
}

export interface PendingCommandRunner {
	(command: string): Promise<string | null>;
}

export interface ServiceSnapshot {
	service: string;
	mode: "replicated" | "global";
	expectedReplicas: number | null;
	rawUpdateState: string;
	updateState: DockerUpdateStateKind;
	updateMessage: string | null;
	serviceImage: string;
	env: Record<string, string>;
}

export interface ServiceTask {
	currentState: string;
	desiredState: string;
	error: string;
	image: string;
	node: string;
	slot: number | null;
}

export interface ServiceRuntime {
	service: string;
	exists: boolean;
	error: string | null;
	snapshot: ServiceSnapshot | null;
	tasks: ServiceTask[];
	runningReplicas: number;
	expectedReplicas: number | null;
	updateState: DockerUpdateStateKind;
	rawUpdateState: string;
	updateMessage: string | null;
	serviceImage: string | null;
	releaseTag: string | null;
	readiness: { ready: boolean; detail: string } | null;
	runtimeLabelVersion: string | null;
}

export type PlatformHealthStatus =
	| "completed"
	| "rolled_back"
	| "failed"
	| "manual_intervention_required"
	| "pending";

export interface ExposedIdentity {
	service: string;
	serviceImage: string | null;
	taskImages: string[];
	runningReplicas: number;
	expectedReplicas: number | null;
	updateState: string;
	releaseTag: string | null;
}

export interface PlatformHealthReport {
	status: PlatformHealthStatus;
	healthy: boolean;
	detail: string;
	services: string[];
	observed: Record<string, ExposedIdentity>;
	expected: {
		imageRef: string;
		digest: string;
		tag: string;
		version: string;
		sourceImageDigest: string | null;
		sourceImageRefs: Record<string, string | null>;
	};
}

export const MANAGED_PLATFORM_SERVICES = ["notploy", "notploy-api"] as const;

const SAFE_SERVICE_NAME = /^(?:notploy|notploy-api)$/;
const SAFE_DIGEST = /^sha256:[0-9a-f]{64}$/;
const SAFE_REFERENCE = /^[A-Za-z0-9./:@_+-]+$/;
const SAFE_CONTAINER_ID = /^[a-f0-9]{12,64}$/i;

export const assertSafeServiceName = (service: string): string => {
	if (!SAFE_SERVICE_NAME.test(service)) {
		throw new Error(`Unmanaged platform service requested: ${service}`);
	}
	return service;
};

export const assertSafeImageReference = (reference: string): string => {
	if (!reference || reference.length > 512 || !SAFE_REFERENCE.test(reference)) {
		throw new Error("Unsafe image reference.");
	}
	return reference;
};

export const isOfficialNotployImage = (reference: string | null): boolean => {
	if (!reference) return false;
	const parsed = parseImageReference(reference);
	return Boolean(parsed && parsed.repository === NOTPLOY_IMAGE);
};

export interface ParsedImageReference {
	repository: string;
	tag: string | null;
	digest: string | null;
}

export const parseImageReference = (
	reference: string | null | undefined,
): ParsedImageReference | null => {
	if (!reference || !SAFE_REFERENCE.test(reference)) return null;
	const trimmed = reference.trim();
	const at = trimmed.indexOf("@");
	const beforeDigest = at >= 0 ? trimmed.slice(0, at) : trimmed;
	const digest = at >= 0 ? trimmed.slice(at + 1) : null;
	if (digest && !SAFE_DIGEST.test(digest)) return null;
	const lastSlash = beforeDigest.lastIndexOf("/");
	const lastColon = beforeDigest.lastIndexOf(":");
	let repository = beforeDigest;
	let tag: string | null = null;
	if (lastColon > lastSlash) {
		repository = beforeDigest.slice(0, lastColon);
		tag = beforeDigest.slice(lastColon + 1);
	}
	if (!repository) return null;
	return { repository, tag, digest };
};

export const classifyDockerUpdateState = (
	raw: string | null | undefined,
): DockerUpdateStateKind => {
	const value = (raw ?? "").trim().toLowerCase();
	switch (value) {
		case "updating":
			return "updating";
		case "completed":
			return "completed";
		case "paused":
			return "paused";
		case "rollback_started":
			return "rollback_started";
		case "rollback_completed":
			return "rollback_completed";
		case "rollback_paused":
			return "rollback_paused";
		default:
			return "unknown";
	}
};

const parseEnv = (value: unknown): Record<string, string> => {
	const env: Record<string, string> = {};
	if (!Array.isArray(value)) return env;
	for (const entry of value) {
		if (typeof entry !== "string") continue;
		const index = entry.indexOf("=");
		if (index <= 0) continue;
		env[entry.slice(0, index)] = entry.slice(index + 1);
	}
	return env;
};

export const parseServiceInspect = (
	service: string,
	raw: string,
): ServiceSnapshot => {
	const parsed = JSON.parse(raw) as unknown;
	const items = Array.isArray(parsed) ? parsed : [parsed];
	const first = items[0] as Record<string, any> | undefined;
	if (!first || typeof first !== "object") {
		throw new Error(`Docker returned no inspection data for ${service}.`);
	}
	const spec = (first.Spec ?? {}) as Record<string, any>;
	const taskTemplate = (spec.TaskTemplate ?? {}) as Record<string, any>;
	const containerSpec = (taskTemplate.ContainerSpec ?? {}) as Record<
		string,
		any
	>;
	const modeSpec = (spec.Mode ?? {}) as Record<string, any>;
	let mode: "replicated" | "global" = "replicated";
	let expectedReplicas: number | null = 1;
	if (modeSpec.Global) {
		mode = "global";
		expectedReplicas = null;
	} else if (modeSpec.Replicated) {
		const replicas = Number(modeSpec.Replicated.Replicas);
		expectedReplicas = Number.isFinite(replicas) ? replicas : 1;
	}
	const updateStatus = (first.UpdateStatus ?? {}) as Record<string, any>;
	const rawUpdateState =
		typeof updateStatus.State === "string" ? updateStatus.State : "";
	return {
		service,
		mode,
		expectedReplicas,
		rawUpdateState,
		updateState: classifyDockerUpdateState(rawUpdateState),
		updateMessage:
			typeof updateStatus.Message === "string" ? updateStatus.Message : null,
		serviceImage:
			typeof containerSpec.Image === "string" ? containerSpec.Image : "",
		env: parseEnv(containerSpec.Env),
	};
};

export const parseServiceTasks = (raw: string): ServiceTask[] => {
	const tasks: ServiceTask[] = [];
	for (const line of raw.split("\n")) {
		const trimmed = line.trim();
		if (!trimmed) continue;
		let value: Record<string, unknown>;
		try {
			const parsed = JSON.parse(trimmed) as unknown;
			if (!parsed || typeof parsed !== "object") continue;
			value =
				Array.isArray(parsed) && parsed[0] && typeof parsed[0] === "object"
					? (parsed[0] as Record<string, unknown>)
					: (parsed as Record<string, unknown>);
		} catch {
			continue;
		}
		const get = (...keys: string[]): string => {
			for (const key of keys) {
				const entry = value[key];
				if (typeof entry === "string") return entry;
			}
			return "";
		};
		const slotValue = value.Slot ?? value.slot;
		const slot =
			typeof slotValue === "number"
				? slotValue
				: typeof slotValue === "string" && /^\d+$/.test(slotValue)
					? Number(slotValue)
					: null;
		tasks.push({
			currentState: get("CurrentState", "currentState"),
			desiredState: get("DesiredState", "desiredState"),
			error: get("Error", "error"),
			image: get("Image", "image"),
			node: get("Node", "node"),
			slot,
		});
	}
	return tasks;
};

export const isRunningTask = (task: ServiceTask): boolean => {
	const desired = task.desiredState.trim().toLowerCase();
	const current = task.currentState.trim().toLowerCase();
	const desiredOk = desired === "" || desired === "running";
	return desiredOk && current.startsWith("running");
};

export const extractDigests = (references: string[]): string[] => {
	const digests: string[] = [];
	for (const reference of references) {
		const parsed = parseImageReference(reference);
		if (parsed?.digest) digests.push(parsed.digest);
	}
	return [...new Set(digests)];
};

export const digestMatchesExpected = (
	observedReference: string | null | undefined,
	expectedRepository: string,
	expectedDigest: string,
	acceptedDigests: Set<string>,
): boolean => {
	if (!observedReference) return false;
	const parsed = parseImageReference(observedReference);
	if (!parsed) return false;
	if (parsed.repository !== expectedRepository) return false;
	if (!parsed.digest) return false;
	return parsed.digest === expectedDigest || acceptedDigests.has(parsed.digest);
};

/**
 * Collect trusted digests Docker itself associates with the expected image
 * reference (for example both the multi-architecture index digest and a
 * platform manifest digest). This avoids comparing different valid digest
 * types as if they were interchangeable.
 */
export const resolveAcceptedDigests = async (
	runner: PendingCommandRunner,
	expectedImageRef: string,
	expectedDigest: string,
): Promise<Set<string>> => {
	const accepted = new Set<string>();
	if (SAFE_DIGEST.test(expectedDigest)) accepted.add(expectedDigest);
	if (!SAFE_REFERENCE.test(expectedImageRef)) return accepted;
	try {
		const raw = await runner(
			`docker image inspect --format '{{json .RepoDigests}}' ${expectedImageRef}`,
		);
		if (raw) {
			const parsed = JSON.parse(raw) as unknown;
			if (Array.isArray(parsed)) {
				for (const digest of extractDigests(
					parsed.filter((item): item is string => typeof item === "string"),
				)) {
					accepted.add(digest);
				}
			}
		}
	} catch {
		// Docker metadata unavailable: only the expected digest is accepted.
	}
	return accepted;
};

export const resolveRuntimeLabelVersion = async (
	runner: PendingCommandRunner,
	expectedImageRef: string,
): Promise<string | null> => {
	if (!SAFE_REFERENCE.test(expectedImageRef)) return null;
	try {
		const raw = await runner(
			`docker image inspect --format '{{index .Config.Labels "org.opencontainers.image.version"}}' ${expectedImageRef}`,
		);
		if (!raw) return null;
		const trimmed = raw.trim();
		if (!trimmed || trimmed === "<no value>" || trimmed === "dev") return null;
		return normalizeVersion(trimmed);
	} catch {
		return null;
	}
};

const normalizeReferenceForCompare = (reference: string): string => {
	const parsed = parseImageReference(reference);
	if (!parsed) return reference.trim();
	return parsed.digest
		? `${parsed.repository}@${parsed.digest}`
		: parsed.tag
			? `${parsed.repository}:${parsed.tag}`
			: parsed.repository;
};

export const matchesSourceImage = (
	observedReference: string | null | undefined,
	sourceReference: string | null | undefined,
	sourceDigest: string | null | undefined,
): boolean => {
	if (!observedReference) return false;
	const observed = parseImageReference(observedReference);
	if (!observed) return false;
	if (sourceDigest && SAFE_DIGEST.test(sourceDigest)) {
		if (observed.digest === sourceDigest) return true;
	}
	if (sourceReference) {
		const source = parseImageReference(sourceReference);
		if (source) {
			if (source.digest && observed.digest === source.digest) return true;
			if (
				!source.digest &&
				observed.repository === source.repository &&
				observed.tag === source.tag
			)
				return true;
			if (
				normalizeReferenceForCompare(sourceReference) ===
				normalizeReferenceForCompare(observedReference)
			)
				return true;
		}
	}
	return false;
};

export const probeApplicationReadiness = async (
	service: string,
	port: number,
	path: string,
	runner: PendingCommandRunner,
): Promise<{ ready: boolean; detail: string }> => {
	if (!SAFE_SERVICE_NAME.test(service)) {
		return { ready: false, detail: "unmanaged service" };
	}
	try {
		const ids = await runner(
			`docker ps -q --filter label=com.docker.swarm.service.name=${service}`,
		);
		const id = (ids ?? "")
			.split("\n")
			.map((line) => line.trim())
			.find((line) => SAFE_CONTAINER_ID.test(line));
		if (!id) {
			return {
				ready: false,
				detail: `${service}: no running task container found for readiness probe`,
			};
		}
		await runner(
			`docker exec ${id} node -e "fetch('http://127.0.0.1:${port}${path}').then((r) => process.exit(r.status < 500 ? 0 : 1)).catch(() => process.exit(1))"`,
		);
		return { ready: true, detail: `${service}: readiness probe answered on ${path}` };
	} catch (error) {
		return {
			ready: false,
			detail: `${service}: readiness probe failed (${error instanceof Error ? error.message : String(error)})`,
		};
	}
};

export interface InspectRuntimeOptions {
	runner: DockerCommandRunner;
	probeReadiness?: boolean;
}

export const inspectServiceRuntime = async (
	service: string,
	options: InspectRuntimeOptions,
): Promise<ServiceRuntime> => {
	if (!SAFE_SERVICE_NAME.test(service)) {
		return {
			service,
			exists: false,
			error: `Refusing to inspect unmanaged service ${service}.`,
			snapshot: null,
			tasks: [],
			runningReplicas: 0,
			expectedReplicas: null,
			updateState: "unknown",
			rawUpdateState: "",
			updateMessage: null,
			serviceImage: null,
			releaseTag: null,
			readiness: null,
			runtimeLabelVersion: null,
		};
	}
	const { runner } = options;
	let snapshot: ServiceSnapshot | null = null;
	try {
		const raw = await runner(`docker service inspect ${service}`);
		snapshot = parseServiceInspect(service, raw);
	} catch (error) {
		return {
			service,
			exists: false,
			error: `Service ${service} could not be inspected: ${
				error instanceof Error ? error.message : String(error)
			}`,
			snapshot: null,
			tasks: [],
			runningReplicas: 0,
			expectedReplicas: null,
			updateState: "unknown",
			rawUpdateState: "",
			updateMessage: null,
			serviceImage: null,
			releaseTag: null,
			readiness: null,
			runtimeLabelVersion: null,
		};
	}

	let tasks: ServiceTask[] = [];
	let taskError: string | null = null;
	try {
		const raw = await runner(
			`docker service ps --filter desired-state=running --format '{{json .}}' ${service}`,
		);
		tasks = parseServiceTasks(raw);
	} catch (error) {
		taskError = `Task inspection failed for ${service}: ${
			error instanceof Error ? error.message : String(error)
		}`;
	}
	const runningReplicas = tasks.filter(isRunningTask).length;

	let expectedReplicas = snapshot.expectedReplicas;
	if (snapshot.mode === "global") {
		try {
			const nodes = await runner("docker node ls --format '{{.ID}}'");
			const count = nodes
				.split("\n")
				.map((line) => line.trim())
				.filter(Boolean).length;
			expectedReplicas = count > 0 ? count : null;
		} catch {
			expectedReplicas = null;
		}
	}

	const releaseTag = snapshot.env.RELEASE_TAG ?? null;
	let readiness: { ready: boolean; detail: string } | null = null;
	if (options.probeReadiness) {
		if (service === "notploy-api") {
			readiness = await probeApplicationReadiness(
				service,
				4000,
				"/api/health",
				runner,
			);
		} else if (service === "notploy") {
			readiness = await probeApplicationReadiness(service, 3000, "/", runner);
		}
	}

	return {
		service,
		exists: true,
		error: taskError,
		snapshot,
		tasks,
		runningReplicas,
		expectedReplicas,
		updateState: snapshot.updateState,
		rawUpdateState: snapshot.rawUpdateState,
		updateMessage: snapshot.updateMessage,
		serviceImage: snapshot.serviceImage || null,
		releaseTag,
		readiness,
		runtimeLabelVersion: null,
	};
};

export interface ServiceEvaluationOptions {
	expectedRepository: string;
	expectedDigest: string;
	expectedImageRef: string;
	targetTag: string;
	targetVersion: string;
	acceptedDigests: Set<string>;
	sourceImageDigest: string | null;
	sourceImageRef: string | null;
	probeReadiness: boolean;
}

export interface ServiceHealthResult {
	service: string;
	exists: boolean;
	healthy: boolean;
	pending: boolean;
	rolledBack: boolean;
	manualInterventionRequired: boolean;
	failed: boolean;
	expectedReplicas: number | null;
	runningReplicas: number;
	updateState: DockerUpdateStateKind;
	rawUpdateState: string;
	updateMessage: string | null;
	serviceImage: string | null;
	taskImages: string[];
	imageMatches: boolean;
	taskImagesMatch: boolean;
	releaseTag: string | null;
	readinessReady: boolean | null;
	runtimeLabelVersion: string | null;
	detail: string;
}

export const evaluateServiceRuntime = (
	runtime: ServiceRuntime,
	options: ServiceEvaluationOptions,
): ServiceHealthResult => {
	const taskImages = runtime.tasks.map((task) => task.image).filter(Boolean);
	const runningTasks = runtime.tasks.filter(isRunningTask);
	const runningImages = runningTasks.map((task) => task.image).filter(Boolean);
	const imageMatches =
		runtime.serviceImage !== null &&
		parseImageReference(runtime.serviceImage)?.repository ===
			options.expectedRepository &&
		digestMatchesExpected(
			runtime.serviceImage,
			options.expectedRepository,
			options.expectedDigest,
			options.acceptedDigests,
		);
	const taskImagesMatch =
		runningImages.length > 0 &&
		runningImages.every((image) =>
			digestMatchesExpected(
				image,
				options.expectedRepository,
				options.expectedDigest,
				options.acceptedDigests,
			),
		);
	const base = {
		service: runtime.service,
		exists: runtime.exists,
		expectedReplicas: runtime.expectedReplicas,
		runningReplicas: runtime.runningReplicas,
		updateState: runtime.updateState,
		rawUpdateState: runtime.rawUpdateState,
		updateMessage: runtime.updateMessage,
		serviceImage: runtime.serviceImage,
		taskImages,
		imageMatches,
		taskImagesMatch,
		releaseTag: runtime.releaseTag,
		readinessReady: runtime.readiness ? runtime.readiness.ready : null,
		runtimeLabelVersion: runtime.runtimeLabelVersion,
	};

	if (!runtime.exists || !runtime.snapshot) {
		return {
			...base,
			healthy: false,
			pending: false,
			rolledBack: false,
			manualInterventionRequired: true,
			failed: true,
			detail:
				runtime.error ?? `Required platform service ${runtime.service} is missing.`,
		};
	}
	if (runtime.error) {
		return {
			...base,
			healthy: false,
			pending: false,
			rolledBack: false,
			manualInterventionRequired: false,
			failed: true,
			detail: runtime.error,
		};
	}

	// A Docker rollback means the requested target was not retained. Verify
	// restoration of the previous image reference before reporting rolled_back.
	if (runtime.updateState === "rollback_completed") {
		const restored = matchesSourceImage(
			runtime.serviceImage,
			options.sourceImageRef,
			options.sourceImageDigest,
		);
		const stillTarget = digestMatchesExpected(
			runtime.serviceImage,
			options.expectedRepository,
			options.expectedDigest,
			options.acceptedDigests,
		);
		if (restored && !stillTarget) {
			return {
				...base,
				healthy: false,
				pending: false,
				rolledBack: true,
				manualInterventionRequired: false,
				failed: false,
				detail: `Docker rolled back ${runtime.service} to the previous image ${runtime.serviceImage}.`,
			};
		}
		return {
			...base,
			healthy: false,
			pending: false,
			rolledBack: false,
			manualInterventionRequired: true,
			failed: true,
			detail: `Docker reported rollback_completed for ${runtime.service}, but restoration of the previous image could not be verified. Observed image: ${runtime.serviceImage ?? "unknown"}; expected previous image: ${options.sourceImageRef ?? options.sourceImageDigest ?? "unrecorded"}.`,
		};
	}
	if (runtime.updateState === "rollback_paused") {
		return {
			...base,
			healthy: false,
			pending: false,
			rolledBack: false,
			manualInterventionRequired: true,
			failed: true,
			detail: `Docker rollback is paused on ${runtime.service}. Manual intervention is required.`,
		};
	}
	if (runtime.updateState === "paused") {
		return {
			...base,
			healthy: false,
			pending: false,
			rolledBack: false,
			manualInterventionRequired: true,
			failed: true,
			detail: `Docker paused the update of ${runtime.service}. Manual intervention is required.`,
		};
	}
	if (runtime.updateState === "updating") {
		return {
			...base,
			healthy: false,
			pending: true,
			rolledBack: false,
			manualInterventionRequired: false,
			failed: false,
			detail: `${runtime.service} update is still in progress.`,
		};
	}
	if (runtime.updateState === "rollback_started") {
		return {
			...base,
			healthy: false,
			pending: true,
			rolledBack: false,
			manualInterventionRequired: false,
			failed: false,
			detail: `${runtime.service} is rolling back.`,
		};
	}
	if (runtime.updateState === "unknown") {
		return {
			...base,
			healthy: false,
			pending: true,
			rolledBack: false,
			manualInterventionRequired: false,
			failed: false,
			detail: `${runtime.service}: Docker update status is unavailable or unknown; verification is pending.`,
		};
	}

	// updateState === "completed": continue full target verification.
	if (!imageMatches) {
		return {
			...base,
			healthy: false,
			pending: false,
			rolledBack: false,
			manualInterventionRequired: false,
			failed: true,
			detail: `${runtime.service} runs the wrong service image. Observed: ${runtime.serviceImage ?? "unknown"}; expected ${options.expectedImageRef}.`,
		};
	}
	if (runtime.expectedReplicas === null) {
		return {
			...base,
			healthy: false,
			pending: true,
			rolledBack: false,
			manualInterventionRequired: false,
			failed: false,
			detail: `${runtime.service} expected replica count could not be established.`,
		};
	}
	if (runtime.expectedReplicas <= 0) {
		return {
			...base,
			healthy: false,
			pending: false,
			rolledBack: false,
			manualInterventionRequired: false,
			failed: true,
			detail: `${runtime.service} is configured with zero required replicas; platform health cannot be verified.`,
		};
	}
	if (runtime.runningReplicas !== runtime.expectedReplicas) {
		return {
			...base,
			healthy: false,
			pending: true,
			rolledBack: false,
			manualInterventionRequired: false,
			failed: false,
			detail: `${runtime.service} has ${runtime.runningReplicas}/${runtime.expectedReplicas} running tasks.`,
		};
	}
	if (!taskImagesMatch) {
		return {
			...base,
			healthy: false,
			pending: false,
			rolledBack: false,
			manualInterventionRequired: false,
			failed: true,
			detail: `${runtime.service} running task image does not match the target digest. Observed: ${runningImages.join(", ") || "none"}; expected ${options.expectedImageRef}.`,
		};
	}
	if (runtime.releaseTag && runtime.releaseTag !== options.targetTag) {
		return {
			...base,
			healthy: false,
			pending: false,
			rolledBack: false,
			manualInterventionRequired: false,
			failed: true,
			detail: `${runtime.service} reports RELEASE_TAG=${runtime.releaseTag}, expected ${options.targetTag}.`,
		};
	}
	if (
		runtime.runtimeLabelVersion &&
		runtime.runtimeLabelVersion !== options.targetVersion
	) {
		return {
			...base,
			healthy: false,
			pending: false,
			rolledBack: false,
			manualInterventionRequired: false,
			failed: true,
			detail: `${runtime.service} image version metadata reports ${runtime.runtimeLabelVersion}, expected ${options.targetVersion}.`,
		};
	}
	if (options.probeReadiness && runtime.readiness && !runtime.readiness.ready) {
		return {
			...base,
			healthy: false,
			pending: true,
			rolledBack: false,
			manualInterventionRequired: false,
			failed: false,
			detail: runtime.readiness.detail,
		};
	}
	return {
		...base,
		healthy: true,
		pending: false,
		rolledBack: false,
		manualInterventionRequired: false,
		failed: false,
		detail: `${runtime.service} is running ${options.expectedImageRef} with ${runtime.runningReplicas}/${runtime.expectedReplicas} running tasks.`,
	};
};

export interface VerifyPlatformOptions {
	services: string[];
	expectedImageRef: string;
	expectedRepository?: string;
	expectedDigest: string;
	targetTag: string;
	targetVersion: string;
	sourceImageDigest?: string | null;
	sourceImageRefs?: Record<string, string | null>;
	probeReadiness?: boolean;
	runner: DockerCommandRunner;
	timeoutMs: number;
	pollMs: number;
	sleep?: (ms: number) => Promise<void>;
	now?: () => number;
	onRollbackStarted?: () => Promise<void> | void;
	onObservation?: (report: PlatformHealthReport) => Promise<void> | void;
}

const defaultSleep = (ms: number) =>
	new Promise<void>((resolve) => setTimeout(resolve, ms));

export const verifyPlatformServices = async (
	options: VerifyPlatformOptions,
): Promise<PlatformHealthReport> => {
	const services = [...new Set(options.services)].filter((service) =>
		SAFE_SERVICE_NAME.test(service),
	);
	const expectedRepository = options.expectedRepository ?? NOTPLOY_IMAGE;
	const expected = {
		imageRef: options.expectedImageRef,
		digest: options.expectedDigest,
		tag: options.targetTag,
		version: options.targetVersion,
		sourceImageDigest: options.sourceImageDigest ?? null,
		sourceImageRefs: options.sourceImageRefs ?? {},
	};
	if (services.length === 0) {
		return {
			status: "failed",
			healthy: false,
			detail: "No managed platform services were supplied for verification.",
			services,
			observed: {},
			expected,
		};
	}
	const pendingRunner = async (command: string): Promise<string | null> => {
		try {
			return (await options.runner(command)).trim();
		} catch {
			return null;
		}
	};
	const acceptedDigests = await resolveAcceptedDigests(
		pendingRunner,
		options.expectedImageRef,
		options.expectedDigest,
	);
	const runtimeLabelVersion = await resolveRuntimeLabelVersion(
		pendingRunner,
		options.expectedImageRef,
	);
	const sleep = options.sleep ?? defaultSleep;
	const now = options.now ?? (() => Date.now());
	const deadline = now() + Math.max(options.timeoutMs, 0);
	let rollbackNotified = false;
	let lastReport: PlatformHealthReport | null = null;

	const buildReport = (
		results: ServiceHealthResult[],
		status: PlatformHealthStatus,
		detail: string,
	): PlatformHealthReport => {
		const observed: Record<string, ExposedIdentity> = {};
		for (const result of results) {
			observed[result.service] = {
				service: result.service,
				serviceImage: result.serviceImage,
				taskImages: result.taskImages,
				runningReplicas: result.runningReplicas,
				expectedReplicas: result.expectedReplicas,
				updateState: result.rawUpdateState,
				releaseTag: result.releaseTag,
			};
		}
		return {
			status,
			healthy: status === "completed",
			detail,
			services,
			observed,
			expected,
		};
	};

	while (true) {
		const results: ServiceHealthResult[] = [];
		for (const service of services) {
			const runtime = await inspectServiceRuntime(service, {
				runner: options.runner,
				probeReadiness: options.probeReadiness,
			});
			runtime.runtimeLabelVersion = runtimeLabelVersion;
			const evaluation = evaluateServiceRuntime(runtime, {
				expectedRepository,
				expectedDigest: options.expectedDigest,
				expectedImageRef: options.expectedImageRef,
				targetTag: options.targetTag,
				targetVersion: options.targetVersion,
				acceptedDigests,
				sourceImageDigest: options.sourceImageDigest ?? null,
				sourceImageRef: options.sourceImageRefs?.[service] ?? null,
				probeReadiness: Boolean(options.probeReadiness),
			});
			results.push(evaluation);
		}

		if (
			!rollbackNotified &&
			results.some(
				(result) => result.updateState === "rollback_started" && result.pending,
			)
		) {
			rollbackNotified = true;
			await options.onRollbackStarted?.();
		}

		const detail = results.map((result) => result.detail).join(" | ");
		const manual = results.find(
			(result) => result.manualInterventionRequired,
		);
		if (manual) {
			const report = buildReport(
				results,
				"manual_intervention_required",
				manual.detail,
			);
			lastReport = report;
			await options.onObservation?.(report);
			return report;
		}
		const failed = results.find((result) => result.failed);
		if (failed) {
			const report = buildReport(results, "failed", failed.detail);
			lastReport = report;
			await options.onObservation?.(report);
			return report;
		}
		const rolledBack = results.filter((result) => result.rolledBack);
		if (rolledBack.length > 0) {
			const allRolledBack = rolledBack.length === results.length;
			const report = buildReport(
				results,
				allRolledBack ? "rolled_back" : "manual_intervention_required",
				allRolledBack
					? detail
					: `Partial rollback: ${rolledBack
							.map((result) => result.service)
							.join(", ")} rolled back while other services did not. Manual verification is required.`,
			);
			lastReport = report;
			await options.onObservation?.(report);
			return report;
		}
		const allHealthy = results.every((result) => result.healthy);
		if (allHealthy) {
			const report = buildReport(results, "completed", detail);
			lastReport = report;
			await options.onObservation?.(report);
			return report;
		}
		const pending = results.filter((result) => result.pending);
		lastReport = buildReport(results, "pending", detail);
		await options.onObservation?.(lastReport);
		if (now() >= deadline) {
			const ambiguous = pending.some(
				(result) =>
					result.updateState === "updating" ||
					result.updateState === "rollback_started" ||
					result.updateState === "unknown",
			);
			const timeoutReport = buildReport(
				results,
				ambiguous ? "manual_intervention_required" : "failed",
				`Verification timed out after ${options.timeoutMs} ms: ${detail}`,
			);
			await options.onObservation?.(timeoutReport);
			return timeoutReport;
		}
		await sleep(options.pollMs);
	}
};

export const summarizeHealthReport = (report: PlatformHealthReport) => ({
	status: report.status,
	healthy: report.healthy,
	detail: report.detail,
	services: report.services,
	expected: report.expected,
	observed: report.observed,
});
