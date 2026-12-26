import crypto from "node:crypto";
import fs from "node:fs";
import https from "node:https";
import tls from "node:tls";
import { pathToFileURL } from "node:url";

export const EXPECTED_HOST = "traefik.test";
export const EXPECTED_MARKER = "NOTPLOY_V146_INTEGRATION_OK";
const PEBBLE_CA = ".runtime/pebble-ca.crt";
const STORED_FILE = ".runtime/stored.json";

/** Reject redirects, non-200 responses, empty bodies and foreign backends. */
export function assertBackendResponse(result) {
	if (result.status >= 300 && result.status < 400) {
		throw new Error(`Unexpected redirect HTTP ${result.status} to ${result.location ?? "unknown"}`);
	}
	if (result.status === 404) throw new Error("Unexpected HTTP 404 from backend");
	if (result.status === 403) throw new Error("Unexpected HTTP 403 from backend");
	if (result.status === 502) throw new Error("Unexpected HTTP 502 from backend");
	if (result.status !== 200) {
		throw new Error(`Expected HTTP 200 from backend, got HTTP ${result.status}`);
	}
	if (!result.body || result.body.trim() !== EXPECTED_MARKER) {
		throw new Error(`Unexpected backend body: ${JSON.stringify((result.body ?? "").slice(0, 200))}`);
	}
	return true;
}

/** Validate a trusted runtime observation of the target certificate. */
export function assertCertificateObservation(observation, options = {}) {
	const host = options.host ?? EXPECTED_HOST;
	if (!observation.authorized) throw new Error("TLS_NOT_AUTHORIZED");
	const text = JSON.stringify(observation.subject) + JSON.stringify(observation.issuer);
	if (/TRAEFIK DEFAULT CERT/i.test(text)) {
		throw new Error("TRAEFIK_DEFAULT_CERT_STILL_SERVED");
	}
	if (!observation.san.split(",").some((entry) => entry.trim() === `DNS:${host}`)) {
		throw new Error(`Hostname missing from SAN: ${observation.san}`);
	}
	const now = options.now ?? Date.now();
	if (Date.parse(observation.validFrom) > now || Date.parse(observation.validTo) <= now) {
		throw new Error("CERTIFICATE_OUTSIDE_VALIDITY_WINDOW");
	}
	if (!observation.issuerPresent) throw new Error("CERTIFICATE_CHAIN_MISSING");
	if (options.stored) {
		if (options.stored.defaultCertificate) throw new Error("STORED_DEFAULT_CERTIFICATE");
		if (options.stored.fingerprint !== observation.fingerprint256) {
			throw new Error("STORED_CERTIFICATE_FINGERPRINT_MISMATCH");
		}
	}
	return true;
}

export function assertStoredCertificate(stored, now = Date.now()) {
	if (!stored) throw new Error("Expected certificate not found in acme.json");
	if (stored.defaultCertificate) throw new Error("acme.json contains default certificate");
	if (stored.chainLength < 1) throw new Error("Stored certificate chain is empty");
	if (Date.parse(stored.validFrom) > now || Date.parse(stored.validTo) <= now) {
		throw new Error("Stored certificate is outside its validity period");
	}
	return true;
}

/** A restart must reuse the persisted certificate and not reissue it. */
export function compareStored(before, after) {
	if (before.fingerprint !== after.fingerprint || before.serial !== after.serial) {
		throw new Error("CERTIFICATE_WAS_REISSUED_AFTER_RESTART");
	}
	if (after.count !== before.count) {
		throw new Error("CERTIFICATE_INVENTORY_CHANGED_AFTER_RESTART");
	}
	return true;
}

const fetchPebbleRoot = () =>
	new Promise((resolve, reject) => {
		// Trust the locally generated test server CA explicitly. Verification
		// stays enabled; only this isolated Pebble management endpoint is used.
		const ca = fs.readFileSync(PEBBLE_CA, "utf8");
		const req = https.get(
			"https://127.0.0.1:15000/roots/0",
			{ ca, rejectUnauthorized: true, timeout: 5000 },
			(res) => {
				if (res.statusCode !== 200) {
					reject(new Error(`Pebble root returned HTTP ${res.statusCode}`));
					return;
				}
				const chunks = [];
				res.on("data", (chunk) => chunks.push(chunk));
				res.on("end", () => {
					const body = Buffer.concat(chunks).toString("utf8").trim();
					if (!body.includes("BEGIN CERTIFICATE")) {
						reject(new Error("Pebble root response did not contain a certificate"));
						return;
					}
					resolve(body);
				});
			},
		);
		req.on("timeout", () => req.destroy(new Error("PEBBLE_ROOT_TIMEOUT")));
		req.on("error", reject);
	});

const storedCertificates = () => {
	const raw = fs.readFileSync(".runtime/acme/acme.json", "utf8");
	const json = JSON.parse(raw);
	const entries = [];
	const visit = (node) => {
		if (!node || typeof node !== "object") return;
		if (Array.isArray(node.Certificates)) {
			for (const cert of node.Certificates) entries.push(cert);
		}
		for (const value of Object.values(node)) {
			if (value && typeof value === "object") visit(value);
		}
	};
	visit(json);
	const decoded = entries
		.filter((entry) => typeof entry?.certificate === "string")
		.map((entry) => {
			const pem = Buffer.from(entry.certificate, "base64").toString("utf8");
			const blocks = pem.match(
				/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g,
			);
			if (!blocks?.length) throw new Error("ACME certificate entry is unreadable");
			const leaf = new crypto.X509Certificate(blocks[0]);
			return {
				serial: leaf.serialNumber,
				fingerprint: leaf.fingerprint256.toLowerCase().replace(/:/g, ""),
				san: leaf.subjectAltName ?? "",
				validFrom: leaf.validFrom,
				validTo: leaf.validTo,
				defaultCertificate: /TRAEFIK DEFAULT CERT/i.test(
					`${leaf.subject} ${leaf.issuer}`,
				),
				chainLength: blocks.length,
				domains: entry?.domain ?? null,
			};
		});
	if (!decoded.length) throw new Error("No certificate found in acme.json");
	return decoded;
};

