import { getDomainRequirements } from "../domain-scope";
import { isGlobalAddress, temporary, type DomainNetworkContext } from "../dns/resolution";

export type TlsRenewalOwner = "native-acme" | "traefik-acme" | "custom" | "manual";

// Explicit null is the main instance. Only an absent field means distributed.
export const tlsOwner = (plan: Pick<TlsPlan, "serverId" | "ingressServerId">) =>
	plan.ingressServerId === undefined ? plan.serverId : plan.ingressServerId;

export interface TlsPlan {
	strategy: "native-dns-01" | "existing-certificate" | "traefik-http-01";
	organizationId: string;
	serverId: string|null;
	/** Effective ingress server that owns public routing and TLS termination. */
	ingressServerId?: string|null;
	hostname: string;
	/** Exactly one mechanism owns renewal for this certificate. */
	renewalOwner?: TlsRenewalOwner;
	certificateId?: string | null;
	certificatePath?: string | null;
	/** Routes whose labels/config changed and need an explicit redeploy. */
	redeployRequired?: boolean;
	/**
	 * Durable record of a controlled ownership transfer (HTTP-01 Traefik ->
	 * native DNS-01) with rollback information. Kept in the plan JSON so the
	 * transition is recoverable after process interruption and never oscillates.
	 */
	ownershipTransition?: {
		from: "traefik-acme" | "manual";
		to: "native-acme";
		authorizedAt: number;
		reason: string;
		previous: {
			strategy: TlsPlan["strategy"];
			renewalOwner?: TlsRenewalOwner;
			certificateId?: string | null;
			certificatePath?: string | null;
		};
	};
	/** Explicit actionable blocked state when recovery cannot proceed safely. */
	recoveryBlockedCode?: string | null;
}

export interface RouteTls {
	host?: string|null;
	https?: boolean;
	certificateType?: string|null;
	customCertResolver?: string|null;
	tlsPlan?: TlsPlan|null;
}

export function routerTls(route: RouteTls): {certResolver?: string} {
	if (route.certificateType === "custom" && route.customCertResolver &&
		route.tlsPlan?.strategy !== "existing-certificate") return {certResolver: route.customCertResolver};
	if (route.certificateType === "letsencrypt" && getDomainRequirements(route.host ?? "").allowsPublicAcme &&
		!route.host?.startsWith("*.") &&
		(!route.tlsPlan || route.tlsPlan.strategy === "traefik-http-01" ||
			route.tlsPlan.renewalOwner === "traefik-acme") &&
		route.tlsPlan?.renewalOwner !== "native-acme") {
		// A Traefik-owned certificate keeps its resolver even when the plan is
		// `existing-certificate`, so Traefik can renew it and reload it.
		return {certResolver:"letsencrypt"};
	}
	return {};
}

export type ChallengeSituation =
	| "WILDCARD"
	| "HTTP_CHALLENGE_UNAVAILABLE"
	| "DNS_SERVER_FAILURE"
	| "TEMPORARY_DNS_FAILURE"
	| "PRIVATE_ONLY_DOMAIN"
	| "NO_PUBLIC_ADDRESS_RECORDS"
	| "UNRESOLVED_HOSTNAME"
	| "UNVERIFIED_PUBLIC_VIEW"
	| "HTTP_01_READY"
	| "DNS_01_REQUIRED";

export interface ChallengeDiagnosis {
	situation: ChallengeSituation;
	reason: string;
	recommended: "native-dns-01" | "traefik-http-01" | "blocked";
	errorCode?: string;
}

/**
 * Classify why a challenge strategy is selected. Keeps private-only domains,
 * missing records, temporary failures, protocol failures and missing provider
 * capability distinct so callers can report an actionable reason.
 */
