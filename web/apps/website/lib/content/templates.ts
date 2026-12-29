import { links } from "@/lib/content/site";
import { templatesSection } from "@/lib/content/home";

export type TemplateItem = {
	name: string;
	category: string;
	description: string;
	slug: string;
	technologies: string[];
};

const TECHNOLOGIES: Record<string, string[]> = {
	n8n: ["Docker Compose", "PostgreSQL"],
	Activepieces: ["Docker Compose", "Node.js"],
	Immich: ["Docker Compose", "PostgreSQL", "Redis"],
	Jellyfin: ["Docker Compose", "Media"],
	Audiobookshelf: ["Docker Compose", "SQLite"],
	Grafana: ["Docker Compose", "Observability"],
	"Uptime Kuma": ["Docker Compose", "Monitoring"],
	Beszel: ["Docker Compose", "Monitoring"],
	Plausible: ["Docker Compose", "PostgreSQL"],
	Umami: ["Docker Compose", "PostgreSQL"],
	Vaultwarden: ["Docker Compose", "Security"],
	Authentik: ["Docker Compose", "PostgreSQL", "Redis"],
};

export const templateCategories = templatesSection.categories;

export const templateItems: readonly TemplateItem[] = templatesSection.templates.map(
	(template) => ({
		...template,
		slug: template.name.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
		technologies: TECHNOLOGIES[template.name] ?? ["Docker Compose"],
	}),
);

export const templatesExternalUrl = links.templates;
