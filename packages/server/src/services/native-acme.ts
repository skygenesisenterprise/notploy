import { createHash } from "node:crypto";
import * as acme from "acme-client";
import { eq, sql } from "drizzle-orm";
import { db, certificates, domains } from "../db";
import { hostnameMatchesCertificate, validateCertificate, verifyChain } from "../utils/tls/certificate";
import { probeTlsEndpoint } from "../utils/tls/runtime-probe";
import { sleep } from "../utils/process/execAsync";
import { completeOrder, retryPolicy, type PendingOrder } from "../utils/tls/order";
import type { TlsPlan } from "../utils/tls/strategy";
import { checkpoint, saveCheckpoint } from "./acme-state";
import { createCertificate, updateCertificate } from "./certificate";
import { challengeAdapter, challengeTarget, cleanupReceipt } from "./dns-challenge";
import { domainTarget, effectiveEmail, nativeRoutes, traefikOwns } from "./tls-plan";

const directory=()=>process.env.NOTPLOY_ACME_STAGING==="true" ? acme.directory.letsencrypt.staging : acme.directory.letsencrypt.production;
const hash=(...fields:unknown[])=>createHash("sha256").update(JSON.stringify(fields)).digest("hex");
const key=(p:TlsPlan)=>hash(directory(),p.organizationId,p.serverId,p.hostname);
interface Account {accountKey:string;accountUrl?:string;email:string}
interface Lifecycle {
	next:number;
	failures:number;
	code?:string;
	status:string;
	verifiedAt?:number;
	fingerprint?:string;
}
export const nativeStatus=(p:TlsPlan)=>checkpoint<Lifecycle>(`status:${key(p)}`);

/**
 * A wildcard certificate has no single endpoint to handshake with. Use an
 * already-enabled concrete domain covered by the same wildcard and owned by
 * the same project/server; never invent a public hostname for an app.
 */
async function probeHostname(plan:TlsPlan) {
	if(!plan.hostname.startsWith("*.")) return plan.hostname;
	const rows=await db.query.domains.findMany({where:eq(domains.enabled,true),
		columns:{host:true,applicationId:true,composeId:true,previewDeploymentId:true}});
	for(const row of rows) {
		const host=row.host?.trim().toLowerCase().replace(/\.$/,"");
		if(!host || host.startsWith("*.") || !hostnameMatchesCertificate(host,plan.hostname)) continue;
		const target=await domainTarget(row);
		if(target.organizationId===plan.organizationId && target.serverId===plan.serverId) return host;
	}
	return null;
}

/**
 * A certificate is not usable until Traefik is observed serving that exact
 * leaf. File writes and DB rows only prove deployment intent. Two bounded
 * attempts cover the file-provider reload; anything else stays retryable.
 */
async function verifyDeployment(plan:TlsPlan, certificatePem:string, staging:boolean) {
	const hostname=await probeHostname(plan);
	if(!hostname) return {status:"VERIFYING",code:"WILDCARD_PROBE_HOST_REQUIRED"};
	for (let attempt=0;attempt<2;attempt++) {
		const probe=await probeTlsEndpoint({
			hostname,
			serverId:plan.serverId,
			expectedCertificatePem:certificatePem,
			allowUntrustedChain:staging,
			timeoutMs:5000,
		});
		if(probe.ok && probe.certificate) return {status:"active",verifiedAt:Date.now(),fingerprint:probe.certificate.fingerprint};
		if(attempt===0) await sleep(1000);
	}
	return {status:"VERIFYING",code:"CERTIFICATE_NOT_SERVED"};
}

async function account(plan:TlsPlan) {
	const email=await effectiveEmail(plan.serverId);
	const id=`account:${hash(directory(),plan.organizationId,plan.serverId)}`;
	let saved=await checkpoint<Account>(id);
	if(!saved) {
		saved={accountKey:(await acme.crypto.createPrivateKey()).toString(),email};
		await saveCheckpoint(id,saved);
	}
	const client=new acme.Client({directoryUrl:directory(),accountKey:saved.accountKey,accountUrl:saved.accountUrl,backoffAttempts:8,backoffMax:15000});
	const contact=[`mailto:${email}`];
	if(!saved.accountUrl){
		await client.createAccount({termsOfServiceAgreed:true,contact});
		await saveCheckpoint(id,{...saved,email,accountUrl:client.getAccountUrl()});
	}else if(saved.email!==email){
		await client.updateAccount({contact});
		await saveCheckpoint(id,{...saved,email});
	}
	return client;
}

export async function revokeNativeCertificate(plan:TlsPlan) {
	const cert=await db.query.certificates.findFirst({where:eq(certificates.certificatePath,`native-${key(plan)}`)});
	if(!cert || cert.organizationId!==plan.organizationId || cert.serverId!==plan.serverId) throw new Error("CERTIFICATE_OWNERSHIP_CONFLICT");
	await (await account(plan)).revokeCertificate(cert.certificateData.split("-----END CERTIFICATE-----")[0]+"-----END CERTIFICATE-----");
	await saveCheckpoint(`status:${key(plan)}`,{status:"revoked",next:Number.MAX_SAFE_INTEGER,failures:0});
}

