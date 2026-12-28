import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { paths } from "@notploy/server/constants";
import { db } from "@notploy/server/db";
import {
	type apiCreateCertificate,
	certificates,
	domains,
	server,
} from "@notploy/server/db/schema";
import { removeDirectoryIfExistsContent } from "@notploy/server/utils/filesystem/directory";
import type { ParsedCertificate } from "@notploy/server/utils/tls/certificate";
import { hostnameMatchesCertificate, parseCertificate, privateKeyMatchesCertificate } from "@notploy/server/utils/tls/certificate";
import {
	boundedMap,
	type CertificateRuntimeObservation,
	invalidateCertificateRuntimeCache,
	maxVerificationAgeMs,
	observeCertificateRuntime,
	unverifiedObservation,
} from "./certificate-runtime";
import { TRPCError } from "@trpc/server";
import { and, eq } from "drizzle-orm";
import { quote } from "shell-quote";
import { stringify } from "yaml";
import type { z } from "zod";

import { writeFileRemote,execAsyncRemote } from "../utils/process/execAsync";
import { withTraefikLock } from "../utils/traefik/lock";

export type Certificate = typeof certificates.$inferSelect;

/** Days before expiration at which a certificate is considered expiring. */
export const CERTIFICATE_EXPIRING_DAYS = 30;

export type CertificateMetadataStatus = "pending" | "active" | "expiring" | "expired";
export type CertificateStatus =
	| CertificateMetadataStatus
	| "unverified";

/**
 * Certificate metadata safe to expose through the API. `privateKey` is
 * deliberately absent: it is secret material and never leaves the server.
 * `status` is ACTIVE only after a fresh runtime verification succeeded.
 */
export type CertificatePublic = Omit<Certificate, "privateKey"> & {
	status: CertificateStatus;
	/** Status derived from X.509 metadata alone, before runtime verification. */
	metadataStatus: CertificateMetadataStatus;
	daysUntilExpiration: number | null;
	runtime: CertificateRuntimeObservation;
	lastVerification: string | null;
	runtimeIssue: string | null;
	remediation: string | null;
	serialNumber: string | null;
	fingerprintSha256: string | null;
	signatureAlgorithm: string | null;
	subject: string | null;
	chainLength: number;
};

/** Inventory row: a public certificate plus its target server label. */
export type CertificateInventoryItem = CertificatePublic & {
	server: { name: string; ipAddress: string } | null;
};

/**
 * Derives the lifecycle state Notploy displays. Mirrors the states of issue #59:
 * a certificate without validity dates cannot be judged yet, so it stays
 * `pending` until its metadata has been extracted.
 */
export const getCertificateStatus = (
	certificate: Pick<Certificate, "notBefore" | "notAfter">,
	now = new Date(),
): CertificateMetadataStatus => {
	if (!certificate.notBefore || !certificate.notAfter) return "pending";
	const notAfter = certificate.notAfter.getTime();
	const notBefore = certificate.notBefore.getTime();
	if (notAfter < now.getTime()) return "expired";
	if (notBefore > now.getTime()) return "pending";
	const daysLeft = (notAfter - now.getTime()) / 1000 / 60 / 60 / 24;
	return daysLeft <= CERTIFICATE_EXPIRING_DAYS ? "expiring" : "active";
};

const parseInventoryMetadata = (certificateData: string) => {
	try {
		const parsed = parseCertificate(certificateData);
		return {
			serialNumber: parsed.serialNumber,
			fingerprintSha256: parsed.fingerprintSha256,
			signatureAlgorithm: parsed.signatureAlgorithm || null,
			subject: parsed.subjectDistinguishedName || parsed.subject || null,
			chainLength: (certificateData.match(/-----BEGIN CERTIFICATE-----/g) ?? []).length,
		};
	} catch {
		return {
			serialNumber: null,
			fingerprintSha256: null,
			signatureAlgorithm: null,
			subject: null,
			chainLength: (certificateData.match(/-----BEGIN CERTIFICATE-----/g) ?? []).length,
		};
	}
};

