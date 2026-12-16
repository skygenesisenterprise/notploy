import { hostRule,routerTls } from "../tls/strategy";
import { randomUUID } from "node:crypto";
import { renameSync, lstatSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { paths } from "@notploy/server/constants";
import type { webServerSettings } from "@notploy/server/db/schema/web-server-settings";
import { parse, stringify } from "yaml";
import {
	loadOrCreateConfig,
	removeTraefikConfig,
	writeTraefikConfig,
} from "./application";
import { withTraefikLock } from "./lock";
import type { FileConfig, HttpRouter } from "./file-types";
import type { MainTraefikConfig } from "./types";

export const updateServerTraefik = async (
	settings: typeof webServerSettings.$inferSelect | null,
	newHost: string | null,
) => {
	await withTraefikLock({ resource: "file:notploy" }, async () => {
	await updateServerTraefikUnlocked(settings, newHost);
	});
};

const updateServerTraefikUnlocked = async (
	settings: typeof webServerSettings.$inferSelect | null,
	newHost: string | null,
) => {
	const { https } = settings || {};
	const appName = "notploy";
	const config: FileConfig = loadOrCreateConfig(appName);

	config.http = config.http || { routers: {}, services: {} };
	config.http.routers = config.http.routers || {};
	config.http.services = config.http.services || {};

	// Get or create router config, but always update the rule with newHost
	const currentRouterConfig = config.http.routers[`${appName}-router-app`] || {
		service: `${appName}-service-app`,
		entryPoints: ["web"],
		rule: hostRule(newHost ?? ""),
	};

	// Always update the rule with the new host
	if (newHost) {
		currentRouterConfig.rule = hostRule(newHost ?? "");
	}

	config.http.routers[`${appName}-router-app`] = currentRouterConfig;

	config.http.services = {
		...config.http.services,
		[`${appName}-service-app`]: {
			loadBalancer: {
				servers: [
					{
						url: `http://notploy:3000`,
					},
				],
				passHostHeader: true,
			},
		},
	};

	if (https) {
		currentRouterConfig.middlewares = ["redirect-to-https"];

		const secureRouter: HttpRouter = {
			rule: hostRule(newHost ?? ""),
			service: `${appName}-service-app`,
			entryPoints: ["websecure"],
		};

		secureRouter.tls = routerTls({...settings,host:newHost});

		config.http.routers[`${appName}-router-app-secure`] = secureRouter;
	} else {
		delete config.http.routers[`${appName}-router-app-secure`];
		currentRouterConfig.middlewares = [];
	}

	if (newHost) {
		await writeTraefikConfig(config, appName);
	} else {
		await removeTraefikConfig(appName);
	}
};

export const updateLetsEncryptEmail = async (newEmail: string | null) => {
 await withTraefikLock({ resource: "static:traefik.yml" }, async () => {
 await updateLetsEncryptEmailUnlocked(newEmail);
 });
};

const updateLetsEncryptEmailUnlocked = async (newEmail: string | null) => {
 if (!newEmail || newEmail === "test@localhost.com") throw new Error("ACME_EMAIL_CONFIGURATION_MISMATCH");
 const configPath = join(paths().MAIN_TRAEFIK_PATH,"traefik.yml");
 const stat = lstatSync(configPath);
 if (!stat.isFile()) throw new Error("TRAEFIK_CONFIGURATION_FAILED");
 const old = readFileSync(configPath,"utf8");
 const config = parse(old) as MainTraefikConfig;
 const acme = config.certificatesResolvers?.letsencrypt?.acme;
 if (!acme) throw new Error("TRAEFIK_CONFIGURATION_FAILED");
 if (acme.email === newEmail) return;
 const replace = (content:string) => {
  const tmp = `${configPath}.${randomUUID()}.tmp`;
  writeFileSync(tmp,content,{flag:"wx",mode:stat.mode & 0o777});
  renameSync(tmp,configPath);
 };
 acme.email = newEmail;
 const {reloadDockerResource} = await import("../../services/settings");
 replace(stringify(config));
 try { await reloadDockerResource("notploy-traefik"); }
 catch {
  replace(old);
  await reloadDockerResource("notploy-traefik").catch(()=>undefined);
  throw new Error("TRAEFIK_CONFIGURATION_FAILED");
 }
};

export const readMainConfig = () => {
	const { MAIN_TRAEFIK_PATH } = paths();
	const configPath = join(MAIN_TRAEFIK_PATH, "traefik.yml");
	if (existsSync(configPath)) {
		const yamlStr = readFileSync(configPath, "utf8");
		return yamlStr;
	}
	return null;
};

export const writeMainConfig = (traefikConfig: string) => {
	const { MAIN_TRAEFIK_PATH } = paths();
	const configPath = join(MAIN_TRAEFIK_PATH, "traefik.yml");
	const tmp = `${configPath}.${randomUUID()}.tmp`;
	try {
		writeFileSync(tmp, traefikConfig, { encoding: "utf8", mode: 0o600, flag: "wx" });
		renameSync(tmp, configPath);
	} catch (e) {
		try {
			if (existsSync(tmp)) require("node:fs").rmSync(tmp, { force: true });
		} catch {}
		throw e;
	}
};
