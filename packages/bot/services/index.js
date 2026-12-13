/**
 * Service composition.
 *
 * One database, one settings store, one metrics registry and one scheduler for
 * the process. Services never import the Discord client: commands pass it in, so
 * every business rule stays testable without a gateway connection.
 */

import path from "node:path";

import {
	createBotTranslator,
	createDatabase,
	createEventBus,
	createMetrics,
	createSettingsStore,
	createWebhookSink,
	runMigrations,
} from "@notploy/discord-framework";
import {
	BOT,
	IDENTITY,
	SETTINGS_DEFAULTS,
	SETTINGS_VALIDATORS,
} from "../config/bot.js";
import { createDocumentationService } from "../integrations/documentation/catalog.js";
import { createGitHubClient } from "../integrations/github/client.js";
import { createStatusClient } from "../integrations/status/client.js";
import {
	createAuditRepository,
	createDeliveryRepository,
} from "../repositories/deliveries.js";
import { createGuildEventRepository } from "../repositories/guild-events.js";
import { createPanelRepository } from "../repositories/panels.js";
import { createTicketRepository } from "../repositories/tickets.js";
import { createAnnouncementService } from "./announcements.js";
import { createCommunityReporting } from "./community-reporting.js";
import { createGithubService } from "./github.js";
import { createSupportService } from "./support.js";
import { createTicketService } from "./tickets.js";

const DAY_MS = 24 * 60 * 60 * 1000;

export async function createServices({ config, logger, registry }) {
	const dataDir = config.dataDir || path.join(config.botRoot, "data");
	const databasePath =
		config.databasePath || path.join(dataDir, `${BOT}.sqlite3`);

	const db = createDatabase({ file: databasePath, logger });
	runMigrations(db, path.join(config.botRoot, "migrations"), { logger });

	const metrics = createMetrics({ prefix: "notploy_bot" });
	const settings = createSettingsStore({
		db,
		bot: BOT,
		defaults: SETTINGS_DEFAULTS,
		validators: SETTINGS_VALIDATORS,
	});
	const translator = createBotTranslator({ locale: "en" });

	const sinks = [];
	if (config.eventUrl && config.eventSecret) {
		sinks.push(
			createWebhookSink({
				url: config.eventUrl,
				secret: config.eventSecret,
				logger,
			}),
		);
	}
	const events = createEventBus({ source: BOT, sinks, logger, metrics });

	const ticketRepository = createTicketRepository({ db });
	const panels = createPanelRepository({ db });
	const deliveries = createDeliveryRepository({ db });
	const audit = createAuditRepository({ db });

	const tickets = createTicketService({
		repository: ticketRepository,
		audit,
		settings,
		config,
	});

	const documentation = createDocumentationService({ docsUrl: config.docsUrl });

	const status = createStatusClient({
		baseUrl: config.statusUrl,
		pageSlug: config.statusPageSlug,
		cacheMs: Math.max(15, Number(config.statusRefreshSeconds ?? 60)) * 1000,
		logger,
	});

	const readClient = config.githubReadToken
		? createGitHubClient({
				token: config.githubReadToken,
				cacheMs: Number(config.githubCacheSeconds ?? 120) * 1000,
				logger,
			})
		: null;
	const writeClient = config.githubWriteToken
		? createGitHubClient({ token: config.githubWriteToken, cacheMs: 0, logger })
		: null;

	const github = createGithubService({
		config,
		settings,
		readClient,
		writeClient,
		tickets,
		deliveries,
		logger,
		metrics,
	});

	const support = createSupportService({
		panels,
		config,
		identity: IDENTITY,
		logger,
		metrics,
	});

	const announcements = createAnnouncementService({
		config,
		settings,
		github,
		status,
		deliveries,
		metrics,
		logger,
	});

	const reporting = createCommunityReporting({ config, tickets, logger });

	const scheduler = createScheduler({
		config,
		announcements,
		tickets,
		deliveries,
		settings,
		logger,
		metrics,
		client: null,
	});

	const services = {
		bot: BOT,
		identity: IDENTITY,
		config,
		registry,
		logger,
		metrics,
		db,
		settings,
		events,
		translator,
		audit,
		deliveries,
		guildEvents: createGuildEventRepository({ db }),
		tickets,
		ticketRepository,
		panels,
		documentation,
		status,
		github,
		support,
		announcements,
		reporting,
		scheduler,
		/** Guild locale, falling back to the process default (English). */
		localeFor: (guildId) => {
			try {
				return settings.get(guildId, "locale");
			} catch {
				return SETTINGS_DEFAULTS.locale;
			}
		},
		health: () => ({
			database: databaseOk(db),
			tickets: { tables: true },
			github: { read: github.hasRead, write: github.hasWrite },
			status: {
				configured: Boolean(config.statusUrl),
				page: config.statusPageSlug,
			},
			support: { panels: panels.list().length },
			scheduler: scheduler.status(),
			reporting: { configured: reporting.isConfigured },
			commands: registry?.size ?? 0,
		}),
		start: (client) => scheduler.start(client),
		close: () => {
			scheduler.stop();
			try {
				db.close();
			} catch (error) {
				logger.warn("database close failed", { err: error });
			}
		},
	};

	return services;
}

function databaseOk(db) {
	try {
		return db.get("SELECT 1 AS ok")?.ok === 1;
	} catch {
		return false;
	}
}

function createScheduler({
	config,
	announcements,
	tickets,
	deliveries,
	settings,
	logger,
	metrics,
	client = null,
}) {
	const timers = [];
	let activeClient = client;
	let running = false;

	function schedule(intervalMs, name, task) {
		const timer = setInterval(() => {
			void task().catch((error) =>
				logger.error(`scheduler task failed: ${name}`, { err: error }),
			);
		}, intervalMs);
		timer.unref?.();
		timers.push(timer);
	}

	function start(gatewayClient) {
		if (running) return;
		activeClient = gatewayClient ?? activeClient;
		running = true;

		const releaseInterval =
			Math.max(60, Number(config.releasePollSeconds ?? 600)) * 1000;
		const statusInterval =
			Math.max(60, Number(config.statusRefreshSeconds ?? 60)) * 1000;

		schedule(releaseInterval, "releases", async () => {
			if (!activeClient) return;
			const report = await announcements.pollReleases(activeClient);
			if (report.delivered || report.failed)
				logger.info("release poll finished", report);
		});

		schedule(statusInterval, "status", async () => {
			if (!activeClient) return;
			const report = await announcements.pollStatus(activeClient);
			if (report.delivered || report.recovered)
				logger.info("status poll finished", report);
		});

		schedule(DAY_MS, "retention", async () => {
			const cutoff = new Date(Date.now() - 30 * DAY_MS).toISOString();
			deliveries.purgeBefore(cutoff);
			if (!activeClient) return;
			const guilds = activeClient.guilds?.cache?.values?.();
			if (!guilds) return;
			for (const guild of guilds) {
				const removed = tickets.purgeExpired(guild.id);
				if (removed.removed > 0) {
					logger.info("ticket retention applied", {
						guildId: guild.id,
						...removed,
					});
					metrics.inc("tickets_purged_total", {}, removed.removed);
				}
			}
		});

		logger.info("scheduler started", {
			releaseIntervalMs: releaseInterval,
			statusIntervalMs: statusInterval,
		});
	}

	function stop() {
		running = false;
		while (timers.length) clearInterval(timers.pop());
	}

	function status() {
		return { running, tasks: timers.length, guilds: settings.list().length };
	}

	return { start, stop, status };
}
