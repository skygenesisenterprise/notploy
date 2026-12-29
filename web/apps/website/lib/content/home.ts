import { links } from "./site";

export type FaqEntry = { question: string; answer: string };

export type HomePoint = { title: string; description: string };

/* -------------------------------------------------------------------------- */
/* Hero and installation                                                      */
/* -------------------------------------------------------------------------- */

export const homeHero = {
	announcement: {
		label: "Open source",
		text: "Explore Notploy on GitHub",
		href: links.github,
		external: true,
	},
	title: "Deploy applications.",
	highlight: "Control your infrastructure.",
	description:
		"Build, deploy and manage Docker applications, databases and services across your own servers or in the cloud. All from one open-source platform.",
	primaryCta: { href: "/#install", label: "Get started" },
	secondaryCta: { href: "/#platform", label: "Explore platform" },
	docsCta: { href: links.docs.home, label: "Read the documentation", external: true },
} as const;

export const installSection = {
	command: "curl -sSL https://notploy.com/install.sh | sh",
	label: "Install Notploy on a Linux server",
	note: "Run as root on a supported Linux distribution. Docker is installed automatically if it is missing.",
	prerequisites: { href: links.docs.installation, label: "Installation requirements", external: true },
	docs: { href: links.docs.installation, label: "Installation guide", external: true },
} as const;

/* -------------------------------------------------------------------------- */
/* Dashboard preview                                                          */
/* -------------------------------------------------------------------------- */

export const dashboardPreview = {
	eyebrow: "Product preview",
	title: "One control plane for applications and servers.",
	note: "Illustrative preview of the Notploy dashboard. Values are fictional.",
	tabs: [
		{
			id: "projects",
			label: "Projects",
			image: "/images/notploy-projects-dashboard.png",
			alt: "Notploy dashboard showing a project and its services",
			width: 1024,
			height: 496,
		},
		{
			id: "deployments",
			label: "Deployments",
			image: "/images/notploy-build-logs.png",
			alt: "Notploy deployment view showing build and deployment logs",
			width: 1024,
			height: 496,
		},
		{
			id: "servers",
			label: "Servers",
			image: "/images/notploy-remote-servers.png",
			alt: "Notploy servers view showing local and remote servers",
			width: 1024,
			height: 496,
		},
		{
			id: "monitoring",
			label: "Monitoring",
			image: "/images/notploy-monitoring-dashboard.png",
			alt: "Notploy monitoring view showing CPU, memory and network usage",
			width: 1024,
			height: 496,
		},
		{
			id: "logs",
			label: "Logs",
			image: "/images/notploy-build-logs.png",
			alt: "Notploy log view showing container output",
			width: 1024,
			height: 496,
		},
	],
} as const;

/* -------------------------------------------------------------------------- */
/* Technology ecosystem                                                       */
/* -------------------------------------------------------------------------- */

export const technologySection = {
	title: "Works with the tools you already use.",
	description:
		"Deploy from your Git provider, build with Docker, and connect to the databases and registries your team already runs.",
	technologies: [
		"Docker",
		"Docker Compose",
		"GitHub",
		"GitLab",
		"Bitbucket",
		"Gitea",
		"Traefik",
		"PostgreSQL",
		"MySQL",
		"MariaDB",
		"MongoDB",
		"Redis",
	],
} as const;

/* -------------------------------------------------------------------------- */
/* Platform overview                                                          */
/* -------------------------------------------------------------------------- */

