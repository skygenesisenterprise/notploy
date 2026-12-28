import { eq } from "drizzle-orm";
import {
	certificates,
	db,
	domains,
	forwardAuthSettings,
	organization,
	server,
	webServerSettings,
} from "../db";
import { networkContext } from "../utils/dns/resolution";
import { analyzeHostname } from "../utils/domain-scope";
import {
	hostnameMatchesCertificate,
	parseCertificate,
	verifyChain,
} from "../utils/tls/certificate";
import {
	type RouteTls,
	selectChallenge,
	type TlsPlan,
} from "../utils/tls/strategy";
import { canTransitionCertificateOwnership } from "../utils/tls/recovery";
import { withTraefikLock } from "../utils/traefik/lock";
import { resolveSingleOrganization } from "../utils/tls/ownership";
import { assessTraefikCertificate } from "./certificate-assessment";
import { clearCertificateRuntimeCache } from "./certificate-runtime";
import { challengeTarget, hasDnsChallengeProvider } from "./dns-challenge";
import {
	failedHttpAuthorization,
	getStaticConfig,
	validateTraefikRoutingConfig,
} from "./traefik-runtime";
import {
	getWebServerSettings,
	recoverDashboardAssignment,
} from "./web-server-settings";
import {
	isCentralizedIngress,
	resolveIngressTarget,
} from "./ingress";

interface Target {
	applicationId?: string | null;
	previewDeploymentId?: string | null;
	composeId?: string | null;
}

const safeErrorCode = (error: unknown) => {
	const message = error instanceof Error ? error.message : String(error);
	const match = message.match(/\b[A-Z][A-Z0-9_]{3,}\b/);
	return match?.[0] ?? "TLS_RECONCILIATION_FAILED";
};

const reportReconciliationFailure = (route: string, error: unknown) => {
	console.warn("TLS reconciliation failed", route, safeErrorCode(error));
};

const BLOCKING_CHALLENGE_CODES = new Set([
	"DNS_CHALLENGE_PROVIDER_REQUIRED",
	"DNS_ZONE_NOT_FOUND",
	"DNS_DELEGATION_INVALID",
	"PUBLIC_DNS_RESOLVER_REQUIRED",
]);

const challengeBlockCode = (error: unknown): string | null => {
	const code = safeErrorCode(error);
	if (BLOCKING_CHALLENGE_CODES.has(code)) return code;
	if (code.startsWith("DNS_LOOKUP_FAILED")) return code;
	return null;
};

const organizationExists = async (
	organizationId: string | null | undefined,
) => {
	if (!organizationId) return false;
	const row = await db.query.organization.findFirst({
		where: eq(organization.id, organizationId),
		columns: { id: true },
	});
	return Boolean(row);
};

/**
 * Resolve the organization that owns the instance-global dashboard route.
 * Only a single-organization instance is unambiguous. In a multi-organization
 * installation an owner membership is not proof that the dashboard domain
 * belongs to that organization; a persisted, verified plan owner is required.
 */
const resolveInstanceOrganization = async (): Promise<string | null> => {
	const organizations = await db.query.organization.findMany({
		columns: { id: true },
		limit: 2,
	});
	return resolveSingleOrganization(organizations.map((row) => row.id));
};

