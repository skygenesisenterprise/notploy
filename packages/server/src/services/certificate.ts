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
import { parseCertificate } from "@notploy/server/utils/tls/certificate";
import { TRPCError } from "@trpc/server";
import { and, eq } from "drizzle-orm";
import { quote } from "shell-quote";
import { stringify } from "yaml";
import type { z } from "zod";

import { writeFileRemote,execAsyncRemote } from "../utils/process/execAsync";

export type Certificate = typeof certificates.$inferSelect;

/** Days before expiration at which a certificate is considered expiring. */
export const CERTIFICATE_EXPIRING_DAYS = 30;

export type CertificateStatus = "pending" | "active" | "expiring" | "expired";

/**
 * Certificate metadata safe to expose through the API. `privateKey` is
 * deliberately absent: it is secret material and never leaves the server.
 */
export type CertificatePublic = Omit<Certificate, "privateKey"> & {
	status: CertificateStatus;
	daysUntilExpiration: number | null;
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
): CertificateStatus => {
	if (!certificate.notBefore || !certificate.notAfter) return "pending";
	const notAfter = certificate.notAfter.getTime();
	const notBefore = certificate.notBefore.getTime();
	if (notAfter < now.getTime()) return "expired";
	if (notBefore > now.getTime()) return "pending";
	const daysLeft = (notAfter - now.getTime()) / 1000 / 60 / 60 / 24;
	return daysLeft <= CERTIFICATE_EXPIRING_DAYS ? "expiring" : "active";
};

export const toPublicCertificate = (
	certificate: Certificate,
): CertificatePublic => {
	const { privateKey: _privateKey, ...rest } = certificate;
	const now = Date.now();
	return {
		...rest,
		status: getCertificateStatus(certificate),
		daysUntilExpiration: certificate.notAfter
			? Math.floor((certificate.notAfter.getTime() - now) / 1000 / 60 / 60 / 24)
			: null,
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

	const settings = await db.query.webServerSettings.findFirst({
		columns: { certificateType: true, customCertResolver: true },
	});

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
export const cleanupCertificateGenerations = async (certificate: Certificate, keep = 2) => {
	try {
		const dir=certificateDirectory(certificate.certificatePath,!!certificate.serverId);
		let generations: string[] = [];
		let active = new Set<string>();
		if(certificate.serverId){
			const {stdout}=await execAsyncRemote(certificate.serverId,`cat ${quote([path.join(dir,"certificate.yml")])} 2>/dev/null || true`);
			active=new Set([...stdout.matchAll(/([a-zA-Z0-9-]+)\.(?:crt|key)/g)].map(m=>m[1]!));
			const listed=await execAsyncRemote(certificate.serverId,`ls -1 ${quote([dir])} 2>/dev/null || true`);
			generations=[...new Set(listed.stdout.split("\n").map(l=>l.trim()).filter(l=>/^[a-zA-Z0-9-]+\.(crt|key)$/.test(l)).map(l=>l.split(".")[0]!))];
		}else{
			if(!fs.existsSync(dir)) return;
			if(fs.realpathSync(dir)!==path.resolve(dir)) return;
			const configPath=path.join(dir,"certificate.yml");
			const config=fs.existsSync(configPath)?fs.readFileSync(configPath,"utf8"):"";
			active=new Set([...config.matchAll(/([a-zA-Z0-9-]+)\.(?:crt|key)/g)].map(m=>m[1]!));
			generations=[...new Set(fs.readdirSync(dir).filter(l=>/^[a-zA-Z0-9-]+\.(crt|key)$/.test(l)).map(l=>l.split(".")[0]!))];
		}
		const keepNames=new Set([...active,...generations.slice(-keep)]);
		const obsolete=generations.filter(name=>!keepNames.has(name)).slice(0,50);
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
 const dir=certificateDirectory(certificatePath,!!serverId);
 const generation=randomUUID();
 const certFile=path.join(dir,`${generation}.crt`);
 const keyFile=path.join(dir,`${generation}.key`);
 const tmp=path.join(dir,`${generation}.tmp`);
 const config=path.join(dir,"certificate.yml");
 const yaml=stringify({tls:{certificates:[{certFile,keyFile}]}});
 if(serverId){
  const q=quote([dir]);
  try {
   await execAsyncRemote(serverId,`set -eu
umask 077
mkdir -p ${q}
test "$(realpath ${q})" = ${q}`);
   await writeFileRemote(serverId,certFile,certificateData,true);
   await writeFileRemote(serverId,keyFile,privateKey,true);
   await writeFileRemote(serverId,tmp,yaml,true);
   await execAsyncRemote(serverId,`mv -fT ${quote([tmp,config])}`);
  } catch (error) {
   await execAsyncRemote(serverId,`rm -f ${quote([certFile,keyFile,tmp])}`).catch(()=>undefined);
   throw error;
  }
 }else{
  fs.mkdirSync(dir,{recursive:true,mode:0o700});
  if(fs.realpathSync(dir)!==path.resolve(dir)) throw new Error("Unsafe certificate directory");
  try {
   for(const [file,content] of [[certFile,certificateData],[keyFile,privateKey],[tmp,yaml]] as const){
    fs.writeFileSync(file,content,{flag:"wx",mode:0o600,flush:true});
   }
   fs.renameSync(tmp,config);
  } catch (error) {
   for(const file of [certFile,keyFile,tmp]) fs.rmSync(file,{force:true});
   throw error;
  }
 }
 void cleanupCertificateGenerations(certificate);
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

	return rows.map((row) => {
		const { serverName, serverIpAddress, ...certificateRow } = row;
		return {
			...toPublicCertificate(
				certificateRow as unknown as PublicCertificateRow as Certificate,
			),
			server:
				serverName && serverIpAddress
					? { name: serverName, ipAddress: serverIpAddress }
					: null,
		};
	});
};

export const findPublicCertificateById = async (certificateId: string) =>
	toPublicCertificate(await findCertificateById(certificateId));

