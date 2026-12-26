import { parseCertificate } from "../utils/tls/certificate";
import {
	probeTlsEndpoint,
	type TlsProbeResult,
} from "../utils/tls/runtime-probe";
import { buildTlsVerificationContext } from "./tls-verification";

export type CertificateRuntimeStatus = "VERIFIED" | "FAILED" | "UNVERIFIED";

export interface CertificateRuntimeObservation {
	status: CertificateRuntimeStatus;
	verified: boolean;
	/** Time of the runtime observation; null when no probe was attempted. */
	checkedAt: string | null;
	expiresAt: string | null;
	stale: boolean;
	endpoint: string | null;
	networkContext: string | null;
	trustPolicy: string | null;
	fingerprint: string | null;
	presentedFingerprint: string | null;
	trust: {
		trusted: boolean;
		hostnameValid: boolean;
		validityValid: boolean;
		chainValid: boolean;
		stagingAccepted: boolean;
	} | null;
	issueCode: string | null;
	issues: string[];
	remediation: string | null;
	source: "runtime-probe" | "cache" | "none";
}

interface CacheEntry {
	observation: CertificateRuntimeObservation;
	checkedAtMs: number;
}

const cache = new Map<string, CacheEntry>();

const ttlMs = () => {
	const configured = Number(process.env.NOTPLOY_CERTIFICATE_VERIFY_TTL_MS);
	return Number.isFinite(configured) && configured >= 1000
		? configured
		: 60_000;
};

/**
 * A verification observation is only usable for a bounded interval. It is
 * never allowed to stay ACTIVE indefinitely.
 */
export const maxVerificationAgeMs = () => Math.max(ttlMs() * 5, 5 * 60_000);

export const clearCertificateRuntimeCache = () => cache.clear();

const remediationFor = (code: string | null): string | null => {
	if (!code) return null;
	if (code === "TRAEFIK_DEFAULT_CERT" || code === "DEFAULT_CERTIFICATE_SERVED")
		return "Traefik is serving its default certificate. Confirm the router TLS configuration and redeploy or reconcile the route so the managed certificate is loaded.";
	if (code === "CERTIFICATE_NOT_SERVED" || code === "CERTIFICATE_MISSING")
		return "The certificate is stored but not served. Reinstall the existing certificate and verify the Traefik file provider.";
	if (code === "CERTIFICATE_FINGERPRINT_MISMATCH")
		return "A different certificate is served than the one stored. Redeploy the stored certificate or confirm an authorized replacement.";
	if (code === "CERTIFICATE_NOT_TRUSTED")
		return "The served chain is not trusted. Check the issuer chain and the configured trust policy.";
	if (code === "CERTIFICATE_HOSTNAME_MISMATCH")
		return "The served certificate does not cover this hostname. Issue or install a certificate for the missing subject alternative name.";
	if (code === "CERTIFICATE_OUTSIDE_VALIDITY_WINDOW" || code === "CERTIFICATE_EXPIRED")
		return "The certificate is expired or not yet valid. Renew or reinstall it before using HTTPS.";
	if (code === "NO_AUTHORIZED_INGRESS_ENDPOINT")
		return "No authorized ingress endpoint is reachable. Verify the managed server address and ingress allow-list.";
	if (code === "TLS_TIMEOUT" || code === "TLS_CLOSED_BEFORE_HANDSHAKE")
		return "The TLS handshake did not complete. Check that Traefik is running and listening on the expected entrypoint.";
	if (code === "WILDCARD_PROBE_HOST_REQUIRED")
		return "A wildcard certificate has no concrete hostname to probe. Add an enabled domain covered by this certificate so runtime verification can run.";
	return "Review the reported verification issue and re-run certificate reconciliation.";
};

export const unverifiedObservation = (
	issueCode: string | null = "NOT_VERIFIED",
	checkedAt: string | null = null,
): CertificateRuntimeObservation => ({
	status: "UNVERIFIED",
	verified: false,
	checkedAt,
	expiresAt: null,
	stale: false,
	endpoint: null,
	networkContext: null,
	trustPolicy: null,
	fingerprint: null,
	presentedFingerprint: null,
	trust: null,
	issueCode,
	issues: issueCode ? [issueCode] : [],
	remediation: remediationFor(issueCode),
	source: "none",
});

const toObservation = (
	probe: TlsProbeResult,
	checkedAt: string,
): CertificateRuntimeObservation => {
	const verified = probe.ok && !probe.certificate?.defaultCertificate;
	const issueCode = verified ? null : (probe.issues[0] ?? "CERTIFICATE_NOT_SERVED");
	return {
		status: verified ? "VERIFIED" : "FAILED",
		verified,
		checkedAt,
		expiresAt: probe.certificate?.notAfter ?? null,
		stale: false,
		endpoint: probe.address,
		networkContext: probe.networkContext ?? null,
		trustPolicy: probe.trustPolicy ?? null,
		fingerprint: probe.certificate?.fingerprint ?? null,
		presentedFingerprint: probe.certificate?.fingerprint ?? null,
		trust: probe.trust
			? {
					trusted: probe.trust.trusted,
					hostnameValid: probe.trust.hostnameValid,
					validityValid: probe.trust.validityValid,
					chainValid: probe.trust.chainValid,
					stagingAccepted: probe.trust.stagingAccepted,
				}
			: null,
		issueCode,
		issues: probe.issues,
		remediation: remediationFor(issueCode),
		source: "runtime-probe",
	};
};

/** Pick a concrete hostname to use as SNI for the certificate. Wildcards are skipped. */
export const probeHostnameForCertificate = (certificateData: string): string | null => {
	try {
		const parsed = parseCertificate(certificateData);
		const concrete = parsed.hostnames.find((name) => !name.startsWith("*."));
		if (concrete) return concrete;
	} catch {
		return null;
	}
	return null;
};

export async function observeCertificateRuntime(params: {
	certificateId: string;
	organizationId: string;
	serverId?: string | null;
	certificateData: string;
	now?: number;
}): Promise<CertificateRuntimeObservation> {
	const now = params.now ?? Date.now();
	const hostname = probeHostnameForCertificate(params.certificateData);
	if (!hostname) {
		return unverifiedObservation("WILDCARD_PROBE_HOST_REQUIRED", null);
	}
	const cacheKey = `${params.certificateId}:${params.organizationId}:${params.serverId ?? "local"}:${hostname}`;
	const cached = cache.get(cacheKey);
	if (cached && now - cached.checkedAtMs < ttlMs()) {
		return { ...cached.observation, stale: false, source: "cache" };
	}
	let checkedAt = new Date(now).toISOString();
	try {
		const context = await buildTlsVerificationContext({
			hostname,
			organizationId: params.organizationId,
			serverId: params.serverId ?? null,
		});
		const probe = await probeTlsEndpoint({
			hostname,
			serverId: params.serverId,
			verificationContext: context,
			expectedCertificatePem: params.certificateData,
			timeoutMs: 4000,
		});
		checkedAt = probe.checkedAt || checkedAt;
		const observation = toObservation(probe, checkedAt);
		cache.set(cacheKey, {
			observation,
			checkedAtMs: Date.parse(checkedAt) || now,
		});
		return observation;
	} catch (error) {
		const code =
			error instanceof Error && /^[A-Z][A-Z0-9_]{3,}$/.test(error.message)
				? error.message
				: "TLS_PROBE_FAILED";
		const observation: CertificateRuntimeObservation = {
			...unverifiedObservation(code, checkedAt),
			status: "FAILED",
			source: "runtime-probe",
		};
		cache.set(cacheKey, { observation, checkedAtMs: now });
		return observation;
	}
}