export const toPublicCertificate = (
	certificate: Certificate,
	runtime?: CertificateRuntimeObservation,
): CertificatePublic => {
	const { privateKey: _privateKey, ...rest } = certificate;
	const now = Date.now();
	const metadataStatus = getCertificateStatus(certificate);
	const observation =
		runtime ??
		unverifiedObservation(
			metadataStatus === "expired"
				? "CERTIFICATE_EXPIRED"
				: metadataStatus === "pending"
					? "CERTIFICATE_NOT_YET_VALID"
					: "RUNTIME_NOT_VERIFIED",
			null,
		);
	const verifiedAt = observation.checkedAt ? Date.parse(observation.checkedAt) : NaN;
	const fresh =
		observation.status === "VERIFIED" &&
		observation.verified &&
		!observation.stale &&
		Number.isFinite(verifiedAt) &&
		now - verifiedAt <= maxVerificationAgeMs();
	const status: CertificateStatus =
		metadataStatus === "expired" || metadataStatus === "pending"
			? metadataStatus
			: fresh
				? metadataStatus
				: "unverified";
	return {
		...rest,
		status,
		metadataStatus,
		...parseInventoryMetadata(certificate.certificateData),
		daysUntilExpiration: certificate.notAfter
			? Math.floor((certificate.notAfter.getTime() - now) / 1000 / 60 / 60 / 24)
			: null,
		runtime: { ...observation, stale: observation.checkedAt ? now - verifiedAt > maxVerificationAgeMs() : false },
		lastVerification: observation.checkedAt,
		runtimeIssue: observation.issueCode,
		remediation: observation.remediation,
	};
};

/**
 * Extracts the metadata Notploy persists alongside the PEM so the inventory can
 * show issuer, SANs and expiration without re-parsing on every read.
 */
const certificateMetadata = (certificateData: string) => {
	try {
		const parsed: ParsedCertificate = parseCertificate(certificateData);
		return {
			notBefore: parsed.notBefore,
			notAfter: parsed.notAfter,
			issuer: parsed.issuer,
			commonName: parsed.commonName,
			subjectAltNames: parsed.hostnames,
		};
	} catch {
		// Unparsable certificates are rejected by validation before reaching
		// this point; store what we can instead of failing the write.
		return {
			notBefore: null,
			notAfter: null,
			issuer: null,
			commonName: null,
			subjectAltNames: [],
		};
	}
};

export const findCertificateById = async (certificateId: string) => {
	const certificate = await db.query.certificates.findFirst({
		where: eq(certificates.certificateId, certificateId),
	});

	if (!certificate) {
		throw new TRPCError({
			code: "NOT_FOUND",
			message: "Certificate not found",
		});
	}

	return certificate;
};

export interface ResolverUsage {
	domainId: string;
	host: string;
}

/**
 * Domains and the control plane that reference a certificate resolver. Used to
 * refuse deleting a certificate that is still serving traffic. A resolver name
 * is the certificate's `certificatePath`: that is the directory Traefik watches
 * and the value users pick in the domain form.
 */
export const findResolverUsage = async (
	resolver: string,
): Promise<ResolverUsage[]> => {
	const inUse = await db
		.select({ domainId: domains.domainId, host: domains.host })
		.from(domains)
		.where(
			and(
				eq(domains.certificateType, "custom"),
				eq(domains.customCertResolver, resolver),
			),
		);

	const { getWebServerSettings } = await import("./web-server-settings");
	const settings = await getWebServerSettings();

	if (
		settings?.certificateType === "custom" &&
		settings.customCertResolver === resolver
	) {
		inUse.push({ domainId: "control-plane", host: "notploy dashboard" });
	}

	return inUse;
};

export const createCertificate = async (
	certificateData: z.infer<typeof apiCreateCertificate> & {certificatePath?:string},
	organizationId: string,
) => {
	const certificate = await db
		.insert(certificates)
		.values({
			...certificateData,
			organizationId: organizationId,
			...certificateMetadata(certificateData.certificateData),
		})
		.returning();

	if (!certificate || certificate[0] === undefined) {
		throw new TRPCError({
			code: "BAD_REQUEST",
			message: "Failed to create the certificate",
		});
	}

	const cer = certificate[0];

	// Awaited: returning before the files exist reports success for a
	// certificate Traefik cannot serve yet.
	try {
		await createCertificateFiles(cer);
	} catch (error) {
		// Roll back the row so a failed deploy does not leave a certificate
		// listed in the UI with no material on disk.
		await db
			.delete(certificates)
			.where(eq(certificates.certificateId, cer.certificateId));
		throw new TRPCError({
			code: "INTERNAL_SERVER_ERROR",
			message: "Failed to write the certificate files",
		});
	}

	invalidateCertificateRuntimeCache(cer.certificateId);
	return cer;
};

