import { randomUUID } from "node:crypto";
import fs, { createReadStream } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";
import { paths } from "@notploy/server/constants";
import type { Domain } from "@notploy/server/services/domain";
import { quote } from "shell-quote";
import { parse, stringify } from "yaml";
import {
	execAsync,
	execAsyncRemote,
	writeFileRemote,
} from "../process/execAsync";
import type { FileConfig, HttpLoadBalancerService } from "./file-types";
import {
	formatConfigIssues,
	parseAndValidateTraefikYaml,
	validateTraefikConfig,
} from "./validation";

export const createTraefikConfig = (appName: string) => {
	const defaultPort = 3000;
	const serviceURLDefault = `http://${appName}:${defaultPort}`;
	const domainDefault = `Host(\`${appName}.docker.localhost\`)`;
	const config: FileConfig = {
		http: {
			routers: {
				...(process.env.NODE_ENV === "production"
					? {}
					: {
							[`${appName}-router-1`]: {
								rule: domainDefault,
								service: `${appName}-service-1`,
								entryPoints: ["web"],
							},
						}),
			},

			services: {
				...(process.env.NODE_ENV === "production"
					? {}
					: {
							[`${appName}-service-1`]: {
								loadBalancer: {
									servers: [{ url: serviceURLDefault }],
									passHostHeader: true,
								},
							},
						}),
			},
		},
	};
	const yamlStr = stringify(config);
	const { DYNAMIC_TRAEFIK_PATH } = paths();
	atomicWriteLocal(path.join(DYNAMIC_TRAEFIK_PATH, `${appName}.yml`), yamlStr);
};

export const removeTraefikConfig = async (
	appName: string,
	serverId?: string | null,
) => {
	const { DYNAMIC_TRAEFIK_PATH } = paths(!!serverId);
	const configPath = path.join(DYNAMIC_TRAEFIK_PATH, `${appName}.yml`);
	const command = `rm -f ${quote([configPath])}`;

	if (serverId) {
		await execAsyncRemote(serverId, command);
	} else {
		await execAsync(command);
	}
};

export const removeTraefikConfigRemote = async (
	appName: string,
	serverId: string,
) => {
	const { DYNAMIC_TRAEFIK_PATH } = paths(true);
	const configPath = path.join(DYNAMIC_TRAEFIK_PATH, `${appName}.yml`);
	await execAsyncRemote(serverId, `rm -f ${quote([configPath])}`);
};

export const loadOrCreateConfig = (appName: string): FileConfig => {
	const { DYNAMIC_TRAEFIK_PATH } = paths();
	const configPath = path.join(DYNAMIC_TRAEFIK_PATH, `${appName}.yml`);
	if (fs.existsSync(configPath)) {
		const yamlStr = fs.readFileSync(configPath, "utf8");
		const parsedConfig = (parse(yamlStr) as FileConfig) || {
			http: { routers: {}, services: {} },
		};
		return parsedConfig;
	}
	return { http: { routers: {}, services: {} } };
};

export const loadOrCreateConfigRemote = async (
	serverId: string,
	appName: string,
) => {
	const { DYNAMIC_TRAEFIK_PATH } = paths(true);
	const fileConfig: FileConfig = { http: { routers: {}, services: {} } };
	const configPath = path.join(DYNAMIC_TRAEFIK_PATH, `${appName}.yml`);
	try {
		const { stdout } = await execAsyncRemote(
			serverId,
			`cat ${quote([configPath])}`,
		);

		if (!stdout) return fileConfig;

		const parsedConfig = (parse(stdout) as FileConfig) || {
			http: { routers: {}, services: {} },
		};
		return parsedConfig;
	} catch {
		return fileConfig;
	}
};

export const readConfig = (appName: string) => {
	const { DYNAMIC_TRAEFIK_PATH } = paths();
	const configPath = path.join(DYNAMIC_TRAEFIK_PATH, `${appName}.yml`);
	if (fs.existsSync(configPath)) {
		const yamlStr = fs.readFileSync(configPath, "utf8");
		return yamlStr;
	}
	return null;
};