export async function domainTarget(route: Target) {
	const preview = route.previewDeploymentId
		? await db.query.previewDeployments.findFirst({
				where: (p, { eq }) =>
					eq(p.previewDeploymentId, route.previewDeploymentId!),
				columns: { applicationId: true },
			})
		: undefined;
	if (
		route.previewDeploymentId &&
		(!preview ||
			(route.applicationId && route.applicationId !== preview.applicationId))
	)
		throw new Error("DOMAIN_TARGET_REQUIRED");
	const appId = route.applicationId ?? preview?.applicationId;
	if (appId && route.composeId) throw new Error("DOMAIN_TARGET_REQUIRED");
	const fields = {
		columns: { serverId: true },
		with: {
			environment: { with: { project: { columns: { organizationId: true } } } },
		},
	} as const;
	const service = appId
		? await db.query.applications.findFirst({
				...fields,
				where: (a, { eq }) => eq(a.applicationId, appId),
			})
		: route.composeId
			? await db.query.compose.findFirst({
					...fields,
					columns: { serverId: true, composeType: true },
					where: (c, { eq }) => eq(c.composeId, route.composeId!),
				})
			: undefined;
	if (!service) throw new Error("DOMAIN_TARGET_REQUIRED");
	const organizationId = service.environment.project.organizationId;
	if (service.serverId) {
		const targetServer = await db.query.server.findFirst({
			where: eq(server.serverId, service.serverId),
			columns: { organizationId: true },
		});
		if (!targetServer || targetServer.organizationId !== organizationId)
			throw new Error("SERVER_ORGANIZATION_MISMATCH");
	}
	return {
		organizationId,
		serverId: service.serverId,
		composeType: "composeType" in service && typeof service.composeType === "string"
			? service.composeType : undefined,
	};
}

export async function effectiveEmail(
	serverId: string | null,
	provided?: string | null,
	organizationId?: string | null,
) {
	const { requireAcmeEmail } = await import("./acme-config");
	return requireAcmeEmail(serverId, provided, organizationId);
}

/**
 * Ownership check only. It answers "does Traefik-owned ACME own this host's
 * renewal?", never "is HTTPS operational?". Expired, invalid or unloaded
 * entries still keep their owner so Notploy never creates competing orders.
 */
export async function traefikOwns(serverId: string | null, host: string) {
	const { config, parseError } = await getStaticConfig(serverId);
	if (parseError || !config) throw new Error("TRAEFIK_CONFIGURATION_FAILED");
	const assessment = await assessTraefikCertificate({ serverId, hostname: host });
	if (
		assessment.presence === "absent" &&
		assessment.issues.some((issue) =>
			TRAEFIK_ERROR_ISSUES.has(issue),
		)
	)
		throw new Error("TRAEFIK_CONFIGURATION_FAILED");
	return assessment.ownership === "traefik-acme";
}

const TRAEFIK_ERROR_ISSUES = new Set([
	"TRAEFIK_CONFIGURATION_INVALID",
	"TRAEFIK_CONFIGURATION_ABSENT",
]);

