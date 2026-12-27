import { describe, expect, it, vi } from "vitest";
import {
	buildExecutorServiceSpec,
	classifyDockerUpdateState,
	evaluateServiceRuntime,
	inspectServiceRuntime,
	isOfficialNotployImage,
	isValidUpdateOperationId,
	parseImageReference,
	parseServiceInspect,
	parseServiceTasks,
	updateExecutorServiceName,
	verifyPlatformServices,
} from "@notploy/server/services/update";
import { assessStaleUpdateOperation } from "@notploy/server/services/update/recovery-inspect";
import { isValidTransition } from "@notploy/server/services/update/operations";

const TARGET_DIGEST = `sha256:${"1".repeat(64)}`;
const SOURCE_DIGEST = `sha256:${"a".repeat(64)}`;
const TARGET_REF = `ghcr.io/skygenesisenterprise/notploy@${TARGET_DIGEST}`;
const SOURCE_REF = "ghcr.io/skygenesisenterprise/notploy:v1.4.8";
const REPO = "ghcr.io/skygenesisenterprise/notploy";

interface ServiceConfig {
	image: string;
	replicas?: number;
	running?: number;
	updateState?: string;
	envTag?: string | null;
	taskImage?: string | null;
	taskState?: string;
	readinessFail?: boolean;
	imageLabel?: string;
	missing?: boolean;
	updateStates?: string[];
}

const makeRunner = (configs: Record<string, ServiceConfig>) => {
	let serviceCall = 0;
	return async (command: string): Promise<string> => {
		if (command.startsWith("docker service inspect")) {
			const service = command.trim().split(/\s+/).at(-1) ?? "";
			const config = configs[service];
			if (!config || config.missing) {
				throw new Error(`No such service: ${service}`);
			}
			const stateIndex = serviceCall;
			serviceCall += 1;
			const updateState =
				config.updateStates?.[Math.min(stateIndex, config.updateStates.length - 1)] ??
				config.updateState ??
				"completed";
			const env =
				config.envTag === null
					? []
					: [`RELEASE_TAG=${config.envTag ?? "v1.4.9"}`];
			return JSON.stringify([
				{
					Spec: {
						Mode: { Replicated: { Replicas: config.replicas ?? 1 } },
						TaskTemplate: {
							ContainerSpec: { Image: config.image, Env: env },
						},
					},
					UpdateStatus: updateState ? { State: updateState } : null,
				},
			]);
		}
		if (command.startsWith("docker service ps")) {
			const service = command.trim().split(/\s+/).at(-1) ?? "";
			const config = configs[service];
			if (!config || config.missing) throw new Error(`No such service: ${service}`);
			const expected = config.replicas ?? 1;
			const running = config.running ?? expected;
			const lines: string[] = [];
			for (let index = 0; index < expected; index++) {
				const isRunning = index < running;
				lines.push(
					JSON.stringify({
						CurrentState: isRunning
							? (config.taskState ?? "Running 2 minutes ago")
							: "Pending 1 second ago",
						DesiredState: "Running",
						Error: "",
						Image: config.taskImage ?? config.image,
						Node: "node-1",
						Slot: index + 1,
					}),
				);
			}
			return lines.join("\n");
		}
		if (command === "docker node ls --format '{{.ID}}'") {
			return "node-1\nnode-2\n";
		}
		if (command.includes(".RepoDigests")) {
			return JSON.stringify([`${REPO}@${TARGET_DIGEST}`]);
		}
		if (command.includes("org.opencontainers.image.version")) {
			const serviceLabel = Object.values(configs)[0]?.imageLabel ?? "v1.4.9";
			return serviceLabel;
		}
		if (command.startsWith("docker ps -q")) {
			return "abcdef123456\n";
		}
		if (command.startsWith("docker exec ")) {
			const failing = Object.values(configs).some((config) => config.readinessFail);
			if (failing) throw new Error("readiness probe failed");
			return "";
		}
		throw new Error(`Unexpected command: ${command}`);
	};
};

const baseVerifyOptions = (
	configs: Record<string, ServiceConfig>,
	overrides: Partial<Parameters<typeof verifyPlatformServices>[0]> = {},
) => ({
	services: Object.keys(configs),
	expectedImageRef: TARGET_REF,
	expectedRepository: REPO,
	expectedDigest: TARGET_DIGEST,
	targetTag: "v1.4.9",
	targetVersion: "1.4.9",
	sourceImageDigest: SOURCE_DIGEST,
	sourceImageRefs: Object.fromEntries(
		Object.keys(configs).map((service) => [service, SOURCE_REF]),
	),
	probeReadiness: false,
	runner: makeRunner(configs),
	timeoutMs: 0,
	pollMs: 1,
	sleep: async () => undefined,
	now: () => 0,
	...overrides,
});

