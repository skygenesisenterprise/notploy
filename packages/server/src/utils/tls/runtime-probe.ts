/**
 * Active, bounded TLS verification of a deployed certificate.
 *
 * The rest of the TLS code verifies certificate *material* offline. That is
 * necessary but not sufficient: a certificate can be valid in the database yet
 * never served by Traefik (wrong file pointer, broken dynamic config, stale
 * container). This module performs a real handshake with SNI, then checks the
 * served chain, hostname, validity window, public trust and optional
 * fingerprint against the certificate we intended to deploy.
 *
 * Security: the hostname is validated, resolved with an explicit resolver and
 * the handshake is made to the returned IP with `servername` pinned to the
 * original hostname. That prevents DNS rebinding from redirecting the probe to
 * an internal address after validation. Private/link-local targets are refused
 * unless a caller explicitly opts in (internal apps with their own PKI).
 */
import { X509Certificate, createHash } from "node:crypto";
import { isIP } from "node:net";
import tls from "node:tls";
import { execAsyncRemote } from "../process/execAsync";
import {
	isGlobalAddress,
	parseResolverServers,
	resolver,
	resolveAddresses,
} from "../dns/resolution";
import {
	hostnameMatchesCertificate,
	parseCertificate,
	verifyChain,
} from "./certificate";

export type TlsOperationalState =
	| "PENDING"
	| "ISSUING"
	| "DEPLOYED"
	| "VERIFYING"
	| "OPERATIONAL"
	| "DEGRADED"
	| "FAILED";

export interface TlsProbeCertificate {
	subject: string;
	issuer: string;
	commonName: string | null;
	notBefore: string;
	notAfter: string;
	fingerprint: string;
	serialNumber: string;
	sans: string[];
	trusted: boolean;
	hostnameValid: boolean;
	defaultCertificate: boolean;
}

export interface TlsProbeResult {
	hostname: string;
	port: number;
	state: TlsOperationalState;
	ok: boolean;
	checkedAt: string;
	address: string | null;
	protocol: string | null;
	cipher: string | null;
	certificate: TlsProbeCertificate | null;
	/** True when a fingerprint was supplied and the served certificate matched. */
	fingerprintMatched: boolean | null;
	issues: string[];
	latencyMs: number;
}

export interface TlsProbeOptions {
	hostname: string;
	port?: number;
	serverId?: string | null;
	/** PEM of the certificate we intended to deploy. */
	expectedCertificatePem?: string;
	/** SHA-256 DER fingerprint (hex or colon separated) to compare against. */
	expectedFingerprint?: string;
	/** Let's Encrypt staging chains are not publicly trusted by design. */
	allowUntrustedChain?: boolean;
	/** Only for intentionally private apps with their own trust root. */
	allowPrivateAddress?: boolean;
	timeoutMs?: number;
}

const DEFAULT_TIMEOUT_MS = 7000;

export function normalizeFingerprint(value: string): string {
	return value.toLowerCase().replace(/^0x/, "").replace(/[:\s]/g, "");
}

export function certificateFingerprint(pem: string): string {
	const block = pem.match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/);
	if (!block) throw new Error("NO_CERTIFICATE_IN_PEM");
	return createHash("sha256")
		.update(new X509Certificate(block[0]).raw)
		.digest("hex");
}

const pemFromDer = (der: Buffer) =>
	`-----BEGIN CERTIFICATE-----\n${der.toString("base64").match(/.{1,64}/g)?.join("\n")}\n-----END CERTIFICATE-----\n`;