export async function planTls(
	route: RouteTls & { customEntrypoint?: string | null },
	target: Pick<TlsPlan, "serverId" | "organizationId"> & {
		composeType?: string | null;
	},
	email?: string | null,
): Promise<TlsPlan | null> {
	if (!route.host) return null;
	const { hostname, valid, publicCertificateEligible } = analyzeHostname(
		route.host,
	);
	if (!valid) throw new Error("INVALID_HOSTNAME");
	const { serverId, organizationId } = target;
	const ingress = await resolveIngressTarget({
		organizationId,
		workloadServerId: serverId,
		composeType: target.composeType,
	});
	const ingressServerId = ingress.ingressServerId;
	const tlsOwnerServerId = ingress.tlsOwnerServerId;
	const centralized = isCentralizedIngress(ingress);
	const entrypoint =
		route.customEntrypoint || (route.https ? "websecure" : "web");
	const validate = async (fileCertificate = false) => {
		const result = await validateTraefikRoutingConfig({
			serverId: ingressServerId,
			organizationId,
			entrypoint,
			https: !!route.https,
			certificateType: route.certificateType,
			certResolver: route.customCertResolver,
			letsEncryptEmail: email,
			fileCertificate,
		});
		if (!result.ok) {
			const diagnostic = result.acmeEmail
				? `:target=${result.acmeEmail.targetServerId ?? "local"};scope=${result.acmeEmail.scope};state=${result.acmeEmail.state};checked=${result.acmeEmail.sources.join(",") || "none"}`
				: "";
			throw new Error(`${result.issues.join(" ")}${diagnostic}`);
		}
	};
	if (
		!route.https ||
		!route.certificateType ||
		route.certificateType === "none"
	) {
		if (route.customEntrypoint) await validate();
		return null;
	}
	const plan = {
		serverId,
		organizationId,
		hostname,
		...(centralized ? { ingressServerId } : {}),
	};
	if (route.certificateType === "custom") {
		if (!route.customCertResolver) throw new Error("CUSTOM_RESOLVER_REQUIRED");
		const manual = await db.query.certificates.findFirst({
			where: eq(certificates.certificatePath, route.customCertResolver),
		});
		if (manual) {
			if (
				manual.organizationId !== organizationId ||
				manual.serverId !== tlsOwnerServerId
			)
				throw new Error("CERTIFICATE_OWNERSHIP_CONFLICT");
			if (
				!parseCertificate(manual.certificateData).hostnames.some((n) =>
					hostnameMatchesCertificate(hostname, n),
				)
			)
				throw new Error("CERTIFICATE_HOSTNAME_MISMATCH");
			await validate(true);
			return {
				...plan,
				strategy: "existing-certificate",
				renewalOwner: "manual",
				certificateId: manual.certificateId,
				certificatePath: manual.certificatePath,
			};
		}
		await validate();
		return null;
	}
	if (!publicCertificateEligible)
		throw new Error("PUBLIC_CERTIFICATE_INELIGIBLE");
	const existing = await db.query.certificates.findMany({
		where: eq(certificates.organizationId, organizationId),
		columns: {
			certificateId: true,
			serverId: true,
			certificateData: true,
			certificatePath: true,
			notAfter: true,
		},
	});
	for (const cert of existing) {
		if (
			cert.serverId !== tlsOwnerServerId ||
			!cert.notAfter ||
			cert.notAfter <= new Date()
		)
			continue;
		try {
			if (
				!parseCertificate(cert.certificateData).hostnames.some((n) =>
					hostnameMatchesCertificate(hostname, n),
				) ||
				!verifyChain(cert.certificateData, true)
			)
				continue;
		} catch {
			continue;
		}
		await validate(true);
		// Preserve the real renewal owner. A native certificate must stay under
		// the native engine; it must not become unmanaged because the route
		// currently reuses an existing certificate.
		const native = cert.certificatePath.startsWith("native-");
		return {
			...plan,
			strategy: native ? "native-dns-01" : "existing-certificate",
			renewalOwner: native ? "native-acme" : "manual",
			certificateId: cert.certificateId,
			certificatePath: cert.certificatePath,
		};
	}
	const { config } = await getStaticConfig(ingressServerId);
	const acme = config?.certificatesResolvers?.letsencrypt?.acme;
	const view = await networkContext(hostname, ingressServerId);
	const forced = process.env.NOTPLOY_DNS01_HOSTS?.split(",")
		.map((h) => h.trim())
		.filter(Boolean)
		.some((h) => hostnameMatchesCertificate(hostname, h));
	const http =
		forced ||
		route.customEntrypoint ||
		!acme?.httpChallenge ||
		process.env.NOTPLOY_HTTP01 === "disabled"
			? "unavailable"
			: process.env.NOTPLOY_HTTP01 === "verified"
				? "compatible"
				: "unknown";
	let strategy = selectChallenge(
		view,
		http,
		!!process.env.NOTPLOY_PUBLIC_DNS?.trim(),
	);
	const httpAuthorizationFailed = await failedHttpAuthorization(
		hostname,
		ingressServerId,
	);
	if (
		strategy === "traefik-http-01" &&
		httpAuthorizationFailed &&
		// Fall back to DNS-01 only when the route actually has a DNS provider.
		// A missing provider must not replace HTTP-01 with an unusable strategy.
		(await hasDnsChallengeProvider(organizationId, hostname))
	)
		strategy = "native-dns-01";
	// A persisted native route stays under the same owner across API retries.
	// The organization and server must both match the verified target.
	if (
		route.tlsPlan?.strategy === "native-dns-01" &&
		route.tlsPlan.hostname === hostname &&
		route.tlsPlan.organizationId === organizationId &&
		route.tlsPlan.serverId === serverId &&
		route.tlsPlan.ingressServerId === plan.ingressServerId &&
		route.tlsPlan.renewalOwner !== "traefik-acme"
	)
		strategy = "native-dns-01";
	await effectiveEmail(tlsOwnerServerId, email, organizationId);
	if (strategy === "native-dns-01") {
		await validate(true);
		const prior = route.tlsPlan;
		const reusable =
			prior?.strategy === "native-dns-01" &&
			prior.hostname === hostname &&
			prior.organizationId === organizationId &&
			prior.serverId === serverId &&
			prior.ingressServerId === plan.ingressServerId &&
			prior.renewalOwner === "native-acme";
		const ownedCertificate = reusable ? (prior.certificateId ?? null) : null;
		const ownedPath = reusable ? (prior.certificatePath ?? null) : null;
		const planResult: TlsPlan = {
			...plan,
			strategy: "native-dns-01",
			renewalOwner: "native-acme",
			certificateId: ownedCertificate,
			certificatePath: ownedPath,
		};
		// Ownership is not validity: an expired or invalid Traefik entry still
		// stays under Traefik so no competing native ACME order is created. A
		// controlled transition is allowed only through the explicit policy
		// gate: the existing certificate is not safely valid, HTTP-01 is proven
		// unavailable (explicitly disabled or persistently failed) and an
		// authorized DNS challenge provider is available.
		const assessment = await assessTraefikCertificate({
			serverId: ingressServerId,
			hostname,
		});
		// Unreadable ACME storage is not proof that no owner exists. Preserve
		// the current resolver and report an actionable blocked state instead
		// of creating a competing ACME order.
		if (assessment.presence === "unreadable") {
			return {
				...planResult,
				strategy: "existing-certificate",
				renewalOwner: "traefik-acme",
				certificateId: null,
				certificatePath: null,
				recoveryBlockedCode: "TRAEFIK_STORAGE_UNREADABLE",
			};
		}
		if (assessment.ownership === "traefik-acme") {
			const previous = route.tlsPlan;
			const notBefore = assessment.notBefore;
			const renewalDue =
				assessment.notAfter !== null &&
				assessment.validity === "valid" &&
				Date.now() +
					Math.min(
						30 * 86400000,
						notBefore && assessment.notAfter
							? (Date.parse(assessment.notAfter) - Date.parse(notBefore)) / 3
							: 30 * 86400000,
					) >=
					Date.parse(assessment.notAfter);
			const transition = canTransitionCertificateOwnership({
				validity: assessment.validity,
				renewalDue,
				renewalCapability: assessment.renewalCapability,
				httpUnavailable: http === "unavailable" || httpAuthorizationFailed,
				dnsProviderAvailable: await hasDnsChallengeProvider(
					organizationId,
					hostname,
				),
				policyEnabled: process.env.NOTPLOY_OWNERSHIP_TRANSITION !== "disabled",
				presence: assessment.presence,
				ownership: assessment.ownership,
			});
			if (!transition.allowed) {
				return {
					...planResult,
					strategy: "existing-certificate",
					renewalOwner: "traefik-acme",
					certificateId: null,
					certificatePath: null,
					recoveryBlockedCode: transition.code ?? null,
				};
			}
			// Verify authorized DNS provider access before committing to the
			// transition. Traefik ACME storage is never modified directly.
			try {
				await challengeTarget(organizationId, hostname);
			} catch (error) {
				const blocked = challengeBlockCode(error);
				if (blocked) {
					return {
						...planResult,
						strategy: "existing-certificate",
						renewalOwner: "traefik-acme",
						certificateId: null,
						certificatePath: null,
						recoveryBlockedCode: blocked,
					};
				}
				throw error;
			}
			return {
				...planResult,
				ownershipTransition: {
					from: "traefik-acme",
					to: "native-acme",
					authorizedAt: Date.now(),
					reason: transition.reason,
					previous: {
						strategy: previous?.strategy ?? "traefik-http-01",
						renewalOwner: previous?.renewalOwner ?? "traefik-acme",
						certificateId: previous?.certificateId ?? null,
						certificatePath: previous?.certificatePath ?? null,
					},
				},
			};
		}
		try {
			await challengeTarget(organizationId, hostname);
		} catch (error) {
			// DNS-01 is required but not currently satisfiable (for example no
			// authorized DNS provider). Persist an explicit waiting plan with a
			// stable blocked code instead of failing domain creation; the
			// scheduler re-plans and resumes automatically once configured.
			const blocked = challengeBlockCode(error);
			if (blocked) {
				return { ...planResult, recoveryBlockedCode: blocked };
			}
			throw error;
		}
		return planResult;
	} else await validate();
	return {
		...plan,
		strategy,
		renewalOwner: strategy === "traefik-http-01" ? "traefik-acme" : undefined,
	};
}