export const platformSection = {
	eyebrow: "The Notploy platform",
	title: "Everything you need to run your applications.",
	description:
		"From your first deployment to a multi-server infrastructure, manage your applications and services from a unified platform.",
	families: [
		{
			category: "Deploy",
			title: "Applications",
			description: "Deploy applications directly from Git repositories and container images.",
			href: "/#deploy",
			linkLabel: "Application deployment",
		},
		{
			category: "Run",
			title: "Containers",
			description: "Manage Docker containers, Compose stacks and supported orchestration workflows.",
			href: "/#compose",
			linkLabel: "Docker Compose",
		},
		{
			category: "Data",
			title: "Databases",
			description: "Deploy and manage database services alongside your applications.",
			href: "/#databases",
			linkLabel: "Databases",
		},
		{
			category: "Infra",
			title: "Infrastructure",
			description: "Connect and manage servers across your infrastructure.",
			href: "/#infrastructure",
			linkLabel: "Infrastructure management",
		},
		{
			category: "Network",
			title: "Networking",
			description: "Configure domains, routing and TLS certificates.",
			href: "/#networking",
			linkLabel: "Networking and security",
		},
		{
			category: "Operate",
			title: "Observability",
			description: "Monitor services, inspect logs and follow deployments.",
			href: "/#observability",
			linkLabel: "Observability",
		},
	],
} as const;

/* -------------------------------------------------------------------------- */
/* Application deployment                                                     */
/* -------------------------------------------------------------------------- */

export const deploymentWorkflow = {
	eyebrow: "Build and deploy",
	title: "Push code.\nGet a running app.",
	description:
		"Connect a repository, choose how to build it, and let Notploy create, deploy and track the application on your server.",
	points: [
		{ title: "Any Git source", description: "GitHub, GitLab, Bitbucket, Gitea or a Docker image." },
		{ title: "Any build method", description: "Dockerfile, Nixpacks, Railpack or Buildpacks." },
		{ title: "Every branch", description: "Deploy on push or trigger a release by tag." },
		{ title: "Deploy and verify", description: "Build logs, history, status and rollback." },
	] satisfies HomePoint[],
	steps: [
		{ title: "Connect a repository", description: "Use GitHub, GitLab, Bitbucket, Gitea or a Docker image." },
		{ title: "Select a branch", description: "Deploy a branch on push or trigger a release by tag." },
		{ title: "Configure the application", description: "Set build settings, environment variables and domains." },
		{ title: "Build the application", description: "Build with Dockerfile, Nixpacks, Railpack or Buildpacks." },
		{ title: "Deploy the application", description: "Create and start the container on the target server." },
		{ title: "Inspect deployment status", description: "Follow build logs, history and roll back when needed." },
	],
	buildMethods: ["Dockerfile", "Docker images", "Nixpacks", "Railpack", "Buildpacks"],
	docs: { href: links.docs.applications, label: "Application deployment guides", external: true },
	buildTypeDocs: { href: links.docs.buildType, label: "Build types", external: true },
} as const;

export const deploymentMethods = [
	{
		id: "nixpacks",
		label: "Nixpacks",
		status: "Done",
		lines: [
			"$ git push origin main",
			"→ webhook received for aether-web",
			"→ clone repository (main)",
			"→ detected Node.js · building with Nixpacks",
			"→ installing dependencies",
			"→ running build script",
			"→ build completed in 41s",
			"→ starting container on production-01",
			"✓ deployment complete · https://app.example.com",
		],
	},
	{
		id: "dockerfile",
		label: "Dockerfile",
		status: "Done",
		lines: [
			"$ git push origin main",
			"→ webhook received for aether-web",
			"→ clone repository (main)",
			"→ building image from ./Dockerfile",
			"→ step 4/9: RUN pnpm install --frozen-lockfile",
			"→ step 9/9: CMD [\"node\", \"server.js\"]",
			"→ pushing image to registry",
			"→ starting container on production-01",
			"✓ deployment complete · https://app.example.com",
		],
	},
	{
		id: "buildpacks",
		label: "Buildpacks",
		status: "Done",
		lines: [
			"$ git push origin main",
			"→ webhook received for aether-web",
			"→ clone repository (main)",
			"→ detecting buildpacks: nodejs",
			"→ restoring cache layers",
			"→ exporting image",
			"→ build completed in 52s",
			"→ starting container on production-01",
			"✓ deployment complete · https://app.example.com",
		],
	},
] as const;

