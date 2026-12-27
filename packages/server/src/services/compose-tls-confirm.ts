import type Dockerode from "dockerode";
import { createDomainLabels } from "../utils/docker/domain";
import { getRemoteDocker } from "../utils/servers/remote-docker";
import { db, deployments, domains } from "../db";
import { and, eq, sql } from "drizzle-orm";
import { getTraefikRuntimeOverview } from "./traefik-runtime";
import { isCentralizedIngress, resolveIngressTarget } from "./ingress";
import { findComposeAllocation } from "./port-allocation";

type RuntimeDiagnostic = {
	code: string;
	detail?: string;
};

type RuntimeEvidence =
	| { ok: true; source: "docker-compose" | "docker-swarm" }
	| { ok: false; source: "docker-compose" | "docker-swarm" | "unavailable"; diagnostic: RuntimeDiagnostic };

interface ContainerLike {
	State?: string;
	Labels?: Record<string, string> | null;
	NetworkSettings?: { Networks?: Record<string, unknown> } | null;
}

interface ServiceNetworkLike {
	Target?: string;
}

interface ServiceLike {
	ID?: string;
	Spec?: {
		Name?: string;
		Labels?: Record<string, string> | null;
		TaskTemplate?: { Networks?: ServiceNetworkLike[] | null } | null;
	};
	Endpoint?: {
		Spec?: { Name?: string } | null;
		VirtualIPs?: Array<{ NetworkID?: string }> | null;
	};
	UpdateStatus?: { State?: string } | null;
	ServiceStatus?: { RunningTasks?: number; DesiredTasks?: number } | null;
}

interface TaskLike {
	DesiredState?: string;
	Status?: { State?: string } | null;
}

interface NetworkLike {
	Id?: string;
	Name?: string;
}

const labelsToRecord = (labels: string[]): Record<string, string> =>
	Object.fromEntries(
		labels.map((label) => {
			const index = label.indexOf("=");
			return index === -1
				? [label, ""]
				: [label.slice(0, index), label.slice(index + 1)];
		}),
	);

const hasAllExpectedLabels = (
	labels: Record<string, string>,
	expected: string[],
) =>
	expected.every((label) => {
		const index = label.indexOf("=");
		const key = index === -1 ? label : label.slice(0, index);
		const value = index === -1 ? "" : label.slice(index + 1);
		return labels[key] === value;
	});

const evaluateLabels = (
	labels: Record<string, string>,
	expected: string[],
	networkLabel: string,
	networkName: string,
	identity: Record<string, string>,
): { labelsOk: boolean; diagnostic: RuntimeDiagnostic | null } => {
	for (const [key, value] of Object.entries(identity)) {
		if (labels[key] !== value)
			return {
				labelsOk: false,
				diagnostic: {
					code: "RUNTIME_SERVICE_IDENTITY_MISMATCH",
					detail: `${key}=${labels[key] ?? "(missing)"} expected ${value}`,
				},
			};
	}
	if (labels["traefik.enable"] !== "true")
		return {
			labelsOk: false,
			diagnostic: { code: "RUNTIME_TRAEFIK_DISABLED" },
		};
	if (labels[networkLabel] !== networkName)
		return {
			labelsOk: false,
			diagnostic: {
				code: "RUNTIME_NETWORK_LABEL_MISMATCH",
				detail: `${networkLabel}=${labels[networkLabel] ?? "(missing)"} expected ${networkName}`,
			},
		};
	if (!hasAllExpectedLabels(labels, expected)) {
		const missing = expected.filter((label) => {
			const index = label.indexOf("=");
			const key = index === -1 ? label : label.slice(0, index);
			const value = index === -1 ? "" : label.slice(index + 1);
			return labels[key] !== value;
		});
		return {
			labelsOk: false,
			diagnostic: {
				code: "RUNTIME_ROUTER_LABELS_STALE",
				detail: `missing or outdated: ${missing.join(", ")}`,
			},
		};
	}
	return { labelsOk: true, diagnostic: null };
};

/**
 * Compose confirmation inspects the real running containers. A generated
 * Compose file only proves configuration intent, never that the running
 * workload matches it, so it is never accepted as evidence.
 */
