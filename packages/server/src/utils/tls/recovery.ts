/**
 * Pure recovery and ownership-transition policy for certificate management.
 *
 * Recovery requirements produced by `assessTraefikCertificate` are consumed
 * here and mapped to an operational action or an explicit blocked state. A
 * diagnostic classification alone never repairs a route and a missing or
 * unreadable certificate store is never treated as proof that no owner exists.
 */
export type RecoveryValidity =
	| "valid"
	| "expired"
	| "not-yet-valid"
	| "invalid"
	| "unknown";

export type RecoveryRuntimePresentation = "verified" | "failed" | "unverified";

export type RecoveryRenewalCapability =
	| "traefik-http-01"
	| "traefik-dns-01"
	| "traefik-tls-01"
	| "unavailable";

export interface RecoveryAssessment {
	ownership: "traefik-acme" | "none";
	presence: "present" | "absent" | "unreadable";
	validity: RecoveryValidity;
	runtimePresentation: RecoveryRuntimePresentation;
	renewalCapability: RecoveryRenewalCapability;
	renewalDue?: boolean;
	recoveryRequirements?: string[];
	issues?: string[];
}

export type RecoveryAction =
	| "NO_ACTION"
	| "VERIFY_RUNTIME"
	| "REINSTALL_CERTIFICATE"
	| "TRIGGER_OWNER_RENEWAL"
	| "WAIT_FOR_VALIDITY"
	| "REQUEST_CERTIFICATE"
	| "BLOCKED";

export interface RecoveryDecision {
	action: RecoveryAction;
	requirements: string[];
	blockedCode: string | null;
	/** True when an active runtime verification/reinstallation is required. */
	repairRoute: boolean;
	/** True when an authorized owner must renew the certificate. */
	renewalDue: boolean;
}

const requirementsFor = (assessment: RecoveryAssessment): string[] => {
	if (assessment.recoveryRequirements?.length)
		return [...assessment.recoveryRequirements];
	const requirements: string[] = [];
	if (assessment.validity === "expired") requirements.push("RENEW_CERTIFICATE");
	if (assessment.validity === "not-yet-valid")
		requirements.push("WAIT_FOR_VALIDITY");
	if (assessment.validity === "invalid")
		requirements.push("REINSTALL_OR_RENEW_CERTIFICATE");
	if (assessment.validity === "unknown")
		requirements.push("VERIFY_CERTIFICATE");
	if (assessment.runtimePresentation !== "verified")
		requirements.push("VERIFY_RUNTIME");
	if (
		assessment.validity !== "valid" &&
		assessment.renewalCapability === "unavailable"
	)
		requirements.push("AUTHORIZE_RENEWAL_METHOD");
	return requirements;
};

/**
 * Map a certificate assessment to exactly one operational action. The action
 * is conservative: a valid stored certificate is reinstalled/reloaded before
 * any reissuance is considered, an unreadable store is blocked, and a missing
 * renewal capability is surfaced as an actionable blocked state.
 */
export function planCertificateRecovery(
	assessment: RecoveryAssessment,
): RecoveryDecision {
	const requirements = requirementsFor(assessment);
	const base = {
		requirements,
		blockedCode: null as string | null,
		repairRoute: false,
		renewalDue: assessment.renewalDue ?? false,
	};
	if (assessment.presence === "unreadable")
		return { ...base, action: "BLOCKED", blockedCode: "TRAEFIK_STORAGE_UNREADABLE" };
	if (assessment.ownership === "none") {
		if (assessment.presence === "absent")
			return { ...base, action: "REQUEST_CERTIFICATE", renewalDue: true };
		return { ...base, action: "BLOCKED", blockedCode: "TRAEFIK_OWNERSHIP_UNRESOLVED" };
	}
	if (assessment.validity === "not-yet-valid")
		return { ...base, action: "WAIT_FOR_VALIDITY" };
	if (assessment.validity === "valid") {
		if (assessment.runtimePresentation !== "verified")
			return { ...base, action: "REINSTALL_CERTIFICATE", repairRoute: true };
		if (assessment.renewalDue && assessment.renewalCapability === "unavailable")
			return { ...base, action: "BLOCKED", blockedCode: "RENEWAL_METHOD_UNAVAILABLE" };
		if (assessment.renewalDue)
			return { ...base, action: "TRIGGER_OWNER_RENEWAL", renewalDue: true };
		return { ...base, action: "NO_ACTION" };
	}
	// Expired, invalid or unknown stored certificate.
	if (assessment.runtimePresentation === "failed")
		return {
			...base,
			action: assessment.renewalCapability === "unavailable"
				? "BLOCKED"
				: "REINSTALL_CERTIFICATE",
			repairRoute: true,
			blockedCode:
				assessment.renewalCapability === "unavailable"
					? "RENEWAL_METHOD_UNAVAILABLE"
					: null,
		};
	if (assessment.renewalCapability === "unavailable")
		return { ...base, action: "BLOCKED", blockedCode: "RENEWAL_METHOD_UNAVAILABLE" };
	if (assessment.validity === "unknown")
		return { ...base, action: "VERIFY_RUNTIME", repairRoute: true };
	return { ...base, action: "TRIGGER_OWNER_RENEWAL", renewalDue: true };
}