const readRemotePath = async (serverId: string, configPath: string) => {
	try {
		const { stdout } = await execAsyncRemote(serverId, `cat ${quote([configPath])}`);
		return stdout || null;
	} catch {
		return null;
	}
};

export const readRemoteConfig = async (serverId: string, appName: string) => {
	const { DYNAMIC_TRAEFIK_PATH } = paths(true);
	return await readRemotePath(serverId, path.join(DYNAMIC_TRAEFIK_PATH, `${appName}.yml`));
};

export const readMonitoringConfig = async (readAll = false) => {
	const { DYNAMIC_TRAEFIK_PATH } = paths();
	const configPath = path.join(DYNAMIC_TRAEFIK_PATH, "access.log");
	if (fs.existsSync(configPath)) {
		if (!readAll) {
			// Read first 500 lines using streams
			let content = "";
			let validCount = 0;

			const fileStream = createReadStream(configPath, { encoding: "utf8" });
			const readline = createInterface({
				input: fileStream,
				crlfDelay: Number.POSITIVE_INFINITY,
			});

			for await (const line of readline) {
				try {
					const trimmed = line.trim();
					if (
						trimmed !== "" &&
						trimmed.startsWith("{") &&
						trimmed.endsWith("}")
					) {
						const log = JSON.parse(trimmed);
						// Exclude Notploy service app and Dashboard requests
						if (log.ServiceName !== "notploy-service-app@file") {
							content += `${line}\n`;
							validCount++;
							if (validCount >= 500) {
								break;
							}
						}
					}
				} catch {
					// Ignore invalid JSON
				}
			}
			return content;
		}
		return fs.readFileSync(configPath, "utf8");
	}
	return null;
};

const isSensitiveTraefikConfigPath = (filePath: string) => {
	const normalized = filePath.replace(/\\/g, "/").toLowerCase();
	const base = path.posix.basename(normalized);
	if (base === "acme.json" || base.endsWith(".key") || base.endsWith(".pem") || base.includes("privkey")) return true;
	return normalized.includes("/acme");
};

const redactSensitiveTraefikContent = (filePath: string, content: string) => {
	if (!isSensitiveTraefikConfigPath(filePath)) return content;
	if (filePath.toLowerCase().endsWith("acme.json")) {
		try {
			const json = JSON.parse(content);
			const redact = (value: any): any => {
				if (Array.isArray(value)) return value.map(redact);
				if (!value || typeof value !== "object") return value;
				const out: Record<string, any> = {};
				for (const [k, v] of Object.entries(value)) {
					const lower = k.toLowerCase();
					if (["key", "privatekey", "account", "registration", "email", "uri", "hmacencoded", "kid", "token"].includes(lower)) {
						out[k] = "[REDACTED]";
						continue;
					}
					if (lower === "certificate" && typeof v === "string") {
						out[k] = `[REDACTED_CERTIFICATE base64_len=${v.length}]`;
						continue;
					}
					out[k] = redact(v);
				}
				return out;
			};
			return JSON.stringify(redact(json), null, 2);
		} catch {
			return "[REDACTED: ACME store content]";
		}
	}
	if (content.includes("PRIVATE KEY")) return "[REDACTED: private key material]";
	return "[REDACTED: sensitive certificate material]";
};

export const readConfigInPath = async (pathFile: string, serverId?: string) => {
	const configPath = await resolveTraefikConfigPath(pathFile, !!serverId, "read", serverId);

	if (serverId) {
		const { stdout } = await execAsyncRemote(
			serverId,
			`cat ${quote([configPath])}`,
		);
		if (!stdout) return null;
		return redactSensitiveTraefikContent(configPath, stdout);
	}
	if (fs.existsSync(configPath)) {
		const yamlStr = fs.readFileSync(configPath, "utf8");
		return redactSensitiveTraefikContent(configPath, yamlStr);
	}
	return null;
};

