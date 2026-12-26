import { getStaticConfig, getTraefikAcmeResolvers, readAcmeCertificates } from "./traefik-runtime";
import type { TraefikCertificateInventoryItem } from "./traefik-runtime";
import { hostnameMatchesCertificate } from "../utils/tls/certificate";

/**
 * Certificate ownership is separate from certificate health. An entry in the
 * Traefik ACME inventory proves who owns renewal, not that HTTPS is working:
 * the stored certificate may be expired, unparsable, not loaded, or replaced at
 * runtime by the Traefik default certificate.
 */
export type CertificateOwnership = "traefik-acme" | "none";
export type CertificatePresence = "present" | "absent" | "unreadable";
export type CertificateValidity =
	| "valid"
	| "expired"
	| "not-yet-valid"
	| "invalid"
	| "unknown";
export type CertificateInstallation = "installed" | "not-installed" | "unknown";
export type CertificateRuntimePresentation = "verified" | "failed" | "unverified";
export type CertificateRenewalCapability =
	| "traefik-http-01"
	| "traefik-dns-01"
	| "traefik-tls-01"
	| "unavailable";

export interface CertificateAssessment {
	ownership: CertificateOwnership;
	presence: CertificatePresence;
	validity: CertificateValidity;
	installation: CertificateInstallation;
	runtimePresentation: CertificateRuntimePresentation;
	renewalCapability: CertificateRenewalCapability;
	recoveryRequirements: string[];
	resolver: string | null;
	domains: string[];
	notBefore: string | null;
	notAfter: string | null;
	issues: string[];
}

const renewalCapabilityFor = (
	challenge: "http" | "tls" | "dns" | "unknown",
): CertificateRenewalCapability => {
	if (challenge === "http") return "traefik-http-01";
	if (challenge === "dns") return "traefik-dns-01";
	if (challenge === "tls") return "traefik-tls-01";
	return "unavailable";
};

const validityFor = (
	entry: TraefikCertificateInventoryItem,
): CertificateValidity => {
	if (entry.invalidReason) return "invalid";
	if (entry.status === "valid" || entry.status === "expiring") return "valid";
	if (entry.status === "expired") return "expired";
	if (entry.status === "pending") return "not-yet-valid";
	return "unknown";
};

const recoveryFor = (params: {
	validity: CertificateValidity;
	runtimePresentation: CertificateRuntimePresentation;
	renewalCapability: CertificateRenewalCapability;
}): string[] => {
	const recovery: string[] = [];
	if (params.validity === "expired") recovery.push("RENEW_CERTIFICATE");
	if (params.validity === "not-yet-valid") recovery.push("WAIT_FOR_VALIDITY");
	if (params.validity === "invalid") recovery.push("REINSTALL_OR_RENEW_CERTIFICATE");
	if (params.validity === "unknown") recovery.push("VERIFY_CERTIFICATE");
	if (params.runtimePresentation !== "verified") recovery.push("VERIFY_RUNTIME");
	if (
		params.validity !== "valid" &&
		params.renewalCapability === "unavailable"
	)
		recovery.push("AUTHORIZE_RENEWAL_METHOD");
	return recovery;
};

const emptyAssessment = (
	presence: CertificatePresence,
	issues: string[],
): CertificateAssessment => ({
	ownership: "none",
	presence,
	validity: "unknown",
	installation: "unknown",
	runtimePresentation: "unverified",
	renewalCapability: "unavailable",
	recoveryRequirements: ["VERIFY_RUNTIME"],
			resolver: null,
		domains: [],
		notBefore: null,
		notAfter: null,
		issues,
});

/**
 * Assess the Traefik-managed certificate matching a hostname. Ownership is
 * reported even for expired, invalid or unloaded entries so Notploy never
 * starts a competing native ACME order. Runtime presentation is supplied by
 * the caller (from an active TLS probe) and never inferred from inventory.
 */
export async function assessTraefikCertificate(params: {
	serverId: string | null;
	hostname: string;
	runtimePresentation?: CertificateRuntimePresentation;
	now?: number;
}): Promise<CertificateAssessment> {
	const now = params.now ?? Date.now();
	const hostname = params.hostname.trim().toLowerCase().replace(/\.$/, "");
	const { config, parseError } = await getStaticConfig(params.serverId);
	if (parseError || !config)
		return emptyAssessment(parseError ? "unreadable" : "absent", [
			parseError ? "TRAEFIK_CONFIGURATION_INVALID" : "TRAEFIK_CONFIGURATION_ABSENT",
		]);
	const resolvers = getTraefikAcmeResolvers(config);
	const inventory = await readAcmeCertificates(params.serverId, resolvers);
	const matches = inventory.certificates.filter((entry) =>
		[...entry.domains, ...entry.sans].some((name) =>
			hostnameMatchesCertificate(hostname, name),
		),
	);
	if (!matches.length) {
		const unreadable = inventory.errors.some(
			(error) =>
				error.severity !== "info" &&
				/unreadable|not valid JSON/i.test(error.message),
		);
		return emptyAssessment(unreadable ? "unreadable" : "absent", [
			"NO_TRAEFIK_MANAGED_CERTIFICATE",
		]);
	}
	const rank = (entry: TraefikCertificateInventoryItem) => {
		const validity = validityFor(entry);
		if (validity === "valid") return 0;
		if (validity === "not-yet-valid") return 1;
		if (validity === "expired") return 2;
		if (validity === "invalid") return 3;
		return 4;
	};
	const chosen = [...matches].sort((a, b) => rank(a) - rank(b))[0]!;
	const validity = validityFor(chosen);
	const resolver = resolvers.find(
		(candidate) => candidate.name === chosen.resolver,
	);
	const renewalCapability = renewalCapabilityFor(
		resolver?.challenge ?? "unknown",
	);
	const runtimePresentation = params.runtimePresentation ?? "unverified";
	const installation: CertificateInstallation =
		runtimePresentation === "verified"
			? "installed"
			: runtimePresentation === "failed"
				? "not-installed"
				: "unknown";
	const issues: string[] = [];
	if (validity === "expired") issues.push("CERTIFICATE_EXPIRED");
	if (validity === "not-yet-valid") issues.push("CERTIFICATE_NOT_YET_VALID");
	if (validity === "invalid")
		issues.push(chosen.invalidReason ?? "CERTIFICATE_INVALID");
	if (runtimePresentation === "failed") issues.push("RUNTIME_PRESENTATION_FAILED");
	if (runtimePresentation === "unverified") issues.push("RUNTIME_NOT_VERIFIED");
	if (chosen.notAfter && Date.parse(chosen.notAfter) <= now)
		if (!issues.includes("CERTIFICATE_EXPIRED")) issues.push("CERTIFICATE_EXPIRED");
	if (renewalCapability === "unavailable")
		issues.push("RENEWAL_METHOD_UNAVAILABLE");
	return {
		ownership: "traefik-acme",
		presence: "present",
		validity,
		installation,
		runtimePresentation,
		renewalCapability,
		recoveryRequirements: recoveryFor({
			validity,
			runtimePresentation,
			renewalCapability,
		}),
		resolver: chosen.resolver ?? null,
		domains: chosen.domains,
		notBefore: chosen.notBefore ?? null,
		notAfter: chosen.notAfter ?? null,
		issues,
	};
}