export function diagnoseChallenge(
	context: DomainNetworkContext,
	http: "compatible" | "unavailable" | "unknown",
	hasPublicView: boolean,
): ChallengeDiagnosis {
	if (!context.publicCertificateEligible)
		return { situation: "PRIVATE_ONLY_DOMAIN", reason: "The hostname is not eligible for a public certificate.", recommended: "blocked", errorCode: "PUBLIC_CERTIFICATE_INELIGIBLE" };
	if (context.hostname.startsWith("*."))
		return { situation: "WILDCARD", reason: "Wildcard certificates require DNS-01.", recommended: "native-dns-01" };
	if (http === "unavailable")
		return { situation: "HTTP_CHALLENGE_UNAVAILABLE", reason: "HTTP-01 is unavailable or disabled for this route.", recommended: "native-dns-01" };
	if (hasPublicView && (temporary(context.publicDns.status) || context.publicDns.families?.some(temporary))) {
		const serverFailure = context.publicDns.status === "SERVFAIL" || context.publicDns.status === "REFUSED";
		return {
			situation: serverFailure ? "DNS_SERVER_FAILURE" : "TEMPORARY_DNS_FAILURE",
			reason: serverFailure
				? `The public DNS server failed or refused the query (${context.publicDns.status}).`
				: `The public DNS lookup failed temporarily (${context.publicDns.status}).`,
			recommended: "blocked",
			errorCode: serverFailure ? "DNS_LOOKUP_FAILED:DNS_SERVER_FAILURE" : "DNS_LOOKUP_FAILED:DNS_TEMPORARY_FAILURE",
		};
	}
	const addresses = hasPublicView ? context.publicDns.addresses : context.privateDns.addresses;
	if (!addresses.length) {
		const negativeStatus = context.publicDns.status === "NXDOMAIN" || context.publicDns.status === "NODATA";
		if (!hasPublicView && temporary(context.privateDns.status)) {
			return {
				situation: "TEMPORARY_DNS_FAILURE",
				reason: `The private/local DNS lookup failed (${context.privateDns.status}); no public address could be confirmed.`,
				recommended: "native-dns-01",
			};
		}
		if (negativeStatus)
			return {
				situation: "NO_PUBLIC_ADDRESS_RECORDS",
				reason: `The hostname has no public A/AAAA record (${context.publicDns.status}); DNS-01 is required until an address exists.`,
				recommended: "native-dns-01",
			};
		return {
			situation: hasPublicView ? "UNRESOLVED_HOSTNAME" : "NO_PUBLIC_ADDRESS_RECORDS",
			reason: "No address resolved in the available DNS views; HTTP-01 reachability is unproven.",
			recommended: "native-dns-01",
		};
	}
	if (addresses.some((ip) => !isGlobalAddress(ip))) {
		return {
			situation: "PRIVATE_ONLY_DOMAIN",
			reason: "The domain resolves only to private addresses; use DNS-01 for a public certificate.",
			recommended: "native-dns-01",
		};
	}
	// A public address with unknown/eligible HTTP-01 capability gets a
	// controlled HTTP-01 attempt. An unset NOTPLOY_HTTP01 value is not proof
	// that HTTP-01 is unavailable, and must not require a DNS provider.
	if (!hasPublicView && context.publicDnsSource === "SYSTEM") {
		return {
			situation: "UNVERIFIED_PUBLIC_VIEW",
			reason: "Only the unverified system resolver view is available; a public address exists, so a controlled HTTP-01 attempt is selected unless HTTP-01 is explicitly disabled.",
			recommended: "traefik-http-01",
		};
	}
	return {
		situation: "HTTP_01_READY",
		reason: "A public address is available and HTTP-01 can be used.",
		recommended: "traefik-http-01",
	};
}

export function selectChallenge(
	context: DomainNetworkContext,
	http: "compatible" | "unavailable" | "unknown",
	hasPublicView: boolean,
): "native-dns-01" | "traefik-http-01" {
	const diagnosis = diagnoseChallenge(context, http, hasPublicView);
	if (diagnosis.recommended === "blocked")
		throw new Error(diagnosis.errorCode ?? "DNS_LOOKUP_FAILED");
	return diagnosis.recommended;
}

export function hostRule(host:string){
 if(!host.startsWith("*.")) return `Host(\`${host}\`)`;
 const suffix=host.slice(2).replaceAll(".","\\.");
 return `HostRegexp(\`^[^.]+\\.${suffix}$\`)`;
}
