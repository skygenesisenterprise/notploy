import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import { db, domains, forwardAuthSettings, server, webServerSettings } from "../db";
import { analyzeHostname } from "../utils/domain-scope";
import {
	planCertificateRecovery,
	type RecoveryAction,
	type RecoveryDecision,
	type RecoveryRuntimePresentation,
} from "../utils/tls/recovery";
import { probeTlsEndpoint } from "../utils/tls/runtime-probe";
import { checkpoint, saveCheckpoint } from "./acme-state";
import { assessTraefikCertificate } from "./certificate-assessment";
import { buildTlsVerificationContext } from "./tls-verification";

export type LegacyRouteKind = "domain" | "dashboard" | "forward-auth";

export interface RouteRuntimeObservation {
	runtimePresentation: RecoveryRuntimePresentation;
	issueCode: string | null;
	checkedAt: string;
}

const key = (...fields: unknown[]) =>
	createHash("sha256").update(JSON.stringify(fields)).digest("hex");

/**
 * Observe actual runtime presentation through an active TLS probe. The probe
 * uses the existing trusted verification context; a diagnostic fallback is
 * never reported as verified.
 */
export async function observeRouteRuntime(params: {
	serverId: string | null;
	organizationId: string;
	hostname: string;
}): Promise<RouteRuntimeObservation> {
	const checkedAt = new Date().toISOString();
	try {
		const context = await buildTlsVerificationContext({
			hostname: params.hostname,
			organizationId: params.organizationId,
			serverId: params.serverId,
		});
		const probe = await probeTlsEndpoint({
			hostname: params.hostname,
			serverId: params.serverId,
			verificationContext: context,
			timeoutMs: 4000,
		});
		const verified =
			probe.ok &&
			Boolean(probe.certificate) &&
			!probe.certificate?.defaultCertificate;
		return {
			runtimePresentation: verified ? "verified" : "failed",
			issueCode: verified ? null : (probe.issues[0] ?? "CERTIFICATE_NOT_SERVED"),
			checkedAt: probe.checkedAt || checkedAt,
		};
	} catch (error) {
		return {
			runtimePresentation: "unverified",
			issueCode:
				error instanceof Error && /^[A-Z][A-Z0-9_]{3,}$/.test(error.message)
					? error.message
					: "TLS_PROBE_FAILED",
			checkedAt,
		};
	}
}

export interface RecoveryEvaluation {
	decision: RecoveryDecision;
	assessment: Awaited<ReturnType<typeof assessTraefikCertificate>>;
	observation: RouteRuntimeObservation;
}

export async function evaluateTraefikRouteRecovery(params: {
	serverId: string | null;
	organizationId: string;
	hostname: string;
	runtime?: RouteRuntimeObservation;
}): Promise<RecoveryEvaluation> {
	const observation =
		params.runtime ??
		(await observeRouteRuntime({
			serverId: params.serverId,
			organizationId: params.organizationId,
			hostname: params.hostname,
		}));
	const assessment = await assessTraefikCertificate({
		serverId: params.serverId,
		hostname: params.hostname,
		runtimePresentation: observation.runtimePresentation,
	});
	const notBefore = (assessment as { notBefore?: string | null }).notBefore;
	const notAfter = assessment.notAfter;
	const renewalDue =
		notAfter !== null &&
		assessment.validity === "valid" &&
		Date.now() +
			Math.min(
				30 * 86400000,
				notBefore && notAfter
					? (Date.parse(notAfter) - Date.parse(notBefore)) / 3
					: 30 * 86400000,
			) >=
			Date.parse(notAfter);
	const decision = planCertificateRecovery({
		ownership: assessment.ownership,
		presence: assessment.presence,
		validity: assessment.validity,
		runtimePresentation: observation.runtimePresentation,
		renewalCapability: assessment.renewalCapability,
		renewalDue,
		recoveryRequirements: assessment.recoveryRequirements,
		issues: [...assessment.issues, ...(observation.issueCode ? [observation.issueCode] : [])],
	});
	return { decision, assessment, observation };
}

export interface RecoveryRouteRecord {
	kind: LegacyRouteKind;
	hostname: string;
	organizationId: string;
	serverId: string | null;
	routeId: string;
	/** Applied only when a route repair is safe and supported by the caller. */
	repair?: () => Promise<void>;
}