export async function planDomain(
	route: RouteTls & Target & { customEntrypoint?: string | null },
) {
	if (!route.composeId && !route.https && !route.customEntrypoint) return null;
	return planTls(route, await domainTarget(route));
}

const samePlan = (a: TlsPlan | undefined | null, b: TlsPlan | null) => {
	if (!a && !b) return true;
	if (!a || !b) return false;
	return (
		a.strategy === b.strategy &&
		a.organizationId === b.organizationId &&
		a.serverId === b.serverId &&
		a.ingressServerId === b.ingressServerId &&
		a.hostname === b.hostname &&
		(a.renewalOwner ?? null) === (b.renewalOwner ?? null) &&
		(a.certificateId ?? null) === (b.certificateId ?? null) &&
		(a.certificatePath ?? null) === (b.certificatePath ?? null) &&
		(a.redeployRequired ?? false) === (b.redeployRequired ?? false) &&
		(a.recoveryBlockedCode ?? null) === (b.recoveryBlockedCode ?? null) &&
		JSON.stringify(a.ownershipTransition ?? null) ===
			JSON.stringify(b.ownershipTransition ?? null)
	);
};

const applyApplicationDomainPlan = async (
	route: {
		domainId: string;
		applicationId?: string | null;
		previewDeploymentId?: string | null;
	},
	next: TlsPlan,
) => {
	const { findDomainById } = await import("./domain");
	const { findPreviewDeploymentById } = await import("./preview-deployment");
	const { findApplicationById } = await import("./application");
	const { manageDomain } = await import("../utils/traefik/domain");
	const domain = await findDomainById(route.domainId);
	let applicationId = route.applicationId ?? null;
	let appName: string | undefined;
	if (!applicationId && route.previewDeploymentId) {
		const preview = await findPreviewDeploymentById(route.previewDeploymentId);
		applicationId = preview.applicationId;
		appName = preview.appName;
	}
	if (!applicationId) throw new Error("DOMAIN_TARGET_REQUIRED");
	const application = await findApplicationById(applicationId);
	if (appName) application.appName = appName;
	await manageDomain(application, { ...domain, tlsPlan: next });
};

