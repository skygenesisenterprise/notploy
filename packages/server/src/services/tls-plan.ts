import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, certificates, domains } from "../db";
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
			return {...plan,strategy:"existing-certificate"};
		}
		await validate();
		return null;
	}
	if(!publicCertificateEligible) throw new Error("PUBLIC_CERTIFICATE_INELIGIBLE");
	const existing=await db.query.certificates.findMany({where:eq(certificates.organizationId,organizationId),
		columns:{serverId:true,certificateData:true,certificatePath:true,notAfter:true}});
	for(const cert of existing){
		if(cert.serverId!==serverId || !cert.notAfter || cert.notAfter<=new Date()) continue;
		try {
			if(!parseCertificate(cert.certificateData).hostnames.some(n=>hostnameMatchesCertificate(hostname,n)) ||
				!verifyChain(cert.certificateData,true)) continue;
		} catch { continue; }
		await validate(true);
		return {...plan,strategy:cert.certificatePath.startsWith("native-")?"native-dns-01":"existing-certificate"};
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
	if(route.tlsPlan?.strategy==="native-dns-01" && route.tlsPlan.hostname===hostname && route.tlsPlan.serverId===serverId)
		strategy="native-dns-01";
	await effectiveEmail(serverId,email);
	if(strategy==="native-dns-01"){
		await validate(true);
		if(await traefikOwns(serverId,hostname)) return {...plan,strategy:"existing-certificate"};
		if(!process.env.NOTPLOY_PUBLIC_DNS?.trim()) throw new Error("PUBLIC_DNS_RESOLVER_REQUIRED");
		await challengeTarget(organizationId,hostname);
	}else await validate();
	return {...plan,strategy};
}

export async function planDomain(route:RouteTls & Target & {customEntrypoint?:string|null}){
	if(!route.https && !route.customEntrypoint) return null;
	return planTls(route,await domainTarget(route));
}

export async function nativeRoutes() {
	const rows=await db.query.domains.findMany({where:eq(domains.enabled,true),
		columns:{applicationId:true,composeId:true,previewDeploymentId:true,host:true,https:true,certificateType:true,tlsPlan:true}});
	const settings=await getWebServerSettings();
	const plans:TlsPlan[]=[];
	const auth=await db.query.forwardAuthSettings.findMany({columns:{authDomain:true,https:true,certificateType:true,tlsPlan:true}});
	for(const route of [...rows,settings,...auth.map(r=>({...r,host:r.authDomain}))]) {
		const plan=route?.tlsPlan;
		if(!route?.https || route.certificateType!=="letsencrypt" || plan?.strategy!=="native-dns-01" ||
			!route.host || analyzeHostname(route.host).hostname!==plan.hostname) continue;
		if("applicationId" in route){
			const target=await domainTarget(route);
			if(plan.organizationId!==target.organizationId || plan.serverId!==target.serverId) continue;
		}
		plans.push(plan);
	}
	return plans;
}