describe("Docker update state interpretation", () => {
	it("maps every Docker update state explicitly", () => {
		expect(classifyDockerUpdateState("updating")).toBe("updating");
		expect(classifyDockerUpdateState("completed")).toBe("completed");
		expect(classifyDockerUpdateState("paused")).toBe("paused");
		expect(classifyDockerUpdateState("rollback_started")).toBe("rollback_started");
		expect(classifyDockerUpdateState("rollback_completed")).toBe("rollback_completed");
		expect(classifyDockerUpdateState("rollback_paused")).toBe("rollback_paused");
		expect(classifyDockerUpdateState("")).toBe("unknown");
		expect(classifyDockerUpdateState("something-else")).toBe("unknown");
	});

	it("parses structured service inspection and tasks instead of text", () => {
		const snapshot = parseServiceInspect(
			"notploy-api",
			JSON.stringify([
				{
					Spec: {
						Mode: { Replicated: { Replicas: 2 } },
						TaskTemplate: {
							ContainerSpec: {
								Image: TARGET_REF,
								Env: ["RELEASE_TAG=v1.4.9", "PORT=4000"],
							},
						},
					},
					UpdateStatus: { State: "completed", Message: "done" },
				},
			]),
		);
		expect(snapshot).toMatchObject({
			mode: "replicated",
			expectedReplicas: 2,
			updateState: "completed",
			serviceImage: TARGET_REF,
		});
		expect(snapshot.env.RELEASE_TAG).toBe("v1.4.9");
		const tasks = parseServiceTasks(
			[
				JSON.stringify({
					CurrentState: "Running 1 minute ago",
					DesiredState: "Running",
					Image: TARGET_REF,
					Slot: 1,
				}),
				JSON.stringify({
					CurrentState: "Shutdown 2 minutes ago",
					DesiredState: "Shutdown",
					Image: SOURCE_REF,
					Slot: 2,
				}),
			].join("\n"),
		);
		expect(tasks).toHaveLength(2);
		expect(tasks[0]?.image).toBe(TARGET_REF);
		expect(tasks[1]?.desiredState).toBe("Shutdown");
	});

	it("parses image references and distinguishes index vs platform digests", () => {
		expect(parseImageReference(TARGET_REF)).toEqual({
			repository: REPO,
			tag: null,
			digest: TARGET_DIGEST,
		});
		expect(parseImageReference(`${REPO}:v1.4.9@${TARGET_DIGEST}`)).toMatchObject({
			tag: "v1.4.9",
			digest: TARGET_DIGEST,
		});
		expect(isOfficialNotployImage(TARGET_REF)).toBe(true);
		expect(isOfficialNotployImage("ghcr.io/evil/notploy:v1.4.9")).toBe(false);
		expect(isOfficialNotployImage("v1.4.9; rm -rf /")).toBe(false);
	});

	it("permits explicit lifecycle transitions including rollback states", () => {
		expect(isValidTransition("health_checking", "completed")).toBe(true);
		expect(isValidTransition("health_checking", "rolling_back")).toBe(true);
		expect(isValidTransition("rolling_back", "rolled_back")).toBe(true);
		expect(isValidTransition("health_checking", "rolled_back")).toBe(true);
		expect(isValidTransition("completed", "installing")).toBe(false);
		expect(isValidTransition("rollback_completed" as never, "completed")).toBe(false);
	});
});