export const deploymentLogExample = [
	"$ git push origin main",
	"→ webhook received for aether-web",
	"→ clone repository (main)",
	"→ build image with Nixpacks",
	"→ deploy container on production-01",
	"✓ deployment complete · status: running",
] as const;

/* -------------------------------------------------------------------------- */
/* Docker Compose                                                             */
/* -------------------------------------------------------------------------- */

export const composeSection = {
	eyebrow: "Docker Compose",
	title: "Your Docker Compose files, ready to deploy.",
	description:
		"Deploy a multi-service application from a Compose file in your repository. Services, networks and volumes are created on the server you choose.",
	points: [
		{ title: "Git or Compose file", description: "Deploy from a repository or a Compose definition." },
		{ title: "Multi-service stacks", description: "Run web apps, APIs, databases and caches together." },
		{ title: "Domains and routing", description: "Attach domains and route traffic with Traefik." },
		{ title: "Live status", description: "Inspect service state, logs and deployments." },
	] satisfies HomePoint[],
	features: [
		"Deploy from a Git repository or a Compose file",
		"Run web apps, APIs, databases and caches together",
		"Attach domains and route traffic with Traefik",
		"Inspect service status, logs and deployments",
	],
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
	services: ["aether-web", "aether-api", "postgresql", "valkey"],
	docs: { href: links.docs.compose, label: "Docker Compose documentation", external: true },
} as const;

/* -------------------------------------------------------------------------- */
/* Databases                                                                  */
/* -------------------------------------------------------------------------- */

export const databaseSection = {
	eyebrow: "Databases",
	title: "Manage databases alongside your applications.",
	description:
		"Create databases on your own servers, connect them to the applications that use them, and protect them with scheduled backups.",
	points: [
		{ title: "Five engines", description: "PostgreSQL, MySQL, MariaDB, MongoDB and Redis." },
		{ title: "Backups", description: "Schedule backups and restore them when needed." },
		{ title: "Your servers", description: "Databases run on the servers you control." },
		{ title: "Simple connections", description: "Configure credentials and persistent volumes." },
	] satisfies HomePoint[],
	engines: [
		{ name: "PostgreSQL", description: "Relational database for applications and services." },
		{ name: "MySQL", description: "Relational database for common application stacks." },
		{ name: "MariaDB", description: "MySQL-compatible open-source database." },
		{ name: "MongoDB", description: "Document database for flexible data models." },
		{ name: "Redis", description: "In-memory data store for caching and queues." },
	],
	capabilities: [
		"Create databases on the Notploy server or a remote server",
		"Configure connections and credentials for each database",
		"Use persistent volumes for database storage",
		"Schedule backups to supported storage destinations",
		"Restore backups when you need to recover data",
	],
	note: "Databases run on the servers you control. Notploy does not provide a managed database service that hosts your data for you.",
	preview: [
		{ name: "postgresql", engine: "PostgreSQL", status: "Running", detail: "production-01 · volume 8 GB" },
		{ name: "valkey", engine: "Redis", status: "Running", detail: "production-01 · cache" },
		{ name: "aether-db-backup", engine: "Backup", status: "Scheduled", detail: "Daily · 02:00 UTC" },
	],
	docs: { href: links.docs.databases, label: "Database documentation", external: true },
	backupDocs: { href: links.docs.backups, label: "Backup documentation", external: true },
} as const;

/* -------------------------------------------------------------------------- */
/* Infrastructure management                                                  */
/* -------------------------------------------------------------------------- */

