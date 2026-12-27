import { readFileSync, writeFileSync } from "node:fs";
import http from "node:http";
import {
	createDefaultMiddlewares,
	createDefaultServerTraefikConfig,
	recoverDashboardAssignment,
	createDefaultTraefikConfig,
	IS_CLOUD,
	initCancelDeployments,
	initCronJobs,
	initCertificateReconciliation,
	initializeNetwork,
	initializeSwarm,
	initSchedules,
	initVolumeBackupsCronJobs,
	ensureInstanceAdminBootstrap,
	reconcileStaleUpdateOperations,
	cleanupUpdateExecutorServices,
	sendNotployRestartNotifications,
	setupDirectories,
	setupGatewayErrors,
	startCommunitySync,
	startInternalDnsServer,
	startTrafficCollector,
	validateInstallation,
	writeGatewayErrorsConfig,
} from "@notploy/server";
import {
	buildExpectedControlPlaneComponents,
	declareControlPlaneComponents,
	runStartupComponent,
	setControlPlaneComponent,
} from "@notploy/server/services/control-plane-runtime";
import { config } from "dotenv";
import next from "next";
import packageInfo from "../package.json";
import { setupDockerContainerLogsWebSocketServer } from "./wss/docker-container-logs";
import { setupDockerContainerTerminalWebSocketServer } from "./wss/docker-container-terminal";
import { setupDockerStatsMonitoringSocketServer } from "./wss/docker-stats";
import { setupDrawerLogsWebSocketServer } from "./wss/drawer-logs";
import { setupDeploymentLogsWebSocketServer } from "./wss/listen-deployment";
import { setupTerminalWebSocketServer } from "./wss/terminal";

config({ path: ".env" });
const PORT = Number.parseInt(process.env.PORT || "3000", 10);
const HOST = process.env.HOST || "0.0.0.0";
const dev = process.env.NODE_ENV !== "production";
const DNS_SERVER_ENABLED = process.env.NOTPLOY_DNS_SERVER !== "false";
const WORKER_ENABLED = !IS_CLOUD || process.env.NODE_ENV !== "production";

// Declare every expected startup component BEFORE the HTTP listener opens.
// A critical component that is still pending or initializing therefore keeps
// readiness at 503 instead of being implicitly considered available. The list
// follows the instance role (Self, Cloud/Console, development, workers).
declareControlPlaneComponents(
	buildExpectedControlPlaneComponents({
		isCloud: IS_CLOUD,
		nodeEnv: process.env.NODE_ENV ?? "development",
		dnsServerEnabled: DNS_SERVER_ENABLED,
	}),
);

// Initialize critical directories and Traefik config BEFORE Next.js starts.
// This prevents race conditions with the install script and, in development,
// makes sure the Compose-managed Traefik service has a config file to read from
// the shared config path (NOTPLOY_CONFIG_PATH).
if (!IS_CLOUD) {
	setupDirectories();
	createDefaultTraefikConfig();
	createDefaultServerTraefikConfig();
	createDefaultMiddlewares();
	console.log("✅ initialization complete");
}


// Surface the instance identity state at startup: a missing, expired or
// unauthorized identity must produce a clear diagnostic rather than a silent
// boot (issue #75 §6). Self-hosted installs bootstrap it locally (install.sh or
// the container entrypoint); cloud/console need a signed entitlement.
const installation = validateInstallation();
for (const diagnostic of installation.diagnostics) {
	const line = `[identity] ${diagnostic.code}: ${diagnostic.message}`;
	if (diagnostic.severity === "error") {
		console.error(line);
	} else if (diagnostic.severity === "warning") {
		console.warn(line);
	} else {
		console.log(line);
	}
}
if (!installation.healthy) {
	console.error(
		"[identity] this installation is not fully authorized; see the diagnostics above",
	);
}

// Next 16 defaults the dev bundler to Turbopack even for a custom server
// (createServer sets TURBOPACK=auto when nothing is selected). On the Pages
// Router, Turbopack dev can drop client module factories ("module factory is
// not available"), which renders a blank page. Webpack bundles every imported
// module, so when Turbopack is not explicitly requested (TURBOPACK=1) we pin
// TURBOPACK to the empty string: `??=` will not overwrite it, and every
// downstream check is a truthy `!!process.env.TURBOPACK`, so webpack is used.
// Production `next build` is unaffected.
if (dev && process.env.TURBOPACK !== "1") {
	process.env.TURBOPACK = "";
}

