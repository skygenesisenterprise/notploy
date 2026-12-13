/**
 * Documentation manifest.
 *
 * Every entry points at a page that exists in `web/apps/docs/content/docs`.
 * The URL is built from the configured documentation base and the page path, so
 * the bot never invents a page or a slug. `getting-started` is an ordered subset
 * of the same entries.
 */

export const DOC_TOPICS = Object.freeze([
	{
		key: "getting-started",
		title: "Getting started",
		path: "core/get-started",
		summary:
			"First steps, vocabulary and the shortest path to a running instance.",
		keywords: ["start", "begin", "overview", "onboarding", "first"],
		level: "beginner",
	},
	{
		key: "installation",
		title: "Installation",
		path: "core/installation",
		summary:
			"Supported installation methods for a self-hosted Notploy instance.",
		keywords: ["install", "setup", "self", "self-hosted", "docker"],
		level: "beginner",
	},
	{
		key: "manual-installation",
		title: "Manual installation",
		path: "core/manual-installation",
		summary:
			"Run Notploy from source when the automated installer is not suitable.",
		keywords: ["manual", "source", "install", "node", "pnpm"],
		level: "advanced",
	},
	{
		key: "prerequisites",
		title: "Prerequisites",
		path: "core/prerequisites",
		summary: "Hardware, operating system and network requirements.",
		keywords: ["requirements", "resources", "os", "docker", "support"],
		level: "beginner",
	},
	{
		key: "upgrade",
		title: "Upgrade, backup and restore",
		path: "core/upgrade-backup-restore",
		summary: "Update an instance safely and restore it if an upgrade fails.",
		keywords: ["update", "upgrade", "migration", "restore", "backup"],
		level: "intermediate",
	},
	{
		key: "configuration",
		title: "Environment variables",
		path: "core/environment-variables",
		summary: "Environment variables read by the Notploy server and dashboard.",
		keywords: ["configuration", "env", "environment", "variables", "config"],
		level: "intermediate",
	},
	{
		key: "applications",
		title: "Applications",
		path: "core/applications",
		summary:
			"Application lifecycle: sources, builds, deployments and rollbacks.",
		keywords: ["application", "app", "deploy", "build", "rollback"],
		level: "intermediate",
	},
	{
		key: "docker-compose",
		title: "Docker Compose",
		path: "core/docker-compose",
		summary: "Run a multi-service stack as one Notploy project.",
		keywords: ["compose", "docker", "stack", "services", "yaml"],
		level: "intermediate",
	},
	{
		key: "databases",
		title: "Databases",
		path: "core/databases",
		summary: "Managed PostgreSQL, MySQL, MariaDB, MongoDB and Redis.",
		keywords: ["database", "postgres", "mysql", "mariadb", "mongo", "redis"],
		level: "intermediate",
	},
	{
		key: "git-providers",
		title: "Git providers",
		path: "core/github",
		summary: "Connect GitHub, GitLab, Gitea and Bitbucket to a project.",
		keywords: [
			"git",
			"github",
			"gitlab",
			"gitea",
			"bitbucket",
			"provider",
			"repository",
		],
		level: "intermediate",
	},
	{
		key: "game-servers",
		title: "Game servers",
		path: "core/features",
		summary: "Deploy supported game servers from a template.",
		keywords: ["game", "server", "minecraft", "template"],
		level: "intermediate",
	},
	{
		key: "domains",
		title: "Domains",
		path: "core/domains",
		summary: "Attach a domain, choose a DNS provider and publish records.",
		keywords: ["domain", "dns", "hostname", "subdomain"],
		level: "intermediate",
	},
	{
		key: "certificates",
		title: "Certificates",
		path: "core/certificates",
		summary: "Automatic and custom TLS certificates.",
		keywords: ["tls", "ssl", "certificate", "letsencrypt", "https"],
		level: "intermediate",
	},
	{
		key: "networking",
		title: "Networking",
		path: "core/networking",
		summary: "Ports, gateways, tunnels and reverse proxy behaviour.",
		keywords: ["network", "port", "gateway", "proxy", "traefik", "tunnel"],
		level: "advanced",
	},
	{
		key: "remote-servers",
		title: "Remote servers",
		path: "core/remote-servers",
		summary: "Build and deploy on servers that are not the control plane.",
		keywords: ["remote", "server", "ssh", "build", "deploy"],
		level: "advanced",
	},
	{
		key: "storage",
		title: "Backups and storage",
		path: "core/backups",
		summary: "Volume backups and S3-compatible destinations.",
		keywords: ["backup", "storage", "s3", "volume", "restore"],
		level: "intermediate",
	},
	{
		key: "monitoring",
		title: "Monitoring",
		path: "core/monitoring",
		summary: "Container metrics, logs and resource usage.",
		keywords: ["monitoring", "metrics", "logs", "cpu", "memory"],
		level: "intermediate",
	},
	{
		key: "security",
		title: "Account security",
		path: "core/account-security",
		summary: "Authentication, sessions and hardening of an instance.",
		keywords: ["security", "auth", "2fa", "password", "hardening"],
		level: "intermediate",
	},
	{
		key: "cli",
		title: "CLI",
		path: "cli",
		summary: "Every command registered by the notploy binary.",
		keywords: ["cli", "command", "terminal", "binary"],
		level: "intermediate",
	},
	{
		key: "sdk",
		title: "SDK",
		path: "core/develop/sdk",
		summary: "Typed client generated from the public OpenAPI document.",
		keywords: ["sdk", "client", "typescript", "library"],
		level: "advanced",
	},
	{
		key: "api",
		title: "API",
		path: "api",
		summary: "HTTP endpoints, schemas and authentication.",
		keywords: ["api", "rest", "openapi", "endpoint", "token"],
		level: "advanced",
	},
	{
		key: "migration",
		title: "Migrate to Notploy",
		path: "core/from-dokploy",
		summary: "Move an existing deployment platform to Notploy.",
		keywords: ["migrate", "migration", "dokploy", "import", "move"],
		level: "advanced",
	},
	{
		key: "troubleshooting",
		title: "Troubleshooting",
		path: "core/troubleshooting",
		summary: "Common failures and how to diagnose them.",
		keywords: ["troubleshoot", "error", "fail", "debug", "fix"],
		level: "intermediate",
	},
	{
		key: "vulnerability-disclosure",
		title: "Vulnerability disclosure",
		path: "core/vulnerability-disclosure",
		summary: "How to report a security issue privately.",
		keywords: ["security", "vulnerability", "cve", "disclosure", "report"],
		level: "beginner",
	},
]);

export const GETTING_STARTED_ORDER = Object.freeze([
	"getting-started",
	"prerequisites",
	"installation",
	"configuration",
	"applications",
	"domains",
	"troubleshooting",
]);

/** Absolute URL of a topic page in the documentation site. */
export function topicUrl(baseUrl, topic) {
	const base = String(baseUrl ?? "").replace(/\/+$/, "");
	return `${base}/docs/${topic.path}`;
}

export function findTopic(key) {
	const normalized = String(key ?? "")
		.trim()
		.toLowerCase();
	return DOC_TOPICS.find((topic) => topic.key === normalized) ?? null;
}
