import { hostRule,routerTls } from "../tls/strategy";
import fs, { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { paths } from "@notploy/server/constants";
import { db } from "@notploy/server/db";
import { ingressHost } from "../../services/ingress";
import { network, patch } from "@notploy/server/db/schema";
import type { Compose } from "@notploy/server/services/compose";
import type { Domain } from "@notploy/server/services/domain";
import { eq, inArray } from "drizzle-orm";
import { quote } from "shell-quote";
import { parse, stringify } from "yaml";
import { execAsyncRemote } from "../process/execAsync";
import { toDockerHostPath } from "./host-path";
import { cloneBitbucketRepository } from "../providers/bitbucket";
import { cloneGitRepository } from "../providers/git";
import { cloneGiteaRepository } from "../providers/gitea";
import { cloneGithubRepository } from "../providers/github";
import { cloneGitlabRepository } from "../providers/gitlab";
import { getCreateComposeFileCommand } from "../providers/raw";
import { randomizeDeployableSpecificationFile } from "./collision";
import { randomizeSpecificationFile } from "./compose";
import type {
	ComposeSpecification,
	DefinitionsService,
	PropertiesNetworks,
} from "./types";
import { encodeBase64 } from "./utils";

import { GATEWAY_ERRORS_MIDDLEWARE_NAME } from "../traefik/gateway-errors";

export const cloneCompose = async (compose: Compose) => {
	let command = "set -e;";
	const entity = {
		...compose,
		type: "compose" as const,
	};
	if (compose.sourceType === "github") {
		command += await cloneGithubRepository(entity);
	} else if (compose.sourceType === "gitlab") {
		command += await cloneGitlabRepository(entity);
	} else if (compose.sourceType === "bitbucket") {
		command += await cloneBitbucketRepository(entity);
	} else if (compose.sourceType === "git") {
		command += await cloneGitRepository(entity);
	} else if (compose.sourceType === "gitea") {
		command += await cloneGiteaRepository(entity);
	} else if (compose.sourceType === "raw") {
		command += getCreateComposeFileCommand(compose);
	}
	return command;
};

export const getComposePath = (compose: Compose) => {
	const { COMPOSE_PATH } = paths(!!compose.serverId);
	const { appName, sourceType, composePath } = compose;
	let path = "";

	if (sourceType === "raw") {
		path = "docker-compose.yml";
	} else {
		path = composePath;
	}

	return join(COMPOSE_PATH, appName, "code", path);
};

export const loadDockerCompose = async (
	compose: Compose,
): Promise<ComposeSpecification | null> => {
	const path = getComposePath(compose);

	if (existsSync(path)) {
		const yamlStr = readFileSync(path, "utf8");
		const parsedConfig = parse(yamlStr, {
			maxAliasCount: 10000,
		}) as ComposeSpecification;
		return parsedConfig;
	}
	return null;
};

export const loadDockerComposeRemote = async (
	compose: Compose,
): Promise<ComposeSpecification | null> => {
	const path = getComposePath(compose);
	try {
		if (!compose.serverId) {
			return null;
		}
		const { stdout, stderr } = await execAsyncRemote(
			compose.serverId,
			`cat ${quote([path])}`,
		);

		if (stderr) {
			return null;
		}
		if (!stdout) return null;
		const parsedConfig = parse(stdout, {
			maxAliasCount: 10000,
		}) as ComposeSpecification;
		return parsedConfig;
	} catch {
		return null;
	}
};

export const readComposeFile = async (compose: Compose) => {
	const path = getComposePath(compose);
	if (existsSync(path)) {
		const yamlStr = readFileSync(path, "utf8");
		return yamlStr;
	}
	return null;
};

export const writeDomainsToCompose = async (
	compose: Compose,
	domains: Domain[],
	options: { deploymentRevision?: string | null } = {},
) => {
	try {
		const composeConverted = await addDomainToCompose(compose, domains, options);
		const path = getComposePath(compose);

		if (!composeConverted) {
			return `
echo "❌ Error: Compose file not found on the deployment server. Deploy the source first, or run 'Setup Server' on this target.";
exit 1;
			`;
		}

		await remapLocalBindMountsToHostPaths(composeConverted, compose);

		const composeString = stringify(composeConverted, { lineWidth: 1000 });
		const encodedContent = encodeBase64(composeString);
		return `echo "${encodedContent}" | base64 -d > "${path}";`;
	} catch (error) {
		const message =
			error instanceof Error ? error.message : String(error ?? "");
		// The error message embeds user-controlled fields (e.g. serviceName) and is
		// executed as part of the compose build shell script, so it must be escaped.
		return `echo ${quote([`❌ Has occurred an error: ${message}`])};
exit 1;
		`;
	}
};
/**
 * Rewrite local bind-mount sources to the path the Docker daemon resolves.
 *
 * The daemon resolves bind sources on its own host, not in this container: when
 * the configuration tree is bind-mounted at the same path (regular install)
 * the paths agree and nothing changes, but when it lives in a Docker volume
 * (development stack) the daemon would otherwise receive a path that does not
 * exist on the host and answer by creating an empty directory there — the
 * container then fails to start with a "not a directory" mount error and the
 * deployment flips to error immediately. See `toDockerHostPath`.
 *
 * Only the file written for the deploy is rewritten, never the stored compose
 * source, and remote servers are skipped: their files are written over SSH on
 * the remote itself, so the remote daemon already resolves those paths.
 */
export const remapLocalBindMountsToHostPaths = async (
	spec: ComposeSpecification,
	compose: Compose,
): Promise<void> => {
	if (compose.serverId) {
		return;
	}
	const { COMPOSE_PATH } = paths(false);
	const projectDir = join(COMPOSE_PATH, compose.appName, "code");
	const composeDir =
		compose.sourceType === "raw" || !compose.composePath
			? projectDir
			: join(projectDir, dirname(compose.composePath));

	for (const service of Object.values(spec.services ?? {})) {
		if (!service?.volumes || !Array.isArray(service.volumes)) {
			continue;
		}
		for (let i = 0; i < service.volumes.length; i++) {
			const entry = service.volumes[i];
			if (typeof entry === "string") {
				service.volumes[i] = await remapShortVolumeSource(entry, composeDir);
			} else if (entry && typeof entry === "object") {
				if (entry.type === "bind" && typeof entry.source === "string") {
					entry.source = await remapBindSource(entry.source, composeDir);
				}
			}
		}
	}
};

// In short syntax a bare name addresses a named volume: only sources starting
// with "." or "/" reach the host filesystem (compose-spec § volumes).
const remapShortVolumeSource = async (
	entry: string,
	composeDir: string,
): Promise<string> => {
	const separatorIndex = entry.indexOf(":");
	if (separatorIndex <= 0) {
		return entry;
	}
	const source = entry.slice(0, separatorIndex);
	if (!source.startsWith(".") && !source.startsWith("/")) {
		return entry;
	}
	const mapped = await remapBindSource(source, composeDir);
	return mapped === source ? entry : `${mapped}${entry.slice(separatorIndex)}`;
};

const remapBindSource = async (
	source: string,
	composeDir: string,
): Promise<string> => {
	if (!source || source.startsWith("~")) {
		return source;
	}
	const resolved = source.startsWith("/")
		? source
		: resolve(composeDir, source);
	const { BASE_PATH } = paths(false);
	if (resolved !== BASE_PATH && !resolved.startsWith(`${BASE_PATH}/`)) {
		return source;
	}
	return toDockerHostPath(resolved, null);
};

export const applyComposeFilePatch = async (
	compose: Compose,
): Promise<ComposeSpecification | null> => {
	if (compose.sourceType === "raw") {
		return null;
	}

	const composePatches = await db.query.patch.findMany({
		where: eq(patch.composeId, compose.composeId),
	});

	const composeFilePatch = composePatches.find(
		(p) =>
			p.enabled &&
			p.type !== "delete" &&
			join(p.filePath) === join(compose.composePath),
	);

	if (!composeFilePatch?.content) {
		return null;
	}

	try {
		const parsed = parse(composeFilePatch.content, {
			maxAliasCount: 10000,
		}) as ComposeSpecification;
		return parsed ?? null;
	} catch {
		return null;
	}
};

const removeDomainLabels = (
	labels: DefinitionsService["labels"],
	appName: string,
	uniqueConfigKey: number,
) => {
	const prefixes = [
		`traefik.http.routers.${appName}-${uniqueConfigKey}-`,
		`traefik.http.services.${appName}-${uniqueConfigKey}-`,
		`traefik.http.middlewares.stripprefix-${appName}-${uniqueConfigKey}.`,
		`traefik.http.middlewares.addprefix-${appName}-${uniqueConfigKey}.`,
	];
	const belongsToDomain = (label: string) =>
		prefixes.some((prefix) => label.startsWith(prefix));

	if (Array.isArray(labels)) {
		return labels.filter((label) => !belongsToDomain(label));
	}
	if (labels) {
		return Object.fromEntries(
			Object.entries(labels).filter(([label]) => !belongsToDomain(label)),
		);
	}

	return labels;
};

const parseComposePortNumber = (value: unknown): number | null => {
	if (typeof value === "number") {
		return Number.isInteger(value) && value > 0 && value <= 65535
			? value
			: null;
	}
	if (typeof value !== "string") return null;
	const raw = value.trim();
	if (/^\d+$/.test(raw)) {
		const port = Number(raw);
		return port > 0 && port <= 65535 ? port : null;
	}
	const envDefault = raw.match(/\$\{[A-Za-z_][A-Za-z0-9_]*(?::?-)(\d+)\}/);
	if (envDefault?.[1]) {
		const port = Number(envDefault[1]);
		return port > 0 && port <= 65535 ? port : null;
	}
	return null;
};

const splitComposePortSpec = (value: string) => {
	const parts: string[] = [];
	let current = "";
	let braces = 0;
	let brackets = 0;
	for (const char of value) {
		if (char === "{") braces += 1;
		else if (char === "}") braces = Math.max(0, braces - 1);
		else if (char === "[") brackets += 1;
		else if (char === "]") brackets = Math.max(0, brackets - 1);
		if (char === ":" && braces === 0 && brackets === 0) {
			parts.push(current);
			current = "";
			continue;
		}
		current += char;
	}
	parts.push(current);
	return parts;
};

const splitComposeProtocol = (value: string) => {
	const slash = value.lastIndexOf("/");
	const suffix = slash === -1 ? "" : value.slice(slash + 1).toLowerCase();
	if (slash !== -1 && (suffix === "tcp" || suffix === "udp")) {
		return { body: value.slice(0, slash), protocol: suffix };
	}
	return { body: value, protocol: "tcp" };
};

interface ComposePortBinding {
	target: number;
	published: number | null;
	protocol: string;
}

const parseComposeServicePortBindings = (
	service: DefinitionsService | undefined,
): ComposePortBinding[] => {
	const bindings: ComposePortBinding[] = [];
	for (const entry of service?.ports ?? []) {
		if (typeof entry === "string" || typeof entry === "number") {
			const { body, protocol } = splitComposeProtocol(String(entry).trim());
			const parts = splitComposePortSpec(body);
			const target = parseComposePortNumber(parts[parts.length - 1]);
			const published =
				parts.length >= 2
					? parseComposePortNumber(parts[parts.length - 2])
					: null;
			if (target) bindings.push({ target, published, protocol });
			continue;
		}
		if (entry && typeof entry === "object") {
			const candidate = entry as {
				target?: string | number;
				published?: string | number;
				protocol?: string;
			};
			const target = parseComposePortNumber(candidate.target);
			if (!target) continue;
			bindings.push({
				target,
				published: parseComposePortNumber(candidate.published),
				protocol: (candidate.protocol ?? "tcp").toLowerCase(),
			});
		}
	}
	return bindings;
};

const parseExposedServicePorts = (
	service: DefinitionsService | undefined,
): number[] => {
	const exposed: number[] = [];
	for (const entry of service?.expose ?? []) {
		const { body, protocol } = splitComposeProtocol(String(entry).trim());
		if (protocol !== "tcp") continue;
		const port = parseComposePortNumber(body);
		if (port) exposed.push(port);
	}
	return exposed;
};

/**
 * Resolve the TCP port the application listens on inside the container.
 *
 * Domain ports historically reference the container port, but users often
 * copy the published port from a compose file (for example "3002:80") or
 * leave the default while the service listens on another port. Prefer an
 * exact target match, then a published-port match, then the only TCP port the
 * service exposes; otherwise keep the requested port.
 */
export const resolveComposeServiceContainerPort = (
	service: DefinitionsService | undefined,
	requestedPort?: number | null,
): number => {
	const requested = requestedPort ?? 3000;
	const bindings = parseComposeServicePortBindings(service).filter(
		(binding) => binding.protocol === "tcp",
	);
	if (bindings.some((binding) => binding.target === requested)) {
		return requested;
	}
	const publishedMatch = bindings.find(
		(binding) => binding.published === requested,
	);
	if (publishedMatch) return publishedMatch.target;
	const targets = [...new Set(bindings.map((binding) => binding.target))];
	if (targets.length === 1) return targets[0]!;
	const exposed = parseExposedServicePorts(service);
	if (exposed.includes(requested)) return requested;
	if (exposed.length === 1) return exposed[0]!;
	return requested;
};

export const loadComposeSpecificationForRouting = async (
	compose: Compose,
): Promise<ComposeSpecification | null> => {
	let result: ComposeSpecification | null;
	if (compose.sourceType === "raw") {
		result = parse(compose.composeFile, {
			maxAliasCount: 10000,
		}) as ComposeSpecification;
	} else if (compose.serverId) {
		result = await loadDockerComposeRemote(compose);
	} else {
		result = await loadDockerCompose(compose);
	}
	if (!result) return null;
	result = (await applyComposeFilePatch(compose)) ?? result;
	if (compose.isolatedDeployment) {
		result = randomizeDeployableSpecificationFile(
			result,
			compose.isolatedDeploymentsVolume,
			compose.suffix || compose.appName,
		);
	} else if (compose.randomize) {
		result = randomizeSpecificationFile(result, compose.suffix);
	}
	return result;
};

export const resolveComposeDomainPorts = (
	spec: ComposeSpecification | null,
	domains: Array<
		Pick<Domain, "port" | "serviceName" | "enabled"> & { domainId: string }
	>,
): Array<{ domainId: string; port: number }> => {
	const updates: Array<{ domainId: string; port: number }> = [];
	if (!spec?.services) return updates;
	for (const domain of domains) {
		if (!domain.enabled || !domain.serviceName || !domain.domainId) continue;
		const service = spec.services[domain.serviceName];
		if (!service) continue;
		const requested = domain.port ?? 3000;
		const port = resolveComposeServiceContainerPort(service, requested);
		if (port !== requested) updates.push({ domainId: domain.domainId, port });
	}
	return updates;
};

export const addDomainToCompose = async (
	compose: Compose,
	domains: Domain[],
	options: { deploymentRevision?: string | null } = {},
) => {
	const { appName } = compose;
	const result = await loadComposeSpecificationForRouting(compose);

	if (!result) {
		return null;
	}

	for (const domain of domains) {
		for (const service of Object.values(result.services ?? {})) {
			if (compose.composeType === "docker-compose") {
				service.labels = removeDomainLabels(
					service.labels,
					appName,
					domain.uniqueConfigKey,
				);
			} else if (service.deploy) {
				service.deploy.labels = removeDomainLabels(
					service.deploy.labels,
					appName,
					domain.uniqueConfigKey,
				);
			}
		}
	}

	const resolvedDomains = domains.map((domain) => {
		if (!domain.enabled || !domain.serviceName) return domain;
		const service = result.services?.[domain.serviceName];
		if (!service) return domain;
		const port = resolveComposeServiceContainerPort(service, domain.port);
		return port === domain.port ? domain : { ...domain, port };
	});

	// Centralized ingress: the main instance routes public traffic to a private
	// port on the remote workload. No remote Traefik labels, resolver labels or
	// notploy-network are required on the workload.
	let centralizedIngress: {
		privateAddress: string;
		organizationId: string;
	} | null = null;
	if (compose.serverId && resolvedDomains.some((domain) => domain.enabled)) {
		try {
			const row = await db.query.compose.findFirst({
				where: (table: any, { eq: eqFn }: any) =>
					eqFn(table.composeId, compose.composeId),
				columns: { composeId: true },
				with: {
					environment: {
						with: { project: { columns: { organizationId: true } } },
					},
				},
			});
			const organizationId = (row as any)?.environment?.project?.organizationId;
			if (!organizationId && compose.composeType === "docker-compose")
				throw new Error("DOMAIN_TARGET_REQUIRED");
			if (organizationId) {
				const { isCentralizedIngress, resolveIngressTarget, IngressError } =
					await import("../../services/ingress");
				const target = await resolveIngressTarget({
					organizationId,
					workloadServerId: compose.serverId,
					composeType: compose.composeType,
				});
				if (isCentralizedIngress(target)) {
					if (!target.privateRoutingAddress)
						throw new IngressError(
							"REMOTE_PRIVATE_ADDRESS_MISSING",
							`Server ${compose.serverId} has no usable private routing address.`,
							compose.serverId,
						);
					centralizedIngress = {
						privateAddress: target.privateRoutingAddress,
						organizationId,
					};
				}
			}
		} catch (error) {
			const { IngressError } = await import("../../services/ingress");
			if (error instanceof IngressError || compose.composeType === "docker-compose") throw error;
			// Server/org lookup unavailable: preserve distributed behaviour.
		}
	}

	for (const domain of resolvedDomains.filter((d) => d.enabled)) {
		const { serviceName, https } = domain;
		if (!serviceName) {
			throw new Error(`Domain "${domain.host}" is missing a service name`);
		}
		if (!result?.services?.[serviceName]) {
			throw new Error(
				`Domain "${domain.host}" is attached to service "${serviceName}" which does not exist in the compose`,
			);
		}

		if (centralizedIngress) {
			if (compose.composeType !== "docker-compose") {
				const { IngressError } = await import("../../services/ingress");
				throw new IngressError(
					"CENTRALIZED_SWARM_UNSUPPORTED",
					`Centralized ingress is not supported for Docker Swarm workloads (${compose.appName}). Use distributed ingress or Docker Compose.`,
					compose.serverId,
				);
			}
			const { allocatePrivatePort } = await import(
				"../../services/port-allocation"
			);
			const containerPort = domain.port || 3000;
			const allocation = await allocatePrivatePort({
				organizationId: centralizedIngress.organizationId,
				serverId: compose.serverId!,
				composeId: compose.composeId,
				serviceName,
				containerPort,
			});
			const service = result.services[serviceName];
			service.ports = service.ports ?? [];
			const entry = `${ingressHost(centralizedIngress.privateAddress)}:${allocation.allocatedPort}:${containerPort}/tcp`;
			// Centralized ingress exposes the domain's container port only on the
			// private routing address. Replace explicit/public mappings of that
			// container port (for example "3002:80" from a local compose file)
			// instead of failing the deployment; unrelated mappings are preserved.
			const mapsTargetContainerPort = (binding: unknown) => {
				if (typeof binding === "string" || typeof binding === "number") {
					const { body, protocol } = splitComposeProtocol(
						String(binding).trim(),
					);
					const parts = splitComposePortSpec(body);
					const target = parseComposePortNumber(parts[parts.length - 1]);
					return target === containerPort && protocol === "tcp";
				}
				if (binding && typeof binding === "object") {
					const candidate = binding as {
						target?: string | number;
						protocol?: string;
					};
					const target = parseComposePortNumber(candidate.target);
					return (
						target === containerPort &&
						(candidate.protocol ?? "tcp").toLowerCase() === "tcp"
					);
				}
				return false;
			};
			const replacedExplicitMapping = service.ports.some(
				(binding) =>
					!(typeof binding === "string" && binding === entry) &&
					mapsTargetContainerPort(binding),
			);
			if (replacedExplicitMapping)
				console.info(
					`Centralized ingress: replaced explicit mapping for ${serviceName}:${containerPort} with ${entry}`,
				);
			service.ports = service.ports.filter(
				(binding) => !mapsTargetContainerPort(binding),
			);
			service.ports.push(entry as any);

			// Trusted Notploy ownership labels identify the exact Compose
			// lifetime (and deployment revision) that owns the private binding.
			// Cleanup only removes containers carrying this identity; a reused
			// application name or a newer deployment is never touched.
			const ownershipLabels = [
				"notploy.ingress.managed=true",
				`notploy.ingress.organizationId=${centralizedIngress.organizationId}`,
				`notploy.ingress.composeId=${compose.composeId}`,
				`notploy.ingress.workloadServerId=${compose.serverId}`,
				...(options.deploymentRevision
					? [`notploy.ingress.deploymentRevision=${options.deploymentRevision}`]
					: []),
			];
			const stripOwnership = (item: string) =>
				!item.startsWith("notploy.ingress.");
			if (Array.isArray(service.labels)) {
				service.labels = service.labels.filter(stripOwnership);
				service.labels.push(...ownershipLabels);
			} else {
				const existing = (service.labels ?? {}) as Record<string, string>;
				service.labels = Object.fromEntries([
					...Object.entries(existing).filter(([key]) =>
						!key.startsWith("notploy.ingress."),
					),
					...ownershipLabels.map((label) => {
						const index = label.indexOf("=");
						return [label.slice(0, index), label.slice(index + 1)];
					}),
				]);
			}
			// Keep user-defined labels and networks; only Notploy routing labels
			// were removed above. No notploy-network is required for centralized.
			continue;
		}

		const httpLabels = createDomainLabels(
			appName,
			domain,
			domain.customEntrypoint || "web",
		);
		if (!domain.customEntrypoint && https) {
			const httpsLabels = createDomainLabels(appName, domain, "websecure");
			httpLabels.push(...httpsLabels);
		}

		let labels: DefinitionsService["labels"] = [];
		if (compose.composeType === "docker-compose") {
			if (!result.services[serviceName].labels) {
				result.services[serviceName].labels = [];
			}

			labels = result.services[serviceName].labels;
		} else {
			// Stack Case
			if (!result.services[serviceName].deploy) {
				result.services[serviceName].deploy = {};
			}
			if (!result.services[serviceName].deploy.labels) {
				result.services[serviceName].deploy.labels = [];
			}

			labels = result.services[serviceName].deploy.labels;
		}

		const networkLabel =
			compose.composeType === "docker-compose"
				? "traefik.docker.network"
				: "traefik.swarm.network";
		const networkName = compose.isolatedDeployment
			? compose.suffix || compose.appName
			: "notploy-network";

		if (Array.isArray(labels)) {
			if (!labels.includes("traefik.enable=true")) {
				labels.unshift("traefik.enable=true");
			}
			labels.unshift(...httpLabels);
			const networkLabelEntry = `${networkLabel}=${networkName}`;
			if (!labels.includes(networkLabelEntry)) {
				labels.unshift(networkLabelEntry);
			}
		} else if (labels) {
			labels["traefik.enable"] = "true";
			labels[networkLabel] = networkName;
			for (const label of httpLabels) {
				const separatorIndex = label.indexOf("=");
				labels[label.slice(0, separatorIndex)] = label.slice(
					separatorIndex + 1,
				);
			}
		}

		if (!compose.isolatedDeployment) {
			// Add the notploy-network to the service
			result.services[serviceName].networks = addNotployNetworkToService(
				result.services[serviceName].networks,
			);
		}
	}

	const injectedNetworkNames = await applyServiceNetworks(result, compose);

	if (!compose.isolatedDeployment) {
		declareUsedNetworksInRoot(result, injectedNetworkNames);
	}

	return result;
};

export const applyServiceNetworks = async (
	result: ComposeSpecification,
	compose: Compose,
) => {
	const injectedNetworkNames = new Set<string>();
	const serviceNetworks = compose.serviceNetworks ?? [];
	if (serviceNetworks.length === 0) return injectedNetworkNames;

	const allNetworkIds = [
		...new Set(serviceNetworks.flatMap((s) => s.networkIds)),
	];
	const networks =
		allNetworkIds.length > 0
			? await db.query.network.findMany({
					where: inArray(network.networkId, allNetworkIds),
				})
			: [];

	for (const config of serviceNetworks) {
		const service = result.services?.[config.serviceName];
		if (!service) continue;

		for (const networkId of config.networkIds) {
			const match = networks.find((n) => n.networkId === networkId);
			if (!match) continue;
			service.networks = addNotployNetworkToService(
				service.networks,
				match.name,
			);
			injectedNetworkNames.add(match.name);
		}

		if (config.detachNotployNetwork) {
			removeNetworkFromService(service, "notploy-network");
			removeNetworkFromService(service, "default");
			removeNotployNetworkLabel(service);
		}
	}

	return injectedNetworkNames;
};

export const declareUsedNetworksInRoot = (
	result: ComposeSpecification,
	injectedNetworkNames: Set<string>,
) => {
	const isUsed = (name: string) =>
		Object.values(result.services ?? {}).some((service) => {
			const nets = service?.networks;
			if (Array.isArray(nets)) return nets.includes(name);
			if (nets && typeof nets === "object") return name in nets;
			return false;
		});

	if (isUsed("notploy-network")) {
		result.networks = addNotployNetworkToRoot(result.networks);
	}
	for (const name of injectedNetworkNames) {
		if (isUsed(name)) {
			result.networks = addNotployNetworkToRoot(result.networks, name);
		}
	}
};

export const writeComposeFile = async (
	compose: Compose,
	composeSpec: ComposeSpecification,
) => {
	const path = getComposePath(compose);

	try {
		const composeFile = stringify(composeSpec, {
			lineWidth: 1000,
		});
		fs.writeFileSync(path, composeFile, "utf8");
	} catch (e) {
		console.error("Error saving the YAML config file:", e);
	}
};

export const createDomainLabels = (
	appName: string,
	domain: Domain,
	entrypoint: string,
) => {
	const {
		host,
		port,
		customEntrypoint,
		https,
		uniqueConfigKey,
		path,
		stripPath,
		internalPath,
	} = domain;
	const routerName = `${appName}-${uniqueConfigKey}-${entrypoint}`;
	const labels = [
		`traefik.http.routers.${routerName}.rule=Host(\`${host}\`)${path && path !== "/" ? ` && PathPrefix(\`${path}\`)` : ""}`,
		`traefik.http.routers.${routerName}.entrypoints=${entrypoint}`,
		`traefik.http.services.${routerName}.loadbalancer.server.port=${port}`,
		`traefik.http.routers.${routerName}.service=${routerName}`,
	];

	// Collect middlewares for this router
	const middlewares: string[] = [];
	const isRedirectRouter = entrypoint === "web" && https && !customEntrypoint;

	// Web router with HTTPS only needs redirect — all other middlewares
	// run on the websecure router where the request actually lands.
	if (isRedirectRouter) {
		middlewares.push("redirect-to-https@file");
	} else {
		middlewares.push(`${GATEWAY_ERRORS_MIDDLEWARE_NAME}@file`);
	}

	// Add stripPath middleware if needed
	if (stripPath && path && path !== "/") {
		const middlewareName = `stripprefix-${appName}-${uniqueConfigKey}`;
		// Define middleware on web (or custom) entrypoint so Traefik registers it
		if (entrypoint === "web" || customEntrypoint) {
			labels.push(
				`traefik.http.middlewares.${middlewareName}.stripprefix.prefixes=${path}`,
			);
		}
		if (!isRedirectRouter) {
			middlewares.push(middlewareName);
		}
	}

	// Add internalPath middleware if needed
	if (internalPath && internalPath !== "/" && internalPath.startsWith("/")) {
		const middlewareName = `addprefix-${appName}-${uniqueConfigKey}`;
		// Define middleware on web (or custom) entrypoint so Traefik registers it
		if (entrypoint === "web" || customEntrypoint) {
			labels.push(
				`traefik.http.middlewares.${middlewareName}.addprefix.prefix=${internalPath}`,
			);
		}
		if (!isRedirectRouter) {
			middlewares.push(middlewareName);
		}
	}

	// Add custom middlewares (skip for redirect-only router)
	if (!isRedirectRouter && domain.middlewares?.length) {
		middlewares.push(...domain.middlewares);
	}

	// Apply middlewares to router if any exist
	if (middlewares.length > 0) {
		labels.push(
			`traefik.http.routers.${routerName}.middlewares=${middlewares.join(",")}`,
		);
	}

	// Add TLS configuration for websecure
	if (https && (entrypoint === "websecure" || customEntrypoint)) {
		const {certResolver} = routerTls(domain);
  labels.push(`traefik.http.routers.${routerName}.tls${certResolver ? `.certresolver=${certResolver}` : "=true"}`);
	}

	return labels;
};

export const addNotployNetworkToService = (
	networkService: DefinitionsService["networks"],
	networkName = "notploy-network",
) => {
	let networks = networkService;
	const network = networkName;
	const defaultNetwork = "default";
	if (!networks) {
		networks = [];
	}

	if (Array.isArray(networks)) {
		if (!networks.includes(network)) {
			networks.push(network);
		}
		if (!networks.includes(defaultNetwork)) {
			networks.push(defaultNetwork);
		}
	} else if (networks && typeof networks === "object") {
		if (!(network in networks)) {
			networks[network] = {};
		}
		if (!(defaultNetwork in networks)) {
			networks[defaultNetwork] = {};
		}
	}

	return networks;
};

export const removeNetworkFromService = (
	service: DefinitionsService,
	networkName: string,
) => {
	const networks = service.networks;
	if (Array.isArray(networks)) {
		service.networks = networks.filter((n) => n !== networkName);
	} else if (networks && typeof networks === "object") {
		delete networks[networkName];
	}
};

const removeNotployNetworkLabel = (service: DefinitionsService) => {
	const stripped = (labels: DefinitionsService["labels"]) => {
		if (Array.isArray(labels)) {
			return labels.filter(
				(l) =>
					l !== "traefik.docker.network=notploy-network" &&
					l !== "traefik.swarm.network=notploy-network",
			);
		}
		return labels;
	};
	if (service.labels) service.labels = stripped(service.labels);
	if (service.deploy?.labels)
		service.deploy.labels = stripped(service.deploy.labels);
};

export const addNotployNetworkToRoot = (
	networkRoot: PropertiesNetworks | undefined,
	networkName = "notploy-network",
) => {
	let networks = networkRoot;
	const network = networkName;

	if (!networks) {
		networks = {};
	}

	if (networks[network] || !networks[network]) {
		networks[network] = {
			external: true,
		};
	}

	return networks;
};