/**
 * Re-evaluate existing routes. Routes without a TLS plan (or with stale,
 * invalid plans) are migrated to the adaptive model safely. Valid existing
 * certificates are reused through `planTls`; no user recreation is required.
 * Compose routes only persist the plan (`redeployRequired`) and never restart
 * production applications silently. File-provider routes are regenerated and
 * applied before the new plan is persisted.
 */
export async function reconcileTlsPlans(
	options: { persist?: boolean } = {},
): Promise<TlsPlan[]> {
	const persist = options.persist !== false;
	const plans: TlsPlan[] = [];
	const rows = await db.query.domains.findMany({
		where: eq(domains.enabled, true),
		columns: {
			domainId: true,
			applicationId: true,
			composeId: true,
			previewDeploymentId: true,
			host: true,
			https: true,
			certificateType: true,
			customCertResolver: true,
			customEntrypoint: true,
			tlsPlan: true,
			domainType: true,
		},
	});
	for (const route of rows) {
		if (!route.https || route.certificateType !== "letsencrypt" || !route.host)
			continue;
		let target: Awaited<ReturnType<typeof domainTarget>>;
		try {
			target = await domainTarget(route);
		} catch (error) {
			reportReconciliationFailure(route.domainId, error);
			continue;
		}
		const hostname = analyzeHostname(route.host).hostname;
		const current = route.tlsPlan;
		const validCurrent =
			current &&
			current.hostname === hostname &&
			current.organizationId === target.organizationId &&
			current.serverId === target.serverId &&
			(!target.serverId || target.composeType !== "docker-compose" ||
				current.ingressServerId === null);
		if (
			validCurrent &&
			current.strategy === "native-dns-01" &&
			!current.recoveryBlockedCode
		) {
			plans.push(current);
			continue;
		}
		try {
			const next = await planTls(
				{ ...route, host: hostname, tlsPlan: validCurrent ? current : null },
				target,
			);
			const changed = !samePlan(current, next);
			if (!changed) {
				if (next?.strategy === "native-dns-01") plans.push(next);
				continue;
			}
			if (route.domainType === "compose") {
				const stored = next ? { ...next, redeployRequired: true } : null;
				if (persist) {
					await db
						.update(domains)
						.set({ tlsPlan: stored })
						.where(eq(domains.domainId, route.domainId));
					clearCertificateRuntimeCache();
				}
				if (stored?.strategy === "native-dns-01") plans.push(stored);
				continue;
			}
			if (persist && next) await applyApplicationDomainPlan(route, next);
			if (persist) {
				await db
					.update(domains)
					.set({ tlsPlan: next })
					.where(eq(domains.domainId, route.domainId));
				clearCertificateRuntimeCache();
			}
			if (next?.strategy === "native-dns-01") plans.push(next);
		} catch (error) {
			// A DNS, provider or apply failure on one route must not block others.
			reportReconciliationFailure(route.domainId, error);
		}
	}
	// Control plane (web server) route. The dashboard is instance-global and
	// therefore has no organization column; it can only reuse an explicit
	// persisted plan owner that still exists. Never pick the first organization.
	try {
		await withTraefikLock({ resource: "file:notploy" }, async (lock) => {
			if (persist) await recoverDashboardAssignment();
			const settings = await getWebServerSettings();
			if (
				!settings?.https ||
				!settings.host ||
				settings.certificateType !== "letsencrypt"
			)
				return;
			const hostname = analyzeHostname(settings.host).hostname;
			const current = settings.tlsPlan;
			const persistedOwner =
				current?.organizationId &&
				(await organizationExists(current.organizationId))
					? current.organizationId
					: null;
			// Legacy dashboard routes may not have a persisted TLS plan. Recover
			// ownership only from unambiguous instance information.
			const owner = persistedOwner ?? (await resolveInstanceOrganization());
			if (!owner) throw new Error("TLS_PLAN_OWNERSHIP_UNRESOLVED");
			const valid =
				Boolean(current) &&
				current!.serverId === null &&
				current!.organizationId === owner &&
				current!.hostname === hostname;
			const priorPlan = valid ? current : null;
			if (
				priorPlan &&
				priorPlan.strategy === "native-dns-01" &&
				!priorPlan.recoveryBlockedCode
			) {
				plans.push(priorPlan);
				return;
			}
			const next = await planTls(
				{ ...settings, host: hostname, tlsPlan: priorPlan },
				{ organizationId: owner, serverId: null },
			);
			if (persist && !samePlan(current, next)) {
				const { updateServerTraefik } = await import(
					"../utils/traefik/web-server"
				);
				await updateServerTraefik({ ...settings, tlsPlan: next }, hostname);
				await lock.assertOwned();
				if (persist) {
					await db
						.update(webServerSettings)
						.set({ tlsPlan: next })
						.where(eq(webServerSettings.id, settings.id));
					clearCertificateRuntimeCache();
				}
			}
			if (next?.strategy === "native-dns-01") plans.push(next);
		});
	} catch (error) {
		reportReconciliationFailure("control-plane", error);
	}
	// ForwardAuth route. Remote ownership comes from the managed server row.
	// The local ForwardAuth route is instance-global and needs an explicit
	// persisted owner; never infer one from an arbitrary organization.
	try {
		const auth = await db.query.forwardAuthSettings.findMany({
			columns: {
				forwardAuthSettingsId: true,
				authDomain: true,
				https: true,
				certificateType: true,
				customCertResolver: true,
				tlsPlan: true,
				serverId: true,
			},
		});
		for (const route of auth) {
			if (
				!route.https ||
				route.certificateType !== "letsencrypt" ||
				!route.authDomain
			)
				continue;
			const hostname = analyzeHostname(route.authDomain).hostname;
			const current = route.tlsPlan;
			let owner: string | null = null;
			if (route.serverId) {
				const targetServer = await db.query.server.findFirst({
					where: eq(server.serverId, route.serverId),
					columns: { organizationId: true },
				});
				if (!targetServer) {
					reportReconciliationFailure(
						route.forwardAuthSettingsId,
						new Error("SERVER_OWNERSHIP_UNRESOLVED"),
					);
					continue;
				}
				if (
					current?.organizationId &&
					current.organizationId !== targetServer.organizationId
				) {
					reportReconciliationFailure(
						route.forwardAuthSettingsId,
						new Error("CERTIFICATE_OWNERSHIP_CONFLICT"),
					);
					continue;
				}
				owner = targetServer.organizationId;
			} else {
				if (
					!current?.organizationId ||
					!(await organizationExists(current.organizationId))
				) {
					reportReconciliationFailure(
						route.forwardAuthSettingsId,
						new Error("TLS_PLAN_OWNERSHIP_UNRESOLVED"),
					);
					continue;
				}
				owner = current.organizationId;
			}
			const valid = Boolean(
				current &&
					current.hostname === hostname &&
					current.serverId === (route.serverId ?? null) &&
					current.organizationId === owner,
			);
			if (
				valid &&
				current?.strategy === "native-dns-01" &&
				!current.recoveryBlockedCode
			) {
				plans.push(current);
				continue;
			}
			try {
				const next = await planTls(
					{ ...route, host: hostname, tlsPlan: valid ? current : null },
					{ organizationId: owner, serverId: route.serverId ?? null },
				);
				if (persist && !samePlan(current, next)) {
					const { manageForwardAuthDomain } = await import(
						"../utils/traefik/forward-auth"
					);
					await manageForwardAuthDomain(route.serverId ?? null, {
						authDomain: hostname,
						https: route.https,
						certificateType: route.certificateType,
						customCertResolver: route.customCertResolver,
						tlsPlan: next,
					});
					if (persist) {
						await db
							.update(forwardAuthSettings)
							.set({ tlsPlan: next })
							.where(
								eq(
									forwardAuthSettings.forwardAuthSettingsId,
									route.forwardAuthSettingsId,
								),
							);
						clearCertificateRuntimeCache();
					}
				}
				if (next?.strategy === "native-dns-01") plans.push(next);
			} catch (error) {
				reportReconciliationFailure(route.forwardAuthSettingsId, error);
			}
		}
	} catch (error) {
		reportReconciliationFailure("forward-auth", error);
	}
	return plans;
}

export async function nativeRoutes() {
	return await reconcileTlsPlans({ persist: true });
}

