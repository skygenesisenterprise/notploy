import https from "node:https";
import tls from "node:tls";

const EXPECTED_HOST = "traefik.test";

const fetchPebbleRoot = () =>
	new Promise((resolve, reject) => {
		const req = https.get(
			"https://127.0.0.1:15000/roots/0",
			{ rejectUnauthorized: false },
			(res) => {
				if (res.statusCode !== 200) {
					reject(new Error(`Pebble root returned HTTP ${res.statusCode}`));
					return;
				}
				const chunks = [];
				res.on("data", (chunk) => chunks.push(chunk));
				res.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
			},
		);
		req.on("error", reject);
	});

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
				socket.end();
				resolve({
					authorized: socket.authorized,
					protocol: socket.getProtocol(),
					subject: cert.subject,
					issuer: cert.issuer,
					san: cert.subjectaltname ?? "",
					validTo: cert.valid_to,
					fingerprint256: cert.fingerprint256,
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

const mode = process.argv[2] ?? "default";
const ca = mode === "default" ? undefined : await fetchPebbleRoot();

if (mode === "request") {
	const result = await new Promise((resolve, reject) => {
		const req = https.request(
			{
				host: "127.0.0.1",
				port: 8443,
				servername: EXPECTED_HOST,
				headers: { host: EXPECTED_HOST },
				path: "/",
				ca,
				rejectUnauthorized: true,
				timeout: 5000,
			},
			(res) => {
				res.resume();
				resolve({ status: res.statusCode ?? 0 });
			},
		);
		req.on("timeout", () => req.destroy(new Error("HTTP_TIMEOUT")));
		req.on("error", reject);
		req.end();
	});
	if (result.status >= 500 || result.status === 0) {
		throw new Error(`HTTPS request through Traefik failed with ${result.status}`);
	}
	console.log(`PASS https-request: Traefik routed TLS to backend (HTTP ${result.status})`);
	process.exit(0);
}

if (mode === "default") {
	// Diagnostic handshake only: inspect what is served before the domain is
	// fixed. Verify the expected incident: Traefik presents its default cert.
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
	process.exit(0);
}

if (mode === "verify") {
	let lastError;
	for (let attempt = 0; attempt < 60; attempt++) {
		try {
			const result = await handshake(ca);
			if (!result.authorized) throw new Error("TLS_NOT_AUTHORIZED");
			const text =
				JSON.stringify(result.subject) + JSON.stringify(result.issuer);
			if (/TRAEFIK DEFAULT CERT/i.test(text)) {
				throw new Error("TRAEFIK_DEFAULT_CERT_STILL_SERVED");
			}
			if (!result.san.includes(`DNS:${EXPECTED_HOST}`)) {
				throw new Error(`Hostname missing from SAN: ${result.san}`);
			}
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
			process.exit(0);
		} catch (error) {
			lastError = error;
			await sleep(1000);
		}
	}
	throw lastError ?? new Error("TLS verification did not succeed");
}

throw new Error(`Unknown mode: ${mode}`);
