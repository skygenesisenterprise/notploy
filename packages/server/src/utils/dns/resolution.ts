import { Resolver } from "node:dns/promises";
import { isIP } from "node:net";
import ipaddr from "ipaddr.js";
import { analyzeHostname } from "../domain-scope";

export type DnsStatus = "NOERROR" | "NODATA" | "NXDOMAIN" | "SERVFAIL" | "REFUSED" | "TIMEOUT" | "NETWORK_ERROR";
export interface DnsResolutionResult {
	status: DnsStatus;
	addresses: string[];
	families?: DnsStatus[];
}
export interface DomainNetworkContext extends ReturnType<typeof analyzeHostname> {
	publicDns: DnsResolutionResult;
	privateDns: DnsResolutionResult;
	detectedContext: "public" | "private" | "hybrid" | "unresolved" | "unknown";
}

export const isGlobalAddress = (ip: string) => !!isIP(ip) && ipaddr.process(ip).range() === "unicast";
export const negative = (status: DnsStatus) => status === "NXDOMAIN" || status === "NODATA";
export const temporary = (status: DnsStatus) => !negative(status) && status !== "NOERROR";
export const dnsStatus = (err: unknown): DnsStatus => {
	const codes: Record<string, DnsStatus> = {
		ENODATA: "NODATA", ENOTFOUND: "NXDOMAIN", ESERVFAIL: "SERVFAIL",
		EREFUSED: "REFUSED", ETIMEOUT: "TIMEOUT", ETIMEDOUT: "TIMEOUT",
	};
	return codes[(err as NodeJS.ErrnoException)?.code ?? ""] ?? "NETWORK_ERROR";
};

// c-ares handles truncation by retrying over TCP. Never mutate the process resolver.
export function resolver(servers?: string) {
	const instance = new Resolver({ timeout: 1500, tries: 2 });
	if (servers?.trim()) instance.setServers(servers.split(",").map(s => s.trim()));
	return instance;
}
export function publicResolver() {
	if (!process.env.NOTPLOY_PUBLIC_DNS?.trim()) throw new Error("PUBLIC_DNS_RESOLVER_REQUIRED");
	return resolver(process.env.NOTPLOY_PUBLIC_DNS);
}

export function combineFamilies(parts: DnsResolutionResult[]): DnsResolutionResult {
	const addresses = [...new Set(parts.flatMap(p => p.addresses).filter(ip => isIP(ip)))];
	const families = parts.map(p => p.status);
	return { addresses, families, status: addresses.length ? "NOERROR" :
		families.find(temporary) ?? (families.includes("NXDOMAIN") ? "NXDOMAIN" : "NODATA") };
}

export async function resolveAddresses(r: Pick<Resolver,"resolve4"|"resolve6">, name: string) {
	return combineFamilies(await Promise.all(["resolve4","resolve6"].map(async method => {
		try {
			const addresses = await (method === "resolve4" ? r.resolve4(name) : r.resolve6(name));
			return { addresses, status: addresses.length ? "NOERROR" as const : "NODATA" as const };
		} catch (e) { return { addresses: [], status: dnsStatus(e) }; }
	})));
}

// Run in the target's resolver namespace. Never substitute the panel's view on SSH failure.
async function remoteView(serverId: string, name: string) {
	const { execAsyncRemote } = await import("../process/execAsync");
	return combineFamilies(await Promise.all(["A","AAAA"].map(async type => {
		try {
			const { stdout } = await Promise.race([
				execAsyncRemote(serverId, `dig +time=2 +tries=2 +noall +comments +answer ${name}. ${type} || true`),
				new Promise<never>((_,reject) => setTimeout(() => reject({code:"ETIMEOUT"}),6500)),
			]);
			const addresses = stdout.split("\n").map(line => line.trim().split(/\s+/).pop() ?? "").filter(ip => isIP(ip));
			const code = stdout.match(/status: (\w+)/)?.[1];
			const status: DnsStatus = code === "NOERROR" ? (addresses.length ? "NOERROR" : "NODATA")
				: code === "NXDOMAIN" || code === "SERVFAIL" || code === "REFUSED" ? code
				: /timed out/.test(stdout) ? "TIMEOUT" : "NETWORK_ERROR";
			return { status, addresses };
		} catch (e) { return { status: dnsStatus(e), addresses: [] }; }
	})));
}

export function classifyViews(pub: DnsResolutionResult, local: DnsResolutionResult): DomainNetworkContext["detectedContext"] {
	if (temporary(pub.status) || temporary(local.status)) return "unknown";
	if (pub.addresses.some(isGlobalAddress)) {
		return [...pub.addresses,...local.addresses].some(ip => !isGlobalAddress(ip)) ||
			local.addresses.some(ip => !pub.addresses.includes(ip)) ? "hybrid" : "public";
	}
	return pub.addresses.length || local.addresses.length ? "private" : "unresolved";
}

export async function networkContext(host: string, serverId?: string|null): Promise<DomainNetworkContext> {
	const info = analyzeHostname(host);
	if (!info.valid) throw new Error("INVALID_HOSTNAME");
	const name = info.hostname.replace(/^\*\./,"");
	const [publicDns,privateDns] = await Promise.all([
		info.publicCertificateEligible && process.env.NOTPLOY_PUBLIC_DNS?.trim()
			? resolveAddresses(publicResolver(),name) : { status:"NETWORK_ERROR" as const, addresses:[] },
		serverId ? remoteView(serverId,name) : resolveAddresses(resolver(process.env.NOTPLOY_PRIVATE_DNS),name),
	]);
	return { ...info, publicDns, privateDns, detectedContext: classifyViews(publicDns,privateDns) };
}

export async function discoverChallenge(r: Pick<Resolver,"resolveCname"|"resolveSoa"|"resolveNs">, host: string) {
	let name = `_acme-challenge.${host.replace(/^\*\./,"")}`;
	const seen = new Set<string>();
	for (;;) {
		if (seen.has(name) || seen.size >= 8 || name.length > 253 ||
			!name.split(".").every(label => /^[a-z0-9_-]{1,63}$/.test(label))) throw new Error("DNS_DELEGATION_INVALID");
		seen.add(name);
		const aliases = await r.resolveCname(name).catch(e => {
			if (!negative(dnsStatus(e))) throw new Error("DNS_LOOKUP_FAILED");
			return [];
		});
		if (!aliases[0]) break;
		name = aliases[0].toLowerCase().replace(/\.$/,"");
	}
	const labels = name.split(".");
	for (let depth=0; labels.length > 1 && depth<16; depth++,labels.shift()) {
		const zone = labels.join(".");
		try {
			await r.resolveSoa(zone);
			const ns = await r.resolveNs(zone);
			if (ns.length) return { name, zone, ns };
		} catch(e) { if (!negative(dnsStatus(e))) throw new Error("DNS_LOOKUP_FAILED"); }
	}
	throw new Error("DNS_ZONE_NOT_FOUND");
}
