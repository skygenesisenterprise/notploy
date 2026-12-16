import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, certificates, domains, forwardAuthSettings, webServerSettings } from "../db";
import { analyzeHostname } from "../utils/domain-scope";
import { networkContext } from "../utils/dns/resolution";
import { hostnameMatchesCertificate, parseCertificate, verifyChain } from "../utils/tls/certificate";
import { selectChallenge, type RouteTls, type TlsPlan } from "../utils/tls/strategy";
import { challengeTarget } from "./dns-challenge";
import { failedHttpAuthorization,getStaticConfig,getTraefikAcmeResolvers,readAcmeCertificates,validateTraefikRoutingConfig } from "./traefik-runtime";
import { getWebServerSettings } from "./web-server-settings";

interface Target {
	applicationId?:string|null;
	previewDeploymentId?:string|null;
	composeId?:string|null;
}

export async function domainTarget(route:Target) {
	const preview=route.previewDeploymentId ? await db.query.previewDeployments.findFirst({
		where:(p,{eq})=>eq(p.previewDeploymentId,route.previewDeploymentId!),columns:{applicationId:true},
	}) : undefined;
	const appId=route.applicationId ?? preview?.applicationId;
	const fields={columns:{serverId:true},with:{environment:{with:{project:{columns:{organizationId:true}}}}}} as const;
	const service=appId ? await db.query.applications.findFirst({...fields,where:(a,{eq})=>eq(a.applicationId,appId)})
		:route.composeId ? await db.query.compose.findFirst({...fields,where:(c,{eq})=>eq(c.composeId,route.composeId!)}) : undefined;
	if(!service) throw new Error("DOMAIN_TARGET_REQUIRED");
	return {organizationId:service.environment.project.organizationId,serverId:service.serverId};
}

export async function effectiveEmail(serverId:string|null,provided?:string|null) {
	const config=(await getStaticConfig(serverId)).config;
	const stored=serverId ? null : provided ?? (await getWebServerSettings())?.letsEncryptEmail;
	const email=stored?.trim() || config?.certificatesResolvers?.letsencrypt?.acme?.email?.trim();
	if(!email || email==="test@localhost.com" || !z.string().email().safeParse(email).success)
		throw new Error("ACME_EMAIL_CONFIGURATION_MISMATCH");
	return email;
}

export async function traefikOwns(serverId:string|null,host:string) {
	const {config,parseError}=await getStaticConfig(serverId);
	if(parseError || !config) throw new Error("TRAEFIK_CONFIGURATION_FAILED");
	const inventory=await readAcmeCertificates(serverId,getTraefikAcmeResolvers(config));
	if(inventory.errors.some(e=>e.severity!=="info")) throw new Error("TRAEFIK_CONFIGURATION_FAILED");
	return inventory.certificates.some(c=>c.domains.concat(c.sans).some(n=>hostnameMatchesCertificate(host,n)));
}