export const infrastructureSection = {
	eyebrow: "Infrastructure",
	title: "One platform. Multiple servers.",
	description:
		"Run Notploy on a single server, connect remote servers over SSH, or join nodes to a Docker Swarm cluster as your infrastructure grows.",
	points: [
		{ title: "Local + remote", description: "Run the control plane locally and add servers over SSH." },
		{ title: "Docker hosts", description: "Inspect and manage containers on every server." },
		{ title: "Swarm clusters", description: "Join additional nodes for replication across servers." },
		{ title: "Per-server view", description: "Track resources and choose deployment destinations." },
	] satisfies HomePoint[],
	capabilities: [
		"Local server for the Notploy control plane and applications",
		"Remote servers managed over SSH",
		"Docker hosts and container management",
		"Docker Swarm clusters for replication",
		"Resource monitoring per server",
		"Deployment destinations per application",
	],
	servers: [
		{ name: "production-01", role: "Notploy server", cpu: "38%", memory: "6.2 / 16 GB", storage: "94 / 240 GB", services: 7 },
		{ name: "production-02", role: "Remote server", cpu: "52%", memory: "9.8 / 16 GB", storage: "71 / 240 GB", services: 5 },
		{ name: "staging-01", role: "Remote server", cpu: "14%", memory: "2.1 / 8 GB", storage: "32 / 120 GB", services: 3 },
		{ name: "development-01", role: "Remote server", cpu: "9%", memory: "1.4 / 8 GB", storage: "18 / 120 GB", services: 2 },
	],
	note: "Illustrative values. Notploy manages servers you provide; it does not sell physical servers, virtual machines or cloud regions.",
	docs: { href: links.docs.deploymentOptions, label: "Deployment options", external: true },
	serversDocs: { href: links.docs.remoteServers, label: "Remote servers", external: true },
} as const;

/* -------------------------------------------------------------------------- */
/* Networking and security                                                    */
/* -------------------------------------------------------------------------- */

export const networkingSection = {
	eyebrow: "Networking and security",
	title: "Connect and secure your applications.",
	description:
		"Route custom domains to your services with Traefik, get TLS certificates automatically, and keep services connected over private networks.",
	points: [
		{ title: "Custom domains", description: "Attach domains to applications and Compose services." },
		{ title: "Automatic HTTPS", description: "Issue Let's Encrypt certificates or upload your own." },
		{ title: "Traefik routing", description: "Generated configuration routes traffic to your services." },
		{ title: "Private networks", description: "Keep services connected over private Docker networks." },
	] satisfies HomePoint[],
	flow: [
		{ label: "app.example.com", detail: "Custom domain" },
		{ label: "Traefik", detail: "Reverse proxy and TLS" },
		{ label: "aether-web", detail: "Application container" },
		{ label: "postgresql", detail: "Database service" },
	],
	capabilities: [
		"Custom domains for applications and Compose services",
		"HTTPS with automatic Let's Encrypt certificates",
		"Upload custom TLS certificates",
		"Traefik routing with generated configuration",
		"Private Docker networks between services",
		"Roles and permissions for team access",
	],
	exampleDomain: "app.example.com",
	docs: { href: links.docs.domains, label: "Domains documentation", external: true },
	certificatesDocs: { href: links.docs.certificates, label: "Certificates documentation", external: true },
} as const;

/* -------------------------------------------------------------------------- */
/* Observability                                                              */
/* -------------------------------------------------------------------------- */

export const observabilitySection = {
	eyebrow: "Monitor and observe",
	title: "Understand what's running.",
	description:
		"See resource usage and service status for each server, read container and deployment logs, and receive notifications when something changes.",
	capabilities: [
		"CPU, memory, disk and network usage",
		"Container logs per service",
		"Deployment logs and history",
		"Service status across servers",
		"Email, chat and webhook notifications",
	],
	metrics: [
		{ label: "CPU", value: "38%", detail: "production-01" },
		{ label: "Memory", value: "6.2 GB", detail: "of 16 GB" },
		{ label: "Disk", value: "94 GB", detail: "of 240 GB" },
		{ label: "Network", value: "12.4 MB/s", detail: "current throughput" },
	],
	services: [
		{ name: "aether-web", status: "Running", uptime: "4d 6h" },
		{ name: "aether-api", status: "Running", uptime: "4d 6h" },
		{ name: "postgresql", status: "Running", uptime: "11d 2h" },
		{ name: "valkey", status: "Running", uptime: "11d 2h" },
	],
	events: [
		{ text: "aether-web · deployment succeeded", time: "now" },
		{ text: "postgresql · backup completed", time: "2m" },
		{ text: "aether-web · certificate renewed", time: "9m" },
		{ text: "aether-api · CPU above 80% for 5m", time: "14m" },
	],
	note: "Illustrative values from an example project.",
	docs: { href: links.docs.monitoring, label: "Monitoring documentation", external: true },
	logsDocs: { href: links.docs.logs, label: "Logs and metrics", external: true },
} as const;

