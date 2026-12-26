import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { db } from "@notploy/server/db";
import { webServerSettings } from "@notploy/server/db/schema";
import { eq } from "drizzle-orm";
import { parse } from "yaml";
import { paths } from "../constants";
import { hasDashboardRedirect } from "../setup/traefik-setup";
import { atomicWriteLocal } from "../utils/traefik/application";
import { withTraefikLock } from "../utils/traefik/lock";
import {
	readMainConfig,
	updateServerTraefik,
	writeMainConfig,
} from "../utils/traefik/web-server";
import {
	resolveWebServerSettingsRows,
	type WebServerSettingsResolution,
} from "./web-server-canonical";

type Settings = typeof webServerSettings.$inferSelect;

/**
 * Safe client-facing projection of the global Web Server settings.
 *
 * Uses an explicit allow-list so newly added columns are never exposed by
 * default. Secrets (`sshPrivateKey`, monitoring token, future credentials) are
 * never returned; the client receives only configuration booleans.
 */
export interface WebServerSettingsDto {
	id: string;
	serverIp: string | null;
	certificateType: Settings["certificateType"];
	tlsPlan: Settings["tlsPlan"];
	https: boolean;
	host: string | null;
	customCertResolver: string | null;
	letsEncryptEmail: string | null;
	enableDockerCleanup: boolean;
	logCleanupCron: string | null;
	buildsConcurrency: number;
	remoteServersOnly: boolean;
	enforceSSO: boolean;
	whitelabelingConfig: Settings["whitelabelingConfig"];
	cleanupCacheApplications: boolean;
	cleanupCacheOnPreviews: boolean;
	cleanupCacheOnCompose: boolean;
	metricsConfig: Settings["metricsConfig"] | null;
	sshKeyConfigured: boolean;
	monitoringTokenConfigured: boolean;
	createdAt: Settings["createdAt"];
	updatedAt: Settings["updatedAt"];
}

export const toWebServerSettingsDto = (
	row: Settings | null | undefined,
): WebServerSettingsDto | null => {
	if (!row) return null;
	const metricsConfig = row.metricsConfig
		? {
				...row.metricsConfig,
				server: { ...row.metricsConfig.server, token: "" },
			}
		: null;
	return {
		id: row.id,
		serverIp: row.serverIp,
		certificateType: row.certificateType,
		tlsPlan: row.tlsPlan,
		https: row.https,
		host: row.host,
		customCertResolver: row.customCertResolver,
		letsEncryptEmail: row.letsEncryptEmail,
		enableDockerCleanup: row.enableDockerCleanup,
		logCleanupCron: row.logCleanupCron,
		buildsConcurrency: row.buildsConcurrency,
		remoteServersOnly: row.remoteServersOnly,
		enforceSSO: row.enforceSSO,
		whitelabelingConfig: row.whitelabelingConfig,
		cleanupCacheApplications: row.cleanupCacheApplications,
		cleanupCacheOnPreviews: row.cleanupCacheOnPreviews,
		cleanupCacheOnCompose: row.cleanupCacheOnCompose,
		metricsConfig,
		sshKeyConfigured: Boolean(row.sshPrivateKey),
		monitoringTokenConfigured: Boolean(row.metricsConfig?.server?.token),
		createdAt: row.createdAt,
		updatedAt: row.updatedAt,
	};
};

const SINGLETON_ID = "notploy-web-server";

const orderRows = (rows: Settings[]): Settings[] =>
	[...rows].sort((a, b) => {
		const created =
			(a.createdAt ? new Date(a.createdAt).getTime() : 0) -
			(b.createdAt ? new Date(b.createdAt).getTime() : 0);
		if (created !== 0) return created;
		return String(a.id ?? "").localeCompare(String(b.id ?? ""));
	});

/**
 * Read every Web Server settings row and resolve the canonical row with the
 * shared deterministic policy. Used by settings reads/writes, ACME resolution,
 * TLS planning and admin diagnostics so they can never disagree.
 */
export async function getWebServerSettingsResolution(): Promise<
	WebServerSettingsResolution<Settings> & { rows: Settings[] }