export async function planTls(route:RouteTls & {customEntrypoint?:string|null},target:Pick<TlsPlan,"serverId"|"organizationId">,email?:string|null):Promise<TlsPlan|null>{
	if(!route.host) return null;
	const {hostname,valid,publicCertificateEligible}=analyzeHostname(route.host);
	if(!valid) throw new Error("INVALID_HOSTNAME");
	const {serverId,organizationId}=target;
	const entrypoint=route.customEntrypoint || (route.https?"websecure":"web");
	const validate=async(fileCertificate=false)=>{
		const result=await validateTraefikRoutingConfig({serverId,entrypoint,https:!!route.https,certificateType:route.certificateType,
			certResolver:route.customCertResolver,letsEncryptEmail:email,fileCertificate});
		if(!result.ok) throw new Error(result.issues.join(" "));
	};
	if(!route.https || !route.certificateType || route.certificateType==="none") {
		if(route.customEntrypoint) await validate();
		return null;
	}
	const plan={serverId,organizationId,hostname};
	if(route.certificateType==="custom"){
		if(!route.customCertResolver) throw new Error("CUSTOM_RESOLVER_REQUIRED");
		const manual=await db.query.certificates.findFirst({where:eq(certificates.certificatePath,route.customCertResolver)});
		if(manual) {
			if(manual.organizationId!==organizationId || manual.serverId!==serverId) throw new Error("CERTIFICATE_OWNERSHIP_CONFLICT");
			if(!parseCertificate(manual.certificateData).hostnames.some(n=>hostnameMatchesCertificate(hostname,n))) throw new Error("CERTIFICATE_HOSTNAME_MISMATCH");
			await validate(true);
			return {...plan,strategy:"existing-certificate",renewalOwner:"manual",certificateId:manual.certificateId,certificatePath:manual.certificatePath};
		}
		await validate();
		return null;
	}
	if(!publicCertificateEligible) throw new Error("PUBLIC_CERTIFICATE_INELIGIBLE");
	const existing=await db.query.certificates.findMany({where:eq(certificates.organizationId,organizationId),
		columns:{certificateId:true,serverId:true,certificateData:true,certificatePath:true,notAfter:true}});
	for(const cert of existing){
		if(cert.serverId!==serverId || !cert.notAfter || cert.notAfter<=new Date()) continue;
		try {
			if(!parseCertificate(cert.certificateData).hostnames.some(n=>hostnameMatchesCertificate(hostname,n)) ||
				!verifyChain(cert.certificateData,true)) continue;
		} catch { continue; }
		await validate(true);
		// Preserve the real renewal owner. A native certificate must stay under
		// the native engine; it must not become unmanaged because the route
		// currently reuses an existing certificate.
		const native=cert.certificatePath.startsWith("native-");
		return {
			...plan,
			strategy:native?"native-dns-01":"existing-certificate",
			renewalOwner:native?"native-acme":"manual",
			certificateId:cert.certificateId,
			certificatePath:cert.certificatePath,
		};
	}
	const {config}=await getStaticConfig(serverId);
	const acme=config?.certificatesResolvers?.letsencrypt?.acme;
	const view=await networkContext(hostname,serverId);
	const forced=process.env.NOTPLOY_DNS01_HOSTS?.split(",").map(h=>h.trim()).filter(Boolean).some(h=>hostnameMatchesCertificate(hostname,h));
	const http=forced || route.customEntrypoint || !acme?.httpChallenge || process.env.NOTPLOY_HTTP01==="disabled" ? "unavailable"
		: process.env.NOTPLOY_HTTP01==="verified" ? "compatible" : "unknown";
	let strategy=selectChallenge(view,http,!!process.env.NOTPLOY_PUBLIC_DNS?.trim());
	if(strategy==="traefik-http-01" && process.env.NOTPLOY_PUBLIC_DNS?.trim() &&
		await failedHttpAuthorization(hostname,serverId)) strategy="native-dns-01";
	// A persisted native route stays under the same owner across API retries.
	if(route.tlsPlan?.strategy==="native-dns-01" && route.tlsPlan.hostname===hostname && route.tlsPlan.serverId===serverId
		&& route.tlsPlan.renewalOwner!=="traefik-acme")
		strategy="native-dns-01";
	await effectiveEmail(serverId,email);
	if(strategy==="native-dns-01"){
		await validate(true);
		const planResult:TlsPlan={...plan,strategy:"native-dns-01",renewalOwner:"native-acme",
			certificateId:route.tlsPlan?.certificateId ?? null,certificatePath:route.tlsPlan?.certificatePath ?? null};
		if(await traefikOwns(serverId,hostname)) {
			return {...planResult,strategy:"existing-certificate",renewalOwner:"traefik-acme",certificateId:null,certificatePath:null};
		}
		if(!process.env.NOTPLOY_PUBLIC_DNS?.trim()) throw new Error("PUBLIC_DNS_RESOLVER_REQUIRED");
		await challengeTarget(organizationId,hostname);
		return planResult;
	}else await validate();
	return {...plan,strategy,renewalOwner:strategy==="traefik-http-01"?"traefik-acme":undefined};
}

export async function planDomain(route:RouteTls & Target & {customEntrypoint?:string|null}){
	if(!route.https && !route.customEntrypoint) return null;
	return planTls(route,await domainTarget(route));
}

const samePlan=(a:TlsPlan|undefined|null,b:TlsPlan|null)=>{
	if(!a && !b) return true;
	if(!a || !b) return false;
	return a.strategy===b.strategy && a.organizationId===b.organizationId && a.serverId===b.serverId &&
		a.hostname===b.hostname && (a.renewalOwner??null)===(b.renewalOwner??null) && a.redeployRequired===b.redeployRequired;
};