describe("install health verification", () => {
	it("accepts a completed update only with expected digest, replicas and readiness", async () => {
		const configs = {
			notploy: { image: TARGET_REF, envTag: "v1.4.9" },
			"notploy-api": { image: TARGET_REF, envTag: "v1.4.9" },
		};
		const report = await verifyPlatformServices(
			baseVerifyOptions(configs, { probeReadiness: true }),
		);
		expect(report.status).toBe("completed");
		expect(report.healthy).toBe(true);
		expect(report.observed.notploy?.runningReplicas).toBe(1);
		expect(report.expected.digest).toBe(TARGET_DIGEST);
	});

	it("never reports success with zero running tasks", async () => {
		const configs = {
			notploy: { image: TARGET_REF, envTag: "v1.4.9", running: 0 },
		};
		const report = await verifyPlatformServices(baseVerifyOptions(configs));
		expect(report.status).toBe("failed");
		expect(report.healthy).toBe(false);
		expect(report.detail).toContain("running tasks");
	});

	it("rejects zero configured replicas for a required platform service", async () => {
		const configs = {
			notploy: { image: TARGET_REF, envTag: "v1.4.9", replicas: 0, running: 0 },
		};
		const report = await verifyPlatformServices(baseVerifyOptions(configs));
		expect(report.status).toBe("failed");
		expect(report.detail).toContain("zero required replicas");
	});

	it("rejects partial replica availability", async () => {
		const configs = {
			"notploy-api": {
				image: TARGET_REF,
				envTag: "v1.4.9",
				replicas: 2,
				running: 1,
			},
		};
		const report = await verifyPlatformServices(baseVerifyOptions(configs));
		expect(report.status).toBe("failed");
		expect(report.detail).toContain("1/2 running tasks");
	});

	it("fails an update whose service image is not the target digest", async () => {
		const configs = {
			notploy: { image: `${REPO}:v1.4.9`, envTag: "v1.4.9" },
		};
		const report = await verifyPlatformServices(baseVerifyOptions(configs));
		expect(report.status).toBe("failed");
		expect(report.detail).toContain("wrong service image");
	});

	it("fails an update whose running task image is not the target digest", async () => {
		const configs = {
			notploy: {
				image: TARGET_REF,
				envTag: "v1.4.9",
				taskImage: `${REPO}:v1.4.8`,
			},
		};
		const report = await verifyPlatformServices(baseVerifyOptions(configs));
		expect(report.status).toBe("failed");
		expect(report.detail).toContain("running task image");
	});

	it("fails on a missing platform service instead of skipping it", async () => {
		const configs = {
			notploy: { image: TARGET_REF, envTag: "v1.4.9" },
			"notploy-api": { image: TARGET_REF, missing: true },
		};
		const report = await verifyPlatformServices(baseVerifyOptions(configs));
		expect(report.status).toBe("manual_intervention_required");
		expect(report.detail).toContain("notploy-api");
	});

	it("reports rolled_back when Docker rolled back to the previous image", async () => {
		const onRollbackStarted = vi.fn();
		const configs = {
			notploy: {
				image: SOURCE_REF,
				envTag: "v1.4.8",
				updateStates: ["rollback_started", "rollback_completed"],
			},
		};
		let clock = 0;
		const report = await verifyPlatformServices(
			baseVerifyOptions(configs, {
				timeoutMs: 100,
				pollMs: 10,
				now: () => clock,
				sleep: async () => {
					clock += 100;
				},
				onRollbackStarted,
			}),
		);
		expect(onRollbackStarted).toHaveBeenCalledTimes(1);
		expect(report.status).toBe("rolled_back");
		expect(report.healthy).toBe(false);
		expect(report.detail).toContain("rolled back");
	});

	it("reports manual intervention when rollback did not restore the previous image", async () => {
		const configs = {
			notploy: {
				image: TARGET_REF,
				envTag: "v1.4.9",
				updateState: "rollback_completed",
			},
		};
		const report = await verifyPlatformServices(baseVerifyOptions(configs));
		expect(report.status).toBe("manual_intervention_required");
		expect(report.detail).toContain("restoration of the previous image");
	});

	it("reports manual intervention when Docker rollback is paused", async () => {
		const configs = {
			notploy: {
				image: SOURCE_REF,
				envTag: "v1.4.8",
				updateState: "rollback_paused",
			},
		};
		const report = await verifyPlatformServices(baseVerifyOptions(configs));
		expect(report.status).toBe("manual_intervention_required");
		expect(report.detail).toContain("rollback is paused");
	});

	it("reports manual intervention when a Docker update is paused", async () => {
		const configs = {
			notploy: { image: TARGET_REF, envTag: "v1.4.9", updateState: "paused" },
		};
		const report = await verifyPlatformServices(baseVerifyOptions(configs));
		expect(report.status).toBe("manual_intervention_required");
		expect(report.detail).toContain("paused");
	});

	it("treats an unknown or absent Docker update status as pending then ambiguous", async () => {
		const configs = {
			notploy: { image: TARGET_REF, envTag: "v1.4.9", updateState: "" },
		};
		const report = await verifyPlatformServices(baseVerifyOptions(configs));
		expect(report.status).toBe("manual_intervention_required");
		expect(report.detail).toContain("unavailable or unknown");
	});

	it("rejects mixed target and rolled-back platform services", async () => {
		const configs = {
			notploy: { image: TARGET_REF, envTag: "v1.4.9", updateState: "completed" },
			"notploy-api": {
				image: SOURCE_REF,
				envTag: "v1.4.8",
				updateState: "rollback_completed",
			},
		};
		const report = await verifyPlatformServices(baseVerifyOptions(configs));
		expect(report.status).toBe("manual_intervention_required");
		expect(report.detail).toContain("Partial rollback");
	});

	it("fails verification when application readiness does not answer", async () => {
		const configs = {
			"notploy-api": {
				image: TARGET_REF,
				envTag: "v1.4.9",
				readinessFail: true,
			},
		};
		const report = await verifyPlatformServices(
			baseVerifyOptions(configs, { probeReadiness: true }),
		);
		expect(report.status).toBe("failed");
		expect(report.detail).toContain("readiness probe failed");
	});

	it("rejects mismatched RELEASE_TAG and runtime image metadata as sole proof", async () => {
		const envMismatch = await verifyPlatformServices(
			baseVerifyOptions({
				notploy: { image: TARGET_REF, envTag: "v1.4.8" },
			}),
		);
		expect(envMismatch.status).toBe("failed");
		expect(envMismatch.detail).toContain("RELEASE_TAG");

		const labelMismatch = await verifyPlatformServices(
			baseVerifyOptions({
				notploy: { image: TARGET_REF, envTag: "v1.4.9", imageLabel: "v1.4.7" },
			}),
		);
		expect(labelMismatch.status).toBe("failed");
		expect(labelMismatch.detail).toContain("version metadata");
	});

	it("evaluates a single runtime directly with structured details", async () => {
		const configs = {
			notploy: { image: TARGET_REF, envTag: "v1.4.9" },
		};
		const runtime = await inspectServiceRuntime("notploy", {
			runner: makeRunner(configs),
			probeReadiness: false,
		});
		const result = evaluateServiceRuntime(runtime, {
			expectedRepository: REPO,
			expectedDigest: TARGET_DIGEST,
			expectedImageRef: TARGET_REF,
			targetTag: "v1.4.9",
			targetVersion: "1.4.9",
			acceptedDigests: new Set([TARGET_DIGEST]),
			sourceImageDigest: SOURCE_DIGEST,
			sourceImageRef: SOURCE_REF,
			probeReadiness: false,
		});
		expect(result.healthy).toBe(true);
		expect(result.runningReplicas).toBe(1);
		expect(result.imageMatches).toBe(true);
		expect(result.taskImagesMatch).toBe(true);
	});
});