const inspectComposeRuntime = async (
	docker: Dockerode,
	appName: string,
	serviceName: string,
	expected: string[],
	networkLabel: string,
	networkName: string,
): Promise<RuntimeEvidence> => {
	try {
		const containers = (await docker.listContainers({
			all: false,
			filters: {
				label: [
					`com.docker.compose.project=${appName}`,
					`com.docker.compose.service=${serviceName}`,
				],
			},
		})) as unknown as ContainerLike[];
		const candidates = containers.filter((container) => {
			const labels = container.Labels ?? {};
			return (
				labels["com.docker.compose.project"] === appName &&
				labels["com.docker.compose.service"] === serviceName
			);
		});
		if (candidates.length === 0)
			return {
				ok: false,
				source: "docker-compose",
				diagnostic: { code: "RUNTIME_SERVICE_NOT_RUNNING" },
			};
		for (const container of candidates) {
			if (container.State && container.State !== "running")
				return {
					ok: false,
					source: "docker-compose",
					diagnostic: {
						code: "RUNTIME_CONTAINER_NOT_RUNNING",
						detail: `state=${container.State}`,
					},
				};
			const labels = container.Labels ?? {};
			const identity = {
				"com.docker.compose.project": appName,
				"com.docker.compose.service": serviceName,
			};
			const labelResult = evaluateLabels(
				labels,
				expected,
				networkLabel,
				networkName,
				identity,
			);
			if (!labelResult.labelsOk)
				return {
					ok: false,
					source: "docker-compose",
					diagnostic: labelResult.diagnostic ?? {
						code: "RUNTIME_ROUTER_LABELS_STALE",
					},
				};
			const networks = container.NetworkSettings?.Networks ?? {};
			if (!(networkName in networks))
				return {
					ok: false,
					source: "docker-compose",
					diagnostic: {
						code: "RUNTIME_NETWORK_NOT_ATTACHED",
						detail: networkName,
					},
				};
		}
		return { ok: true, source: "docker-compose" };
	} catch (error) {
		return {
			ok: false,
			source: "docker-compose",
			diagnostic: {
				code: "RUNTIME_DOCKER_UNAVAILABLE",
				detail: error instanceof Error ? error.message : "unknown error",
			},
		};
	}
};

/**
 * Swarm confirmation inspects the deployed service specification, its labels,
 * network attachments and running tasks. It never relies on Compose-style
 * container labels and rejects a service that is still rolling or not
 * converged.
 */
const inspectSwarmRuntime = async (
	docker: Dockerode,
	appName: string,
	serviceName: string,
	expected: string[],
	networkLabel: string,
	networkName: string,
): Promise<RuntimeEvidence> => {
	try {
		const services = (await docker.listServices({
			filters: { label: [`com.docker.stack.namespace=${appName}`] },
		})) as unknown as ServiceLike[];
		const service = services.find((candidate) => {
			const name = candidate.Spec?.Name ?? "";
			return (
				name === `${appName}_${serviceName}` ||
				name.endsWith(`_${serviceName}`)
			);
		});
		if (!service)
			return {
				ok: false,
				source: "docker-swarm",
				diagnostic: { code: "RUNTIME_SWARM_SERVICE_NOT_FOUND" },
			};
		if (service.UpdateStatus?.State === "updating")
			return {
				ok: false,
				source: "docker-swarm",
				diagnostic: { code: "RUNTIME_SWARM_SERVICE_UPDATING" },
			};
		const labels = service.Spec?.Labels ?? {};
		const identity = { "com.docker.stack.namespace": appName };
		const labelResult = evaluateLabels(
			labels,
			expected,
			networkLabel,
			networkName,
			identity,
		);
		if (!labelResult.labelsOk)
			return {
				ok: false,
				source: "docker-swarm",
				diagnostic: labelResult.diagnostic ?? {
					code: "RUNTIME_SWARM_LABELS_STALE",
				},
			};
		const networkTargets = new Set<string>();
		for (const network of service.Spec?.TaskTemplate?.Networks ?? []) {
			if (network?.Target) networkTargets.add(network.Target);
		}
		for (const vip of service.Endpoint?.VirtualIPs ?? []) {
			if (vip?.NetworkID) networkTargets.add(vip.NetworkID);
		}
		let attached = false;
		if (networkTargets.has(networkName)) {
			attached = true;
		} else if (networkTargets.size > 0) {
			const networks = (await docker
				.listNetworks()
				.catch(() => [])) as unknown as NetworkLike[];
			const names = new Map<string, string>();
			for (const entry of networks)
				if (entry.Id && entry.Name) names.set(entry.Id, entry.Name);
			attached = [...networkTargets].some(
				(target) => names.get(target) === networkName,
			);
		}
		if (!attached)
			return {
				ok: false,
				source: "docker-swarm",
				diagnostic: {
					code: "RUNTIME_NETWORK_NOT_ATTACHED",
					detail: networkName,
				},
			};
		if (
			service.ServiceStatus &&
			typeof service.ServiceStatus.DesiredTasks === "number" &&
			typeof service.ServiceStatus.RunningTasks === "number" &&
			(service.ServiceStatus.DesiredTasks === 0 ||
				service.ServiceStatus.RunningTasks <
					service.ServiceStatus.DesiredTasks)
		)
			return {
				ok: false,
				source: "docker-swarm",
				diagnostic: {
					code: "RUNTIME_SWARM_TASKS_NOT_CONVERGED",
					detail: `${service.ServiceStatus.RunningTasks}/${service.ServiceStatus.DesiredTasks}`,
				},
			};
		const serviceId = service.ID;
		if (serviceId) {
			const tasks = (await docker.listTasks({
				filters: { service: serviceId },
			})) as unknown as TaskLike[];
			const desired = tasks.filter(
				(task) => (task.DesiredState ?? "running") === "running",
			);
			if (desired.length === 0)
				return {
					ok: false,
					source: "docker-swarm",
					diagnostic: { code: "RUNTIME_SWARM_TASKS_MISSING" },
				};
			if (desired.some((task) => task.Status?.State !== "running"))
				return {
					ok: false,
					source: "docker-swarm",
					diagnostic: { code: "RUNTIME_SWARM_TASKS_NOT_RUNNING" },
				};
		}
		return { ok: true, source: "docker-swarm" };
	} catch (error) {
		return {
			ok: false,
			source: "docker-swarm",
			diagnostic: {
				code: "RUNTIME_DOCKER_UNAVAILABLE",
				detail: error instanceof Error ? error.message : "unknown error",
			},
		};
	}
};