/** Routes referencing a certificate through a persisted TLS plan. */
export const findTlsPlanCertificateUsage = async (certificate: Certificate) => {
	const pathRef = certificate.certificatePath;
	const idRef = certificate.certificateId;
	const matches = (plan: unknown) => {
		if (!plan || typeof plan !== "object") return false;
		const value = plan as { certificatePath?: string | null; certificateId?: string | null };
		return value.certificatePath === pathRef || value.certificateId === idRef;
	};
	const domainRows = await db.query.domains.findMany({ columns: { host: true, tlsPlan: true } });
	const settingsRows = await db.query.webServerSettings.findMany({ columns: { host: true, tlsPlan: true } });
	const authRows = await db.query.forwardAuthSettings.findMany({ columns: { authDomain: true, tlsPlan: true } });
	return [
		...domainRows.filter((row) => matches(row.tlsPlan)).map((row) => ({ host: row.host })),
		...settingsRows.filter((row) => matches(row.tlsPlan)).map((row) => ({ host: row.host ?? "notploy dashboard" })),
		...authRows.filter((row) => matches(row.tlsPlan)).map((row) => ({ host: row.authDomain })),
	];
};

export const removeCertificateById = async (certificateId: string) => {
	const certificate = await findCertificateById(certificateId);
	const certDir = certificateDirectory(certificate.certificatePath,!!certificate.serverId);
 if (!certificate.serverId && fs.existsSync(certDir) && fs.realpathSync(certDir)!==path.resolve(certDir)) throw new Error("Unsafe certificate directory");

	const uses = [
		...(await findResolverUsage(certificate.certificatePath)),
		...(await findTlsPlanCertificateUsage(certificate)),
	];
	if (uses.length) {
		throw new TRPCError({
			code: "BAD_REQUEST",
			message: `This certificate is still used by: ${uses
				.map((use) => use.host)
				.join(", ")}. Detach it from those domains first.`,
		});
	}

	if (certificate.serverId) {
		await execAsyncRemote(certificate.serverId, `test "$(realpath ${quote([certDir])})" = ${quote([certDir])} && rm -rf ${quote([certDir])}`);
	} else {
		await removeDirectoryIfExistsContent(certDir);
	}

	const result = await db
		.delete(certificates)
		.where(eq(certificates.certificateId, certificateId))
		.returning();

	if (!result) {
		throw new TRPCError({
			code: "BAD_REQUEST",
			message: "Failed to delete the certificate",
		});
	}

	invalidateCertificateRuntimeCache(certificateId);
	return result;
};

export function certificateDirectory(name:string,remote:boolean){
 if(!/^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(name)) throw new Error("Unsafe certificate path");
 return path.join(paths(remote).CERTIFICATES_PATH,name);
}

// Immutable generations: only the YAML pointer is switched, after both files are durable.
/**
 * Keep the active generation and a bounded set of recent generations.
 * Never remove material referenced by certificate.yml or by another route.
 */
const referencedGenerations=(config:string)=>new Set([...config.matchAll(/([a-zA-Z0-9-]+)\.(?:crt|key)/g)].map(m=>m[1]!));

/**
 * Keep the active generation and a bounded set of recent generations.
 * Never remove material referenced by certificate.yml or by the previous
 * operational pointer. Ordering uses real file modification times, not random
 * generation-name ordering. If active references cannot be read, cleanup is
 * skipped instead of deleting potentially operational material.
 */