const hostIsValid = (hostname: string) => {
	const value = hostname.toLowerCase().replace(/\.$/, "");
	// IP literals are never valid SNI targets here: they bypass the DNS pinning
	// step and are the classic SSRF escape from a hostname check.
	if (isIP(value)) return false;
	if (value.length > 253 || value.startsWith(".") || value.includes("..")) return false;
	const labels = value.split(".");
	return labels.every((label) =>
		/^(\*|[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)$/.test(label),
	);
};

const targetHostname = (hostname: string) =>
	hostname.toLowerCase().replace(/\.$/, "").replace(/^\*\./, "");

/** Resolve and pin a single global address before opening the socket. */
async function validatedAddress(hostname: string, allowPrivateAddress: boolean) {
	const name = targetHostname(hostname);
	const servers = process.env.NOTPLOY_PUBLIC_DNS?.trim() || process.env.NOTPLOY_PRIVATE_DNS?.trim();
	if (servers && !parseResolverServers(servers)) throw new Error("DNS_RESOLVER_INVALID");
	const result = await resolveAddresses(servers ? resolver(servers) : resolver(), name);
	const addresses = result.addresses.filter((address) =>
		allowPrivateAddress ? isIP(address) : isGlobalAddress(address),
	);
	if (!addresses.length) throw new Error("NO_ELIGIBLE_ADDRESS");
	return addresses[0]!;
}

interface Handshake {
	protocol: string | null;
	cipher: string | null;
	chainPem: string;
}

function localHandshake(address: string, hostname: string, port: number, timeoutMs: number) {
	return new Promise<Handshake>((resolve, reject) => {
		const socket = tls.connect({
			host: address,
			port,
			servername: hostname,
			rejectUnauthorized: false, // verified explicitly below
			minVersion: "TLSv1.2",
			timeout: timeoutMs,
		});
		let settled = false;
		const done = (error?: Error, value?: Handshake) => {
			if (settled) return;
			settled = true;
			socket.destroy();
			if (error) reject(error);
			else resolve(value!);
		};
		socket.once("secureConnect", () => {
			const peer = socket.getPeerCertificate(true) as tls.PeerCertificate & {
				raw?: Buffer;
				issuerCertificate?: any;
			};
			if (!peer?.raw) {
				done(new Error("NO_PEER_CERTIFICATE"));
				return;
			}
			const blocks: string[] = [];
			const seen = new Set<string>();
			let current: any = peer;
			while (current?.raw && !seen.has(current.raw.toString("hex"))) {
				seen.add(current.raw.toString("hex"));
				blocks.push(pemFromDer(current.raw as Buffer));
				current = current.issuerCertificate;
			}
			done(undefined, {
				protocol: socket.getProtocol(),
				cipher: socket.getCipher()?.name ?? null,
				chainPem: blocks.join(""),
			});
		});
		socket.once("timeout", () => done(new Error("TLS_TIMEOUT")));
		socket.once("error", (error) => done(error));
		socket.once("close", () => done(new Error("TLS_CLOSED_BEFORE_HANDSHAKE")));
	});
}

/** Remote hosts are probed from their own network with a bounded openssl call. */
async function remoteHandshake(
	serverId: string,
	address: string,
	hostname: string,
	port: number,
	timeoutMs: number,
): Promise<Handshake> {
	// `timeout` bounds the remote process even if the SSH session itself stays
	// open. Chain/hostname trust is verified by this process below, so staging
	// chains rejected by the target's trust store are still evaluated fairly.
	const target = `${isIP(address) === 6 ? `[${address}]` : address}:${port}`;
	const command = `printf '' | timeout -k 1 ${Math.ceil(timeoutMs / 1000)} openssl s_client -connect ${target} -servername ${hostname} -showcerts 2>&1`;
	let timer: ReturnType<typeof setTimeout> | undefined;
	try {
		const { stdout } = await Promise.race([
			execAsyncRemote(serverId, command),
			new Promise<never>((_, reject) => {
				timer = setTimeout(() => reject(new Error("TLS_TIMEOUT")), timeoutMs);
			}),
		]);
		const blocks = stdout.match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g);
		if (!blocks?.length) throw new Error("NO_PEER_CERTIFICATE");
		return {
			protocol: stdout.match(/Protocol\s*:\s*(TLSv[\d.]+)/)?.[1] ?? null,
			cipher: stdout.match(/Cipher is\s+(\S+)/)?.[1] ?? null,
			chainPem: blocks.join("\n"),
		};
	} finally {
		if (timer) clearTimeout(timer);
	}
}

