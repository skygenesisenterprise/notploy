import {
	buildTlsVerificationContext,
	createDomain,
	diagnoseIngressHealth,
	findApplicationById,
	findComposeById,
	findDomainById,
	findDomainsByApplicationId,
	findDomainsByComposeId,
	findInternalDnsProvider,
	findPreviewDeploymentById,
	findServerById,
	generateTraefikMeDomain,
	getServerIpCandidates,
	getTraefikRuntimeOverview,
	getWebServerSettings,
	hostnameMatchesCertificate,
	manageDomain,
	nativeStatus,
	normalizeLifecycle,
	probeTlsEndpoint,
	removeDomain,
	removeDomainById,
	syncDomainToInternalDns,
	updateDomainById,
	validateDomain,
} from "@notploy/server";
import { db } from "@notploy/server/db";
import { compose as composeTable } from "@notploy/server/db/schema";
import { checkServicePermissionAndAccess } from "@notploy/server/services/permission";
import { eq } from "drizzle-orm";
import {
	isCentralizedIngress,
	resolveIngressTarget,
} from "@notploy/server/services/ingress";
import {
	diagnoseDnsResolvers,
	diagnoseDomainResolution,
} from "@notploy/server/utils/dns/resolution";
import { getDomainRequirements } from "@notploy/server/utils/domain-scope";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import {
	createTRPCRouter,
	protectedProcedure,
	withPermission,
} from "@/server/api/trpc";
import { audit } from "@/server/api/utils/audit";
import {
	apiCreateDomain,
	apiFindCompose,
	apiFindDomain,
	apiFindOneApplication,
	apiUpdateDomain,
} from "@/server/db/schema";
import { mapDomainError } from "./domain-error";

/**
 * Generated Notploy Cloud hostnames are provisioned by `cloudDomain`, so the
 * generic domain mutations must not let a user rename, disable or delete them.
 */
const assertNotCloudManaged = (domain: { cloudManaged: boolean }) => {
	if (domain.cloudManaged) {
		throw new TRPCError({
			code: "BAD_REQUEST",
			message:
				"This hostname is managed by Notploy Cloud. Release or retry it from the cloud domain controls.",
		});
	}
};

/** Resolves the server a domain is hosted on, if any. */
const resolveDomainServerId = async (domain: {
	applicationId?: string | null;
	composeId?: string | null;
	previewDeploymentId?: string | null;
}, dnsOrganizationId?: string): Promise<string | null> => {
	try {
		if (domain.applicationId) {
			return (await findApplicationById(domain.applicationId)).serverId ?? null;
		}
		if (domain.composeId) {
			const compose = await findComposeById(domain.composeId);
			if (dnsOrganizationId) {
				const target = await resolveIngressTarget({
					organizationId: dnsOrganizationId,
					workloadServerId: compose.serverId,
					composeType: compose.composeType,
				});
				return target.ingressServerId;
			}
			return compose.serverId ?? null;
		}
		if (domain.previewDeploymentId) {
			const preview = await findPreviewDeploymentById(
				domain.previewDeploymentId,
			);
			return (
				(await findApplicationById(preview.applicationId)).serverId ?? null
			);
		}
	} catch {
		// The service may have been removed; fall back to the panel IP.
	}
	return null;
};