export const cleanupCertificateGenerations = async (
	certificate: Certificate,
	keep = 3,
	preserve: Set<string> = new Set(),
) => {
	try {
		const dir=certificateDirectory(certificate.certificatePath,!!certificate.serverId);
		let generations: Array<{name:string;mtime:number}> = [];
		let active = new Set<string>();
		if(certificate.serverId){
			const {stdout}=await execAsyncRemote(certificate.serverId,`cat ${quote([path.join(dir,"certificate.yml")])} 2>/dev/null || true`);
			active=referencedGenerations(stdout);
			const previous=await execAsyncRemote(certificate.serverId,`cat ${quote([path.join(dir,"certificate.yml.previous")])} 2>/dev/null || true`);
			for(const name of referencedGenerations(previous.stdout)) preserve.add(name);
			const listed=await execAsyncRemote(certificate.serverId,`{ find ${quote([dir])} -maxdepth 1 -type f -name '*.crt' -printf '%T@ %f\n'; find ${quote([dir])} -maxdepth 1 -type f -name '*.key' -printf '%T@ %f\n'; } 2>/dev/null || true`);
			const times=new Map<string,number>();
			for(const line of listed.stdout.split("\n")){
				const match=line.trim().match(/^(\d+(?:\.\d+)?)\s+([a-zA-Z0-9-]+)\.(?:crt|key)$/);
				if(!match) continue;
				const name=match[2]!;
				times.set(name,Math.max(times.get(name)??0,Number(match[1])));
			}
			generations=[...times.entries()].map(([name,mtime])=>({name,mtime}));
		}else{
			if(!fs.existsSync(dir)) return;
			if(fs.realpathSync(dir)!==path.resolve(dir)) return;
			const configPath=path.join(dir,"certificate.yml");
			const config=fs.existsSync(configPath)?fs.readFileSync(configPath,"utf8"):"";
			active=referencedGenerations(config);
			const previousPath=path.join(dir,"certificate.yml.previous");
			if(fs.existsSync(previousPath)){
				for(const name of referencedGenerations(fs.readFileSync(previousPath,"utf8"))) preserve.add(name);
			}
			const times=new Map<string,number>();
			for(const entry of fs.readdirSync(dir)){
				const match=entry.match(/^([a-zA-Z0-9-]+)\.(crt|key)$/);
				if(!match) continue;
				const name=match[1]!;
				const stat=fs.statSync(path.join(dir,entry));
				times.set(name,Math.max(times.get(name)??0,stat.mtimeMs));
			}
			generations=[...times.entries()].map(([name,mtime])=>({name,mtime}));
		}
		if(active.size===0) return;
		generations.sort((a,b)=>a.mtime-b.mtime);
		const keepNames=new Set([...active,...preserve,...generations.slice(-keep).map(g=>g.name)]);
		const obsolete=generations.map(g=>g.name).filter(name=>!keepNames.has(name)).slice(0,50);
		for(const name of obsolete){
			for(const ext of ["crt","key"]){
				const target=path.join(dir,`${name}.${ext}`);
				if(certificate.serverId) await execAsyncRemote(certificate.serverId,`rm -f ${quote([target])}`).catch(()=>undefined);
				else fs.rmSync(target,{force:true});
			}
		}
	} catch { /* best-effort bounded cleanup */ }
};

export const createCertificateFiles = async (certificate: Certificate) => {
 const {serverId,certificatePath,certificateData,privateKey}=certificate;
 // Reject mismatched material before any pointer can reference it.
 parseCertificate(certificateData);
 if(!privateKeyMatchesCertificate(certificateData,privateKey)) throw new Error("CERTIFICATE_KEY_MISMATCH");
 await withTraefikLock({ serverId, resource: `certificate:${certificatePath}` }, async () => {
 const dir=certificateDirectory(certificatePath,!!serverId);
 const generation=randomUUID();
 const certFile=path.join(dir,`${generation}.crt`);
 const keyFile=path.join(dir,`${generation}.key`);
 const tmp=path.join(dir,`${generation}.tmp`);
 const config=path.join(dir,"certificate.yml");
 const previousConfig=path.join(dir,"certificate.yml.previous");
 const yaml=stringify({tls:{certificates:[{certFile,keyFile}]}});
 let previousYaml="";
 if(serverId){
  const q=quote([dir]);
  try {
   await execAsyncRemote(serverId,`set -eu
umask 077
mkdir -p ${q}
test "$(realpath ${q})" = ${q}`);
   previousYaml=(await execAsyncRemote(serverId,`cat ${quote([config])} 2>/dev/null || true`)).stdout??"";
   await writeFileRemote(serverId,certFile,certificateData,true);
   await writeFileRemote(serverId,keyFile,privateKey,true);
   await writeFileRemote(serverId,tmp,yaml,true);
   if(previousYaml.trim() && referencedGenerations(previousYaml).size>0){
    const prevTmp=`${previousConfig}.${randomUUID()}.tmp`;
    const encoded=Buffer.from(previousYaml,"utf8").toString("base64");
    await execAsyncRemote(serverId,`set -eu; umask 077; printf '%s' ${quote([encoded])} | base64 -d > ${quote([prevTmp])} && mv -fT ${quote([prevTmp,previousConfig])}`);
   }
   await execAsyncRemote(serverId,`mv -fT ${quote([tmp,config])}`);
  } catch (error) {
   await execAsyncRemote(serverId,`rm -f ${quote([certFile,keyFile,tmp])}`).catch(()=>undefined);
   throw error;
  }
 }else{
  fs.mkdirSync(dir,{recursive:true,mode:0o700});
  if(fs.realpathSync(dir)!==path.resolve(dir)) throw new Error("Unsafe certificate directory");
  try {
   previousYaml=fs.existsSync(config)?fs.readFileSync(config,"utf8"):"";
   for(const [file,content] of [[certFile,certificateData],[keyFile,privateKey],[tmp,yaml]] as const){
    fs.writeFileSync(file,content,{flag:"wx",mode:0o600,flush:true});
   }
   if(previousYaml.trim() && referencedGenerations(previousYaml).size>0){
    atomicWriteLocalFile(previousConfig,previousYaml);
   }
   fs.renameSync(tmp,config);
  } catch (error) {
   for(const file of [certFile,keyFile,tmp]) fs.rmSync(file,{force:true});
   throw error;
  }
 }
 await cleanupCertificateGenerations(certificate,3,referencedGenerations(previousYaml));
 });
};