const atomicWriteLocal = (configPath: string, content: string) => {
	const dir = path.dirname(configPath);
	fs.mkdirSync(dir, { recursive: true });
	const tmp = `${configPath}.${randomUUID()}.tmp`;
	try {
		fs.writeFileSync(tmp, content, { encoding: "utf8", mode: 0o600, flag: "wx" });
		fs.renameSync(tmp, configPath);
	} catch (error) {
		try {
			if (fs.existsSync(tmp)) fs.rmSync(tmp, { force: true });
		} catch {}
		throw error;
	}
};

const assertValidYaml = (content: string) => {
	const validation = parseAndValidateTraefikYaml(content);
	if (!validation.ok) throw new Error(formatConfigIssues(validation.errors));
	return validation;
};

export const writeConfig = (appName: string, traefikConfig: string) => {
	assertValidYaml(traefikConfig);
	const { DYNAMIC_TRAEFIK_PATH } = paths();
	const configPath = path.join(DYNAMIC_TRAEFIK_PATH, `${appName}.yml`);
	atomicWriteLocal(configPath, traefikConfig);
};

export const writeConfigRemote = async (
	serverId: string,
	appName: string,
	traefikConfig: string,
) => {
	assertValidYaml(traefikConfig);
	const { DYNAMIC_TRAEFIK_PATH } = paths(true);
	const configPath = path.join(DYNAMIC_TRAEFIK_PATH, `${appName}.yml`);
	await writeFileRemote(serverId, configPath, traefikConfig);
};

/**
 * Resolves a user supplied Traefik file path and rejects anything that escapes
 * the Traefik configuration directory. Without this check a `traefikFiles: write`
 * permission would allow overwriting any file the Notploy process can write
 * (compose files, .env, authorized_keys) via `../../..` or an absolute path.
 *
 * Reads may also target the static `traefik.yml`, which the diagnostics view
 * needs to report entrypoints and resolvers. Writes are confined to the dynamic
 * directory and can never touch the static config that defines the ACME
 * resolvers.
 *
 * Remote servers get the same check against their own path under /etc/notploy.
 */
const pathIsInside = (root: string, target: string, separator = path.sep) =>
	target === root ||
	(target.startsWith(root) && target[root.length] === separator);

/**
 * Resolve symlinks on the deepest existing ancestor before containment checks.
 * `path.resolve` alone is not enough: a symlinked directory inside the Traefik
 * tree can point at /etc, authorized_keys or the compose files.
 */
const localRealPath = (root: string, target: string) => {
	const realRoot = fs.existsSync(root) ? fs.realpathSync(root) : root;
	let ancestor = target;
	while (!fs.existsSync(ancestor) && ancestor !== path.dirname(ancestor)) {
		ancestor = path.dirname(ancestor);
	}
	if (!fs.existsSync(ancestor)) {
		throw new Error("Cannot resolve Traefik configuration path");
	}
	const realAncestor = fs.realpathSync(ancestor);
	return path.resolve(realAncestor, path.relative(ancestor, target));
};

export const resolveTraefikConfigPath = async (
	pathFile: string,
	isServer = false,
	mode: "read" | "write" = "read",
	serverId?: string,
): Promise<string> => {
	const { MAIN_TRAEFIK_PATH } = paths(isServer);
	const root = path.resolve(MAIN_TRAEFIK_PATH);
	const resolved = path.resolve(root, pathFile);

	if (!pathIsInside(root, resolved)) {
		throw new Error(
			`Path must stay inside the Traefik configuration directory (${root})`,
		);
	}
	// Allow reading common Traefik config/storage files in this directory.
	// Writes remain limited to YAML config files below.
	if (mode === "read") {
		if (!/\.(ya?ml|json|toml)$/i.test(resolved)) {
			throw new Error("Path must point to a Traefik configuration file");
		}
	} else if (!/\.ya?ml$/i.test(resolved)) {
		throw new Error("Path must point to a YAML configuration file");
	}

	if (isServer) {
		if (!serverId) throw new Error("SERVER_REQUIRED");
		const [realRoot, realTarget] = await Promise.all([
			execAsyncRemote(serverId, `readlink -f -- ${quote([root])}`),
			execAsyncRemote(serverId, `readlink -f -- ${quote([resolved])}`),
		]);
		if (
			!pathIsInside(realRoot.stdout.trim(), realTarget.stdout.trim(), "/") ||
			realTarget.stdout.trim().includes("\n")
		) {
			throw new Error(
				`Path must stay inside the Traefik configuration directory (${root})`,
			);
		}
		return resolved;
	}

	if (!pathIsInside(fs.existsSync(root) ? fs.realpathSync(root) : root, localRealPath(root, resolved))) {
		throw new Error(
			`Path must stay inside the Traefik configuration directory (${root})`,
		);
	}
	return resolved;
};