async function reconcile(plan:TlsPlan){
	const id=key(plan);
	const path=`native-${id}`;
	const orderId=`order:${id}`;
	const {hostname,serverId,organizationId}=plan;
	const rows=await db.query.certificates.findMany({columns:{certificateId:true,serverId:true,organizationId:true,certificatePath:true,certificateData:true,notAfter:true,notBefore:true,subjectAltNames:true}});
	const existing=rows.find(c=>c.certificatePath===path);
	const covering=rows.filter(c=>c.serverId===serverId && c.subjectAltNames?.some(n=>hostnameMatchesCertificate(hostname,n)));
	if(covering.some(c=>c.organizationId!==organizationId)) throw new Error("CERTIFICATE_OWNERSHIP_CONFLICT");
	const active=existing ?? covering.find(c=>c.notAfter && c.notAfter.getTime()>Date.now() && verifyChain(c.certificateData,true));
	if(active?.notAfter && active.notBefore) {
		const expires=active.notAfter.getTime();
		const renew=expires-Math.min(30*86400000,(expires-active.notBefore.getTime())/3);
		if(renew>Date.now() || (!existing && expires>Date.now())) {
			await saveCheckpoint(orderId);
			const lifecycle=await nativeStatus(plan);
			const staging=directory()===acme.directory.letsencrypt.staging;
			if(!lifecycle?.verifiedAt || Date.now()-lifecycle.verifiedAt>86400000) {
				const verification=await verifyDeployment(plan,active.certificateData,staging);
				if(verification.status!=="active") return {...verification,next:Date.now()+60000};
				return {...verification,next:existing?renew:Math.min(expires,Date.now()+3600000)};
			}
			return {status:"active",next:existing?renew:Math.min(expires,Date.now()+3600000),verifiedAt:lifecycle.verifiedAt};
		}
	}
	if(await traefikOwns(serverId,hostname)) throw new Error("CERTIFICATE_OWNERSHIP_CONFLICT");
	await challengeTarget(organizationId,hostname);
	const client=await account(plan);
	const order=await checkpoint<PendingOrder>(orderId);
	if(!order) {
		const quotaId=`quota:${hash(directory(),organizationId)}`;
		const recent=(await checkpoint<number[]>(quotaId)??[]).filter(t=>t>Date.now()-3600000);
		if(recent.length>=20) throw new Error("ACME_RATE_LIMITED");
		await saveCheckpoint(quotaId,[...recent,Date.now()]);
	}
	const material=await completeOrder(client,[hostname],challengeAdapter(organizationId),order,p=>saveCheckpoint(orderId,p));
	const validation=validateCertificate(material.certificateData,material.privateKey,{requiredHostnames:[hostname]});
	if(validation.missingHostnames.length) throw new Error("CERTIFICATE_HOSTNAME_MISMATCH");
	const staging=directory()===acme.directory.letsencrypt.staging;
	if(!validation.valid || !verifyChain(material.certificateData,!staging)) throw new Error("CERTIFICATE_NOT_TRUSTED");
	if(staging) return {status:"staging-validated",next:Date.now()+86400000};
	if(!(await nativeRoutes()).some(p=>key(p)===id)) {
		await saveCheckpoint(orderId);
		return {status:"cancelled",next:0};
	}
	try {
		if(existing) await updateCertificate(existing.certificateId,material);
		else await createCertificate({...material,name:hostname,serverId:serverId??undefined,autoRenew:true,certificatePath:path},organizationId);
	} catch { throw new Error("TRAEFIK_CONFIGURATION_FAILED"); }
	const verification=await verifyDeployment(plan,material.certificateData,staging);
	await saveCheckpoint(orderId);
	if(verification.status!=="active") return {...verification,next:Date.now()+60000};
	return {...verification,next:Date.now()+3600000};
}

// One transaction lock covers account registration, order submission, DNS
// receipts and replacement. PostgreSQL releases it on connection loss.
export async function reconcileCertificates(){
	await db.transaction(async tx=>{
		const [lock]=await tx.execute(sql`select pg_try_advisory_xact_lock(hashtext('notploy.native-acme')) as acquired`);
		if(!lock?.acquired) return;
		await cleanupReceipt();
		const plans=await nativeRoutes();
		for(const plan of plans) {
			const id=`status:${key(plan)}`;
			let state:Lifecycle|undefined;
			// acme-client otherwise sleeps inside its transport for Retry-After.
			// Hand that response to the durable scheduler before losing headers.
			const request=acme.axios.interceptors.request.use(config=>{
				Object.assign(config,{retryAttempt:100});
				config.timeout=15000;
				return config;
			});
			const response=acme.axios.interceptors.response.use(result=>{
				if(result.status===429 || (result.status===503 && result.headers["retry-after"])) {
					throw Object.assign(new Error("ACME_RATE_LIMITED"),{response:{status:result.status,headers:{"retry-after":result.headers["retry-after"]}}});
				}
				return result;
			});
			const cooldown=`cooldown:${hash(directory(),plan.organizationId,plan.serverId)}`;
			try {
				state=await nativeStatus(plan);
				if(state && state.next>Date.now()) continue;
				const until=await checkpoint<number>(cooldown);
				if(until && until>Date.now()){
					await saveCheckpoint(id,{status:"retry",code:"ACME_RATE_LIMITED",failures:0,next:until});
					continue;
				}
				await saveCheckpoint(id,{...await reconcile(plan),failures:0});
			} catch(error) {
				const failures=state?.failures??0;
				const failure=retryPolicy(error,failures);
				if(failure.code==="ACME_RATE_LIMITED") await saveCheckpoint(cooldown,failure.next);
				await saveCheckpoint(id,{...failure,status:"retry",failures:failures+1});
				console.warn("Native ACME",key(plan),failure.code);
			}finally{
				acme.axios.interceptors.request.eject(request);
				acme.axios.interceptors.response.eject(response);
			}
			// Keep the advisory transaction lock and ACME interceptors scoped
			// to one plan per tick. Per-plan checkpoints/cooldowns isolate retries.
			break;
		}
	});
}
