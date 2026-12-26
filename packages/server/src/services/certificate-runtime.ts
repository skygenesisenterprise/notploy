import { parseCertificate, hostnameMatchesCertificate } from "../utils/tls/certificate";
import {
	probeTlsEndpoint,
	type TlsProbeCertificate,
	type TlsProbeResult,
} from "../utils/tls/runtime-probe";
import { buildTlsVerificationContext } from "./tls-verification";

export type CertificateRuntimeStatus =
	| "VERIFIED"
	| "PARTIALLY_VERIFIED"
	| "FAILED"
	| "UNVERIFIED";

export interface CertificateRuntimeHostResult {
	hostname: string;
	/** Details of the certificate actually presented by the probed endpoint. */
	presentedCertificate?: TlsProbeCertificate | null;
	status: "VERIFIED" | "FAILED";
	issueCode: string | null;
	issues: string[];
	checkedAt: string | null;
	endpoint: string | null;
	fingerprint: string | null;
	trusted: boolean;
	hostnameValid: boolean;
	validityValid: boolean;
	chainValid: boolean;
}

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
	/** Hostnames actually probed and their individual results. */
	hostnames?: string[];
	results?: CertificateRuntimeHostResult[];
	/** Certificate actually served at the origin (distinct from the stored one). */
	presentedCertificate?: TlsProbeCertificate | null;
}

interface CacheEntry {
	observation: CertificateRuntimeObservation;
	checkedAtMs: number;
}

const MAX_CACHE_ENTRIES = 500;
const MAX_HOSTNAME_CONCURRENCY = 4;

const cache = new Map<string, CacheEntry>();
const inflight = new Map<string, Promise<CertificateRuntimeObservation>>();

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

export const clearCertificateRuntimeCache = () => {
	cache.clear();
	inflight.clear();
};

/**
 * Invalidate every observation for one certificate (creation, replacement,
 * renewal, installation or deletion) or the whole cache (reassignment, origin
 * change, Traefik configuration or ownership change, trust policy change).
 */
export const invalidateCertificateRuntimeCache = (certificateId?: string) => {
	if (!certificateId) {
		clearCertificateRuntimeCache();
		return;
	}
	const prefix = `${certificateId}:`;
	for (const key of [...cache.keys()])
		if (key.startsWith(prefix)) cache.delete(key);
	for (const key of [...inflight.keys()])
		if (key.startsWith(prefix)) inflight.delete(key);
};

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
	hostnames: [],
	results: [],
	presentedCertificate: null,
});

const toHostResult = (
	hostname: string,
	probe: TlsProbeResult,
	checkedAt: string,
): CertificateRuntimeHostResult => {
	const verified = probe.ok && !probe.certificate?.defaultCertificate;
	const issueCode = verified ? null : (probe.issues[0] ?? "CERTIFICATE_NOT_SERVED");
	return {
		hostname,
		presentedCertificate: probe.certificate ?? null,
		status: verified ? "VERIFIED" : "FAILED",
		issueCode,
		issues: probe.issues,
		checkedAt: probe.checkedAt || checkedAt,
		endpoint: probe.address,
		fingerprint: probe.certificate?.fingerprint ?? null,
		trusted: probe.trust.trusted,
		hostnameValid: probe.trust.hostnameValid,
		validityValid: probe.trust.validityValid,
		chainValid: probe.trust.chainValid,
	};
};

const fingerprintOf = (certificateData: string): string => {
	try {
		const parsed = parseCertificate(certificateData);
		return parsed.fingerprintSha256 || parsed.publicKeyFingerprint || "unparsed";
	} catch {
		return "unparsed";
	}
};

/**
 * Policy and origin environment that changes the meaning of an observation.
 * Included in the cache key so changing trust or ingress config never reuses
 * an observation produced under a different policy.
 */