/**
 * Centralized runtime evidence: the workload container must be running with
 * the expected Compose identity and, when a private port allocation exists,
 * expose the allocated host port. Remote Traefik labels are not required.
 */
const inspectCentralizedRuntime = async (
	docker: Dockerode,
	appName: string,
	serviceName: string,
	expectedPort: number | null,
): Promise<RuntimeEvidence> => {
	try {
		const containers = (await docker.listContainers({
			all: false,
			filters: {
				label: [
					`com.docker.compose.project=${appName}`,
					`com.docker.compose.service=${serviceName}`,
				],
			},
		})) as unknown as Array<ContainerLike & { Ports?: Array<{ PublicPort?: number; PrivatePort?: number; Type?: string }> }>;
		const candidates = containers.filter((container) => {
			const labels = container.Labels ?? {};
			return (
				labels["com.docker.compose.project"] === appName &&
				(labels["com.docker.compose.service"] === serviceName ||
					labels["com.docker.compose.service"] === undefined)
			);
		});
		if (candidates.length === 0)
			return {
				ok: false,
				source: "docker-compose",
				diagnostic: { code: "RUNTIME_SERVICE_NOT_RUNNING" },
			};
		for (const container of candidates) {
			if (container.State && container.State !== "running")
				return {
					ok: false,
					source: "docker-compose",
					diagnostic: {
						code: "RUNTIME_CONTAINER_NOT_RUNNING",
						detail: `state=${container.State}`,
					},
				};
			if (
				expectedPort &&
				Array.isArray(container.Ports) &&
				container.Ports.length > 0 &&
				!container.Ports.some(
					(port) => port.PublicPort === expectedPort,
				)
			)
				return {
					ok: false,
					source: "docker-compose",
					diagnostic: {
						code: "RUNTIME_PORT_BINDING_MISMATCH",
						detail: `expected private port ${expectedPort}`,
					},
				};
		}
		return { ok: true, source: "docker-compose" };
	} catch (error) {
		return {
			ok: false,
			source: "docker-compose",
			diagnostic: {
				code: "RUNTIME_DOCKER_UNAVAILABLE",
				detail: error instanceof Error ? error.message : "unknown error",
			},
		};
	}
};

interface VerifiedDeployment {
	deploymentId: string;
	createdAt: string;
}

type DeploymentCheck =
	| { ok: true; deployment: VerifiedDeployment }
	| { ok: false; reason: string };