const atomicWriteLocalFile=(target:string,content:string)=>{
 const tmp=`${target}.${randomUUID()}.tmp`;
 try{
  fs.writeFileSync(tmp,content,{flag:"wx",mode:0o600,flush:true});
  fs.renameSync(tmp,target);
 }catch(error){
  fs.rmSync(tmp,{force:true});
  throw error;
 }
};

export const updateCertificate = async (
	certificateId: string,
	updates: {
		name?: string;
		certificateData?: string;
		privateKey?: string;
	},
) => {
	return db.transaction(async tx=>{
 const updated = await tx
		.update(certificates)
		.set({
			...updates,
			...(updates.certificateData
				? certificateMetadata(updates.certificateData)
				: {}),
			updatedAt: new Date(),
		})
		.where(eq(certificates.certificateId, certificateId))
		.returning();

	if (!updated || updated[0] === undefined) {
		throw new TRPCError({
			code: "BAD_REQUEST",
			message: "Failed to update the certificate",
		});
	}

	const cert = updated[0];

	// If cert data or private key changed, rewrite files
	if (updates.certificateData || updates.privateKey) {
		await createCertificateFiles(cert);
	}
	// A replacement certificate must never inherit an older observation.
	invalidateCertificateRuntimeCache(certificateId);

	return cert;
 });
};

/**
 * Columns safe to expose. `privateKey` is excluded at the SQL level so a list
 * request never loads secret material into memory.
 */
const publicColumns = {
	certificateId: certificates.certificateId,
	name: certificates.name,
	certificateData: certificates.certificateData,
	certificatePath: certificates.certificatePath,
	autoRenew: certificates.autoRenew,
	organizationId: certificates.organizationId,
	serverId: certificates.serverId,
	notBefore: certificates.notBefore,
	notAfter: certificates.notAfter,
	issuer: certificates.issuer,
	commonName: certificates.commonName,
	subjectAltNames: certificates.subjectAltNames,
	createdAt: certificates.createdAt,
	updatedAt: certificates.updatedAt,
} as const;

type PublicCertificateRow = {
	[K in keyof typeof publicColumns]: Certificate[K];
};

type DomainCandidateRow = {
	host?: string | null;
	applicationId?: string | null;
	composeId?: string | null;
	previewDeploymentId?: string | null;
};

/**
 * Concrete managed hostnames associated with a certificate. Includes the
 * certificate's own concrete SAN entries plus enabled managed domains covered
 * by the same organization/server (so wildcard certificates are verified
 * against real routes, never against invented subdomains).
 */
const managedHostnamesForCertificate = async (
	certificate: Pick<
		Certificate,
		"organizationId" | "serverId" | "certificateData" | "subjectAltNames"
	>,
	domainRows: DomainCandidateRow[],
): Promise<string[]> => {
	let parsedHostnames = certificate.subjectAltNames ?? [];
	if (!parsedHostnames.length) {
		try {
			parsedHostnames = parseCertificate(certificate.certificateData).hostnames;
		} catch {
			parsedHostnames = [];
		}
	}
	const hosts = new Set<string>(
		parsedHostnames
			.map((value) => value.trim().toLowerCase().replace(/\.$/, ""))
			.filter((value) => value && !value.includes("*")),
	);
	if (!parsedHostnames.length || !domainRows.length) return [...hosts];
	const matches = domainRows.filter(
		(row) =>
			row.host &&
			parsedHostnames.some((name) =>
				hostnameMatchesCertificate(row.host!.trim().toLowerCase(), name),
			),
	);
	if (!matches.length) return [...hosts];
	const { domainTarget } = await import("./tls-plan");
	for (const row of matches) {
		try {
			const target = await domainTarget(row as never);
			const host = row.host!.trim().toLowerCase().replace(/\.$/, "");
			if (
				host &&
				!host.includes("*") &&
				target.organizationId === certificate.organizationId &&
				(target.composeType === "docker-compose" ? null : target.serverId) ===
					(certificate.serverId ?? null)
			)
				hosts.add(host);
		} catch {
			// Not an authorized managed route for this certificate.
		}
	}
	return [...hosts];
};