> {
	const query = db.query.webServerSettings as unknown as {
		findMany?: (args: unknown) => Promise<Settings[]>;
		findFirst?: (args: unknown) => Promise<Settings | null>;
	};
	let rows: Settings[] = [];
	if (typeof query?.findMany === "function") {
		rows = await query.findMany({
			orderBy: (row: any, { asc }: any) => [asc(row.createdAt), asc(row.id)],
		});
	} else if (typeof query?.findFirst === "function") {
		const row = await query.findFirst({
			orderBy: (row: any, { asc }: any) => [asc(row.createdAt), asc(row.id)],
		});
		rows = row ? [row] : [];
	}
	const resolution = resolveWebServerSettingsRows(orderRows(rows));
	return { ...resolution, rows: orderRows(rows) };
}

const createSingletonSettings = async (): Promise<Settings | null> => {
	const values = { id: SINGLETON_ID };
	const insert = db.insert(webServerSettings).values(values) as unknown as {
		onConflictDoNothing?: () => { returning: () => Promise<Settings[]> };
		returning?: () => Promise<Settings[]>;
	};
	if (typeof insert?.onConflictDoNothing === "function") {
		const created = await insert.onConflictDoNothing().returning();
		return created[0] ?? null;
	}
	if (typeof insert?.returning === "function") {
		const created = await insert.returning();
		return created[0] ?? null;
	}
	return null;
};

/**
 * Get the canonical web server settings. A deterministic singleton id plus
 * ON CONFLICT DO NOTHING prevents concurrent first-start calls from creating
 * duplicate configuration rows. No historical row is ever deleted.
 */
export const getWebServerSettings = async () => {
	const resolution = await getWebServerSettingsResolution();
	if (resolution.settings) return resolution.settings;

	// No row exists: create the default singleton safely. If another process
	// won the race, re-read and return the canonical row it created.
	await createSingletonSettings();
	const reread = await getWebServerSettingsResolution();
	return reread.settings;
};

/**
 * Update the canonical web server settings row.
 */
export const updateWebServerSettings = async (
	updates: Partial<typeof webServerSettings.$inferInsert>,
) => {
	const current = await getWebServerSettings();

	const [updated] = await db
		.update(webServerSettings)
		.set({
			...updates,
			updatedAt: new Date(),
		})
		.where(eq(webServerSettings.id, current?.id ?? ""))
		.returning();

	return updated;
};

export { resolveWebServerSettingsRows } from "./web-server-canonical";
export type { WebServerSettingsResolution } from "./web-server-canonical";

type DashboardInput = Pick<Settings, "host"> &
	Partial<
		Pick<
			Settings,
			"https" | "certificateType" | "customCertResolver" | "letsEncryptEmail"
		>
	>;

const dashboardFiles = () => {
	const { MAIN_TRAEFIK_PATH, DYNAMIC_TRAEFIK_PATH } = paths();
	const route = join(DYNAMIC_TRAEFIK_PATH, "notploy.yml");
	return {
		route,
		good: `${route}.last-good`,
		journal: join(MAIN_TRAEFIK_PATH, ".dashboard.pending"),
	};
};
const read = (file: string) =>
	existsSync(file) ? readFileSync(file, "utf8") : null;
const restore = (file: string, value: string | null) => {
	if (read(file) === value) return;
	if (value === null) rmSync(file, { force: true });
	else atomicWriteLocal(file, value);
	if (read(file) !== value) throw new Error("ROLLBACK_FAILED");
};

// PostgreSQL is the commit point. Only include routing fields, never SSH keys
// or unrelated settings. Both reads come from PostgreSQL (including JSONB).
const revision = (row: Settings) =>
	JSON.stringify([
		row.id,
		row.host,
		row.https,
		row.certificateType,
		row.customCertResolver,
		row.letsEncryptEmail,
		row.tlsPlan,
	]);

interface DashboardSnapshot {
	revision: string;
	route: string | null;
	good: string | null;
	staticConfig: string | null;
}

async function recoverPending(current: Settings) {
	const files = dashboardFiles();
	const pending = read(files.journal);
	if (!pending) return;
	const previous: DashboardSnapshot = JSON.parse(pending);
	if (revision(current) === previous.revision) {
		restore(files.route, previous.route);
		restore(files.good, previous.good);
		if (previous.staticConfig && readMainConfig() !== previous.staticConfig) {
			// Don't replace administrator edits made while the process was down.
			const active = parse(readMainConfig() ?? "");
			const old = parse(previous.staticConfig);
			const acme = active?.certificatesResolvers?.letsencrypt?.acme;
			if (!acme) throw new Error("ROLLBACK_FAILED");
			acme.email = old?.certificatesResolvers?.letsencrypt?.acme?.email;
			if (JSON.stringify(active) !== JSON.stringify(old))
				throw new Error("ROLLBACK_FAILED");
			writeMainConfig(previous.staticConfig);
			const { reloadDockerResource } = await import("./settings");
			await reloadDockerResource("notploy-traefik");
		}
	}
	rmSync(files.journal, { force: true });
}