/**
 * A configuration generation is applied only when the latest deployment of
 * this Compose service completed successfully. An older deployment can never
 * clear a newer pending configuration: the caller may pass the expected
 * deployment id, and the newest deployment row (with deployment id as the
 * deterministic tie-breaker) must match it.
 */
const verifyDeploymentGeneration = async (
	composeId: string,
	composeStatus: string | null | undefined,
	expectedDeploymentId?: string,
): Promise<DeploymentCheck> => {
	if (composeStatus !== "done")
		return { ok: false, reason: `deployment status is ${composeStatus}` };
	const findFirst = (db.query as { deployments?: { findFirst?: Function } })
		?.deployments?.findFirst;
	if (typeof findFirst !== "function")
		return { ok: false, reason: "deployment records are not available" };
	const latest = (await findFirst({
		where: eq(deployments.composeId, composeId),
		orderBy: (
			row: Record<string, unknown>,
			helpers: { desc: (column: unknown) => unknown },
		) => [helpers.desc(row.createdAt), helpers.desc(row.deploymentId)],
		columns: { deploymentId: true, status: true, createdAt: true },
	})) as { deploymentId?: string; status?: string; createdAt?: string } | null;
	if (!latest) return { ok: false, reason: "no deployment record exists" };
	if (latest.status !== "done")
		return { ok: false, reason: `latest deployment is ${latest.status}` };
	if (!latest.deploymentId || typeof latest.createdAt !== "string")
		return { ok: false, reason: "latest deployment revision is unavailable" };
	if (expectedDeploymentId && latest.deploymentId !== expectedDeploymentId)
		return { ok: false, reason: "newer deployment generation exists" };
	return {
		ok: true,
		deployment: {
			deploymentId: latest.deploymentId,
			createdAt: latest.createdAt,
		},
	};
};

/**
 * Clear `redeployRequired` only after the latest completed deployment
 * generation is verified against effective running Docker evidence (Compose
 * containers or Swarm service) and, when available, the Traefik runtime
 * router. Certificate readiness is deliberately separate.
 */