/**
 * One image is built for both roles, so `next build` bakes the client `/api/*`
 * rewrite into .next/routes-manifest.json. The api role serves that same
 * manifest and would otherwise proxy every API request back to itself (which
 * surfaces as a socket hang up and a 500 from /api/health). Remove the rewrite
 * before Next reads the manifest. `next dev` reads next.config.mjs at runtime,
 * so it never needs this.
 */
const stripClientApiRewrite = () => {
	if (process.env.NOTPLOY_ROLE !== "api" || dev) return;
	const manifestPath = `${process.cwd()}/.next/routes-manifest.json`;
	try {
		const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
		const beforeFiles = manifest.rewrites?.beforeFiles;
		if (!Array.isArray(beforeFiles)) return;
		const kept = beforeFiles.filter(
			(rewrite: { source?: string }) =>
				!rewrite.source?.includes("/api/:path*"),
		);
		if (kept.length === beforeFiles.length) return;
		manifest.rewrites.beforeFiles = kept;
		writeFileSync(manifestPath, JSON.stringify(manifest));
	} catch (error) {
		console.warn("[next] could not strip the client API rewrite", error);
	}
};
stripClientApiRewrite();

/**
 * The client rewrite is baked at build time with the Compose service name
 * (`http://api:4000`). A Swarm deployment exposes the API as `notploy-api`,
 * and publishes it on the host, so the installer passes the reachable host
 * address through API_INTERNAL_URL. Reapply that destination at boot: no
 * image rebuild is needed for a host-specific address.
 */
const applyClientApiRewriteTarget = () => {
	if (dev || process.env.NOTPLOY_ROLE === "api") return;
	const apiInternalUrl = process.env.API_INTERNAL_URL;
	if (!apiInternalUrl) return;
	const manifestPath = `${process.cwd()}/.next/routes-manifest.json`;
	try {
		const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
		const beforeFiles = manifest.rewrites?.beforeFiles;
		if (!Array.isArray(beforeFiles)) return;
		const destination = `${apiInternalUrl}/api/:path*`;
		let changed = false;
		for (const rewrite of beforeFiles) {
			if (
				rewrite.source?.includes("/api/:path*") &&
				rewrite.destination !== destination
			) {
				rewrite.destination = destination;
				changed = true;
			}
		}
		if (changed) writeFileSync(manifestPath, JSON.stringify(manifest));
	} catch (error) {
		console.warn("[next] could not apply the API rewrite target", error);
	}
};
applyClientApiRewriteTarget();