describe("stale operation recovery inspection", () => {
	const operation = (overrides: Record<string, unknown> = {}) =>
		({
			id: "op-recovery",
			targetVersion: "1.4.9",
			sourceVersion: "1.4.8",
			targetImageDigest: TARGET_DIGEST,
			sourceImageDigest: SOURCE_DIGEST,
			...overrides,
		}) as never;

	it("completes an operation when every service is verified on the target", async () => {
		const configs = {
			notploy: { image: TARGET_REF, envTag: "v1.4.9" },
			"notploy-api": { image: TARGET_REF, envTag: "v1.4.9" },
		};
		const result = await assessStaleUpdateOperation(
			operation(),
			["notploy", "notploy-api"],
			{ runner: makeRunner(configs) },
		);
		expect(result.status).toBe("completed");
	});

	it("closes safely when every service remains on the source release", async () => {
		const configs = {
			notploy: { image: SOURCE_REF, envTag: "v1.4.8" },
			"notploy-api": { image: SOURCE_REF, envTag: "v1.4.8" },
		};
		const result = await assessStaleUpdateOperation(
			operation(),
			["notploy", "notploy-api"],
			{ runner: makeRunner(configs) },
		);
		expect(result.status).toBe("failed");
	});

	it("reports rolled_back when Docker rolled back to the source release", async () => {
		const configs = {
			notploy: {
				image: SOURCE_REF,
				envTag: "v1.4.8",
				updateState: "rollback_completed",
			},
			"notploy-api": {
				image: SOURCE_REF,
				envTag: "v1.4.8",
				updateState: "rollback_completed",
			},
		};
		const result = await assessStaleUpdateOperation(
			operation(),
			["notploy", "notploy-api"],
			{ runner: makeRunner(configs) },
		);
		expect(result.status).toBe("rolled_back");
	});

	it("requires manual intervention on a mixed or unreadable state", async () => {
		const configs = {
			notploy: { image: TARGET_REF, envTag: "v1.4.9" },
			"notploy-api": { image: SOURCE_REF, envTag: "v1.4.8" },
		};
		const mixed = await assessStaleUpdateOperation(
			operation(),
			["notploy", "notploy-api"],
			{ runner: makeRunner(configs) },
		);
		expect(mixed.status).toBe("manual_intervention_required");
		expect(mixed.metadata).toMatchObject({
			expected: { targetImageDigest: TARGET_DIGEST },
			observed: { notploy: { serviceImage: TARGET_REF } },
		});
		const missing = await assessStaleUpdateOperation(
			operation(),
			["notploy", "notploy-api"],
			{ runner: makeRunner({}) },
		);
		expect(missing.status).toBe("manual_intervention_required");
	});
});

