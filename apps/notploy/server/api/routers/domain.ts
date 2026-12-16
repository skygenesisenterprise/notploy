import {
	createDomain,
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
	getWebServerSettings,
	manageDomain,
	removeDomain,
	removeDomainById,
	syncDomainToInternalDns,
	updateDomainById,
	validateDomain,
	getTraefikRuntimeOverview,
	hostnameMatchesCertificate,nativeStatus,
	probeTlsEndpoint,
} from "@notploy/server";
import { checkServicePermissionAndAccess } from "@notploy/server/services/permission";
import { diagnoseDnsResolvers } from "@notploy/server/utils/dns/resolution";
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
}): Promise<string | null> => {
	try {
		if (domain.applicationId) {
			return (await findApplicationById(domain.applicationId)).serverId ?? null;
		}
		if (domain.composeId) {
			return (await findComposeById(domain.composeId)).serverId ?? null;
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
				const targets=[input.applicationId,input.composeId,input.previewDeploymentId].filter(Boolean);
    if(targets.length!==1) throw new TRPCError({code:"BAD_REQUEST",message:"A single domain target is required"});
    const serviceId=input.applicationId || input.composeId || (await findPreviewDeploymentById(input.previewDeploymentId!)).applicationId;
    await checkServicePermissionAndAccess(ctx,serviceId,{domain:["create"]});
    const domain = await createDomain(input);
				await audit(ctx, {
					action: "create",
					resourceType: "domain",
					resourceId: domain.domainId,
					resourceName: domain.host,
				});
				const internalDns = await syncDomainToInternalDns({
					host: domain.host,
					serverId: await resolveDomainServerId(domain),
					organizationId: ctx.session.activeOrganizationId,
				}).catch(() => ({ status: "no-provider" as const }));
				return { ...domain, internalDns };
			} catch (error) {
				throw new TRPCError({
					code: "BAD_REQUEST",
					message:
						error instanceof Error
							? error.message
							: "Error creating the domain",
					cause: error,
				});
			}
		}),
	byApplicationId: protectedProcedure
		.input(apiFindOneApplication)
		.query(async ({ input, ctx }) => {
			await checkServicePermissionAndAccess(ctx, input.applicationId, {
				domain: ["read"],
			});
			return (await findDomainsByApplicationId(input.applicationId)).map(({tlsPlan:_,...row})=>row);
		}),
	byComposeId: protectedProcedure
		.input(apiFindCompose)
		.query(async ({ input, ctx }) => {
			await checkServicePermissionAndAccess(ctx, input.composeId, {
				domain: ["read"],
			});
			return (await findDomainsByComposeId(input.composeId)).map(({tlsPlan:_,...row})=>row);
		}),
	generateDomain: withPermission("domain", "create")
		.input(z.object({ appName: z.string(), serverId: z.string().optional() }))
		.mutation(async ({ input, ctx }) => {
			return generateTraefikMeDomain(
				input.appName,
				ctx.user.ownerId,
				input.serverId,
			);
		}),
	canGenerateTraefikMeDomains: withPermission("domain", "read")
		.input(z.object({ serverId: z.string() }))
		.query(async ({ input }) => {
			if (input.serverId) {
				const server = await findServerById(input.serverId);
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

			const result = await updateDomainById(input.domainId, input);
			const domain = await findDomainById(input.domainId);
			await audit(ctx, {
				action: "update",
				resourceType: "domain",
				resourceId: domain.domainId,
				resourceName: domain.host,
			});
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
			const internalDns = await syncDomainToInternalDns({
				host: domain.host,
				serverId: await resolveDomainServerId(domain),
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

			const result = await updateDomainById(input.domainId, {
				enabled: !currentDomain.enabled,
			});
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

			return result;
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

			const expectedIps = await getServerIpCandidates(input.serverId);
			return validateDomain(input.domain, expectedIps,input.serverId);
		}),

	diagnoseDomain: protectedProcedure
		.input(apiFindDomain)
		.query(async ({ input, ctx }) => {
			const domain = await findDomainById(input.domainId);
			const serviceId = domain.applicationId || domain.composeId;
			if (serviceId) {
				await checkServicePermissionAndAccess(ctx, serviceId, { domain: ["read"] });
			} else if (domain.previewDeploymentId) {
				const preview = await findPreviewDeploymentById(domain.previewDeploymentId);
				await checkServicePermissionAndAccess(ctx, preview.applicationId, { domain: ["read"] });
			}

			const serverId = await resolveDomainServerId(domain);
			const expectedIps = await getServerIpCandidates(serverId ?? undefined);
			const dns = await validateDomain(domain.host, expectedIps,serverId).catch((e) => ({
				isValid: false,
				resolvedAddresses: [] as string[],
				error: e instanceof Error ? e.message : "DNS validation failed",
				cdnProvider: null,
			}));
			const overview = await getTraefikRuntimeOverview(serverId);
			const hostNorm = domain.host.toLowerCase();
			const matchingRouters = overview.routers.filter((r) => {
				const rule = (r.rule || "").toLowerCase();
				const hostOk = rule.includes(`host(\`${hostNorm}\`)`);
				const pathOk = !domain.path || domain.path === "/" || rule.includes(`pathprefix(\`${domain.path.toLowerCase()}\`)`);
				return hostOk && pathOk;
			});
			const runtimeRouter = matchingRouters.find((r) => r.status === "enabled") || matchingRouters[0] || null;
			const lifecycle=domain.tlsPlan?.strategy==="native-dns-01" ? await nativeStatus(domain.tlsPlan) : null;
			const dnsResolvers = await diagnoseDnsResolvers();
			// Only public hosts can be probed from the control plane: probing a
			// private address here would be an SSRF vector. Wildcards have no
			// single endpoint to handshake with.
			const tlsProbe = domain.https && getDomainRequirements(domain.host).allowsPublicAcme &&
				!hostNorm.startsWith("*.")
				? await probeTlsEndpoint({
					hostname: domain.host,
					serverId,
					allowUntrustedChain: process.env.NOTPLOY_ACME_STAGING === "true",
				})
				: null;
			const issues: string[] = [];
			if(lifecycle?.code) issues.push(lifecycle.code);
			for (const resolver of dnsResolvers) {
				if (resolver.status === "invalid") issues.push(`DNS configuration: ${resolver.name} — ${resolver.detail ?? "invalid"}.`);
				if (resolver.status === "unreachable") issues.push(`Resolver ${resolver.name} did not answer; certificate strategy may be degraded.`);
			}
			for (const issue of tlsProbe?.issues ?? []) issues.push(`TLS runtime: ${issue}`);
			if (!domain.enabled) issues.push("Domain is disabled in Notploy.");
			if (domain.domainType === "compose") issues.push("Compose domain routes are applied on deployment; redeploy after changes.");
			if (dns && "isValid" in dns && !dns.isValid) issues.push((dns as any).error || "DNS does not point to the expected server IP.");
			if (!runtimeRouter) issues.push("No matching Traefik router was found in runtime/configuration.");
			if (runtimeRouter?.status === "disabled") issues.push(runtimeRouter.error || "Traefik router is disabled.");
			if (domain.https && domain.certificateType === "letsencrypt") {
				const hasResolver = overview.acmeResolvers.some((r) => r.name === "letsencrypt");
				if (!hasResolver && (!domain.tlsPlan || domain.tlsPlan.strategy==="traefik-http-01")) issues.push("Let's Encrypt resolver 'letsencrypt' is not configured on the target Traefik instance.");
				const acmeCert = overview.certificates.find((c) => c.domains.some((d) => hostnameMatchesCertificate(hostNorm,d)) || c.sans.some((d) => hostnameMatchesCertificate(hostNorm,d)));
				if (!acmeCert) issues.push("No ACME certificate was found for this hostname. Check ACME challenge reachability and Traefik logs.");
				if (acmeCert && (acmeCert.status === "expired" || acmeCert.status === "expiring")) issues.push(`Certificate for this host is ${acmeCert.status}.`);
			}
			if (domain.https && !runtimeRouter?.tls) issues.push("HTTPS is enabled in Notploy but Traefik router TLS is not active.");
			return {
				domain,
				serverId,
				dns,
				runtime: {
					status: overview.status,
					runtimeAvailable: overview.runtimeAvailable,
					message: overview.message,
				},
				router: runtimeRouter,
				matchingRouters,
				certificates: overview.certificates.filter((c) => c.domains.some((d) => hostnameMatchesCertificate(hostNorm,d)) || c.sans.some((d) => hostnameMatchesCertificate(hostNorm,d))),
				issues,
				dnsResolvers,
				tlsProbe,
				checkedAt: overview.checkedAt,
    lifecycle, strategy:domain.tlsPlan?.strategy ?? (domain.https?domain.certificateType:"none"),
    acmeResolvers:overview.acmeResolvers.map(({name,emailConfigured,challenge})=>({name,emailConfigured,challenge})),
    backend:overview.services.find(s=>s.name===runtimeRouter?.service),
			};
		}),
});