/* -------------------------------------------------------------------------- */
/* Developer tools                                                            */
/* -------------------------------------------------------------------------- */

export const developerToolsSection = {
	eyebrow: "Developer tools",
	title: "Notploy in your workflow.",
	description:
		"Manage Notploy from the dashboard, the CLI, the HTTP API or your CI pipeline. Every client uses the same API.",
	tabs: [
		{
			id: "cli",
			label: "CLI",
			description: "Every API action from your terminal or CI pipeline.",
			file: "terminal",
			install: "npm install -g @notploy/cli",
			example: `npm install -g @notploy/cli

# Authenticate with your instance
notploy auth -u https://panel.example.com -t YOUR_API_KEY

# Deploy an application
notploy application deploy --applicationId app123`,
			docs: { href: links.docs.cli, label: "CLI documentation", external: true },
		},
		{
			id: "api",
			label: "API",
			description: "Every dashboard action is available over the HTTP API.",
			file: "deploy.sh",
			install: "curl -X POST https://your-domain.com/api/application.deploy",
			example: `curl -X POST 'https://your-domain.com/api/application.deploy' \\
  -H 'x-api-key: YOUR-API-KEY' \\
  -H 'Content-Type: application/json' \\
  -d '{"applicationId":"app123"}'`,
			docs: { href: links.docs.api, label: "API reference", external: true },
		},
		{
			id: "webhooks",
			label: "Webhooks",
			description: "Trigger a deployment on push through your Git provider.",
			file: "webhook",
			install: "Deployments → menu → Copy webhook URL",
			example: `# Settings → Source
# Enable "Autodeploy" for the service.
#
# Deployments → menu
# Copy the webhook URL and add it to your
# Git provider with content type application/json.`,
			docs: { href: links.docs.autoDeploy, label: "Auto deploy documentation", external: true },
		},
		{
			id: "github-actions",
			label: "GitHub Actions",
			description: "Run deployment steps from a GitHub Actions workflow.",
			file: ".github/workflows/deploy.yml",
			install: "uses: actions/checkout@v4",
			example: `- name: Trigger Notploy deployment
  run: |
    curl -X POST "$NOTPLOY_WEBHOOK_URL" \\
      -H "Content-Type: application/json"`,
			docs: { href: links.githubActions, label: "Workflow examples on GitHub", external: true },
		},
	],
	tools: [
		{ label: "VS Code Extension", href: links.vscode, external: true },
		{ label: "Git Providers", href: links.docs.gitProviders, external: true },
		{ label: "Container Registries", href: links.docs.registry, external: true },
	],
} as const;

/* -------------------------------------------------------------------------- */
/* Templates                                                                  */
/* -------------------------------------------------------------------------- */