export const domainRouter = createTRPCRouter({
	/**
	 * Whether the organization has a Notploy Internal DNS provider, so the domain
	 * dialog can tell the user their LAN host will resolve automatically (or
	 * point them at the DNS settings page when it will not).
	 */
	internalDns: protectedProcedure.query(async ({ ctx }) => {
		const provider = await findInternalDnsProvider(
			ctx.session.activeOrganizationId,
		);
		return { available: !!provider };
	}),
	create: protectedProcedure
		.input(apiCreateDomain)
		.mutation(async ({ input, ctx }) => {
			try {
				const targets = [
					input.applicationId,
					input.composeId,
					input.previewDeploymentId,
				].filter(Boolean);
				if (targets.length !== 1)
					throw new TRPCError({
						code: "BAD_REQUEST",
						message: "A single domain target is required",
					});
				const serviceId =
					input.applicationId ||
					input.composeId ||
					(await findPreviewDeploymentById(input.previewDeploymentId!))
						.applicationId;
				await checkServicePermissionAndAccess(ctx, serviceId, {
					domain: ["create"],
				});
				const domain = await createDomain(input);
				await audit(ctx, {
					action: "create",
					resourceType: "domain",
					resourceId: domain.domainId,
					resourceName: domain.host,
				});
				const { syncDomainIngressRoute } = await import(
					"@notploy/server/services/ingress-routes"
				);
				await syncDomainIngressRoute(domain);
				const internalDns = await syncDomainToInternalDns({
					host: domain.host,
					serverId: await resolveDomainServerId(domain, ctx.session.activeOrganizationId),
					organizationId: ctx.session.activeOrganizationId,
				}).catch(() => ({ status: "no-provider" as const }));
				return { ...domain, internalDns };
			} catch (error) {
				throw mapDomainError(error, "Error creating the domain");
			}
		}),
	byApplicationId: protectedProcedure
		.input(apiFindOneApplication)
		.query(async ({ input, ctx }) => {
			await checkServicePermissionAndAccess(ctx, input.applicationId, {
				domain: ["read"],
			});
			return (await findDomainsByApplicationId(input.applicationId)).map(
				({ tlsPlan, ...row }) => ({
					...row,
					tls: tlsPlan
						? {
								strategy: tlsPlan.strategy,
								renewalOwner: tlsPlan.renewalOwner ?? null,
								recoveryBlockedCode: tlsPlan.recoveryBlockedCode ?? null,
								redeployRequired: tlsPlan.redeployRequired ?? false,
								hostname: tlsPlan.hostname,
							}
						: null,
				}),
			);
		}),
	byComposeId: protectedProcedure
		.input(apiFindCompose)
		.query(async ({ input, ctx }) => {
			await checkServicePermissionAndAccess(ctx, input.composeId, {
				domain: ["read"],
			});
			return (await findDomainsByComposeId(input.composeId)).map(
				({ tlsPlan, ...row }) => ({
					...row,
					tls: tlsPlan
						? {
								strategy: tlsPlan.strategy,
								renewalOwner: tlsPlan.renewalOwner ?? null,
								recoveryBlockedCode: tlsPlan.recoveryBlockedCode ?? null,
								redeployRequired: tlsPlan.redeployRequired ?? false,
								hostname: tlsPlan.hostname,
							}
						: null,
				}),
			);
		}),
	generateDomain: withPermission("domain", "create")
		.input(z.object({ appName: z.string(), serverId: z.string().optional() }))
		.mutation(async ({ input, ctx }) => {
			if (input.serverId) {
				const server = await findServerById(input.serverId);
				if (server.organizationId !== ctx.session.activeOrganizationId) {
					throw new TRPCError({
						code: "UNAUTHORIZED",
						message: "You are not authorized to access this server",
					});
				}
			}
			return generateTraefikMeDomain(
				input.appName,
				ctx.user.ownerId,
				input.serverId,
			);
		}),
	canGenerateTraefikMeDomains: withPermission("domain", "read")
		.input(z.object({ serverId: z.string() }))
		.query(async ({ input, ctx }) => {
			if (input.serverId) {
				const server = await findServerById(input.serverId);
				if (server.organizationId !== ctx.session.activeOrganizationId) {
					throw new TRPCError({
						code: "UNAUTHORIZED",
						message: "You are not authorized to access this server",
					});
				}
				return server.ipAddress;
			}
			const settings = await getWebServerSettings();
			return settings?.serverIp || "";
		}),

	update: protectedProcedure
		.input(apiUpdateDomain)
		.mutation(async ({ input, ctx }) => {
			const currentDomain = await findDomainById(input.domainId);
			assertNotCloudManaged(currentDomain);
			const targetHost = input.host ?? currentDomain.host;
			const targetHttps = input.https ?? currentDomain.https;
			const targetCertificateType =
				input.certificateType ?? currentDomain.certificateType;
			if (
				targetHttps &&
				targetCertificateType === "letsencrypt" &&
				!getDomainRequirements(targetHost).allowsPublicAcme
			) {
				throw new TRPCError({
					code: "BAD_REQUEST",
					message:
						"Public certificate resolvers cannot be used for internal domains",
				});
			}
			const serviceId = currentDomain.applicationId || currentDomain.composeId;
			if (serviceId) {
				await checkServicePermissionAndAccess(ctx, serviceId, {
					domain: ["create"],
				});
			} else if (currentDomain.previewDeploymentId) {
				const preview = await findPreviewDeploymentById(
					currentDomain.previewDeploymentId,
				);
				await checkServicePermissionAndAccess(ctx, preview.applicationId, {
					domain: ["create"],
				});
			}

			const result = await (async () => {
				try {
					return await updateDomainById(input.domainId, input);
				} catch (error) {
					throw mapDomainError(error, "Error updating the domain");
				}
			})();
			const domain = await findDomainById(input.domainId);
			await audit(ctx, {
				action: "update",
				resourceType: "domain",
				resourceId: domain.domainId,
				resourceName: domain.host,
			});
			const hostChanged =
				currentDomain.host.trim().toLowerCase().replace(/\.$/, "") !==
				domain.host.trim().toLowerCase().replace(/\.$/, "");
			const routeChanged =
				hostChanged ||
				JSON.stringify(currentDomain.tlsPlan) !==
					JSON.stringify(domain.tlsPlan) ||
				(Object.keys(input) as (keyof typeof input)[]).some(
					(key) =>
						key !== "host" &&
						JSON.stringify(currentDomain[key]) !== JSON.stringify(domain[key]),
				);
			if (!routeChanged) return { ...result, internalDns: undefined };
			if (domain.composeId) {
				const { syncDomainIngressRoute } = await import(
					"@notploy/server/services/ingress-routes"
				);
				await syncDomainIngressRoute(domain);
			}
			if (domain.applicationId) {
				const application = await findApplicationById(domain.applicationId);
				await manageDomain(application, domain);
			} else if (domain.previewDeploymentId) {
				const previewDeployment = await findPreviewDeploymentById(
					domain.previewDeploymentId,
				);
				const application = await findApplicationById(
					previewDeployment.applicationId,
				);
				application.appName = previewDeployment.appName;
				await manageDomain(application, domain);
			}
			if (
				!hostChanged &&
				currentDomain.tlsPlan?.serverId === domain.tlsPlan?.serverId &&
				currentDomain.tlsPlan?.organizationId === domain.tlsPlan?.organizationId
			)
				return { ...result, internalDns: undefined };
			const internalDns = await syncDomainToInternalDns({
				host: domain.host,
				serverId: await resolveDomainServerId(domain, ctx.session.activeOrganizationId),
				organizationId: ctx.session.activeOrganizationId,
			}).catch(() => ({ status: "no-provider" as const }));
			return { ...result, internalDns };
		}),
	toggleEnable: protectedProcedure
		.input(apiFindDomain)
		.mutation(async ({ input, ctx }) => {
			const currentDomain = await findDomainById(input.domainId);
			assertNotCloudManaged(currentDomain);
			const serviceId = currentDomain.applicationId || currentDomain.composeId;
			if (serviceId) {
				await checkServicePermissionAndAccess(ctx, serviceId, {
					domain: ["create"],
				});
			} else if (currentDomain.previewDeploymentId) {
				const preview = await findPreviewDeploymentById(
					currentDomain.previewDeploymentId,
				);
				await checkServicePermissionAndAccess(ctx, preview.applicationId, {
					domain: ["create"],
				});
			}

			const result = await (async () => {
				try {
					return await updateDomainById(input.domainId, {
						enabled: !currentDomain.enabled,
					});
				} catch (error) {
					throw mapDomainError(error, "Error updating the domain");
				}
			})();
			const domain = await findDomainById(input.domainId);
			await audit(ctx, {
				action: "update",
				resourceType: "domain",
				resourceId: domain.domainId,
				resourceName: domain.host,
			});

			// Applications apply instantly through the traefik file provider:
			// manageDomain creates the router when enabled and removes it when
			// disabled. Compose domains are docker labels and only change on the
			// next deployment, so we just persist the flag here.
			if (domain.composeId) {
				const { syncDomainIngressRoute } = await import(
					"@notploy/server/services/ingress-routes"
				);
				await syncDomainIngressRoute(domain);
			}
			if (domain.applicationId) {
				const application = await findApplicationById(domain.applicationId);
				await manageDomain(application, domain);
			} else if (domain.previewDeploymentId) {
				const previewDeployment = await findPreviewDeploymentById(
					domain.previewDeploymentId,
				);
				const application = await findApplicationById(
					previewDeployment.applicationId,
				);
				application.appName = previewDeployment.appName;
				await manageDomain(application, domain);
			}

			return {
				...result,
				requiresRedeploy: domain.domainType === "compose",
			};
		}),
	one: protectedProcedure.input(apiFindDomain).query(async ({ input, ctx }) => {
		const domain = await findDomainById(input.domainId);
		const serviceId = domain.applicationId || domain.composeId;
		if (serviceId) {
			await checkServicePermissionAndAccess(ctx, serviceId, {
				domain: ["read"],
			});
		} else if (domain.previewDeploymentId) {
			const preview = await findPreviewDeploymentById(
				domain.previewDeploymentId,
			);
			await checkServicePermissionAndAccess(ctx, preview.applicationId, {
				domain: ["read"],
			});
		}
		return domain;
	}),
	delete: protectedProcedure
		.input(apiFindDomain)
		.mutation(async ({ input, ctx }) => {
			const domain = await findDomainById(input.domainId);
			assertNotCloudManaged(domain);
			const serviceId = domain.applicationId || domain.composeId;
			if (serviceId) {
				await checkServicePermissionAndAccess(ctx, serviceId, {
					domain: ["delete"],
				});
			} else if (domain.previewDeploymentId) {
				const preview = await findPreviewDeploymentById(
					domain.previewDeploymentId,
				);
				await checkServicePermissionAndAccess(ctx, preview.applicationId, {
					domain: ["delete"],
				});
			}

			const result = await removeDomainById(input.domainId);
			await audit(ctx, {
				action: "delete",
				resourceType: "domain",
				resourceId: domain.domainId,
				resourceName: domain.host,
			});

			if (domain.applicationId) {
				const application = await findApplicationById(domain.applicationId);
				await removeDomain(application, domain.uniqueConfigKey);
			}
			if (domain.composeId) {
				const { syncDomainIngressRoute } = await import(
					"@notploy/server/services/ingress-routes"
				);
				await syncDomainIngressRoute(domain);
				const { releaseUnusedComposeAllocations } = await import(
					"@notploy/server/services/port-allocation"
				);
				await releaseUnusedComposeAllocations(domain.composeId).catch(
					() => undefined,
				);
			}

			return result;
		}),

	reconcileIngress: protectedProcedure
		.input(apiFindDomain)
		.mutation(async ({ input, ctx }) => {
			const domain = await findDomainById(input.domainId);
			assertNotCloudManaged(domain);
			const serviceId = domain.applicationId || domain.composeId;
			if (serviceId) {
				await checkServicePermissionAndAccess(ctx, serviceId, {
					domain: ["create"],
				});
			}
			if (!domain.composeId) {
				return {
					synced: false,
					status: "not_applicable" as const,
					runtimeVerified: false,
					redeployRequiredServices: [] as string[],
				};
			}
			const composeRow = await db.query.compose.findFirst({
				where: eq(composeTable.composeId, domain.composeId),
				columns: { composeId: true },
				with: {
					environment: {
						with: { project: { columns: { organizationId: true } } },
					},
				},
			});
			if (
				!composeRow ||
				(composeRow as any).environment?.project?.organizationId !==
					ctx.session.activeOrganizationId
			) {
				throw new TRPCError({
					code: "UNAUTHORIZED",
					message: "You are not authorized to reconcile this domain",
				});
			}
			try {
				const { syncComposeIngressRoutes } = await import(
					"@notploy/server/services/ingress-routes"
				);
				const result = await syncComposeIngressRoutes(domain.composeId);
				await audit(ctx, {
					action: "update",
					resourceType: "domain",
					resourceId: domain.domainId,
					resourceName: domain.host,
				});
				return result;
			} catch (error) {
				throw new TRPCError({
					code: "BAD_REQUEST",
					message:
						error instanceof Error
							? error.message
							: "Ingress reconciliation failed",
				});
			}
		}),

	validateDomain: withPermission("domain", "read")
		.input(
			z.object({
				domain: z.string(),
				serverId: z.string().optional(),
			}),
		)
		.mutation(async ({ input, ctx }) => {
			if (input.serverId) {
				const server = await findServerById(input.serverId);
				if (server.organizationId !== ctx.session.activeOrganizationId) {
					throw new TRPCError({
						code: "UNAUTHORIZED",
						message: "You are not authorized to access this server",
					});
				}
			}

						let ingressServerId: string | null | undefined = input.serverId;
			if (input.serverId) {
				try {
					const target = await resolveIngressTarget({
						organizationId: ctx.session.activeOrganizationId,
						workloadServerId: input.serverId,
					});
					ingressServerId = target.ingressServerId;
				} catch (error) {
					// Never silently validate DNS against the workload server when an
					// explicit ingress configuration is broken.
					throw new TRPCError({
						code: "BAD_REQUEST",
						message:
							error instanceof Error
								? error.message
								: "Ingress configuration could not be resolved.",
					});
				}
			}
			const expectedIps = await getServerIpCandidates(ingressServerId);
			return validateDomain(input.domain, expectedIps, ingressServerId);
		}),

	diagnoseDomain: protectedProcedure
		.input(apiFindDomain)
		.query(async ({ input, ctx }) => {
			const domain = await findDomainById(input.domainId);
			const serviceId = domain.applicationId || domain.composeId;
			if (serviceId) {
				await checkServicePermissionAndAccess(ctx, serviceId, {
					domain: ["read"],
				});
			} else if (domain.previewDeploymentId) {
				const preview = await findPreviewDeploymentById(
					domain.previewDeploymentId,
				);
				await checkServicePermissionAndAccess(ctx, preview.applicationId, {
					domain: ["read"],
				});
			}

			const serverId = await resolveDomainServerId(domain);
			const organizationIdForIngress = ctx.session.activeOrganizationId;
			let ingressTarget = null as Awaited<
				ReturnType<typeof resolveIngressTarget>
			> | null;
			let ingressResolutionError: string | null = null;
			try {
				ingressTarget = await resolveIngressTarget({
					organizationId: organizationIdForIngress,
					workloadServerId: serverId,
					composeType: domain.composeId
						? (await findComposeById(domain.composeId)).composeType
						: null,
				});
			} catch (error) {
				ingressTarget = null;
				ingressResolutionError =
					error instanceof Error ? error.message : "Ingress resolution failed";
			}
			const ingressServerId = ingressTarget
				? ingressTarget.ingressServerId
				: serverId;
			const tlsOwnerServerId = ingressTarget
				? ingressTarget.tlsOwnerServerId
				: serverId;
			const centralized = ingressTarget
				? isCentralizedIngress(ingressTarget)
				: false;
			const expectedIps = await getServerIpCandidates(ingressServerId ?? undefined);
			const dns = await validateDomain(
				domain.host,
				expectedIps,
				ingressServerId,
			).catch((e) => ({
				isValid: false,
				resolvedAddresses: [] as string[],
				error: e instanceof Error ? e.message : "DNS validation failed",
				cdnProvider: null,
			}));
			const overview = await getTraefikRuntimeOverview(ingressServerId);
			const hostNorm = domain.host.toLowerCase().replace(/\.$/, "");
			const matchingRouters = overview.routers.filter((r) => {
				const rule = (r.rule || "").toLowerCase();
				const hostOk = rule.includes(`host(\`${hostNorm}\`)`);
				const pathOk =
					!domain.path ||
					domain.path === "/" ||
					rule.includes(`pathprefix(\`${domain.path.toLowerCase()}\`)`);
				return hostOk && pathOk;
			});
			const runtimeRouter =
				matchingRouters.find((r) => r.status === "enabled") ||
				matchingRouters[0] ||
				null;
			const lifecycle =
				domain.tlsPlan?.strategy === "native-dns-01"
					? normalizeLifecycle((await nativeStatus(domain.tlsPlan)) as any)
					: null;
			const dnsResolvers = await diagnoseDnsResolvers();
			const organizationId = ctx.session.activeOrganizationId;
			const wildcard = hostNorm.startsWith("*.");
			const domainDns = await diagnoseDomainResolution(
				domain.host,
				ingressServerId,
			).catch(() => null);
			let verificationContext = null;
			if (domain.https && !wildcard) {
				try {
					verificationContext = await buildTlsVerificationContext({
						hostname: domain.host,
						organizationId,
						serverId: ingressServerId,
					});
				} catch {
					/* no authorized context: diagnostics stay fail-closed */
				}
			}
			// Probe only through the typed, authorized verification context. A
			// private address is probed only when the managed server/bindings
			// authorize it; DNS alone never authorizes private probing.
			const tlsProbe = verificationContext
				? await probeTlsEndpoint({
						hostname: domain.host,
						serverId: ingressServerId,
						verificationContext,
						expectedFingerprint: lifecycle?.fingerprint ?? undefined,
					})
				: null;
			const ingressHealth = verificationContext
				? await diagnoseIngressHealth({
						hostname: domain.host,
						organizationId,
						serverId: ingressServerId,
						path: domain.path,
						verificationContext,
						expectedFingerprint: lifecycle?.fingerprint ?? undefined,
					}).catch(() => null)
				: null;
			const issues: string[] = [];
			if (ingressResolutionError)
				issues.push(`Ingress configuration: ${ingressResolutionError}`);
			if (lifecycle?.failureCode ?? lifecycle?.code)
				issues.push((lifecycle?.failureCode ?? lifecycle?.code)!);
			for (const resolver of dnsResolvers) {
				if (resolver.status === "invalid")
					issues.push(
						`DNS configuration: ${resolver.name} — ${resolver.detail ?? "invalid"}.`,
					);
				if (resolver.status === "refused")
					issues.push(`Resolver ${resolver.name} refused the query.`);
				if (resolver.status === "unreachable")
					issues.push(
						`Resolver ${resolver.name} did not answer; certificate strategy may be degraded.`,
					);
			}
			for (const issue of tlsProbe?.issues ?? [])
				issues.push(`TLS runtime: ${issue}`);
			for (const code of ingressHealth?.codes ?? [])
				issues.push(`Ingress health: ${code}.`);
			if (!domain.enabled) issues.push("Domain is disabled in Notploy.");
			if (domain.domainType === "compose")
				issues.push(
					"Compose domain routes are applied on deployment; redeploy after changes.",
				);
			if (domain.tlsPlan?.redeployRequired)
				issues.push(
					"Compose domain TLS labels changed; redeploy the stack to apply them.",
				);
			if (dns && "isValid" in dns && !dns.isValid)
				issues.push(
					(dns as any).error || "DNS does not point to the expected server IP.",
				);
			if (!runtimeRouter)
				issues.push(
					"No matching Traefik router was found in runtime/configuration.",
				);
			if (runtimeRouter?.status === "disabled")
				issues.push(runtimeRouter.error || "Traefik router is disabled.");
			if (domain.https && domain.certificateType === "letsencrypt") {
				const hasResolver = overview.acmeResolvers.some(
					(r) => r.name === "letsencrypt",
				);
				if (
					!hasResolver &&
					(!domain.tlsPlan || domain.tlsPlan.strategy === "traefik-http-01")
				)
					issues.push(
						"Let's Encrypt resolver 'letsencrypt' is not configured on the target Traefik instance.",
					);
				const acmeCert = overview.certificates.find(
					(c) =>
						c.domains.some((d) => hostnameMatchesCertificate(hostNorm, d)) ||
						c.sans.some((d) => hostnameMatchesCertificate(hostNorm, d)),
				);
				if (
					!acmeCert &&
					!domain.tlsPlan?.strategy?.startsWith("native") &&
					!domain.tlsPlan?.strategy?.startsWith("existing")
				)
					issues.push(
						"No ACME certificate was found for this hostname. Check ACME challenge reachability and Traefik logs.",
					);
				if (
					acmeCert &&
					(acmeCert.status === "expired" || acmeCert.status === "expiring")
				)
					issues.push(`Certificate for this host is ${acmeCert.status}.`);
			}
			if (domain.https && !runtimeRouter?.tls && !wildcard)
				issues.push(
					"HTTPS is enabled in Notploy but Traefik router TLS is not active.",
				);
			const strategy =
				domain.tlsPlan?.strategy ??
				(domain.https ? domain.certificateType : "none");
			const acmeConfig = await (async () => {
				try {
					const { resolveAcmeEmail } = await import(
						"@notploy/server/services/acme-config"
					);
					const resolved = await resolveAcmeEmail(
						tlsOwnerServerId,
						undefined,
						organizationId,
					);
					return {
						targetServerId: resolved.targetServerId ?? tlsOwnerServerId,
						scope: resolved.scope ?? (tlsOwnerServerId ? "remote" : "local"),
						state: resolved.state,
						source: resolved.source,
						provenance: resolved.provenance ?? "none",
						inheritedFrom: resolved.inheritedFrom ?? null,
						sources: resolved.sources ?? [],
						message: resolved.message ?? null,
					};
				} catch {
					return null;
				}
			})();
			const presented = tlsProbe?.certificate ?? null;
			const presentedIsDefault = Boolean(presented?.defaultCertificate);
			// Only report the authority actually observed. A legacy or failed probe
			// must never be labelled "Let's Encrypt" just because the requested
			// certificate type is Let's Encrypt.
			const observedCertificateAuthority = presented
				? presentedIsDefault
					? "TRAEFIK DEFAULT CERT (not a CA certificate)"
					: presented.issuer
				: null;
			const configuredCertificateAuthority =
				domain.certificateType === "letsencrypt"
					? "Let's Encrypt"
					: domain.certificateType === "custom"
						? domain.customCertResolver ?? "Custom certificate resolver"
						: null;
			const certificateOperational =
				domain.https && presented
					? tlsProbe?.ok === true && !presentedIsDefault
					: domain.https
						? false
						: null;
			const blockingReason =
				issues[0] ?? lifecycle?.failureCode ?? lifecycle?.code ?? null;
			const certificatePresented = presented
				? {
						subject: presented.subject,
						commonName: presented.commonName,
						issuer: presented.issuer,
						sans: presented.sans,
						notBefore: presented.notBefore,
						notAfter: presented.notAfter,
						fingerprint: presented.fingerprint,
						serialNumber: presented.serialNumber,
						defaultCertificate: presentedIsDefault,
						hostnameValid: presented.hostnameValid,
						trusted: presented.trusted,
					}
				: null;
			const composeIngress = domain.composeId
				? await db.query.compose
						.findFirst({
							where: eq(composeTable.composeId, domain.composeId),
							columns: { ingressStatus: true, ingressError: true },
						})
						.catch(() => null)
				: null;
			return {
				domain,
				acmeConfig,
				ingressRoute:
					composeIngress || ingressTarget
						? {
								status: composeIngress?.ingressStatus ?? "not_applicable",
								error: composeIngress?.ingressError ?? null,
								role: centralized ? "centralized" : "distributed",
								pendingCleanup: Boolean(
									domain.upstreamUrl &&
										composeIngress?.ingressStatus === "pending_cleanup",
								),
							}
						: null,
				certificate: presented,
				certificateType: domain.certificateType,
				configuredCertificateAuthority,
				observedCertificateAuthority,
				certificateAuthority: observedCertificateAuthority,
				certificatePresented,
				certificateOperational,
				tlsDetails: {
					configuredCertificateAuthority,
					observedCertificateAuthority,
					certificateRequested: domain.certificateType,
					certificateInstalled: runtimeRouter?.tls
						? {
								router: runtimeRouter.name ?? null,
								loaded: true,
							}
						: null,
					certificatePresented,
					operational: certificateOperational,
					challengeMethod: domain.tlsPlan?.strategy ?? null,
					targetServerId: acmeConfig?.targetServerId ?? tlsOwnerServerId,
					verificationState: tlsProbe?.state ?? "UNVERIFIED",
					verificationOk: tlsProbe?.ok ?? null,
					trust: tlsProbe?.trust ?? null,
					blockingReason,
					redeployRequired: Boolean(domain.tlsPlan?.redeployRequired),
				},
				serverId,
				ingress: ingressTarget
					? {
							workloadServerId: ingressTarget.workloadServerId,
							ingressServerId: ingressTarget.ingressServerId,
							tlsOwnerServerId: ingressTarget.tlsOwnerServerId,
							ingressMode: ingressTarget.ingressMode,
							centralized,
							transport: ingressTarget.transport,
							privateRoutingAddress:
								ingressTarget.privateRoutingAddress,
						}
					: null,
				dns,
				network: domainDns,
				publicDns: domainDns?.public ?? null,
				privateDns: domainDns?.private ?? null,
				runtime: {
					status: overview.status,
					runtimeAvailable: overview.runtimeAvailable,
					message: overview.message,
				},
				router: runtimeRouter,
				runtimeRouteStatus: runtimeRouter?.status ?? "missing",
				matchingRouters,
				certificates: overview.certificates.filter(
					(c) =>
						c.domains.some((d) => hostnameMatchesCertificate(hostNorm, d)) ||
						c.sans.some((d) => hostnameMatchesCertificate(hostNorm, d)),
				),
				issues,
				dnsResolvers,
				tlsProbe,
				checkedAt: overview.checkedAt,
				lifecycle,
				certificateLifecycle: lifecycle,
				selectedStrategy: strategy,
				strategy,
				certificateIssuanceState: lifecycle?.status ?? null,
				certificateDeploymentState: lifecycle?.lastDeployedAt
					? "DEPLOYED"
					: null,
				certificateTrust: tlsProbe?.trust ?? null,
				expectedFingerprint: lifecycle?.fingerprint ?? null,
				presentedFingerprint: tlsProbe?.certificate?.fingerprint ?? null,
				lastSuccessfulVerification: lifecycle?.lastVerifiedAt ?? null,
				nextRenewal: lifecycle?.nextRenewalAt ?? null,
				nextVerification: lifecycle?.nextVerificationAt ?? null,
				recoveryAttempts: lifecycle?.recoveryAttempts ?? 0,
				authorizedVerificationEndpoint:
					tlsProbe?.address ?? ingressHealth?.authorizedEndpoint ?? null,
				verificationContext: verificationContext
					? {
							hostname: verificationContext.hostname,
							networkContext: verificationContext.networkContext,
							trustPolicy: verificationContext.trustPolicy,
							authorizedIngressAddresses:
								verificationContext.authorizedIngressAddresses,
						}
					: null,
				reconciliation: {
					status: overview.status,
					runtimeAvailable: overview.runtimeAvailable,
					routerStatus:
						ingressHealth?.routerStatus ?? runtimeRouter?.status ?? "missing",
				},
				backendHealth: ingressHealth
					? {
							reachable: ingressHealth.backendReachable,
							serviceStatus: ingressHealth.serviceStatus,
							codes: ingressHealth.codes,
						}
					: null,
				healthCodes: ingressHealth?.codes ?? [],
				acmeResolvers: overview.acmeResolvers.map(
					({ name, emailConfigured, challenge }) => ({
						name,
						emailConfigured,
						challenge,
					}),
				),
				backend: overview.services.find(
					(s) => s.name === runtimeRouter?.service,
				),
			};
		}),
});
