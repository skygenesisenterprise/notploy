/**
 * Notploy — official Discord application constants.
 *
 * This file holds identity, guild defaults, ticket vocabulary and the Discord
 * intents the application needs. It contains no Discord import so it can be
 * read by tests, tools and the configuration loader.
 */

export const BOT = "notploy";

/** One identity object: every embed, link and footer reads it from here. */
export const IDENTITY = Object.freeze({
	name: "Notploy",
	publisher: "Sky Genesis Enterprise",
	description: "Open-source deployment and infrastructure platform.",
	website: "https://notploy.com",
	docs: "https://docs.notploy.com",
	status: "https://status.notploy.com",
	templates: "https://templates.notploy.com",
	repository: "https://github.com/skygenesisenterprise/notploy",
	issues: "https://github.com/skygenesisenterprise/notploy/issues",
	discussions: "https://github.com/skygenesisenterprise/notploy/discussions",
	security: "https://github.com/skygenesisenterprise/notploy/security/policy",
	securityAdvisory:
		"https://github.com/skygenesisenterprise/notploy/security/advisories/new",
	contributing:
		"https://github.com/skygenesisenterprise/notploy/blob/master/CONTRIBUTING.md",
	conduct:
		"https://github.com/skygenesisenterprise/notploy/blob/master/CODE_OF_CONDUCT.md",
});

/**
 * Least privilege: the application reads guild metadata and member lists only.
 * Message content, presence, guild expressions and voice state are never needed,
 * so no privileged intent is requested.
 */
export const INTENTS = Object.freeze(["Guilds", "GuildMembers"]);
export const PARTIALS = Object.freeze(["GuildMember", "User"]);

/** Discord caps one application command at 25 subcommands. */
export const MAX_SUBCOMMANDS = 25;

/* -------------------------------------------------------------------------- */
/* Guild settings                                                             */
/* -------------------------------------------------------------------------- */

export const SETTINGS_DEFAULTS = Object.freeze({
	locale: "en",
	/** Category (or forum) that receives private support tickets. */
	supportCategoryId: null,
	supportLogChannelId: null,
	staffRoleIds: [],
	maintainerRoleIds: [],
	announcementChannelId: null,
	githubChannelId: null,
	statusChannelId: null,
	approvedRepositories: [],
	releaseChannels: ["stable"],
	releaseMentionRoleId: null,
	ticketLimit: 3,
	ticketRetentionDays: 90,
	notificationsEnabled: true,
	releaseNotificationsEnabled: false,
	statusNotificationsEnabled: false,
	enabledModules: ["docs", "github", "support"],
});

export const FEATURE_MODULES = Object.freeze([
	"docs",
	"github",
	"support",
	"announcements",
	"status",
]);

const SNOWFLAKE = /^\d{17,20}$/;
const REPOSITORY = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]{1,100}$/;

const idOrNull = (label) => (value) =>
	value === null ||
	SNOWFLAKE.test(value) || { ok: false, error: `expected a ${label} id` };

const ids = (value) =>
	Array.isArray(value) && value.every((entry) => SNOWFLAKE.test(entry))
		? true
		: { ok: false, error: "expected a list of ids" };

const integerBetween = (min, max) => (value) =>
	Number.isInteger(value) && value >= min && value <= max
		? true
		: { ok: false, error: `expected an integer between ${min} and ${max}` };

export const SETTINGS_VALIDATORS = Object.freeze({
	locale: (value) =>
		["en", "fr"].includes(value) || { ok: false, error: "expected en or fr" },
	supportCategoryId: idOrNull("channel"),
	supportLogChannelId: idOrNull("channel"),
	staffRoleIds: ids,
	maintainerRoleIds: ids,
	announcementChannelId: idOrNull("channel"),
	githubChannelId: idOrNull("channel"),
	statusChannelId: idOrNull("channel"),
	approvedRepositories: (value) =>
		Array.isArray(value) && value.every((entry) => REPOSITORY.test(entry))
			? true
			: { ok: false, error: "expected repository names like owner/name" },
	releaseChannels: (value) =>
		Array.isArray(value) &&
		value.every((entry) => RELEASE_CHANNELS.includes(entry))
			? true
			: { ok: false, error: `expected ${RELEASE_CHANNELS.join(", ")}` },
	releaseMentionRoleId: idOrNull("role"),
	ticketLimit: integerBetween(1, 25),
	ticketRetentionDays: integerBetween(1, 3650),
	notificationsEnabled: (value) =>
		typeof value === "boolean" || { ok: false, error: "expected a boolean" },
	releaseNotificationsEnabled: (value) =>
		typeof value === "boolean" || { ok: false, error: "expected a boolean" },
	statusNotificationsEnabled: (value) =>
		typeof value === "boolean" || { ok: false, error: "expected a boolean" },
	enabledModules: (value) =>
		Array.isArray(value) &&
		value.every((entry) => FEATURE_MODULES.includes(entry))
			? true
			: { ok: false, error: `expected ${FEATURE_MODULES.join(", ")}` },
});