const result = (
	options: TlsProbeOptions,
	started: number,
	partial: Partial<TlsProbeResult>,
): TlsProbeResult => ({
	hostname: options.hostname,
	port: options.port ?? 443,
	state: "FAILED",
	ok: false,
	checkedAt: new Date().toISOString(),
	address: null,
	protocol: null,
	cipher: null,
	certificate: null,
	fingerprintMatched: null,
	issues: [],
	latencyMs: Date.now() - started,
	...partial,
});

export async function probeTlsEndpoint(options: TlsProbeOptions): Promise<TlsProbeResult> {
	const started = Date.now();
	const hostname = (options.hostname ?? "").trim().toLowerCase().replace(/\.$/, "");
	const port = options.port ?? 443;
	const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
	if (!hostname || !hostIsValid(hostname) || hostname.startsWith("*."))
		return result(options, started, { issues: ["INVALID_HOSTNAME"] });
	if (!Number.isInteger(port) || port < 1 || port > 65535)
		return result(options, started, { issues: ["INVALID_PORT"] });

	try {
		const address = await validatedAddress(hostname, !!options.allowPrivateAddress);
		const handshake = options.serverId
			? await remoteHandshake(options.serverId!, address, targetHostname(hostname), port, timeoutMs)
			: await localHandshake(address, targetHostname(hostname), port, timeoutMs);

		const leafPem = handshake.chainPem.match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/)?.[0] ?? handshake.chainPem;
		const leaf = parseCertificate(leafPem);
		const peer = new X509Certificate(leafPem);
		const fingerprint = createHash("sha256").update(peer.raw).digest("hex");
		const hostnameValid = leaf.hostnames.some((name) => hostnameMatchesCertificate(hostname, name));
		const defaultCertificate = /TRAEFIK DEFAULT CERT/i.test(`${leaf.subject} ${leaf.commonName ?? ""}`);
		const now = Date.now();
		const timeValid = Date.parse(peer.validFrom) <= now && Date.parse(peer.validTo) > now;
		const trusted = options.allowUntrustedChain || verifyChain(handshake.chainPem, !options.allowUntrustedChain);
		const expected = options.expectedCertificatePem
			? certificateFingerprint(options.expectedCertificatePem)
			: options.expectedFingerprint
				? normalizeFingerprint(options.expectedFingerprint)
				: null;
		const fingerprintMatched = expected ? expected === fingerprint : null;

		const issues: string[] = [];
		if (!hostnameValid) issues.push("CERTIFICATE_HOSTNAME_MISMATCH");
		if (!timeValid) issues.push("CERTIFICATE_OUTSIDE_VALIDITY_WINDOW");
		if (!trusted) issues.push("CERTIFICATE_NOT_TRUSTED");
		if (defaultCertificate) issues.push("DEFAULT_CERTIFICATE_SERVED");
		if (fingerprintMatched === false) issues.push("CERTIFICATE_FINGERPRINT_MISMATCH");

		return result(options, started, {
			state: issues.length ? "DEGRADED" : "OPERATIONAL",
			ok: issues.length === 0,
			address,
			protocol: handshake.protocol,
			cipher: handshake.cipher,
			fingerprintMatched,
			issues,
			certificate: {
				subject: leaf.subject,
				issuer: leaf.issuer,
				commonName: leaf.commonName,
				notBefore: peer.validFrom,
				notAfter: peer.validTo,
				fingerprint,
				serialNumber: leaf.serialNumber,
				sans: leaf.hostnames,
				trusted,
				hostnameValid,
				defaultCertificate,
			},
		});
	} catch (error) {
		const code = error instanceof Error ? error.message : "TLS_PROBE_FAILED";
		return result(options, started, { issues: [code], state: code === "TLS_TIMEOUT" ? "DEGRADED" : "FAILED" });
	}
}