export interface OwnershipTransitionInput {
	validity: RecoveryValidity;
	renewalDue: boolean;
	renewalCapability: RecoveryRenewalCapability;
	/** HTTP-01 is explicitly disabled/unavailable or persistently failed. */
	httpUnavailable: boolean;
	dnsProviderAvailable: boolean;
	policyEnabled: boolean;
	presence: RecoveryAssessment["presence"];
	ownership: RecoveryAssessment["ownership"];
}

export interface OwnershipTransitionDecision {
	allowed: boolean;
	reason: string;
	code: string | null;
}

/**
 * Controlled HTTP-01 -> DNS-01 ownership transition gate.
 *
 * A transition is allowed only when the current owner is known, the existing
 * certificate is not safely valid, HTTP-01 is no longer a viable method, an
 * authorized DNS challenge provider is available, and the deployment policy
 * permits it. A single DNS timeout or temporary failure is never passed as
 * `httpUnavailable`; callers must supply explicit unavailability or persistent
 * authorization failure evidence.
 */
export function canTransitionCertificateOwnership(
	input: OwnershipTransitionInput,
): OwnershipTransitionDecision {
	const deny = (code: string, reason: string): OwnershipTransitionDecision => ({
		allowed: false,
		code,
		reason,
	});
	if (!input.policyEnabled)
		return deny(
			"OWNERSHIP_TRANSITION_DISABLED",
			"Ownership transition is disabled by policy.",
		);
	if (input.presence === "unreadable")
		return deny(
			"TRAEFIK_STORAGE_UNREADABLE",
			"Traefik ACME storage is unreadable; ownership cannot be transferred safely.",
		);
	if (input.ownership !== "traefik-acme")
		return deny(
			"TRAEFIK_OWNERSHIP_NOT_FOUND",
			"No Traefik ACME ownership was found for this hostname.",
		);
	if (input.renewalCapability === "traefik-dns-01")
		return deny(
			"TRAEFIK_DNS_RENEWAL_AVAILABLE",
			"Traefik already owns a compatible DNS-01 resolver; reuse it instead of transitioning.",
		);
	if (input.validity === "valid" && !input.renewalDue)
		return deny(
			"CERTIFICATE_STILL_VALID",
			"The existing certificate is still valid; preserve it and its current owner.",
		);
	if (!input.httpUnavailable)
		return deny(
			"HTTP01_STILL_VIABLE",
			"HTTP-01 is not proven unusable; do not migrate on a temporary failure.",
		);
	if (!input.dnsProviderAvailable)
		return deny(
			"DNS_CHALLENGE_PROVIDER_REQUIRED",
			"No authorized DNS challenge provider is available for the target zone.",
		);
	return {
		allowed: true,
		code: "OWNERSHIP_TRANSITION_ALLOWED",
		reason:
			"Existing certificate requires renewal, HTTP-01 is unusable, and an authorized DNS provider is available.",
	};
}

const secondsUntil = (iso: string | null | undefined, now: number) =>
	iso ? (Date.parse(iso) - now) / 1000 : null;

/**
 * Certificates in this window are still served but due for renewal now. The
 * window matches the renewal schedule used by the native ACME lifecycle.
 */
export function isRenewalDue(
	notAfter: string | null | undefined,
	notBefore: string | null | undefined,
	now = Date.now(),
): boolean {
	const expiresIn = secondsUntil(notAfter, now);
	if (expiresIn === null) return false;
	if (expiresIn <= 0) return true;
	const lifetime = notBefore && notAfter
		? Math.max(0, (Date.parse(notAfter) - Date.parse(notBefore)) / 1000)
		: 90 * 86400;
	const threshold = Math.min(30 * 86400, lifetime / 3);
	return expiresIn <= threshold;
}