export const writeTraefikConfigInPath = async (
	pathFile: string,
	traefikConfig: string,
	serverId?: string,
) => {
	const configPath = await resolveTraefikConfigPath(pathFile, !!serverId, "write", serverId);
	if (isSensitiveTraefikConfigPath(configPath)) {
		throw new Error("Sensitive Traefik files cannot be edited through the file editor");
	}
	assertValidYaml(traefikConfig);
	if (serverId) {
		await writeFileRemote(serverId, configPath, traefikConfig);
	} else {
		atomicWriteLocal(configPath, traefikConfig);
	}
};

const writeTraefikConfigFile = (
	traefikConfig: FileConfig,
	appName: string,
) => {
	const validation = validateTraefikConfig(traefikConfig);
	if (!validation.ok) throw new Error(formatConfigIssues(validation.errors));
	const { DYNAMIC_TRAEFIK_PATH } = paths();
	const configPath = path.join(DYNAMIC_TRAEFIK_PATH, `${appName}.yml`);
	const yamlStr = stringify(traefikConfig);
	atomicWriteLocal(configPath, yamlStr);
};

const writeTraefikConfigRemoteFile = async (
	traefikConfig: FileConfig,
	appName: string,
	serverId: string,
) => {
	const validation = validateTraefikConfig(traefikConfig);
	if (!validation.ok) throw new Error(formatConfigIssues(validation.errors));
	const { DYNAMIC_TRAEFIK_PATH } = paths(true);
	const configPath = path.join(DYNAMIC_TRAEFIK_PATH, `${appName}.yml`);
	const yamlStr = stringify(traefikConfig);
	await writeFileRemote(serverId, configPath, yamlStr);
};

const isEmptyHttpRoutersAndServices = (traefikConfig: FileConfig) =>
	Object.keys(traefikConfig.http?.routers || {}).length === 0 &&
	Object.keys(traefikConfig.http?.services || {}).length === 0;

const writeAppTraefikConfigFile = async (
	traefikConfig: FileConfig,
	appName: string,
	serverId?: string | null,
) => {
	if (isEmptyHttpRoutersAndServices(traefikConfig)) {
		await removeTraefikConfig(appName, serverId);
		return;
	}
	if (serverId) {
		await writeTraefikConfigRemoteFile(traefikConfig, appName, serverId);
	} else {
		writeTraefikConfigFile(traefikConfig, appName);
	}
};

const LAST_GOOD_SUFFIX = ".last-good";
const configFilePath = (appName: string, serverId?: string | null) =>
	path.join(paths(!!serverId).DYNAMIC_TRAEFIK_PATH, `${appName}.yml`);

const readCurrentConfig = async (appName: string, serverId?: string | null) => {
	if (serverId) return await readRemoteConfig(serverId, appName);
	const configPath = configFilePath(appName);
	return fs.existsSync(configPath) ? fs.readFileSync(configPath, "utf8") : null;
};

const restoreConfig = async (
	appName: string,
	previous: string | null,
	serverId?: string | null,
) => {
	if (previous === null) {
		await removeTraefikConfig(appName, serverId);
		return;
	}
	if (serverId) {
		await writeFileRemote(serverId, configFilePath(appName, serverId), previous);
	} else {
		atomicWriteLocal(configFilePath(appName), previous);
	}
};

export interface TraefikApplyOptions {
	serverId?: string | null;
	/** Runtime acceptance check. A rejection restores the previous configuration. */
	verify?: () => Promise<void>;
}

