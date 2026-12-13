import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfigSchema, loadConfig } from "@notploy/discord-framework";
import dotenv from "dotenv";
import { BOT, IDENTITY } from "./bot.js";

const botRoot = path.resolve(
	path.dirname(fileURLToPath(import.meta.url)),
	"..",
);
// The package sits at `packages/bot`, so the repository root is two levels up.
const repositoryRoot = path.resolve(botRoot, "..", "..");

// Precedence: process environment, then this package's `.env`, then the
// repository `.env`, then non-empty documented defaults from the root template.
for (const envFile of [
	path.join(botRoot, ".env"),
	path.join(repositoryRoot, ".env"),
]) {
	if (fs.existsSync(envFile)) dotenv.config({ path: envFile, override: false });
}

const templateFile = path.join(repositoryRoot, ".env.example");
if (fs.existsSync(templateFile)) {
	for (const [key, value] of Object.entries(
		dotenv.parse(fs.readFileSync(templateFile, { encoding: "utf8" })),
	)) {
		if (value.trim() !== "" && process.env[key] === undefined)
			process.env[key] = value;
	}
}

/** Namespace for every variable this application reads. */
export const ENV_PREFIX = "DISCORD_NOTPLOY";

/**
 * Variables this application owns. The framework's legacy `DISCORD_ENTERPRISE_*`
 * names stay accepted as aliases so an existing deployment keeps starting while
 * it migrates (see README, "Migration from Console").
 */
const credentials = [
	{
		key: "token",
		env: [
			`${ENV_PREFIX}_TOKEN`,
			"DISCORD_ENTERPRISE_NOTPLOY_DISCORD_TOKEN",
			"DISCORD_TOKEN",
		],
		required: true,
		secret: true,
		description: "Discord bot token of the Notploy application.",
	},
	{
		key: "clientId",
		env: [
			`${ENV_PREFIX}_CLIENT_ID`,
			`${ENV_PREFIX}_APPLICATION_ID`,
			"DISCORD_ENTERPRISE_NOTPLOY_DISCORD_CLIENT_ID",
			"DISCORD_CLIENT_ID",
			"DISCORD_APPLICATION_ID",
		],
		required: true,
		description: "Application id of the Notploy Discord application.",
	},
];

const runtime = [
	{
		key: "logLevel",
		env: [
			`${ENV_PREFIX}_LOG_LEVEL`,
			"DISCORD_ENTERPRISE_LOG_LEVEL",
			"LOG_LEVEL",
		],
		type: "enum",
		values: ["debug", "info", "warn", "error"],
		default: "info",
	},
	{
		key: "healthPort",
		env: [`${ENV_PREFIX}_HEALTH_PORT`, "DISCORD_ENTERPRISE_HEALTH_PORT"],
		type: "integer",
		default: 3040,
		min: 1,
		max: 65535,
	},
	{ key: "environment", env: ["NODE_ENV"], default: "production" },
	{
		key: "version",
		env: ["APP_VERSION", `${ENV_PREFIX}_VERSION`],
		default: "3.0.0",
	},
	{
		key: "commitSha",
		env: ["GIT_COMMIT_SHA", "COMMIT_SHA"],
		default: "unknown",
	},
	{
		key: "commandScope",
		env: [`${ENV_PREFIX}_COMMAND_SCOPE`, "DISCORD_ENTERPRISE_COMMAND_SCOPE"],
		type: "enum",
		values: ["global", "guild", "none"],
		default: "global",
	},
	{
		key: "commandGuildId",
		env: [
			`${ENV_PREFIX}_COMMAND_GUILD_ID`,
			"DISCORD_ENTERPRISE_COMMAND_GUILD_ID",
		],
		default: "",
	},
	{
		key: "dataDir",
		env: [`${ENV_PREFIX}_DATA_DIR`, "DISCORD_ENTERPRISE_DATA_DIR"],
		default: "",
	},
	{
		key: "databasePath",
		env: [`${ENV_PREFIX}_DATABASE_PATH`, "DISCORD_ENTERPRISE_DATABASE_PATH"],
		default: "",
		description: "SQLite file; defaults to <dataDir>/notploy.sqlite3.",
	},
	{
		key: "eventUrl",
		env: [`${ENV_PREFIX}_EVENT_URL`, "DISCORD_ENTERPRISE_EVENT_URL"],
		default: "",
		description: "Optional outbound event contract endpoint.",
	},
	{
		key: "eventSecret",
		env: [`${ENV_PREFIX}_EVENT_SECRET`, "DISCORD_ENTERPRISE_EVENT_SECRET"],
		default: "",
		secret: true,
		description: "HMAC secret for the optional outbound event contract.",
	},
];