describe("independent executor dispatch specification", () => {
	const sourceSpec = {
		Name: "notploy-api",
		Labels: { legacy: "true" },
		TaskTemplate: {
			ContainerSpec: {
				Image: "ghcr.io/skygenesisenterprise/notploy:v1.4.8",
				Command: ["/bin/sh", "-c", "evil"],
				Args: ["--port", "4000"],
				Env: [
					"DATABASE_URL=postgres://secret",
					"NOTPLOY_ROLE=api",
					"NOTPLOY_COMMAND=rm -rf /",
					"NOTPLOY_RUN_MIGRATIONS=1",
				],
				Mounts: [
					{ Type: "bind", Target: "/var/run/docker.sock" },
					{ Type: "bind", Target: "/etc/notploy" },
				],
				Secrets: [{ SecretName: "notploy_postgres_password" }],
			},
			RestartPolicy: { Condition: "any" },
			Networks: [{ Target: "notploy-network" }],
		},
		UpdateConfig: { Parallelism: 1 },
		RollbackConfig: { Parallelism: 1 },
		EndpointSpec: { Ports: [{ TargetPort: 4000, PublishedPort: 4000 }] },
	};

	it("builds a one-shot isolated executor service without ports or command overrides", () => {
		const spec = buildExecutorServiceSpec(sourceSpec, "operation_123") as any;
		expect(spec.Name).toBe("notploy-update-executor-operation_123");
		expect(spec.Labels).toEqual({
			"notploy.update.executor": "true",
			"notploy.update.operation": "operation_123",
		});
		expect(spec.Mode).toEqual({ Replicated: { Replicas: 1 } });
		expect(spec.EndpointSpec).toBeUndefined();
		expect(spec.UpdateConfig).toBeUndefined();
		expect(spec.RollbackConfig).toBeUndefined();
		expect(spec.TaskTemplate.RestartPolicy.Condition).toBe("none");
		expect(spec.TaskTemplate.ContainerSpec.Args).toEqual([
			"update-executor",
			"operation_123",
		]);
		expect(spec.TaskTemplate.ContainerSpec.Command).toBeUndefined();
		expect(spec.TaskTemplate.ContainerSpec.Env).toEqual(
			expect.arrayContaining([
				"DATABASE_URL=postgres://secret",
				"NOTPLOY_ROLE=update-executor",
				"NOTPLOY_UPDATE_OPERATION_ID=operation_123",
				"NOTPLOY_UPDATE_EXECUTOR_SERVICE=notploy-update-executor-operation_123",
				"NOTPLOY_RUN_MIGRATIONS=0",
			]),
		);
		expect(
			spec.TaskTemplate.ContainerSpec.Env.some((entry: string) =>
				entry.startsWith("NOTPLOY_COMMAND="),
			),
		).toBe(false);
		expect(spec.TaskTemplate.ContainerSpec.Mounts).toHaveLength(2);
		expect(spec.TaskTemplate.ContainerSpec.Secrets).toHaveLength(1);
		expect(spec.TaskTemplate.Networks).toHaveLength(1);
	});

	it("rejects arbitrary repositories, missing docker socket and unsafe operation ids", () => {
		expect(() =>
			buildExecutorServiceSpec(
				{
					...sourceSpec,
					TaskTemplate: {
						...sourceSpec.TaskTemplate,
						ContainerSpec: {
							...sourceSpec.TaskTemplate.ContainerSpec,
							Image: "ghcr.io/evil/notploy:v1.4.8",
						},
					},
				},
				"operation_123",
			),
		).toThrow(/official Notploy image/);
		expect(() =>
			buildExecutorServiceSpec(
				{
					...sourceSpec,
					TaskTemplate: {
						...sourceSpec.TaskTemplate,
						ContainerSpec: {
							...sourceSpec.TaskTemplate.ContainerSpec,
							Mounts: [{ Type: "bind", Target: "/etc/notploy" }],
						},
					},
				},
				"operation_123",
			),
		).toThrow(/docker\.sock/);
		expect(() => updateExecutorServiceName("bad name; rm -rf /")).toThrow();
		expect(isValidUpdateOperationId("operation_123-safe")).toBe(true);
		expect(isValidUpdateOperationId("../other")).toBe(false);
		expect(isValidUpdateOperationId("a b")).toBe(false);
	});
});