export const templatesSection = {
	eyebrow: "Templates",
	title: "Deploy your favourite applications.",
	description:
		"One-click Docker Compose blueprints for open-source applications, ready to deploy on your own server. Read the file, change it, own it.",
	categories: ["All", "Automation", "Media", "Observability", "Analytics", "Security"],
	templates: [
		{ name: "n8n", category: "Automation", description: "Low-code workflow automation and integrations." },
		{ name: "Activepieces", category: "Automation", description: "Open-source automation and workflow builder." },
		{ name: "Immich", category: "Media", description: "Self-hosted photo and video library." },
		{ name: "Jellyfin", category: "Media", description: "Media server for films, series and music." },
		{ name: "Audiobookshelf", category: "Media", description: "Audiobook and podcast library server." },
		{ name: "Grafana", category: "Observability", description: "Dashboards and metrics visualisation." },
		{ name: "Uptime Kuma", category: "Observability", description: "Uptime and service availability monitoring." },
		{ name: "Beszel", category: "Observability", description: "Lightweight server monitoring." },
		{ name: "Plausible", category: "Analytics", description: "Privacy-friendly web analytics." },
		{ name: "Umami", category: "Analytics", description: "Simple, privacy-focused web analytics." },
		{ name: "Vaultwarden", category: "Security", description: "Self-hosted password manager." },
		{ name: "Authentik", category: "Security", description: "Identity provider and single sign-on." },
	],
	exploreAll: { href: links.templates, label: "Explore all templates", external: true },
} as const;

/* -------------------------------------------------------------------------- */
/* Deployment options                                                         */
/* -------------------------------------------------------------------------- */

export const deploymentOptionsSection = {
	eyebrow: "Deployment options",
	title: "Choose how you run Notploy.",
	description:
		"Notploy Self-Hosted and Notploy Cloud use the same platform. The difference is who hosts the control plane.",
	options: [
		{
			id: "self-hosted",
			name: "Notploy Self-Hosted",
			description:
				"Run Notploy on your own infrastructure with full control over your servers and deployments.",
			points: [
				"Open-source software under Apache-2.0",
				"Runs on your own server or VPS",
				"Docker-first deployment",
				"Full control over your infrastructure",
				"Community resources on GitHub and Discord",
			],
			primary: { href: "/#install", label: "Install Notploy" },
			secondary: { href: links.docs.installation, label: "Installation guide", external: true },
		},
		{
			id: "cloud",
			name: "Notploy Cloud",
			description:
				"Use a hosted Notploy control plane to manage your deployments without maintaining the platform yourself.",
			points: [
				"The control plane (dashboard and management layer) is hosted by Notploy",
				"Applications run on servers you bring or on managed servers",
				"Suitable when you do not want to operate the dashboard yourself",
				"Same platform and API as Self-Hosted",
			],
			primary: { href: links.app, label: "Open Notploy Cloud", external: true },
			secondary: { href: links.docs.cloud, label: "About Notploy Cloud", external: true },
		},
	],
	note: "Hosting the Notploy control plane is separate from hosting your applications. Choose a server for your applications independently.",
} as const;

/* -------------------------------------------------------------------------- */
/* Open source                                                                */
/* -------------------------------------------------------------------------- */

export const openSourceSection = {
	eyebrow: "Open source",
	title: "Open source. Built for your infrastructure.",
	description:
		"Notploy is developed in the open by Sky Genesis Enterprise. Read the source, follow releases, report issues or contribute to the project.",
	license: "Apache-2.0",
	links: [
		{ label: "Source code", href: links.github, description: "The full repository on GitHub", external: true },
		{ label: "Releases", href: links.releases, description: "Versions, notes and assets", external: true },
		{ label: "Issues", href: links.issues, description: "Bugs and feature requests", external: true },
		{ label: "Governance", href: links.governance, description: "How the project is governed", external: true },
		{ label: "Security policy", href: links.security, description: "How to report a vulnerability", external: true },
		{ label: "Documentation", href: links.docs.home, description: "Guides and API reference", external: true },
	],
	github: { href: links.github, label: "View on GitHub", external: true },
} as const;

/* -------------------------------------------------------------------------- */
/* Platform feature grid (Dokploy first-features pattern)                     */
/* -------------------------------------------------------------------------- */