const identity = [
	{
		key: "websiteUrl",
		env: [`${ENV_PREFIX}_WEBSITE_URL`],
		default: IDENTITY.website,
	},
	{ key: "docsUrl", env: [`${ENV_PREFIX}_DOCS_URL`], default: IDENTITY.docs },
	{
		key: "statusUrl",
		env: [`${ENV_PREFIX}_STATUS_URL`],
		default: IDENTITY.status,
	},
	{
		key: "templatesUrl",
		env: [`${ENV_PREFIX}_TEMPLATES_URL`],
		default: IDENTITY.templates,
	},
	{
		key: "repositoryUrl",
		env: [`${ENV_PREFIX}_REPOSITORY_URL`],
		default: IDENTITY.repository,
	},
	{
		key: "issuesUrl",
		env: [`${ENV_PREFIX}_ISSUES_URL`],
		default: IDENTITY.issues,
	},
	{
		key: "securityUrl",
		env: [`${ENV_PREFIX}_SECURITY_URL`],
		default: IDENTITY.security,
	},
	{
		key: "securityAdvisoryUrl",
		env: [`${ENV_PREFIX}_SECURITY_ADVISORY_URL`],
		default: IDENTITY.securityAdvisory,
	},
	{
		key: "officialGuildId",
		env: [`${ENV_PREFIX}_GUILD_ID`, "DISCORD_ENTERPRISE_OFFICIAL_GUILD_ID"],
		default: "",
		description: "Guild allowed to use staff, write and announcement features.",
	},
];

const integrations = [
	{
		key: "githubOwner",
		env: [`${ENV_PREFIX}_GITHUB_OWNER`],
		default: "skygenesisenterprise",
	},
	{
		key: "githubRepository",
		env: [`${ENV_PREFIX}_GITHUB_REPOSITORY`],
		default: "notploy",
	},
	{
		key: "githubReadToken",
		env: [`${ENV_PREFIX}_GITHUB_READ_TOKEN`],
		default: "",
		secret: true,
		description: "Fine-grained, read-only token for public GitHub lookups.",
	},
	{
		key: "githubWriteToken",
		env: [`${ENV_PREFIX}_GITHUB_WRITE_TOKEN`],
		default: "",
		secret: true,
		description: "Separate least-privilege token used only to create issues.",
	},
	{
		key: "githubApprovedRepositories",
		env: [`${ENV_PREFIX}_GITHUB_APPROVED_REPOSITORIES`],
		default: "",
		description: "Comma-separated extra repositories the bot may read.",
	},
	{
		key: "githubCacheSeconds",
		env: [`${ENV_PREFIX}_GITHUB_CACHE_SECONDS`],
		type: "integer",
		default: 120,
		min: 0,
		max: 3600,
	},
	{
		key: "statusPageSlug",
		env: [`${ENV_PREFIX}_STATUS_PAGE_SLUG`],
		default: "notploy",
	},
	{
		key: "statusRefreshSeconds",
		env: [`${ENV_PREFIX}_STATUS_REFRESH_SECONDS`],
		type: "integer",
		default: 60,
		min: 15,
		max: 3600,
	},
	{
		key: "supportEnabled",
		env: [`${ENV_PREFIX}_SUPPORT_ENABLED`],
		type: "boolean",
		default: true,
	},
	{
		key: "releaseNotificationsEnabled",
		env: [`${ENV_PREFIX}_RELEASE_NOTIFICATIONS_ENABLED`],
		type: "boolean",
		default: false,
	},
	{
		key: "statusNotificationsEnabled",
		env: [`${ENV_PREFIX}_STATUS_NOTIFICATIONS_ENABLED`],
		type: "boolean",
		default: false,
	},
	{
		key: "releasePollSeconds",
		env: [`${ENV_PREFIX}_RELEASE_POLL_SECONDS`],
		type: "integer",
		default: 600,
		min: 60,
		max: 86400,
	},
	{
		key: "releaseChannels",
		env: [`${ENV_PREFIX}_RELEASE_CHANNELS`],
		default: "stable",
		description:
			"Comma-separated channels announced by default: stable,beta,canary.",
	},
	{
		key: "ticketLimit",
		env: [`${ENV_PREFIX}_TICKET_LIMIT`],
		type: "integer",
		default: 3,
		min: 1,
		max: 25,
	},
	{
		key: "ticketRetentionDays",
		env: [`${ENV_PREFIX}_TICKET_RETENTION_DAYS`],
		type: "integer",
		default: 90,
		min: 1,
		max: 3650,
	},
	{
		key: "communityApiUrl",
		env: [`${ENV_PREFIX}_COMMUNITY_API_URL`],
		default: "",
		description:
			"Optional authenticated endpoint that receives support metrics.",
	},
	{
		key: "communityApiToken",
		env: [`${ENV_PREFIX}_COMMUNITY_API_TOKEN`],
		default: "",
		secret: true,
	},
];

export const schema = defineConfigSchema({
	bot: BOT,
	variables: [...credentials, ...runtime, ...identity, ...integrations],
});

const result = loadConfig({ schema });

const csv = (value) =>
	String(value ?? "")
		.split(",")
		.map((entry) => entry.trim())
		.filter(Boolean);

const values = result.values;

export const env = Object.freeze({
	...values,
	bot: BOT,
	identity: IDENTITY,
	approvedRepositories: Object.freeze(csv(values.githubApprovedRepositories)),
	announcementChannels: Object.freeze(csv(values.releaseChannels)),
	// Shape consumed by the framework runtime and the deployment CLI.
	isConfigured: result.ok,
	missingRequiredVars: result.missing,
	warnings: result.warnings,
	configResult: result,
	botRoot,
});
