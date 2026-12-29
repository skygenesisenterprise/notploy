import { resolveDestinationById } from "@/lib/navigation/resolve";

export type SearchGroup =
	| "Products"
	| "Solutions"
	| "Developers"
	| "Documentation"
	| "Resources"
	| "Open Source";

export type SearchEntry = {
	title: string;
	href: string;
	description: string;
	group: SearchGroup;
	aliases?: string[];
	external?: boolean;
};

type EntrySpec = [id: string, group: SearchGroup, aliases?: string[]];

function fromDestination([id, group, aliases]: EntrySpec): SearchEntry | null {
	const resolved = resolveDestinationById(id);
	if (!resolved) return null;
	if (resolved.visibility?.search === false) return null;
	return {
		title: resolved.label,
		href: resolved.href,
		description: resolved.description ?? "",
		group,
		aliases: [id.replace(/-/g, " "), ...(aliases ?? [])],
		external: resolved.external,
	};
}

const SPECS: EntrySpec[] = [
	// Products
	["products-overview", "Products", ["catalogue", "features"]],
	["applications", "Products", ["apps", "git", "docker image"]],
	["docker-compose", "Products", ["compose", "stack", "docker"]],
	["databases", "Products", ["postgres", "mysql", "mariadb", "mongodb", "redis"]],
	["deployments", "Products", ["release", "rollback"]],
	["environments", "Products", ["staging", "production"]],
	["templates", "Products", ["blueprints", "one click"]],
	["servers", "Products", ["remote server", "ssh", "host"]],
	["docker-swarm", "Products", ["swarm", "cluster", "docker"]],
	["containers", "Products", ["docker", "container"]],
	["registries", "Products", ["registry", "docker hub", "ghcr", "container"]],
	["storage-volumes", "Products", ["volumes", "storage", "persistent data"]],
	["domains", "Products", ["dns", "custom domain"]],
	["ssl-certificates", "Products", ["tls", "https", "certificate"]],
	["reverse-proxy", "Products", ["traefik", "routing"]],
	["networking", "Products", ["network", "private network"]],
	["access-control", "Products", ["roles", "permissions", "users"]],
	["secrets", "Products", ["environment", "credentials"]],
	["monitoring", "Products", ["metrics", "cpu", "memory"]],
	["logs", "Products", ["container logs", "deployment logs"]],
	["backups", "Products", ["backup", "restore", "database backup"]],
	["notifications", "Products", ["alerts", "email", "webhook"]],
	["scheduled-tasks", "Products", ["schedules", "cron", "automation"]],
	["deployment-history", "Products", ["history", "rollback"]],
	["self-hosted", "Products", ["self hosted", "install", "on premise"]],
	["cloud", "Products", ["notploy cloud", "hosted"]],
	["getting-started", "Products", ["start", "onboarding", "install"]],
	["pricing", "Products", ["plans", "editions"]],

	// Solutions
	["solutions-overview", "Solutions", ["use cases"]],
	["application-hosting", "Solutions", ["hosting", "deploy"]],
	["docker-management", "Solutions", ["docker", "compose"]],
	["ci-cd", "Solutions", ["automation", "pipeline", "github actions"]],
	["database-hosting", "Solutions", ["databases", "backup"]],
	["internal-developer-platform", "Solutions", ["idp", "platform"]],
	["multi-server", "Solutions", ["servers", "swarm", "cluster"]],
	["solution-developers", "Solutions", ["developers"]],
	["solution-startups", "Solutions", ["startups"]],
	["solution-agencies", "Solutions", ["agencies"]],
	["solution-enterprise", "Solutions", ["enterprise"]],
	["solution-students", "Solutions", ["students"]],
	["solution-hosting-providers", "Solutions", ["hosting providers"]],
	["solution-open-source", "Solutions", ["open source"]],
	["private-infrastructure", "Solutions", ["private", "servers"]],
	["self-hosting", "Solutions", ["self hosted"]],
	["deployment-options", "Solutions", ["editions", "self hosted", "cloud"]],

	// Developers
	["developer-hub", "Developers", ["developers"]],
	["developer-api", "Developers", ["api", "rest"]],
	["developer-cli", "Developers", ["cli", "terminal", "command line"]],
	["developer-github-actions", "Developers", ["actions", "ci", "workflow"]],
	["developer-github-app", "Developers", ["github"]],
	["developer-vscode", "Developers", ["vs code", "editor", "extension"]],
	["developer-webhooks", "Developers", ["webhook", "push"]],
	["integration-git-providers", "Developers", ["github", "gitlab", "gitea", "bitbucket"]],
	["integration-container-registries", "Developers", ["registry", "docker hub", "ghcr"]],
	["integration-notification-providers", "Developers", ["notifications", "slack", "email"]],
	["examples", "Developers", ["sample", "compose"]],
	["contact-sales", "Developers", ["sales", "contact"]],

	// Documentation
	["docs-home", "Documentation", ["docs", "guides"]],
	["docs-getting-started", "Documentation", ["start", "docs"]],
	["docs-installation", "Documentation", ["docker", "install", "installation", "requirements"]],
	["docs-configuration", "Documentation", ["config", "environments"]],
	["docs-deployment-guides", "Documentation", ["deploy", "applications", "compose", "build"]],
	["docs-troubleshooting", "Documentation", ["support", "errors", "fix"]],
	["docs-upgrade-guides", "Documentation", ["update", "upgrade"]],
	["backups", "Documentation", ["backup", "database backup", "restore"]],
	["docker-compose", "Documentation", ["compose", "docker"]],
	["containers", "Documentation", ["docker", "container"]],
	["docker-swarm", "Documentation", ["swarm", "docker"]],

	// Resources
	["resources-overview", "Resources", ["resources"]],
	["blog", "Resources", ["news", "articles"]],
	["tutorials", "Resources", ["guides", "walkthroughs"]],
	["changelog", "Resources", ["releases", "updates"]],
	["support", "Resources", ["help", "support", "abuse"]],
	["system-status", "Resources", ["status", "uptime", "incidents"]],
	["about", "Resources", ["company", "notploy"]],
	["sky-genesis", "Resources", ["company", "sky genesis"]],
	["contact", "Resources", ["contact", "sales", "abuse"]],
	["partners", "Resources", ["partners"]],
	["legal", "Resources", ["terms", "privacy", "cookies", "acceptable use"]],

	// Open Source
	["github-repo", "Open Source", ["github", "source code", "repository"]],
	["github-releases", "Open Source", ["releases", "versions"]],
	["github-contributing", "Open Source", ["contributing", "governance"]],
	["github-issues", "Open Source", ["issues", "bugs", "report"]],
	["github-discussions", "Open Source", ["discussions", "community"]],
	["github-security-advisories", "Open Source", ["security", "advisories"]],
	["security", "Open Source", ["security policy", "vulnerability"]],
	["community", "Open Source", ["discord", "chat"]],
	["discord", "Open Source", ["community", "chat"]],
];

const DEFAULT_SPECS: EntrySpec[] = [
	["pricing", "Products", ["plans", "editions"]],
	["contact-sales", "Developers", ["sales", "contact"]],
];

const seen = new Set<string>();
const entries: SearchEntry[] = [];

for (const spec of [...SPECS, ...DEFAULT_SPECS]) {
	const entry = fromDestination(spec);
	if (!entry) continue;
	const key = `${entry.group}:${entry.href}:${entry.title}`;
	const hrefKey = `${entry.href}:${entry.title}`;
	if (seen.has(key) || seen.has(hrefKey)) continue;
	seen.add(key);
	seen.add(hrefKey);
	entries.push(entry);
}

export const SEARCH_GROUPS: SearchGroup[] = [
	"Products",
	"Solutions",
	"Developers",
	"Documentation",
	"Resources",
	"Open Source",
];

export const searchIndex: SearchEntry[] = entries;
