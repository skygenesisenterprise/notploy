import { hostRule, routerTls } from "../tls/strategy";
import { randomUUID } from "node:crypto";
import { renameSync, lstatSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { paths } from "@notploy/server/constants";
import type { webServerSettings } from "@notploy/server/db/schema/web-server-settings";
import { parse, stringify } from "yaml";
import {
	loadOrCreateConfig,
	applyTraefikConfig,
} from "./application";
import { withTraefikLock } from "./lock";
import type { FileConfig } from "./file-types";
import type { MainTraefikConfig } from "./types";

export const updateServerTraefik = async (
	settings: typeof webServerSettings.$inferSelect | null,
	newHost: string | null,
) => {
	await withTraefikLock({ resource: "file:notploy" }, async () => {
		if (!newHost) return;
		const config = dashboardConfig(settings, newHost);
		await applyTraefikConfig(config, "notploy", { requireRuntime: true });
	});
};

export const dashboardConfig = (
	settings: typeof webServerSettings.$inferSelect | null,
	newHost: string,
) => {
	const { https } = settings || {};
	const appName = "notploy";
	const config: FileConfig = loadOrCreateConfig(appName);

	config.http = config.http || { routers: {}, services: {} };
	config.http.routers = config.http.routers || {};
	config.http.services = config.http.services || {};

	const routers = config.http.routers;
	const service = "notploy-service-app";
	const rule = hostRule(newHost);
	const http = routers["notploy-router-app"];
	const redirect = (name: string) => /^redirect-to-https(@file)?$/.test(name);
	const middlewares = (http?.middlewares ?? []).filter((name, index, list) =>
		!redirect(name) || (https && index === list.findIndex(redirect)));
	if (https && !middlewares.some(redirect)) middlewares.push("redirect-to-https");
	routers["notploy-router-app"] = {
		...http,
		service, rule, middlewares,
		entryPoints: ["web"],
	};
	delete routers["notploy-router-app"].tls;
	// Compose aliases the client as notploy; Swarm uses the service name.
	config.http.services[service] ??= {
		loadBalancer: { servers: [{ url: "http://notploy:3000" }], passHostHeader: true },
	};

	if (https) {
		const secure = routers["notploy-router-app-secure"];
		const tls = { ...secure?.tls };
		delete tls.certResolver;
		routers["notploy-router-app-secure"] = {
			...secure,
			rule, service,
			entryPoints: ["websecure"],
			tls: { ...tls, ...routerTls({ ...settings, host: newHost }) },
		};
	} else {
		delete routers["notploy-router-app-secure"];
	}
	return config;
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