const policyCacheKey = (originAddresses?: string[]) => {
	const hash = (value: string | undefined) => {
		const input = value ?? "";
		let result = 0;
		for (let index = 0; index < input.length; index++)
			result = (result * 31 + input.charCodeAt(index)) >>> 0;
		return result.toString(16);
	};
	return [
		process.env.NOTPLOY_ACME_STAGING === "true" ? "staging" : "public",
		hash(process.env.NOTPLOY_CUSTOM_CA_PEM),
		hash(process.env.NOTPLOY_INGRESS_ADDRESSES),
		hash(process.env.NOTPLOY_LOCAL_INGRESS_ADDRESSES),
		hash(process.env.NOTPLOY_PUBLIC_DNS),
		hash(process.env.NOTPLOY_PRIVATE_DNS),
		(originAddresses ?? []).slice().sort().join("+"),
	].join("/");
};

/**
 * Resolve concrete authorized hostnames to probe. Wildcards alone are never
 * expanded into arbitrary subdomains; a managed concrete hostname must cover
 * the certificate. When no managed list is supplied, concrete SAN entries are
 * used because they are explicitly part of the certificate.
 */
export const resolveProbeHostnames = (
	certificateData: string,
	managedHostnames?: string[],
): string[] => {
	let certificateHostnames: string[];
	try {
		certificateHostnames = parseCertificate(certificateData).hostnames;
	} catch {
		return [];
	}
	if (certificateHostnames.length === 0) return [];
	const covered = (host: string) =>
		certificateHostnames.some((name) => hostnameMatchesCertificate(host, name));
	const clean = (values: string[]) =>
		[
			...new Set(
				values
					.map((value) => value.trim().toLowerCase().replace(/\.$/, ""))
					.filter(
						(value) =>
							value &&
							!value.startsWith("*.") &&
							!value.includes("*") &&
							covered(value),
					),
			),
		].sort();
	if (managedHostnames?.length) return clean(managedHostnames);
	return clean(certificateHostnames.filter((name) => !name.startsWith("*.")));
};

/**
 * Pick a concrete hostname to use as SNI for the certificate. Wildcards are
 * skipped. Kept for callers that only need one representative hostname.
 */
export const probeHostnameForCertificate = (certificateData: string): string | null =>
	resolveProbeHostnames(certificateData)[0] ?? null;

const mapWithConcurrency = async <T, R>(
	items: T[],
	limit: number,
	worker: (item: T) => Promise<R>,
): Promise<R[]> => {
	const results: R[] = new Array(items.length);
	let next = 0;
	const runners = Array.from(
		{ length: Math.min(Math.max(1, limit), items.length) },
		async () => {
			for (;;) {
				const index = next++;
				if (index >= items.length) return;
				results[index] = await worker(items[index]!);
			}
		},
	);
	await Promise.all(runners);
	return results;
};

export const boundedMap = mapWithConcurrency;

const aggregateObservation = (
	hostnames: string[],
	results: CertificateRuntimeHostResult[],
	checkedAt: string,
): CertificateRuntimeObservation => {
	const verifiedCount = results.filter((entry) => entry.status === "VERIFIED").length;
	const allVerified = results.length > 0 && verifiedCount === results.length;
	const status: CertificateRuntimeStatus = allVerified
		? "VERIFIED"
		: verifiedCount > 0
			? "PARTIALLY_VERIFIED"
			: "FAILED";
	const representative =
		results.find((entry) => entry.status === "VERIFIED") ?? results[0];
	const issueCode = allVerified
		? null
		: (results.find((entry) => entry.issueCode)?.issueCode ??
			"CERTIFICATE_NOT_SERVED");
	const issues = [
		...new Set(results.flatMap((entry) => entry.issues)),
	];
	const firstFailure = results.find((entry) => entry.status === "FAILED");
	return {
		status,
		verified: allVerified,
		checkedAt,
		expiresAt: null,
		stale: false,
		endpoint: representative?.endpoint ?? null,
		networkContext: null,
		trustPolicy: null,
		fingerprint: representative?.fingerprint ?? null,
		presentedFingerprint: representative?.fingerprint ?? null,
		trust: representative
			? {
					trusted: representative.trusted,
					hostnameValid: representative.hostnameValid,
					validityValid: representative.validityValid,
					chainValid: representative.chainValid,
					stagingAccepted: false,
				}
			: null,
		issueCode,
		issues,
		remediation: remediationFor(firstFailure?.issueCode ?? issueCode),
		source: "runtime-probe",
		hostnames,
		results,
		presentedCertificate: representative?.presentedCertificate ?? null,
	};
};