export type HomeFeatureCategory = "Deploy" | "Scale" | "Operate" | "Secure";

export const homeFeatures: { category: HomeFeatureCategory; title: string; description: string }[] = [
	{
		category: "Deploy",
		title: "Flexible Application Deployment",
		description: "Deploy from Git with Dockerfile, Nixpacks, Railpack or Buildpacks, or start from a container image.",
	},
	{
		category: "Deploy",
		title: "Native Docker Compose Support",
		description: "Deploy multi-service Compose projects and Swarm stacks as one unit from a file in your repository.",
	},
	{
		category: "Deploy",
		title: "Git Push Deployments",
		description: "Connect GitHub, GitLab, Bitbucket or Gitea and deploy a branch on push or trigger a release by tag.",
	},
	{
		category: "Deploy",
		title: "Open Source Templates",
		description: "Start from Docker Compose blueprints for tools like n8n, Immich, Grafana, Plausible and Vaultwarden.",
	},
	{
		category: "Deploy",
		title: "API, CLI and Webhooks",
		description: "Trigger deployments and manage resources from the HTTP API, the CLI, webhooks or GitHub Actions.",
	},
	{
		category: "Deploy",
		title: "Build Logs and History",
		description: "Follow every build, inspect the deployment history and roll back to a previous release when needed.",
	},
	{
		category: "Scale",
		title: "Remote Servers over SSH",
		description: "Add remote servers over SSH and deploy your applications to the server you choose.",
	},
	{
		category: "Scale",
		title: "Docker Swarm Clusters",
		description: "Join additional servers to a Docker Swarm cluster to replicate services across nodes.",
	},
	{
		category: "Scale",
		title: "Per-Server Monitoring",
		description: "Track CPU, memory, disk and network usage for each local or remote server.",
	},
	{
		category: "Scale",
		title: "Deployment Destinations",
		description: "Choose the target server or cluster for each application and each deployment.",
	},
	{
		category: "Operate",
		title: "Databases with Backups",
		description: "Run PostgreSQL, MySQL, MariaDB, MongoDB and Redis on your servers, with scheduled backups and restore.",
	},
	{
		category: "Operate",
		title: "Container and Deployment Logs",
		description: "Read container output per service and follow build and deployment logs from one view.",
	},
	{
		category: "Operate",
		title: "Notifications",
		description: "Receive alerts over email, chat or webhooks when a deployment or service changes.",
	},
	{
		category: "Secure",
		title: "Domains and Automatic HTTPS",
		description: "Attach custom domains to applications and Compose services with Let's Encrypt certificates or uploaded TLS.",
	},
	{
		category: "Secure",
		title: "Traefik and Private Networks",
		description: "Route traffic with Traefik and keep services connected over private Docker networks.",
	},
	{
		category: "Secure",
		title: "Access Control and Audit Logs",
		description: "Manage roles and permissions for team access and record changes in the organisation.",
	},
];

/* -------------------------------------------------------------------------- */
/* Dashboard screenshot tour (Dokploy secondary-features pattern)             */
/* -------------------------------------------------------------------------- */

export const dashboardShowcase = {
	eyebrow: "Dashboard",
	title: "Comprehensive control of your applications.",
	description:
		"Manage projects, deployments, servers, logs and backups from one dashboard, without jumping between tools.",
	items: [
		{
			title: "Applications & Databases",
			description: "Centralise control of applications, databases and services across your projects.",
			image: "/images/notploy-projects-dashboard.png",
		},
		{
			title: "Environments",
			description: "Separate production and staging configuration for each project.",
			image: "/images/notploy-environments.png",
		},
		{
			title: "Multi-server",
			description: "Manage local and remote servers and choose where each application runs.",
			image: "/images/notploy-remote-servers.png",
		},
		{
			title: "Monitoring",
			description: "Follow CPU, memory, disk and network usage for each server.",
			image: "/images/notploy-monitoring-dashboard.png",
		},
	],
} as const;