const app = next({ dev, turbopack: process.env.TURBOPACK === "1" });
const handle = app.getRequestHandler();
void app.prepare().then(async () => {
	try {
		console.log("Running NotployVersion: ", packageInfo.version);
		const server = http.createServer((req, res) => {
			if (dev && req.url?.includes("_clientMiddlewareManifest.js")) {
				const originalSetHeader = res.setHeader.bind(res);
				res.setHeader = (
					name: string,
					value: number | string | readonly string[],
				) => {
					if (name.toLowerCase() === "content-type") {
						return originalSetHeader(
							"Content-Type",
							"application/javascript; charset=utf-8",
						);
					}
					return originalSetHeader(name, value);
				};
				const originalWriteHead = res.writeHead.bind(res);
				(res as any).writeHead = (statusCode: number, ...args: any[]) => {
					for (const arg of args) {
						if (
							arg &&
							typeof arg === "object" &&
							"content-type" in
								Object.fromEntries(
									Object.entries(arg).map(([k, v]) => [k.toLowerCase(), v]),
								)
						) {
							(arg as Record<string, string>)["content-type"] =
								"application/javascript; charset=utf-8";
							(arg as Record<string, string>)["Content-Type"] =
								"application/javascript; charset=utf-8";
						}
					}
					return originalWriteHead(statusCode, ...args);
				};
			}
			handle(req, res);
		});

		// WEBSOCKET
		setupDrawerLogsWebSocketServer(server);
		setupDeploymentLogsWebSocketServer(server);
		setupDockerContainerLogsWebSocketServer(server);
		setupDockerContainerTerminalWebSocketServer(server);
		setupTerminalWebSocketServer(server);
		if (!IS_CLOUD) {
			setupDockerStatsMonitoringSocketServer(server);
		}

		// Every startup component below runs in isolation. An exception from
		// Gateway Errors, Traefik convergence, cron or a remote plugin must never
		// prevent the API, certificate reconciliation or deployment worker from
		// initializing. Each component records ready/failed state for readiness.
		// One-shot self-hosted administrator bootstrap before accepting requests.
		// Deterministic and non-re-runnable after voluntary privilege revocation.
		if (!IS_CLOUD) {
			await runStartupComponent("instance-admin-bootstrap", () =>
				ensureInstanceAdminBootstrap(),
			);
			// Reconcile any update operation whose executor lease expired while
			// the process was down. It is never reported as successful.
			await runStartupComponent("update-reconciliation", () =>
				reconcileStaleUpdateOperations(),
			);
			// Remove only leftover temporary executor services whose operation
			// is terminal or whose lease expired. Active executors keep running.
			await runStartupComponent("update-executor-cleanup", () =>
				cleanupUpdateExecutorServices(),
			);
		}

		setControlPlaneComponent("api", "initializing", { critical: true });
		await runStartupComponent(
			"api",
			async () => {
				await new Promise<void>((resolve, reject) => {
					server.once("error", reject);
					server.listen(PORT, HOST, () => {
						server.off("error", reject);
						resolve();
					});
				});
				console.log(`Server Started on: http://${HOST}:${PORT}`);
			},
			{ critical: true },
		);
		if (!IS_CLOUD) {
			await runStartupComponent("dashboard-recovery", () =>
				recoverDashboardAssignment(),
			);
		}

		if (!IS_CLOUD) {
			await runStartupComponent(
				"certificate-reconciliation",
				() => {
					initCertificateReconciliation();
				},
				{ critical: true },
			);
		}

		// Serves the Notploy Internal DNS zones to the local network and forwards
		// everything else upstream. Disabled with NOTPLOY_DNS_SERVER=false and
		// reported as an intentional "disabled" component, not a failure.
		if (DNS_SERVER_ENABLED) {
			await runStartupComponent("internal-dns", () => startInternalDnsServer());
		}
		// Community Console: refresh the cached GitHub activity of the followed
		// repositories. Registered in every environment so the console is never
		// showing data the scheduler forgot to update; it is a no-op when no
		// source is configured.
		await runStartupComponent("community-sync", () => startCommunitySync());
		if (!IS_CLOUD) {
			await runStartupComponent("network", async () => {
				await initializeSwarm();
				await initializeNetwork();
			});
			await runStartupComponent("gateway-errors", () => setupGatewayErrors());
			await runStartupComponent("gateway-errors-config", () =>
				writeGatewayErrorsConfig(),
			);
		}
		if (process.env.NODE_ENV === "production" && !IS_CLOUD) {
			await runStartupComponent("middlewares", () => createDefaultMiddlewares());
			await runStartupComponent("cron", () => initCronJobs(), {
				critical: true,
			});
			await runStartupComponent("schedules", () => initSchedules(), {
				critical: true,
			});
			await runStartupComponent("cancel-deployments", () =>
				initCancelDeployments(),
			);
			await runStartupComponent("volume-backups", () =>
				initVolumeBackupsCronJobs(),
			);
			// Traffic Manager: incremental Traefik access-log collection plus the
			// retention job of the traffic aggregates.
			await runStartupComponent("traffic", () => startTrafficCollector());
			await runStartupComponent("restart-notifications", () =>
				sendNotployRestartNotifications(),
			);
		}

		// Same condition as the queue backend: the local worker must run
		// whenever jobs are queued locally (including dev runs with
		// IS_CLOUD=true), otherwise Deploy acknowledges the job and nothing
		// ever executes. The worker is only marked ready after initialization
		// resolves; a failed worker is never advertised as available.
		if (WORKER_ENABLED) {
			const worker = await runStartupComponent(
				"deployment-worker",
				async () => {
					console.log("Starting Deployment Worker");
					const { startDeploymentWorker } = await import(
						"./queues/queueSetup"
					);
					await startDeploymentWorker();
				},
				{ critical: true },
			);
			if (!worker.ok) {
				console.error(
					"[startup] deployment worker is unavailable; deployments will not be processed",
				);
			}
		} else {
			setControlPlaneComponent("deployment-worker", "disabled", {
				critical: true,
			});
		}
	} catch (e) {
		console.error("Main Server Error", e);
	}
});