export interface RecoveryResult {
	routeId: string;
	kind: LegacyRouteKind;
	hostname: string;
	action: RecoveryAction;
	blockedCode: string | null;
	issueCode: string | null;
	repaired: boolean;
}

export interface RecoveryReport {
	checked: number;
	results: RecoveryResult[];
}

const RECOVERY_RETRY_MS = () => {
	const raw = Number(process.env.NOTPLOY_TLS_RECOVERY_RETRY_MS ?? "");
	return Number.isFinite(raw) && raw > 0 ? raw : 60_000;
};
const MAX_RECOVERY_ATTEMPTS = 5;

async function routeRecoveryAllowed(route: RecoveryRouteRecord) {
	const id = `recovery:${key(route.serverId ?? "local", route.hostname)}`;
	const stored = await checkpoint<{
		attempts?: number;
		lastAttemptAt?: number;
	}>(id).catch(() => undefined);
	const attempts = stored?.attempts ?? 0;
	const lastAttemptAt = stored?.lastAttemptAt ?? 0;
	return {
		id,
		attempts,
		allowed:
			attempts < MAX_RECOVERY_ATTEMPTS &&
			Date.now() - lastAttemptAt >= RECOVERY_RETRY_MS(),
	};
}

/**
 * Consume Traefik certificate assessments for existing routes (dashboard,
 * application, Compose, remote managed servers, ForwardAuth and legacy routes
 * without a persisted TLS plan). Native DNS-01 routes are handled by the
 * native ACME reconciler and are skipped here.
 *
 * Every recovery requirement resolves to an operational action or to an
 * explicit blocked state persisted as a durable checkpoint. Repairs are
 * idempotent and bounded so a missing external prerequisite cannot cause an
 * endless repair/restart loop.
 */
export async function reconcileCertificateRecovery(
	routes: RecoveryRouteRecord[],
): Promise<RecoveryReport> {
	const results: RecoveryResult[] = [];
	for (const route of routes) {
		const hostname = analyzeHostname(route.hostname).hostname;
		if (!hostname) continue;
		const evaluation = await evaluateTraefikRouteRecovery({
			serverId: route.serverId,
			organizationId: route.organizationId,
			hostname,
		});
		const { decision, observation } = evaluation;
		let repaired = false;
		const persistedId = `recovery:${key(route.serverId ?? "local", hostname)}`;
		const state = await routeRecoveryAllowed(route).catch(() => ({
			id: persistedId,
			attempts: MAX_RECOVERY_ATTEMPTS,
			allowed: false,
		}));
		if (
			decision.repairRoute &&
			decision.action !== "BLOCKED" &&
			route.repair &&
			state.allowed
		) {
			try {
				await route.repair();
				repaired = true;
			} catch {
				// Keep the pending state; the next bounded retry can recover.
			}
		}
		await saveCheckpoint(state.id, {
			action: decision.action,
			blockedCode: decision.blockedCode,
			issueCode: observation.issueCode,
			// Every repair attempt counts toward the bound, even when the callback
			// itself returned successfully: the runtime probe still has to prove
			// the route recovered on the next evaluation. Only a route that no
			// longer needs repair resets the counter.
			attempts: decision.repairRoute ? state.attempts + 1 : 0,
			lastAttemptAt: Date.now(),
			hostname,
		}).catch(() => undefined);
		results.push({
			routeId: route.routeId,
			kind: route.kind,
			hostname,
			action: decision.action,
			blockedCode: decision.blockedCode,
			issueCode: observation.issueCode,
			repaired,
		});
	}
	return { checked: results.length, results };
}

/**
 * Build recovery route records from the persisted routing tables. Ownership
 * resolution matches the TLS planner: organization-scoped routes come from the
 * managed target, the instance dashboard is only unambiguous in a
 * single-organization installation, and local ForwardAuth requires an explicit
 * persisted owner.
 */
