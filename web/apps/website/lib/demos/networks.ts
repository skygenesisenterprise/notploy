export type ComposeExample = {
	id: "web" | "api-postgres" | "app-cache" | "fullstack";
	label: string;
	description: string;
	yaml: string;
	services: {
		name: string;
		image: string;
		kind: "app" | "database" | "cache" | "worker";
		status: "running" | "created";
		port?: string;
	}[];
	volumes: string[];
	networks: string[];
	domains: string[];
};

export const COMPOSE_EXAMPLES: ComposeExample[] = [
	{
		id: "web",
		label: "Web application",
		description: "Single Next.js service with a published domain.",
		yaml: `services:
  web:
    build: ./web
    restart: unless-stopped
    environment:
      NODE_ENV: production
    ports:
      - "3000:3000"`,
		services: [{ name: "web", image: "build: ./web", kind: "app", status: "running", port: "3000" }],
		volumes: [],
		networks: ["default"],
		domains: ["app.example.com"],
	},
	{
		id: "api-postgres",
		label: "API and PostgreSQL",
		description: "Go API with a persistent PostgreSQL database.",
		yaml: `services:
  api:
    build: ./api
    restart: unless-stopped
    environment:
      DATABASE_URL: postgres://app:\${POSTGRES_PASSWORD}@postgres:5432/app
    depends_on:
      - postgres

  postgres:
    image: postgres:17-alpine
    restart: unless-stopped
    environment:
      POSTGRES_DB: app
      POSTGRES_USER: app
      POSTGRES_PASSWORD: \${POSTGRES_PASSWORD}
    volumes:
      - postgres-data:/var/lib/postgresql/data

volumes:
  postgres-data:`,
		services: [
			{ name: "api", image: "build: ./api", kind: "app", status: "running", port: "8080" },
			{ name: "postgres", image: "postgres:17-alpine", kind: "database", status: "running", port: "5432" },
		],
		volumes: ["postgres-data"],
		networks: ["default"],
		domains: ["api.example.com"],
	},
	{
		id: "app-cache",
		label: "Application and cache",
		description: "Web application with Valkey for caching and sessions.",
		yaml: `services:
  web:
    build: ./web
    restart: unless-stopped
    environment:
      VALKEY_URL: redis://valkey:6379
    depends_on:
      - valkey

  valkey:
    image: valkey/valkey:8-alpine
    restart: unless-stopped
    volumes:
      - valkey-data:/data

volumes:
  valkey-data:`,
		services: [
			{ name: "web", image: "build: ./web", kind: "app", status: "running", port: "3000" },
			{ name: "valkey", image: "valkey/valkey:8-alpine", kind: "cache", status: "running", port: "6379" },
		],
		volumes: ["valkey-data"],
		networks: ["default"],
		domains: ["app.example.com"],
	},
	{
		id: "fullstack",
		label: "Full-stack application",
		description: "Web, API, worker, PostgreSQL and Valkey in one stack.",
		yaml: `services:
  web:
    build: ./web
    restart: unless-stopped
    environment:
      API_URL: http://api:3000
    depends_on:
      - api

  api:
    build: ./api
    restart: unless-stopped
    environment:
      DATABASE_URL: postgres://app:\${POSTGRES_PASSWORD}@postgres:5432/app
      VALKEY_URL: redis://valkey:6379
    depends_on:
      - postgres
      - valkey

  worker:
    build: ./worker
    restart: unless-stopped
    environment:
      VALKEY_URL: redis://valkey:6379
    depends_on:
      - valkey

  postgres:
    image: postgres:17-alpine
    restart: unless-stopped
    environment:
      POSTGRES_DB: app
      POSTGRES_USER: app
      POSTGRES_PASSWORD: \${POSTGRES_PASSWORD}
    volumes:
      - postgres-data:/var/lib/postgresql/data

  valkey:
    image: valkey/valkey:8-alpine
    restart: unless-stopped
    volumes:
      - valkey-data:/data

volumes:
  postgres-data:
  valkey-data:`,
		services: [
			{ name: "web", image: "build: ./web", kind: "app", status: "running", port: "3000" },
			{ name: "api", image: "build: ./api", kind: "app", status: "running", port: "3000" },
			{ name: "worker", image: "build: ./worker", kind: "worker", status: "running" },
			{ name: "postgres", image: "postgres:17-alpine", kind: "database", status: "running", port: "5432" },
			{ name: "valkey", image: "valkey/valkey:8-alpine", kind: "cache", status: "running", port: "6379" },
		],
		volumes: ["postgres-data", "valkey-data"],
		networks: ["default"],
		domains: ["app.example.com", "api.example.com"],
	},
];

export type NetworkRoute = {
	domain: string;
	application: string;
	service: string;
	port: number;
	routing: string;
	certificate: "Issued" | "Renewing";
	https: boolean;
	container: string;
};

export const NETWORK_ROUTES: NetworkRoute[] = [
	{
		domain: "app.example.com",
		application: "aether-web",
		service: "aether-web",
		port: 3000,
		routing: "Traefik → aether-web:3000",
		certificate: "Issued",
		https: true,
		container: "production-01",
	},
	{
		domain: "api.example.com",
		application: "aether-api",
		service: "aether-api",
		port: 8080,
		routing: "Traefik → aether-api:8080",
		certificate: "Issued",
		https: true,
		container: "production-02",
	},
	{
		domain: "staging.example.com",
		application: "aether-web",
		service: "aether-web",
		port: 3000,
		routing: "Traefik → staging aether-web:3000",
		certificate: "Renewing",
		https: true,
		container: "staging-01",
	},
];

export const NETWORK_FLOW = [
	{ id: "domain", label: "Custom domain", detail: "app.example.com" },
	{ id: "dns", label: "DNS", detail: "A record resolves to your server" },
	{ id: "traefik", label: "Traefik", detail: "TLS termination and HTTP routing" },
	{ id: "network", label: "Docker network", detail: "Private bridge network" },
	{ id: "service", label: "Application service", detail: "aether-web:3000" },
];