export async function recoverDashboardAssignment() {
	if (!existsSync(dashboardFiles().journal)) return;
	await withTraefikLock({ resource: "file:notploy" }, () =>
		withTraefikLock({ resource: "static:traefik.yml" }, async () => {
			const current = await getWebServerSettings();
			if (!current) throw new Error("ROLLBACK_FAILED");
			await recoverPending(current);
		}),
	);
}

export async function assignDashboardDomain(
	input: DashboardInput,
	organizationId: string,
) {
	return withTraefikLock({ resource: "file:notploy" }, (lock) =>
		withTraefikLock({ resource: "static:traefik.yml" }, async (staticLock) => {
			// Re-read the canonical row under the lock so a concurrent settings
			// change cannot be silently overwritten by a stale snapshot.
			const current = await getWebServerSettings();
			if (!current) throw new Error("SETTINGS_NOT_FOUND");
			await recoverPending(current);
			const host = input.host?.trim();
			if (!host) throw new Error("INVALID_HOSTNAME");
			// Only the explicit admin action may replace the instance-wide contact.
			// Keep accepting legacy clients that submit the existing value.
			const { letsEncryptEmail, ...routing } = input;
			if (
				letsEncryptEmail &&
				letsEncryptEmail.trim().toLowerCase() !==
					current.letsEncryptEmail?.trim().toLowerCase()
			) {
				const { resolveAcmeEmail } = await import("./acme-config");
				const contact = await resolveAcmeEmail(null);
				if (
					contact.state !== "configured" ||
					contact.email?.toLowerCase() !== letsEncryptEmail.trim().toLowerCase()
				)
					throw new Error("ACME_EMAIL_CONFIGURATION_MISMATCH");
			}
			const candidate = {
				...current,
				host,
				https: input.https ?? current.https,
				certificateType: input.certificateType ?? current.certificateType,
				customCertResolver:
					input.customCertResolver === undefined
						? current.customCertResolver
						: input.customCertResolver,
			};
			if (candidate.https && !hasDashboardRedirect())
				throw new Error("MIDDLEWARE_MISSING");
			const files = dashboardFiles();
			const snapshot: DashboardSnapshot = {
				revision: revision(current),
				route: read(files.route),
				good: read(files.good),
				staticConfig: null,
			};
			atomicWriteLocal(files.journal, JSON.stringify(snapshot));
			let committing = false;
			try {
				const { planTls } = await import("./tls-plan");
				candidate.tlsPlan = await planTls(
					{
						...candidate,
						tlsPlan: current.host === host ? current.tlsPlan : null,
					},
					{ serverId: null, organizationId },
					candidate.letsEncryptEmail,
				);
				// Re-check the canonical row before applying side effects: if an
				// administrator saved another routing field while planning, abort
				// this stale write and let the caller retry.
				const fresh = await getWebServerSettings();
				if (!fresh || revision(fresh) !== revision(current)) {
					throw new Error("TRAEFIK_CONFIG_STALE");
				}
				await updateServerTraefik(candidate, host);
				await lock.assertOwned();
				await staticLock.assertOwned();
				committing = true;
				const result = await updateWebServerSettings({
					...routing,
					host,
					tlsPlan: candidate.tlsPlan,
				});
				if (!result) throw new Error("SETTINGS_NOT_FOUND");
				rmSync(files.journal, { force: true });
				return result;
			} catch (error) {
				await lock.assertOwned();
				await staticLock.assertOwned();
				try {
					// A connection loss during UPDATE has an ambiguous outcome.
					const persisted = committing ? await getWebServerSettings() : current;
					if (!persisted) throw new Error("SETTINGS_NOT_FOUND");
					await recoverPending(persisted);
				} catch {
					throw new Error("ROLLBACK_FAILED");
				}
				if (committing) throw new Error("DASHBOARD_PERSIST_FAILED");
				throw error;
			}
		}),
	);
}