export async function loadRecoveryRoutes(): Promise<RecoveryRouteRecord[]> {
	const routes: RecoveryRouteRecord[] = [];
	const domainRows = await db.query.domains.findMany({
		where: eq(domains.enabled, true),
		columns: {
			domainId: true,
			host: true,
			https: true,
			certificateType: true,
			domainType: true,
			applicationId: true,
			composeId: true,
			previewDeploymentId: true,
			tlsPlan: true,
		},
	});
	const { domainTarget } = await import("./tls-plan");
	for (const row of domainRows) {
		if (!row.https || row.certificateType !== "letsencrypt" || !row.host) continue;
		if (row.tlsPlan?.strategy === "native-dns-01") continue;
		try {
			const target = await domainTarget(row);
			routes.push({
				kind: "domain",
				routeId: row.domainId,
				hostname: row.host,
				organizationId: target.organizationId,
				serverId: target.composeType === "docker-compose" ? null : target.serverId,
				repair:
					row.domainType === "compose"
						? undefined
						: async () => {
								const { findDomainById } = await import("./domain");
								const { findApplicationById } = await import("./application");
								const { findPreviewDeploymentById } = await import(
									"./preview-deployment"
								);
								const { manageDomain } = await import("../utils/traefik/domain");
								const domain = await findDomainById(row.domainId);
								let applicationId = row.applicationId ?? null;
								let appName: string | undefined;
								if (!applicationId && row.previewDeploymentId) {
									const preview = await findPreviewDeploymentById(
										row.previewDeploymentId,
									);
									applicationId = preview.applicationId;
									appName = preview.appName;
								}
								if (!applicationId) return;
								const application = await findApplicationById(applicationId);
								if (appName) application.appName = appName;
								await manageDomain(application, {
									...domain,
									tlsPlan: row.tlsPlan,
								});
							},
			});
		} catch {
			// Ambiguous or invalid target: never guess an owner.
		}
	}
	try {
		const { getWebServerSettingsResolution } = await import(
			"./web-server-settings"
		);
		const { settings } = await getWebServerSettingsResolution();
		if (
			settings?.https &&
			settings.host &&
			settings.certificateType === "letsencrypt" &&
			settings.tlsPlan?.strategy !== "native-dns-01"
		) {
			const organizations = await db.query.organization.findMany({
				columns: { id: true },
				limit: 2,
			});
			const owner =
				settings.tlsPlan?.organizationId &&
				organizations.some((row) => row.id === settings.tlsPlan?.organizationId)
					? settings.tlsPlan.organizationId
					: organizations.length === 1
						? organizations[0]!.id
						: null;
			if (owner) {
				routes.push({
					kind: "dashboard",
					routeId: settings.id,
					hostname: settings.host,
					organizationId: owner,
					serverId: null,
				});
			}
		}
	} catch {
		// Dashboard route is optional when settings are unavailable.
	}
	try {
		const authRows = await db.query.forwardAuthSettings.findMany({
			columns: {
				forwardAuthSettingsId: true,
				authDomain: true,
				https: true,
				certificateType: true,
				serverId: true,
				tlsPlan: true,
			},
		});
		for (const row of authRows) {
			if (
				!row.https ||
				row.certificateType !== "letsencrypt" ||
				!row.authDomain ||
				row.tlsPlan?.strategy === "native-dns-01"
			)
				continue;
			let owner: string | null = null;
			if (row.serverId) {
				const targetServer = await db.query.server.findFirst({
					where: eq(server.serverId, row.serverId),
					columns: { organizationId: true },
				});
				owner = targetServer?.organizationId ?? null;
			} else {
				owner = row.tlsPlan?.organizationId ?? null;
			}
			if (owner) {
				routes.push({
					kind: "forward-auth",
					routeId: row.forwardAuthSettingsId,
					hostname: row.authDomain,
					organizationId: owner,
					serverId: row.serverId ?? null,
					repair: async () => {
						const { manageForwardAuthDomain } = await import(
							"../utils/traefik/forward-auth"
						);
						await manageForwardAuthDomain(row.serverId ?? null, {
							authDomain: row.authDomain,
							https: row.https,
							certificateType: row.certificateType,
							customCertResolver: null,
							tlsPlan: row.tlsPlan,
						});
					},
				});
			}
		}
	} catch {
		// ForwardAuth recovery is optional when not configured.
	}
	return routes;
}

/** Reconcile persisted legacy/Traefik-owned certificate health every tick. */
export async function reconcilePersistedCertificateRecovery() {
	const routes = await loadRecoveryRoutes();
	return reconcileCertificateRecovery(routes);
}