/* -------------------------------------------------------------------------- */
/* Verified facts (Dokploy stats pattern)                                     */
/* -------------------------------------------------------------------------- */

export const homeStats = [
	{
		value: 782,
		suffix: "",
		title: "Docker Compose blueprints in the repository",
		href: links.templates,
	},
	{
		value: 5,
		suffix: "",
		title: "Database engines supported",
		href: links.docs.databases,
	},
	{
		value: 4,
		suffix: "",
		title: "Git providers supported",
		href: links.docs.gitProviders,
	},
	{
		value: 2,
		suffix: "",
		title: "Deployment options: Self-Hosted and Cloud",
		href: links.docs.deploymentOptions,
	},
] as const;

/* -------------------------------------------------------------------------- */
/* FAQ                                                                        */
/* -------------------------------------------------------------------------- */

export const homeFaqs: FaqEntry[] = [
	{
		question: "What is Notploy?",
		answer:
			"Notploy is an open-source platform for deploying and managing Docker applications, databases, Docker Compose projects and servers from one dashboard or API.",
	},
	{
		question: "Is Notploy open source?",
		answer:
			"Yes. The core platform is licensed under Apache-2.0. The source code is available on GitHub at github.com/skygenesisenterprise/notploy.",
	},
	{
		question: "Can I install Notploy on my own server?",
		answer:
			"Yes. Run the installation command on a Linux server and open the dashboard in your browser to complete setup. Notploy can also run on remote servers and Docker Swarm clusters.",
	},
	{
		question: "What are the installation requirements?",
		answer:
			"A supported Linux server with root access, ports 80 and 443 available, and enough memory for the applications you build. Docker is installed automatically if it is missing. See the installation guide for the recommended resources.",
	},
	{
		question: "Does Notploy support Docker Compose?",
		answer:
			"Yes. Notploy can deploy Docker Compose projects and Docker Swarm stacks from a Compose file in your repository.",
	},
	{
		question: "Can I connect multiple servers?",
		answer:
			"Yes. You can manage remote servers over SSH and join additional servers to a Docker Swarm cluster for replication across nodes.",
	},
	{
		question: "Can I deploy applications from GitHub?",
		answer:
			"Yes. Notploy supports GitHub, GitLab, Bitbucket, Gitea and other Git sources, as well as container images. Pushes can trigger automatic deployments.",
	},
	{
		question: "How does Notploy handle domains and HTTPS?",
		answer:
			"Add a domain to an application or Compose service and Traefik routes traffic to it. Notploy can issue Let's Encrypt certificates automatically or use certificates you upload.",
	},
	{
		question: "Can I manage databases with Notploy?",
		answer:
			"Yes. Notploy supports PostgreSQL, MySQL, MariaDB, MongoDB and Redis, with persistent storage and scheduled backups. Databases run on your own servers.",
	},
	{
		question: "What is the difference between Self-Hosted and Cloud?",
		answer:
			"With Self-Hosted, you run the Notploy control plane on your own infrastructure. With Notploy Cloud, the control plane is hosted for you while your applications run on servers you bring or manage.",
	},
	{
		question: "Do I need a Sky Genesis Enterprise account?",
		answer:
			"No. Self-Hosted Notploy is independent and does not require an account with Sky Genesis Enterprise.",
	},
	{
		question: "Where can I find the documentation?",
		answer:
			"The documentation is available at docs.notploy.com. It covers installation, applications, Docker Compose, databases, servers, domains and the API.",
	},
];

/* -------------------------------------------------------------------------- */
/* Final call to action                                                       */
/* -------------------------------------------------------------------------- */

export const finalCta = {
	eyebrow: "Start here",
	title: "Ready to deploy?",
	description: "Start managing your applications and infrastructure with Notploy.",
	primary: { href: "/#install", label: "Get started" },
	secondary: { href: links.docs.home, label: "Read the documentation", external: true },
} as const;