export async function observeCertificateRuntime(params: {
	certificateId: string;
	organizationId: string;
	serverId?: string | null;
	certificateData: string;
	/** Concrete managed hostnames associated with this certificate. */
	hostnames?: string[];
	/** Effective authorized origin addresses (managed server IP). */
	originAddresses?: string[];
	now?: number;
}): Promise<CertificateRuntimeObservation> {
	const now = params.now ?? Date.now();
	const hostnames = resolveProbeHostnames(
		params.certificateData,
		params.hostnames,
	);
	if (!hostnames.length)
		return unverifiedObservation("WILDCARD_PROBE_HOST_REQUIRED", null);
	const generation = fingerprintOf(params.certificateData);
	const cacheKey = [
		params.certificateId,
		generation,
		params.organizationId,
		params.serverId ?? "local",
		hostnames.join(","),
		policyCacheKey(params.originAddresses),
	].join(":");
	const cached = cache.get(cacheKey);
	if (cached && now - cached.checkedAtMs < ttlMs()) {
		return { ...cached.observation, stale: false, source: "cache" };
	}
	if (cached) cache.delete(cacheKey);
	const pending = inflight.get(cacheKey);
	if (pending) return pending;

	const run = (async (): Promise<CertificateRuntimeObservation> => {
		const probe = async (
			hostname: string,
		): Promise<CertificateRuntimeHostResult> => {
			const checkedAt = new Date(now).toISOString();
			try {
				const context = await buildTlsVerificationContext({
					hostname,
					organizationId: params.organizationId,
					serverId: params.serverId ?? null,
				});
				const result = await probeTlsEndpoint({
					hostname,
					serverId: params.serverId,
					verificationContext: context,
					expectedCertificatePem: params.certificateData,
					timeoutMs: 4000,
				});
				return toHostResult(hostname, result, result.checkedAt || checkedAt);
			} catch (error) {
				const code =
					error instanceof Error && /^[A-Z][A-Z0-9_]{3,}$/.test(error.message)
						? error.message
						: "TLS_PROBE_FAILED";
				return {
					hostname,
					status: "FAILED",
					issueCode: code,
					issues: [code],
					checkedAt,
					endpoint: null,
					fingerprint: null,
					trusted: false,
					hostnameValid: false,
					validityValid: false,
					chainValid: false,
				};
			}
		};
		const results = await mapWithConcurrency(
			hostnames,
			MAX_HOSTNAME_CONCURRENCY,
			probe,
		);
		const checkedAt =
			results.map((entry) => entry.checkedAt).filter(Boolean).sort().at(-1) ??
			new Date(now).toISOString();
		const observation = aggregateObservation(hostnames, results, checkedAt);
		if (cache.size >= MAX_CACHE_ENTRIES) {
			const expired: string[] = [];
			for (const [key, entry] of cache)
				if (Date.now() - entry.checkedAtMs >= ttlMs()) expired.push(key);
			for (const key of expired) cache.delete(key);
			while (cache.size >= MAX_CACHE_ENTRIES)
				cache.delete(cache.keys().next().value!);
		}
		cache.set(cacheKey, {
			observation,
			checkedAtMs: now,
		});
		return observation;
	})();

	inflight.set(cacheKey, run);
	try {
		return await run;
	} finally {
		inflight.delete(cacheKey);
	}
}