const matchingStored = () =>
	storedCertificates().find((cert) =>
		cert.san.split(",").some((entry) => entry.trim() === `DNS:${EXPECTED_HOST}`),
	);

const handshake = (ca) =>
	new Promise((resolve, reject) => {
		const socket = tls.connect(
			{
				host: "127.0.0.1",
				port: 8443,
				servername: EXPECTED_HOST,
				ca,
				rejectUnauthorized: true,
				minVersion: "TLSv1.2",
				timeout: 5000,
			},
			() => {
				const cert = socket.getPeerCertificate(true);
				const issuer = cert.issuerCertificate;
				socket.end();
				resolve({
					authorized: socket.authorized,
					protocol: socket.getProtocol(),
					subject: cert.subject,
					issuer: cert.issuer,
					san: cert.subjectaltname ?? "",
					validFrom: cert.valid_from,
					validTo: cert.valid_to,
					fingerprint256: cert.fingerprint256.toLowerCase().replace(/:/g, ""),
					issuerPresent:
						Boolean(issuer?.raw) &&
						issuer.fingerprint256 !== cert.fingerprint256,
				});
			},
		);
		socket.once("error", reject);
		socket.once("timeout", () => {
			socket.destroy();
			reject(new Error("TLS_TIMEOUT"));
		});
	});

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function runCli(mode) {
	if (mode === "default") {
		// Diagnostic handshake only: inspect what is served before the domain is
		// fixed. This must stay separate from trusted certificate verification.
		const cert = await new Promise((resolve, reject) => {
			const socket = tls.connect(
				{
					host: "127.0.0.1",
					port: 8443,
					servername: EXPECTED_HOST,
					rejectUnauthorized: false,
					timeout: 5000,
				},
				() => {
					const peer = socket.getPeerCertificate(true);
					socket.end();
					resolve(peer);
				},
			);
			socket.once("error", reject);
		});
		const text = JSON.stringify(cert.subject) + JSON.stringify(cert.issuer);
		if (!/TRAEFIK DEFAULT CERT/i.test(text)) {
			throw new Error(`Expected Traefik default certificate before recovery, got ${text}`);
		}
		console.log("PASS default-cert: Traefik presented TRAEFIK DEFAULT CERT before recovery");
		return;
	}

	if (mode === "verify") {
		const ca = await fetchPebbleRoot();
		let lastError;
		for (let attempt = 0; attempt < 60; attempt++) {
			try {
				const result = await handshake(ca);
				const stored = matchingStored();
				if (!stored) throw new Error("CERTIFICATE_NOT_PERSISTED_IN_ACME_JSON");
				assertStoredCertificate(stored);
				assertCertificateObservation(result, { stored });
				console.log(
					"PASS runtime-tls:",
					JSON.stringify({
						subject: result.subject.CN,
						issuer: result.issuer.O ?? result.issuer.CN,
						san: result.san,
						protocol: result.protocol,
						validTo: result.validTo,
						fingerprint256: result.fingerprint256,
					}),
				);
				return;
			} catch (error) {
				lastError = error instanceof Error ? error : new Error(String(error));
				await sleep(1000);
			}
		}
		throw lastError ?? new Error("TLS verification did not succeed");
	}

	if (mode === "stored") {
		const stored = matchingStored();
		assertStoredCertificate(stored);
		const count = storedCertificates().length;
		const summary = {
			fingerprint: stored.fingerprint,
			serial: stored.serial,
			count,
			validTo: stored.validTo,
			san: stored.san,
		};
		fs.writeFileSync(STORED_FILE, JSON.stringify(summary, null, 2));
		console.log(
			"PASS stored-cert: acme.json contains the expected certificate",
			JSON.stringify(summary),
		);
		return;
	}

	if (mode === "compare") {
		const before = JSON.parse(fs.readFileSync(process.argv[3] ?? "", "utf8"));
		const after = JSON.parse(fs.readFileSync(process.argv[4] ?? "", "utf8"));
		compareStored(before, after);
		console.log("PASS restart-reuse: Traefik reloaded the persisted certificate without reissuance");
		return;
	}

	if (mode === "request") {
		const ca = await fetchPebbleRoot();
		const result = await new Promise((resolve, reject) => {
			const req = https.request(
				{
					host: "127.0.0.1",
					port: 8443,
					servername: EXPECTED_HOST,
					headers: { host: EXPECTED_HOST },
					path: "/",
					method: "GET",
					ca,
					rejectUnauthorized: true,
					timeout: 8000,
				},
				(res) => {
					const chunks = [];
					res.on("data", (chunk) => chunks.push(chunk));
					res.on("end", () => {
						resolve({
							status: res.statusCode ?? 0,
							location: res.headers.location ?? null,
							body: Buffer.concat(chunks).toString("utf8"),
						});
					});
				},
			);
			req.on("timeout", () => req.destroy(new Error("HTTP_TIMEOUT")));
			req.on("error", reject);
			req.end();
		});
		assertBackendResponse(result);
		console.log("PASS https-request: Traefik routed TLS to the expected backend (HTTP 200, marker matched)");
		return;
	}

	throw new Error(`Unknown mode: ${mode}`);
}

const isMain =
	Boolean(process.argv[1]) &&
	import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
	await runCli(process.argv[2] ?? "default").catch((error) => {
		console.error(error instanceof Error ? error.message : String(error));
		process.exit(1);
	});
}