export async function confirmComposeDomainTlsDeployment(
	composeId: string,
	options: { deploymentId?: string } = {},
): Promise<{
	confirmed: string[];
	pending: string[];
	diagnostics: Record<string, RuntimeDiagnostic>;
}> {
	const composeRow = await db.query.compose.findFirst({
		where: (c, { eq }) => eq(c.composeId, composeId),
		with: {
			domains: true,
			environment: {
				with: { project: { columns: { organizationId: true } } },
			},
		},
	});
	if (!composeRow)
		return { confirmed: [], pending: [], diagnostics: {} };
	const pendingDomains = (composeRow.domains ?? []).filter(
		(domain) => domain.enabled && domain.tlsPlan?.redeployRequired,
	);
	if (!pendingDomains.length)
		return { confirmed: [], pending: [], diagnostics: {} };
	const pendingIds = pendingDomains.map((domain) => domain.domainId);
	const deployment = await verifyDeploymentGeneration(
		composeId,
		composeRow.composeStatus,
		options.deploymentId,
	);
	if (!deployment.ok) {
		console.info(
			`[TLS] Compose ${composeId}: keeping redeployRequired, ${deployment.reason}`,
		);
		return {
			confirmed: [],
			pending: pendingIds,
			diagnostics: Object.fromEntries(
				pendingIds.map((id) => [
					id,
					{ code: "DEPLOYMENT_GENERATION_NOT_CURRENT", detail: deployment.reason },
				]),
			),
		};
	}
	// Centralized ingress: workload runtime evidence is collected on the
	// workload server, ingress evidence on the effective ingress server.
	let centralizedIngress: {
		ingressServerId: string | null;
		privateAddress: string;
	} | null = null;
	const organizationId = (composeRow as any)?.environment?.project?.organizationId;
	if (composeRow.serverId && organizationId) {
		try {
			const target = await resolveIngressTarget({
				organizationId,
				workloadServerId: composeRow.serverId,
			});
			if (isCentralizedIngress(target) && target.privateRoutingAddress)
				centralizedIngress = {
					ingressServerId: target.ingressServerId ?? null,
					privateAddress: target.privateRoutingAddress,
				};
		} catch {
			centralizedIngress = null;
		}
	}
	let runtimeAvailable = false;
	let routers: Array<{ name: string; status?: string; service?: string | null }> =
		[];
	try {
		const overview = await getTraefikRuntimeOverview(
			centralizedIngress
				? centralizedIngress.ingressServerId
				: (composeRow.serverId ?? null),
			true,
		);
		runtimeAvailable = overview.runtimeAvailable;
		routers = overview.routers;
	} catch {
		runtimeAvailable = false;
	}
	let docker: Dockerode | null = null;
	try {
		docker = await getRemoteDocker(composeRow.serverId ?? undefined);
	} catch {
		docker = null;
	}
	const confirmed: string[] = [];
	const pending: string[] = [];
	const diagnostics: Record<string, RuntimeDiagnostic> = {};
	for (const domain of pendingDomains) {
		const serviceName = domain.serviceName ?? "";
		let evidence: RuntimeEvidence;
		if (centralizedIngress) {
			let expectedPort: number | null = null;
			try {
				const allocation = await findComposeAllocation({
					composeId,
					serviceName,
					containerPort: domain.port ?? 3000,
				});
				expectedPort = allocation?.allocatedPort ?? null;
			} catch {
				expectedPort = null;
			}
			if (!docker)
				evidence = {
					ok: false,
					source: "unavailable",
					diagnostic: { code: "RUNTIME_DOCKER_UNAVAILABLE" },
				};
			else
				evidence = await inspectCentralizedRuntime(
					docker,
					composeRow.appName,
					serviceName,
					expectedPort,
				);
		} else {
			const expected = createDomainLabels(
				composeRow.appName,
				{ ...domain, tlsPlan: domain.tlsPlan } as Parameters<
					typeof createDomainLabels
				>[1],
				domain.customEntrypoint || "web",
			);
			if (!domain.customEntrypoint && domain.https) {
				expected.push(
					...createDomainLabels(
						composeRow.appName,
						{ ...domain, tlsPlan: domain.tlsPlan } as Parameters<
							typeof createDomainLabels
						>[1],
						"websecure",
					),
				);
			}
			const networkName = composeRow.isolatedDeployment
				? composeRow.suffix || composeRow.appName
				: "notploy-network";
			const networkLabel =
				composeRow.composeType === "docker-compose"
					? "traefik.docker.network"
					: "traefik.swarm.network";
			if (!docker)
				evidence = {
					ok: false,
					source: "unavailable",
					diagnostic: { code: "RUNTIME_DOCKER_UNAVAILABLE" },
				};
			else if (composeRow.composeType === "docker-compose")
				evidence = await inspectComposeRuntime(
					docker,
					composeRow.appName,
					serviceName,
					expected,
					networkLabel,
					networkName,
				);
			else
				evidence = await inspectSwarmRuntime(
					docker,
					composeRow.appName,
					serviceName,
					expected,
					networkLabel,
					networkName,
				);
		}
		const routerSuffix = `${composeRow.appName}-${domain.uniqueConfigKey}-${
			domain.customEntrypoint || (domain.https ? "websecure" : "web")
		}`;
		const runtimeRouter = routers.find((router) =>
			router.name.startsWith(routerSuffix),
		);
		const routerOk =
			!runtimeAvailable ||
			(Boolean(runtimeRouter) &&
				runtimeRouter?.status !== "disabled" &&
				(!runtimeRouter?.service ||
					runtimeRouter.service.startsWith(routerSuffix)));
		const routerDiagnostic: RuntimeDiagnostic | null = routerOk
			? null
			: {
					code: runtimeRouter ? "RUNTIME_ROUTER_DISABLED_OR_MISMATCHED" : "RUNTIME_ROUTER_MISSING",
				};
		if (evidence.ok && routerOk) {
			// Re-check the deployment generation after runtime inspection to
			// catch a deployment that started while evidence was collected.
			const current = await verifyDeploymentGeneration(
				composeId,
				composeRow.composeStatus,
				evidence.source === "docker-compose"
					? deployment.deployment.deploymentId
					: deployment.deployment.deploymentId,
			);
			if (
				!current.ok ||
				current.deployment.deploymentId !==
					deployment.deployment.deploymentId ||
				current.deployment.createdAt !== deployment.deployment.createdAt
			) {
				pending.push(domain.domainId);
				diagnostics[domain.domainId] = {
					code: "DEPLOYMENT_GENERATION_CHANGED",
					detail: current.ok
						? `verified ${deployment.deployment.deploymentId}, current ${current.deployment.deploymentId}`
						: current.reason,
				};
				continue;
			}
			const snapshot = domain.tlsPlan!;
			// Atomic database-level conditional update:
			// - the exact TLS plan generation verified here must still be stored;
			// - the domain routing fields verified must be unchanged;
			// - the verified deployment must still be the latest completed
			//   generation, with no equal-or-newer running/done deployment (an
			//   equal timestamp with another generation is ambiguous and blocks);
			// - the verified deployment row itself must still be done.
			const updated = await db
				.update(domains)
				.set({
					tlsPlan: { ...snapshot, redeployRequired: false },
				})
				.where(
					and(
						eq(domains.domainId, domain.domainId),
						eq(domains.enabled, true),
						eq(domains.host, domain.host),
						eq(domains.https, domain.https),
						sql`coalesce(${domains.serviceName},'') = ${domain.serviceName ?? ""}`,
						sql`coalesce(${domains.port}::text,'') = ${String(domain.port ?? "")}`,
						sql`coalesce(${domains.customEntrypoint},'') = ${domain.customEntrypoint ?? ""}`,
						sql`${domains.tlsPlan}->>'redeployRequired' = 'true'`,
						sql`${domains.tlsPlan}->>'hostname' = ${snapshot.hostname}`,
						sql`${domains.tlsPlan}->>'strategy' = ${snapshot.strategy}`,
						sql`coalesce(${domains.tlsPlan}->>'certificateId','') = ${snapshot.certificateId ?? ""}`,
						sql`coalesce(${domains.tlsPlan}->>'certificatePath','') = ${snapshot.certificatePath ?? ""}`,
						sql`coalesce(${domains.tlsPlan}->>'renewalOwner','') = ${snapshot.renewalOwner ?? ""}`,
						sql`coalesce(${domains.tlsPlan}->>'recoveryBlockedCode','') = ${snapshot.recoveryBlockedCode ?? ""}`,
						sql`EXISTS (
							SELECT 1 FROM "deployment" d
							WHERE d."deploymentId" = ${deployment.deployment.deploymentId}
								AND d."composeId" = ${composeId}
								AND d."status" = 'done'
						)`,
						sql`NOT EXISTS (
							SELECT 1 FROM "deployment" d
							WHERE d."composeId" = ${composeId}
								AND d."deploymentId" <> ${deployment.deployment.deploymentId}
								AND d."status" IN ('running','done')
								AND d."createdAt" >= ${deployment.deployment.createdAt}
						)`,
					),
				)
				.returning({ domainId: domains.domainId });
			if (Array.isArray(updated) && updated.length === 0) {
				pending.push(domain.domainId);
				diagnostics[domain.domainId] = {
					code: "CONCURRENT_CHANGE_OR_STALE_GENERATION",
				};
				console.info(
					`[TLS] Compose ${composeId} domain ${domain.host}: plan or deployment generation changed concurrently, keeping redeployRequired`,
				);
				continue;
			}
			confirmed.push(domain.domainId);
			console.info(
				`[TLS] Compose ${composeId} domain ${domain.host}: runtime deployment confirmed (${evidence.source}), redeployRequired cleared`,
			);
			continue;
		}
		const diagnostic =
			!evidence.ok
				? evidence.diagnostic
				: (routerDiagnostic ?? { code: "RUNTIME_EVIDENCE_INCONCLUSIVE" });
		pending.push(domain.domainId);
		diagnostics[domain.domainId] = diagnostic;
		console.info(
			`[TLS] Compose ${composeId} domain ${domain.host}: keeping redeployRequired`,
			{
				code: diagnostic.code,
				detail: diagnostic.detail ?? null,
				runtimeAvailable,
				routerOk,
				source: evidence.source,
			},
		);
	}
	return { confirmed, pending, diagnostics };
}

export async function confirmPendingComposeTlsDeployments(): Promise<void> {
	const rows = await db.query.domains.findMany({
		where: eq(domains.enabled, true),
		columns: { domainId: true, composeId: true, tlsPlan: true, domainType: true },
	});
	const composeIds = [
		...new Set(
			rows
				.filter(
					(row) =>
						row.domainType === "compose" &&
						row.composeId &&
						row.tlsPlan?.redeployRequired,
				)
				.map((row) => row.composeId!),
		),
	];
	for (const composeId of composeIds) {
		await confirmComposeDomainTlsDeployment(composeId).catch((error) => {
			console.warn(
				`[TLS] Compose ${composeId}: deployment confirmation failed`,
				error instanceof Error ? error.message : "unknown error",
			);
		});
	}
}