/* -------------------------------------------------------------------------- */
/* Support tickets                                                            */
/* -------------------------------------------------------------------------- */

export const TICKET_STATES = Object.freeze([
	"open",
	"waiting-support",
	"in-progress",
	"waiting-user",
	"escalated",
	"resolved",
	"closed",
]);

export const TICKET_OPEN_STATES = Object.freeze([
	"open",
	"waiting-support",
	"in-progress",
	"waiting-user",
	"escalated",
]);

export const TICKET_PRIORITIES = Object.freeze([
	"low",
	"normal",
	"high",
	"urgent",
]);

export const RELEASE_CHANNELS = Object.freeze(["stable", "beta", "canary"]);

/** Fields a ticket can collect; only the relevant ones are requested. */
export const TICKET_FIELDS = Object.freeze([
	"version",
	"installationType",
	"operatingSystem",
	"workload",
	"expected",
	"actual",
	"steps",
	"diagnostics",
]);

export const TICKET_CATEGORIES = Object.freeze([
	{
		key: "installation",
		label: { en: "Installation", fr: "Installation" },
		description: "First install, prerequisites and startup problems.",
		fields: ["version", "installationType", "operatingSystem", "steps"],
	},
	{
		key: "upgrade",
		label: { en: "Upgrades and migrations", fr: "Mises à jour et migrations" },
		description: "Updating Notploy, migrations and rollback problems.",
		fields: [
			"version",
			"installationType",
			"operatingSystem",
			"expected",
			"actual",
			"steps",
		],
	},
	{
		key: "deployments",
		label: { en: "Application deployments", fr: "Déploiements d'applications" },
		description: "Builds, previews and deployment failures.",
		fields: [
			"version",
			"installationType",
			"workload",
			"expected",
			"actual",
			"steps",
		],
	},
	{
		key: "compose",
		label: { en: "Docker Compose", fr: "Docker Compose" },
		description: "Compose projects, services and networking.",
		fields: ["version", "expected", "actual", "steps"],
	},
	{
		key: "databases",
		label: { en: "Databases", fr: "Bases de données" },
		description: "PostgreSQL, MySQL, MariaDB, MongoDB, Redis and backups.",
		fields: ["version", "workload", "expected", "actual", "steps"],
	},
	{
		key: "git",
		label: { en: "Git integrations", fr: "Intégrations Git" },
		description: "GitHub, GitLab, Gitea, Bitbucket and Git providers.",
		fields: ["version", "expected", "actual", "steps"],
	},
	{
		key: "domains",
		label: { en: "Domains and certificates", fr: "Domaines et certificats" },
		description: "DNS, TLS, Traefik and certificate issuance.",
		fields: ["version", "expected", "actual", "steps"],
	},
	{
		key: "networking",
		label: { en: "Networking", fr: "Réseau" },
		description: "Ports, gateways, tunnels and connectivity.",
		fields: ["version", "expected", "actual", "steps"],
	},
	{
		key: "servers",
		label: {
			en: "Remote execution servers",
			fr: "Serveurs d'exécution distants",
		},
		description: "SSH targets, build servers and deployment servers.",
		fields: ["version", "operatingSystem", "expected", "actual", "steps"],
	},
	{
		key: "backups",
		label: { en: "Backups and storage", fr: "Sauvegardes et stockage" },
		description: "Volume backups, S3 destinations and restore.",
		fields: ["version", "workload", "expected", "actual", "steps"],
	},
	{
		key: "games",
		label: { en: "Game servers", fr: "Serveurs de jeux" },
		description: "Game server templates, ports and resources.",
		fields: ["version", "expected", "actual", "steps"],
	},
	{
		key: "bug",
		label: { en: "Bug report", fr: "Rapport de bug" },
		description: "A reproducible defect in Notploy itself.",
		fields: [
			"version",
			"installationType",
			"operatingSystem",
			"expected",
			"actual",
			"steps",
		],
	},
	{
		key: "feature",
		label: { en: "Feature request", fr: "Demande de fonctionnalité" },
		description: "An improvement idea for Notploy.",
		fields: ["expected"],
	},
	{
		key: "general",
		label: { en: "General question", fr: "Question générale" },
		description: "Anything else about Notploy.",
		fields: ["version", "expected"],
	},
]);

export const TICKET_CATEGORY_KEYS = Object.freeze(
	TICKET_CATEGORIES.map((entry) => entry.key),
);

export const REPOSITORY_PATTERN = REPOSITORY;

export const MAX_REPOSITORIES = 25;
export const MAX_DIAGNOSTICS_BYTES = 16 * 1024;
export const MAX_ISSUE_BODY_BYTES = 12 * 1024;