const loadEnabledDomainCandidates = async (): Promise<DomainCandidateRow[]> => {
	const query = db.query?.domains;
	if (typeof query?.findMany !== "function") return [];
	try {
		return await query.findMany({
			where: eq(domains.enabled, true),
			columns: {
				host: true,
				applicationId: true,
				composeId: true,
				previewDeploymentId: true,
			},
		});
	} catch {
		return [];
	}
};

/** Certificates of an organization, without any secret material. */
export const findCertificatesByOrganization = async (
	organizationId: string,
): Promise<CertificateInventoryItem[]> => {
	// The inventory needs the target server label, so the server row is joined in.
	// It stays a projection: `privateKey` is never selected.
	const rows = await db
		.select({
			...publicColumns,
			serverName: server.name,
			serverIpAddress: server.ipAddress,
		})
		.from(certificates)
		.leftJoin(server, eq(certificates.serverId, server.serverId))
		.where(eq(certificates.organizationId, organizationId));
	const domainRows = await loadEnabledDomainCandidates();

	// Bounded concurrency: a large inventory must not open hundreds of
	// simultaneous TLS probes.
	return boundedMap(rows, 8, async (row) => {
		const { serverName, serverIpAddress, ...certificateRow } = row;
		const certificate =
			certificateRow as unknown as PublicCertificateRow as Certificate;
		const metadataStatus = getCertificateStatus(certificate);
		let runtime: CertificateRuntimeObservation;
		if (metadataStatus === "expired" || metadataStatus === "pending") {
			runtime = unverifiedObservation(
				metadataStatus === "expired"
					? "CERTIFICATE_EXPIRED"
					: "CERTIFICATE_NOT_YET_VALID",
				null,
			);
		} else {
			const hostnames = await managedHostnamesForCertificate(
				certificate,
				domainRows,
			);
			runtime = await observeCertificateRuntime({
				certificateId: certificate.certificateId,
				organizationId: certificate.organizationId,
				serverId: certificate.serverId,
				certificateData: certificate.certificateData,
				hostnames,
				originAddresses: serverIpAddress ? [serverIpAddress] : undefined,
			});
		}
		return {
			...toPublicCertificate(certificate, runtime),
			server:
				serverName && serverIpAddress
					? { name: serverName, ipAddress: serverIpAddress }
					: null,
		};
	});
};

export const findPublicCertificateById = async (certificateId: string) => {
	const certificate = await findCertificateById(certificateId);
	const metadataStatus = getCertificateStatus(certificate);
	let runtime: CertificateRuntimeObservation;
	if (metadataStatus === "expired" || metadataStatus === "pending") {
		runtime = unverifiedObservation(
			metadataStatus === "expired"
				? "CERTIFICATE_EXPIRED"
				: "CERTIFICATE_NOT_YET_VALID",
			null,
		);
	} else {
		const hostnames = await managedHostnamesForCertificate(
			certificate,
			await loadEnabledDomainCandidates(),
		);
		let originAddresses: string[] | undefined;
		try {
			if (certificate.serverId) {
				const targetServer = await db.query.server.findFirst({
					where: eq(server.serverId, certificate.serverId),
					columns: { ipAddress: true },
				});
				if (targetServer?.ipAddress) originAddresses = [targetServer.ipAddress];
			}
		} catch {
			originAddresses = undefined;
		}
		runtime = await observeCertificateRuntime({
			certificateId: certificate.certificateId,
			organizationId: certificate.organizationId,
			serverId: certificate.serverId,
			certificateData: certificate.certificateData,
			hostnames,
			originAddresses,
		});
	}
	return toPublicCertificate(certificate, runtime);
};

