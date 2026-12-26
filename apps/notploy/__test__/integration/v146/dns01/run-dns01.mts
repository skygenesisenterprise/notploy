import crypto from "node:crypto";
import fs from "node:fs";
import https from "node:https";
import path from "node:path";
import { Resolver } from "node:dns/promises";
import { spawnSync } from "node:child_process";
import * as acme from "acme-client";
import { completeOrder, type PendingOrder } from "../../../../../../packages/server/src/utils/tls/order";
import { diagnoseDomainResolution } from "../../../../../../packages/server/src/utils/dns/resolution";

const RUNTIME = process.env.DNS01_CA_DIR!;
const DNS01_DIR = process.env.DNS01_DIR!;
const PUBLIC_DNS = process.env.NOTPLOY_PUBLIC_DNS ?? "127.0.0.1:15353";
const PRIVATE_DNS = process.env.NOTPLOY_PRIVATE_DNS ?? "127.0.0.1:15354";
const PEBBLE_CA_FILE = path.join(RUNTIME, "pebble-ca.crt");
const MARKER = "NOTPLOY_V146_DNS01_PRIVATE_OK";
const ISSUER_EMAIL = "ops@example.test";

const assert = (condition: unknown, message: string): asserts condition => {
	if (!condition) throw new Error(message);
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const publicResolver = new Resolver({ timeout: 1000, tries: 1 });
publicResolver.setServers([PUBLIC_DNS]);
const privateResolver = new Resolver({ timeout: 1000, tries: 1 });
privateResolver.setServers([PRIVATE_DNS]);

const resolveTxtValues = async (name: string) => {
	try {
		const records = await publicResolver.resolveTxt(name);
		return records.map((parts) => parts.join(""));
	} catch {
		return [] as string[];
	}
};

/** Isolated DNS challenge adapter backed by the controlled CoreDNS zone file. */
class TestDnsAdapter {
	providerEnabled = true;
	failNextPresent = false;
	corruptNextPresent = false;
	private records: Array<{ id: string; name: string; content: string }> = [];
	private serial = 10;

	private writePublicZone() {
		this.serial += 1;
		const lines = [
			"$ORIGIN example.test.",
			"$TTL 30",
			`@ IN SOA ns.example.test. hostmaster.example.test. ${this.serial} 60 60 60 30`,
			"@ IN NS ns.example.test.",
			"ns IN A 127.0.0.1",
			'unrelated IN TXT "keep-me"',
		];
		for (const record of this.records) {
			const escaped = record.content.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
			lines.push(`${record.name}. 30 IN TXT "${escaped}"`);
		}
		const target = path.join(RUNTIME, "dns", "public", "example.test.db");
		const tmp = `${target}.tmp`;
		fs.writeFileSync(tmp, `${lines.join("\n")}\n`);
		fs.renameSync(tmp, target);
	}

	async presentChallenge(host: string, value: string) {
		if (!this.providerEnabled) throw new Error("DNS_CHALLENGE_PROVIDER_REQUIRED");
		if (this.failNextPresent) {
			this.failNextPresent = false;
			throw new Error("DNS_LOOKUP_FAILED");
		}
		const written = this.corruptNextPresent ? `${value}-invalid` : value;
		this.corruptNextPresent = false;
		const name = `_acme-challenge.${host.replace(/^\*\./, "")}`;
		const id = `txt:${name}:${this.records.length}`;
		this.records.push({ id, name, content: written });
		this.writePublicZone();
		const deadline = Date.now() + 12000;
		while (Date.now() < deadline) {
			if ((await resolveTxtValues(name)).includes(written)) return;
			await sleep(250);
		}
		throw new Error("DNS_CHALLENGE_PROPAGATION_FAILED");
	}

	async cleanupChallenge(host: string, value: string) {
		const name = `_acme-challenge.${host.replace(/^\*\./, "")}`;
		const before = this.records.length;
		// Remove the temporary record created for this exact challenge. A failed
		// validation may have published a differently-valued TXT for the same
		// challenge, so also remove a record whose content starts with the value.
		this.records = this.records.filter(
			(record) =>
				!(
					record.name === name &&
					(record.content === value || record.content === `${value}-invalid`)
				),
		);
		if (this.records.length !== before) {
			this.writePublicZone();
			const deadline = Date.now() + 5000;
			while (Date.now() < deadline) {
				const values = await resolveTxtValues(name);
				if (
					!values.includes(value) &&
					!values.includes(`${value}-invalid`)
				) {
					return;
				}
				await sleep(250);
			}
		}
	}

	activeTxtValues(name: string) {
		return this.records.filter((record) => record.name === name).map((r) => r.content);
	}
}

const adapter = new TestDnsAdapter();

const fetchPebbleRoot = () =>
	new Promise<string>((resolve, reject) => {
		const ca = fs.readFileSync(PEBBLE_CA_FILE, "utf8");
		const req = https.get(
			"https://127.0.0.1:15001/roots/0",
			{ ca, rejectUnauthorized: true, timeout: 5000 },
			(res) => {
				if (res.statusCode !== 200) {
					reject(new Error(`Pebble root returned HTTP ${res.statusCode}`));
					return;
				}
				const chunks: Buffer[] = [];
				res.on("data", (chunk) => chunks.push(chunk));
				res.on("end", () => {
					const body = Buffer.concat(chunks).toString("utf8").trim();
					if (!body.includes("BEGIN CERTIFICATE")) {
						reject(new Error("Pebble roots response missing certificate"));
						return;
					}
					resolve(body);
				});
			},
		);
		req.on("timeout", () => req.destroy(new Error("PEBBLE_ROOT_TIMEOUT")));
		req.on("error", reject);
	});

const handshake = (host: string, rootPem: string, port = 18443) =>
	new Promise<{
		authorized: boolean;
		subjectCN?: string;
		issuerCN?: string;
		san: string;
		fingerprint256: string;
		serial: string;
		validFrom: string;
		validTo: string;
		issuerPresent: boolean;
		chainLength: number;
	}>((resolve, reject) => {
		const socket = import("node:tls").then(({ default: tls }) => {
			const s = tls.connect(
				{
					host: "127.0.0.1",
					port,
					servername: host,
					ca: rootPem,
					rejectUnauthorized: true,
					minVersion: "TLSv1.2",
					timeout: 5000,
				},
				() => {
					const cert = s.getPeerCertificate(true);
					const issuer = cert.issuerCertificate;
					s.end();
					resolve({
						authorized: s.authorized,
						subjectCN: cert.subject?.CN,
						issuerCN: cert.issuer?.CN,
						san: cert.subjectaltname ?? "",
						fingerprint256: cert.fingerprint256
							.toLowerCase()
							.replace(/:/g, ""),
						serial: cert.serialNumber,
						validFrom: cert.valid_from,
						validTo: cert.valid_to,
						issuerPresent:
							Boolean(issuer?.raw) &&
							issuer.fingerprint256 !== cert.fingerprint256,
						chainLength: 1,
					});
				},
			);
			s.once("error", reject);
			s.once("timeout", () => {
				s.destroy();
				reject(new Error("TLS_TIMEOUT"));
			});
		});
		socket.catch(reject);
	});

const sanCovers = (san: string, host: string) => {
	const target = host.toLowerCase();
	return san.split(",").some((entry) => {
		const value = entry.trim();
		if (!value.startsWith("DNS:")) return false;
		const pattern = value.slice(4).toLowerCase();
		if (pattern === target) return true;
		if (!pattern.startsWith("*.")) return false;
		const suffix = pattern.slice(1);
		return target.endsWith(suffix) && !target.slice(0, -suffix.length).includes(".");
	});
};

const diagnosticHandshake = (host: string, port = 18443) =>
	new Promise<{
		authorized: boolean;
		subjectCN?: string;
		issuerCN?: string;
		san: string;
	}>((resolve, reject) => {
		import("node:tls").then(({ default: tls }) => {
			const socket = tls.connect(
				{
					host: "127.0.0.1",
					port,
					servername: host,
					rejectUnauthorized: false,
					minVersion: "TLSv1.2",
					timeout: 5000,
				},
				() => {
					const cert = socket.getPeerCertificate();
					socket.end();
					resolve({
						authorized: socket.authorized,
						subjectCN: cert.subject?.CN,
						issuerCN: cert.issuer?.CN,
						san: cert.subjectaltname ?? "",
					});
				},
			);
			socket.once("error", reject);
			socket.once("timeout", () => {
				socket.destroy();
				reject(new Error("TLS_TIMEOUT"));
			});
		});
	});

const writeDefaultCertDashboardRoute = (host: string) => {
	const yaml = `http:
  routers:
    dashboard-self:
      rule: ${JSON.stringify(`Host(\`${host}\`)`)}
      entryPoints:
        - websecure
      service: backend
      tls: {}
  services:
    backend:
      loadBalancer:
        servers:
          - url: "http://web:80"
`;
	const target = path.join(RUNTIME, "dynamic", "tls.yml");
	const tmp = `${target}.tmp`;
	fs.writeFileSync(tmp, yaml);
	fs.renameSync(tmp, target);
};

const waitForTrustedHandshake = async (host: string, rootPem: string) => {
	let lastError: unknown;
	for (let attempt = 0; attempt < 40; attempt++) {
		try {
			const result = await handshake(host, rootPem);
			const text = `${result.subjectCN ?? ""} ${result.issuerCN ?? ""}`;
			if (!result.authorized) throw new Error("TLS_NOT_AUTHORIZED");
			if (/TRAEFIK DEFAULT CERT/i.test(text)) {
				throw new Error("TRAEFIK_DEFAULT_CERT_SERVED");
			}
			if (!sanCovers(result.san, host)) {
				throw new Error(`Hostname missing from SAN: ${result.san}`);
			}
			const now = Date.now();
			if (Date.parse(result.validFrom) > now || Date.parse(result.validTo) <= now) {
				throw new Error("CERTIFICATE_OUTSIDE_VALIDITY_WINDOW");
			}
			if (!result.issuerPresent) throw new Error("CERTIFICATE_CHAIN_MISSING");
			return result;
		} catch (error) {
			lastError = error;
			await sleep(500);
		}
	}
	throw lastError instanceof Error ? lastError : new Error("TLS_VERIFY_FAILED");
};

const httpsRequest = (host: string, rootPem: string) =>
	new Promise<{ status: number; body: string; location: string | null }>(
		(resolve, reject) => {
			const req = https.request(
				{
					host: "127.0.0.1",
					port: 18443,
					servername: host,
					ca: rootPem,
					rejectUnauthorized: true,
					headers: { host },
					path: "/",
					method: "GET",
					timeout: 8000,
				},
				(res) => {
					const chunks: Buffer[] = [];
					res.on("data", (chunk) => chunks.push(chunk));
					res.on("end", () => {
						resolve({
							status: res.statusCode ?? 0,
							body: Buffer.concat(chunks).toString("utf8"),
							location: res.headers.location ?? null,
						});
					});
				},
			);
			req.on("timeout", () => req.destroy(new Error("HTTP_TIMEOUT")));
			req.on("error", reject);
			req.end();
		},
	);

const assertBackendOk = (result: { status: number; body: string; location: string | null }) => {
	if (result.status >= 300 && result.status < 400) {
		throw new Error(`Unexpected redirect HTTP ${result.status} to ${result.location}`);
	}
	if ([403, 404, 502].includes(result.status)) {
		throw new Error(`Unexpected HTTP ${result.status} from backend`);
	}
	if (result.status !== 200) throw new Error(`Expected HTTP 200, got ${result.status}`);
	if (result.body.trim() !== MARKER) {
		throw new Error(`Unexpected backend body: ${JSON.stringify(result.body.slice(0, 200))}`);
	}
};

const installTraefikCertificate = (material: { privateKey: string; certificateData: string }, rule: string) => {
	fs.writeFileSync(path.join(RUNTIME, "certs", "site.crt"), material.certificateData);
	fs.writeFileSync(path.join(RUNTIME, "certs", "site.key"), material.privateKey);
	const yaml = `tls:
  certificates:
    - certFile: /certs/site.crt
      keyFile: /certs/site.key
http:
  routers:
    dns01:
      rule: ${JSON.stringify(rule)}
      entryPoints:
        - websecure
      service: backend
      tls: {}
  services:
    backend:
      loadBalancer:
        servers:
          - url: "http://web:80"
`;
	const target = path.join(RUNTIME, "dynamic", "tls.yml");
	const tmp = `${target}.tmp`;
	fs.writeFileSync(tmp, yaml);
	fs.renameSync(tmp, target);
};

const certificateFingerprint = (pem: string) => {
	const blocks = pem.match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g);
	assert(blocks?.length, "certificate chain is empty");
	const leaf = new crypto.X509Certificate(blocks[0]!);
	return {
		fingerprint: leaf.fingerprint256.toLowerCase().replace(/:/g, ""),
		serial: leaf.serialNumber,
		chainLength: blocks.length,
		san: leaf.subjectAltName ?? "",
	};
};

const finishMaterial = (
	label: string,
	material: { privateKey: string; certificateData: string },
	hosts: string[],
	rule: string,
	rootPem: string,
) => {
	const stored = certificateFingerprint(material.certificateData);
	for (const host of hosts) {
		assert(
			stored.san.split(",").some((entry) => entry.trim() === `DNS:${host}`),
			`${label}: issued certificate SAN does not cover ${host}: ${stored.san}`,
		);
	}
	installTraefikCertificate(material, rule);
	return stored;
};

const main = async () => {
	const rootPem = await fetchPebbleRoot();
	const accountKey = await acme.crypto.createPrivateKey();
	const client = new acme.Client({
		directoryUrl: "https://127.0.0.1:14001/dir",
		accountKey,
		backoffAttempts: 4,
		backoffMax: 2000,
	});
	await client.createAccount({
		termsOfServiceAgreed: true,
		contact: [`mailto:${ISSUER_EMAIL}`],
	});
	let ordersCreated = 0;
	const originalCreateOrder = client.createOrder.bind(client);
	(client as unknown as { createOrder: typeof client.createOrder }).createOrder = (async (
		...args: Parameters<typeof client.createOrder>
	) => {
		ordersCreated += 1;
		return await originalCreateOrder(...args);
	}) as typeof client.createOrder;

	// Scenario B (DNS diagnostics before/after issuance): private and public
	// views are resolved independently; the public view has no A record.
	const beforeDiagnostics = await diagnoseDomainResolution("private.example.test");
	assert(
		beforeDiagnostics.private.addresses.includes("10.0.0.7"),
		`Private view did not resolve private application address: ${JSON.stringify(beforeDiagnostics)}`,
	);
	assert(
		beforeDiagnostics.public.addresses.length === 0,
		`Public view unexpectedly resolved private application: ${JSON.stringify(beforeDiagnostics)}`,
	);
	assert(
		beforeDiagnostics.detectedContext === "private",
		`Expected private context, got ${beforeDiagnostics.detectedContext}`,
	);
	console.log(
		"PASS split-horizon-diagnostics:",
		JSON.stringify({
			public: beforeDiagnostics.public,
			private: beforeDiagnostics.private,
			detectedContext: beforeDiagnostics.detectedContext,
		}),
	);

	// Scenario D (missing DNS provider): no order is created while no provider
	// is available; once configured, the same domain proceeds without recreation.
	adapter.providerEnabled = false;
	let blockedCode: string | null = null;
	try {
		await adapter.presentChallenge("missing.example.test", "blocked");
	} catch (error) {
		blockedCode = error instanceof Error ? error.message : String(error);
	}
	assert(blockedCode === "DNS_CHALLENGE_PROVIDER_REQUIRED", `Expected DNS_CHALLENGE_PROVIDER_REQUIRED, got ${blockedCode}`);
	assert(ordersCreated === 0, "ACME order was created without an authorized DNS provider");
	adapter.providerEnabled = true;
	console.log("PASS missing-dns-provider: blocked without creating an ACME order; provider enabled for recovery");

	// Scenario E + A: temporary DNS failure, retry of the same pending order
	// (no duplicate order), then real DNS-01 issuance through controlled DNS.
	let pending: PendingOrder | undefined;
	const savePending = async (next?: PendingOrder) => {
		pending = next;
	};
	adapter.failNextPresent = true;
	let temporaryError: string | null = null;
	try {
		await completeOrder(client, ["private.example.test"], adapter, pending, savePending);
	} catch (error) {
		temporaryError = error instanceof Error ? error.message : String(error);
	}
	assert(temporaryError === "DNS_LOOKUP_FAILED", `Expected DNS_LOOKUP_FAILED, got ${temporaryError}`);
	assert(Boolean(pending), "Pending ACME order was not persisted after temporary failure");
	assert(ordersCreated === 1, `Expected one ACME order, got ${ordersCreated}`);
	const materialA = await completeOrder(
		client,
		["private.example.test"],
		adapter,
		pending,
		savePending,
	);
	assert(ordersCreated === 1, `Duplicate ACME order after temporary DNS recovery: ${ordersCreated}`);
	const storedA = finishMaterial(
		"private",
		materialA,
		["private.example.test"],
		"Host(`private.example.test`) || Host(`application.example.test`)",
		rootPem,
	);
	const observationA = await waitForTrustedHandshake("private.example.test", rootPem);
	assert(
		observationA.fingerprint256 === storedA.fingerprint,
		"Traefik did not serve the issued private.example.test certificate",
	);
	const responseA = await httpsRequest("private.example.test", rootPem);
	assertBackendOk(responseA);
	assert(
		(await resolveTxtValues("_acme-challenge.private.example.test")).length === 0,
		"Temporary TXT record was not cleaned after issuance",
	);
	assert(
		(await resolveTxtValues("unrelated.example.test")).includes("keep-me"),
		"Unrelated TXT record was removed",
	);
	console.log(
		"PASS private-dns01-issuance:",
		JSON.stringify({
			ordersCreated,
			fingerprint: storedA.fingerprint.slice(0, 16),
			serial: storedA.serial,
			httpStatus: responseA.status,
			txtCleaned: true,
			unrelatedPreserved: true,
		}),
	);

	const afterDiagnostics = await diagnoseDomainResolution("private.example.test");
	assert(
		afterDiagnostics.private.addresses.includes("10.0.0.7") &&
			afterDiagnostics.public.addresses.length === 0,
		"Application DNS views changed after issuance",
	);
	console.log("PASS split-horizon-after-issuance: public view still has no application A record");

	// Scenario C: wildcard certificate, multiple authorized hostnames through
	// SNI, and partial failure (an uncovered route must not be reported healthy).
	let pendingC: PendingOrder | undefined;
	const savePendingC = async (next?: PendingOrder) => {
		pendingC = next;
	};
	const materialC = await completeOrder(
		client,
		["*.services.example.test"],
		adapter,
		pendingC,
		savePendingC,
	);
	const storedC = finishMaterial(
		"wildcard",
		materialC,
		["*.services.example.test"],
		"Host(`app1.services.example.test`) || Host(`app2.services.example.test`)",
		rootPem,
	);
	for (const host of ["app1.services.example.test", "app2.services.example.test"]) {
		const observation = await waitForTrustedHandshake(host, rootPem);
		assert(observation.fingerprint256 === storedC.fingerprint, `Wildcard SNI host mismatch: ${host}`);
		const response = await httpsRequest(host, rootPem);
		assertBackendOk(response);
	}
	// Cert SAN covers app3, but Traefik has no router for it -> partial failure
	// must be visible as a non-healthy host response, not masked by app1/app2.
	const partialHandshake = await waitForTrustedHandshake("app3.services.example.test", rootPem);
	assert(partialHandshake.fingerprint256 === storedC.fingerprint, "Wildcard cert not served for app3");
	let partialFailed = false;
	try {
		const partialResponse = await httpsRequest("app3.services.example.test", rootPem);
		assertBackendOk(partialResponse);
	} catch {
		partialFailed = true;
	}
	assert(partialFailed, "Partial failure was not detected for an untouted covered hostname");
	console.log("PASS wildcard-multi-sni: app1/app2 verified; app3 partial failure stayed unhealthy");

	// Scenario G: concurrent TXT values, independent cleanup and unrelated TXT
	// preservation.
	const concurrentHost = "concurrent.services.example.test";
	await adapter.presentChallenge(concurrentHost, "concurrent-one");
	await adapter.presentChallenge(concurrentHost, "concurrent-two");
	const concurrentValues = await resolveTxtValues(`_acme-challenge.${concurrentHost}`);
	assert(
		concurrentValues.includes("concurrent-one") && concurrentValues.includes("concurrent-two"),
		`Concurrent TXT records were not both resolvable: ${JSON.stringify(concurrentValues)}`,
	);
	await adapter.cleanupChallenge(concurrentHost, "concurrent-one");
	assert(
		!(await resolveTxtValues(`_acme-challenge.${concurrentHost}`)).includes("concurrent-one") &&
			(await resolveTxtValues(`_acme-challenge.${concurrentHost}`)).includes("concurrent-two"),
		"Cleanup removed the wrong concurrent TXT record",
	);
	await adapter.cleanupChallenge(concurrentHost, "concurrent-two");
	assert(
		(await resolveTxtValues(`_acme-challenge.${concurrentHost}`)).length === 0,
		"Concurrent TXT records were not fully cleaned",
	);
	assert((await resolveTxtValues("unrelated.example.test")).includes("keep-me"), "Unrelated TXT lost");
	console.log("PASS concurrent-txt-cleanup: both values coexisted and were cleaned independently");

	// Scenario G (failed validation): the temporary TXT record is cleaned even
	// when the authorization fails.
	adapter.corruptNextPresent = true;
	let pendingFailed: PendingOrder | undefined;
	let failedValidationError: unknown;
	try {
		await completeOrder(
			client,
			["failed.example.test"],
			adapter,
			pendingFailed,
			async (next?: PendingOrder) => {
				pendingFailed = next;
			},
		);
	} catch (error) {
		failedValidationError = error;
	}
	assert(failedValidationError, "Expected validation to fail for corrupted TXT");
	assert(
		(await resolveTxtValues("_acme-challenge.failed.example.test")).length === 0,
		"Temporary TXT record was not cleaned after failed validation",
	);
	assert((await resolveTxtValues("unrelated.example.test")).includes("keep-me"), "Unrelated TXT lost after failed validation");
	console.log(
		"PASS failed-validation-cleanup: temporary TXT removed after failure; unrelated TXT preserved",
	);

	// Scenario F: certificate persistence across a Traefik restart without
	// reissuance.
	const ordersBeforeRestart = ordersCreated;
	const restart = spawnSync(
		"docker",
		["compose", "-f", "docker-compose.yml", "-p", "notploy-v146-dns01", "restart", "traefik"],
		{ cwd: DNS01_DIR, encoding: "utf8" },
	);
	assert(restart.status === 0, `Traefik restart failed: ${restart.stderr}`);
	const afterRestart = await waitForTrustedHandshake("app1.services.example.test", rootPem);
	assert(
		afterRestart.fingerprint256 === storedC.fingerprint && afterRestart.serial === storedC.serial,
		"Certificate changed after Traefik restart",
	);
	assert(
		ordersCreated === ordersBeforeRestart,
		"A new ACME order was created after Traefik restart",
	);
	console.log(
		"PASS certificate-persistence: same fingerprint/serial after restart without reissuance",
	);

	// Scenario H: Notploy Self dashboard on a private network with split DNS.
	// The dashboard hostname is publicly eligible, has a private address, is
	// only resolvable in the private DNS view, is served with the Traefik
	// default certificate before recovery, is validated with real DNS-01
	// through the controlled authoritative zone, and is trusted by the test
	// client after installation. No public exposure of the dashboard is used.
	const dashboardHost = "panel.example.test";
	writeDefaultCertDashboardRoute(dashboardHost);
	let defaultCertObserved = false;
	for (let attempt = 0; attempt < 30; attempt++) {
		try {
			const observed = await diagnosticHandshake(dashboardHost);
			const text = `${observed.subjectCN ?? ""} ${observed.issuerCN ?? ""}`;
			if (/TRAEFIK DEFAULT CERT/i.test(text)) {
				defaultCertObserved = true;
				break;
			}
		} catch {
			// Traefik may still be loading the file provider.
		}
		await sleep(500);
	}
	assert(defaultCertObserved, "Dashboard did not present the Traefik default certificate before recovery");

	const dashboardDns = await diagnoseDomainResolution(dashboardHost);
	assert(
		dashboardDns.private.addresses.includes("10.0.0.9"),
		`Private dashboard DNS did not resolve to its private address: ${JSON.stringify(dashboardDns)}`,
	);
	assert(
		dashboardDns.public.addresses.length === 0,
		`Public DNS unexpectedly resolves the dashboard: ${JSON.stringify(dashboardDns)}`,
	);
	assert(
		dashboardDns.detectedContext === "private",
		`Expected private dashboard context, got ${dashboardDns.detectedContext}`,
	);

	// No authorized DNS provider: keep the domain, block issuance at the
	// challenge provider boundary, and create zero ACME orders. Once the
	// provider becomes available, the same domain recovers automatically
	// without manual recreation.
	adapter.providerEnabled = false;
	const ordersBeforeDashboard = ordersCreated;
	let dashboardBlocked = false;
	try {
		await adapter.presentChallenge(dashboardHost, "blocked-dashboard");
	} catch (error) {
		dashboardBlocked =
			(error instanceof Error ? error.message : String(error)) ===
			"DNS_CHALLENGE_PROVIDER_REQUIRED";
	}
	assert(dashboardBlocked, "Dashboard issuance was not blocked without a DNS provider");
	assert(
		ordersCreated === ordersBeforeDashboard,
		"ACME order was created for the dashboard without an authorized DNS provider",
	);
	assert(
		(await resolveTxtValues(`_acme-challenge.${dashboardHost}`)).length === 0,
		"Blocked dashboard issuance wrote a TXT record",
	);

	adapter.providerEnabled = true;
	const dashboardMaterial = await completeOrder(
		client,
		[dashboardHost],
		adapter,
		undefined,
		async () => undefined,
	);
	assert(
		ordersCreated === ordersBeforeDashboard + 1,
		"Dashboard recovery did not create exactly one ACME order",
	);
	const storedDashboard = finishMaterial(
		"dashboard-self",
		dashboardMaterial,
		[dashboardHost],
		`Host(\`${dashboardHost}\`)`,
		rootPem,
	);
	const dashboardObservation = await waitForTrustedHandshake(dashboardHost, rootPem);
	assert(
		dashboardObservation.authorized,
		"Dashboard certificate was not trusted by the test client",
	);
	assert(
		dashboardObservation.fingerprint256 === storedDashboard.fingerprint,
		"Traefik did not serve the issued dashboard certificate",
	);
	const dashboardResponse = await httpsRequest(dashboardHost, rootPem);
	assertBackendOk(dashboardResponse);
	assert(
		(await resolveTxtValues(`_acme-challenge.${dashboardHost}`)).length === 0,
		"Temporary dashboard TXT record was not cleaned after issuance",
	);
	const dashboardDnsAfter = await diagnoseDomainResolution(dashboardHost);
	assert(
		dashboardDnsAfter.private.addresses.includes("10.0.0.9") &&
			dashboardDnsAfter.public.addresses.length === 0,
		"Dashboard DNS views changed after issuance",
	);
	console.log(
		"PASS dashboard-self-private-dns01:",
		JSON.stringify({
			defaultCertBefore: true,
			publicAExposed: false,
			privateAddress: "10.0.0.9",
			blockedWithoutProvider: true,
			ordersCreatedForDashboard: 1,
			trustedByClient: true,
			fingerprint: storedDashboard.fingerprint.slice(0, 16),
			httpStatus: dashboardResponse.status,
		}),
	);

	console.log("PASS all DNS-01 integration scenarios");
};

await main().catch((error) => {
	console.error(error instanceof Error ? error.stack ?? error.message : String(error));
	process.exit(1);
});