/**
 * Generate → validate → lock-free atomic apply → observe → commit/rollback.
 *
 * The snapshot keeps the last known good configuration so a failed runtime
 * acceptance check can be recovered without waiting for the next reconciliation.
 */
export const applyTraefikConfig = async (
	traefikConfig: FileConfig,
	appName: string,
	options: TraefikApplyOptions = {},
) => {
	const validation = validateTraefikConfig(traefikConfig);
	if (!validation.ok) throw new Error(formatConfigIssues(validation.errors));
	const previous = await readCurrentConfig(appName, options.serverId);
	if (previous && parseAndValidateTraefikYaml(previous).ok) {
		const snapshot = `${configFilePath(appName, options.serverId)}${LAST_GOOD_SUFFIX}`;
		if (options.serverId) {
			await writeFileRemote(options.serverId, snapshot, previous);
		} else {
			atomicWriteLocal(snapshot, previous);
		}
	}
	try {
		await writeAppTraefikConfigFile(traefikConfig, appName, options.serverId);
		const verify = options.verify ?? (isEmptyHttpRoutersAndServices(traefikConfig)
			? () => verifyTraefikConfigRemoved(appName, options.serverId)
			: () => verifyAppliedTraefikConfig(appName, traefikConfig, options.serverId));
		await verify();
	} catch (error) {
		await restoreConfig(appName, previous, options.serverId);
		throw error;
	}
};

/** Confirm a config file was actually removed during reconciliation. */
export const verifyTraefikConfigRemoved = async (
	appName: string,
	serverId?: string | null,
) => {
	if ((await readCurrentConfig(appName, serverId)) !== null)
		throw new Error("CONFIGURATION_NOT_REMOVED");
};

/** Re-read the applied file and confirm it parses to the expected config. */
export const verifyAppliedTraefikConfig = async (
	appName: string,
	expected: FileConfig,
	serverId?: string | null,
) => {
	const applied = await readCurrentConfig(appName, serverId);
	if (applied === null) throw new Error("CONFIGURATION_NOT_APPLIED");
	const validation = parseAndValidateTraefikYaml(applied);
	if (!validation.ok) throw new Error(formatConfigIssues(validation.errors));
	if (stringify(validation.config) !== stringify(expected))
		throw new Error("CONFIGURATION_NOT_APPLIED");
};

/**
 * Public app-config writer. All callers get validate → atomic apply → read-back
 * → rollback, so a silently ignored dynamic file never becomes "active".
 */
export const writeAppTraefikConfig = async (
	traefikConfig: FileConfig,
	appName: string,
	serverId?: string | null,
) => {
	await applyTraefikConfig(traefikConfig, appName, { serverId });
};

/** Validated, observed writers for named non-app dynamic config files. */
export const writeTraefikConfig = async (
	traefikConfig: FileConfig,
	appName: string,
) => {
	await applyTraefikConfig(traefikConfig, appName);
};

export const writeTraefikConfigRemote = async (
	traefikConfig: FileConfig,
	appName: string,
	serverId: string,
) => {
	await applyTraefikConfig(traefikConfig, appName, { serverId });
};

export const restoreLastGoodTraefikConfig = async (
	appName: string,
	serverId?: string | null,
) => {
	const snapshot = `${configFilePath(appName, serverId)}${LAST_GOOD_SUFFIX}`;
	const content = serverId
		? await readRemotePath(serverId, snapshot)
		: fs.existsSync(snapshot)
			? fs.readFileSync(snapshot, "utf8")
			: null;
	if (!content) throw new Error("LAST_GOOD_CONFIG_UNAVAILABLE");
	const validation = parseAndValidateTraefikYaml(content);
	if (!validation.ok) throw new Error(formatConfigIssues(validation.errors));
	await restoreConfig(appName, content, serverId);
};

export const createServiceConfig = (
	appName: string,
	domain: Domain,
): {
	loadBalancer: HttpLoadBalancerService;
} => ({
	loadBalancer: {
		servers: [{ url: `http://${appName}:${domain.port || 80}` }],
		passHostHeader: true,
	},
});