/**
 * Re-evaluate existing routes. Routes without a TLS plan (or with stale,
 * invalid plans) are migrated to the adaptive model safely. Valid existing
 * certificates are reused through `planTls`; no user recreation is required.
 * Compose routes only persist the plan (`redeployRequired`) and never restart
 * production applications silently.
 */
export async function reconcileTlsPlans(options:{persist?:boolean}={}):Promise<TlsPlan[]> {
	const persist=options.persist!==false;
	const plans:TlsPlan[]=[];
	const rows=await db.query.domains.findMany({where:eq(domains.enabled,true),
		columns:{domainId:true,applicationId:true,composeId:true,previewDeploymentId:true,host:true,https:true,certificateType:true,
			customCertResolver:true,customEntrypoint:true,tlsPlan:true,domainType:true}});
	for(const route of rows){
		if(!route.https || route.certificateType!=="letsencrypt" || !route.host) continue;
		let target:{organizationId:string;serverId:string|null};
		try { target=await domainTarget(route); } catch { continue; }
		const hostname=analyzeHostname(route.host).hostname;
		const current=route.tlsPlan;
		const validCurrent=current && current.hostname===hostname &&
			current.organizationId===target.organizationId && current.serverId===target.serverId;
		if(validCurrent && current.strategy==="native-dns-01"){
			plans.push(current);
			continue;
		}
		try {
			const next=await planTls({...route,host:hostname},target);
			const changed=!samePlan(current,next);
			const stored=next && route.domainType==="compose" && changed ? {...next,redeployRequired:true} : next;
			if(persist && changed) {
				await db.update(domains).set({tlsPlan:stored}).where(eq(domains.domainId,route.domainId));
			} else if(persist && stored?.redeployRequired && !current?.redeployRequired) {
				await db.update(domains).set({tlsPlan:stored}).where(eq(domains.domainId,route.domainId));
			}
			if(stored?.strategy==="native-dns-01") plans.push(stored);
		} catch {
			// A DNS or provider failure on one route must not block the others.
		}
	}
	// Control plane (web server) and ForwardAuth routes.
	try {
		const settings=await getWebServerSettings();
		if(settings?.https && settings.host && settings.certificateType==="letsencrypt"){
			const hostname=analyzeHostname(settings.host).hostname;
			const current=settings.tlsPlan;
			const valid=current && current.hostname===hostname && current.organizationId===current.organizationId && current.serverId===null;
			if(valid && current.strategy==="native-dns-01") plans.push(current);
			else {
				const org=await db.query.organization.findFirst({columns:{id:true}});
				if(org){
					try {
						const next=await planTls({...settings,host:hostname},{organizationId:org.id,serverId:null});
						if(persist && !samePlan(current,next)) await db.update(webServerSettings).set({tlsPlan:next}).where(eq(webServerSettings.id,settings.id));
						if(next?.strategy==="native-dns-01") plans.push(next);
					} catch { /* isolated */ }
				}
			}
		}
	} catch { /* isolated */ }
	try {
		const auth=await db.query.forwardAuthSettings.findMany({columns:{forwardAuthSettingsId:true,authDomain:true,https:true,certificateType:true,
			customCertResolver:true,tlsPlan:true,serverId:true}});
		for(const route of auth){
			if(!route.https || route.certificateType!=="letsencrypt" || !route.authDomain) continue;
			const hostname=analyzeHostname(route.authDomain).hostname;
			const current=route.tlsPlan;
			if(current && current.strategy==="native-dns-01" && current.hostname===hostname && current.serverId===route.serverId){
				plans.push(current);
				continue;
			}
			let organizationId:string|undefined;
			if(route.serverId){
				organizationId=(await db.query.server.findFirst({where:(s,{eq})=>eq(s.serverId,route.serverId!),columns:{organizationId:true}}))?.organizationId;
			} else {
				organizationId=(await db.query.organization.findFirst({columns:{id:true}}))?.id;
			}
			if(!organizationId) continue;
			try {
				const next=await planTls({...route,host:hostname},{organizationId,serverId:route.serverId??null});
				if(persist && !samePlan(current,next)) {
					await db.update(forwardAuthSettings).set({tlsPlan:next}).where(eq(forwardAuthSettings.forwardAuthSettingsId,route.forwardAuthSettingsId));
				}
				if(next?.strategy==="native-dns-01") plans.push(next);
			} catch { /* isolated */ }
		}
	} catch { /* isolated */ }
	return plans;
}

export async function nativeRoutes() {
	return await reconcileTlsPlans({persist:true});
}
