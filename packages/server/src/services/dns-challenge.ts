import { getDnsClient } from "../utils/dns";
import { discoverChallenge, publicResolver } from "../utils/dns/resolution";
import { waitForTxt, type DnsChallengeAdapter } from "../utils/tls/order";
import { findDnsProviderInOrganization, findDnsProvidersByOrganizationId } from "./dns-provider";
import { checkpoint, saveCheckpoint } from "./acme-state";
import { findServerById } from "./server";

interface Receipt {
	organizationId:string;
	providerId:string;
	zoneId:string;
	name:string;
	value:string;
	recordId?:string;
	providerType:string;
}

export async function challengeTarget(organizationId:string,hostname:string) {
	const {name,zone}=await discoverChallenge(publicResolver(),hostname);
	for(const provider of await findDnsProvidersByOrganizationId(organizationId)){
		const client=getDnsClient(provider.providerType);
		if(!client.appendTxt || provider.config.providerType!==provider.providerType) continue;
		if(provider.config.providerType==="bind" && (await findServerById(provider.config.serverId)).organizationId!==organizationId) continue;
		const zones=await client.listZones(provider.config).catch(()=>[]);
		const match=zones.find(z=>z.name.toLowerCase().replace(/\.$/,"")===zone);
		if(match) return {provider,client,zoneId:match.id,name};
	}
	throw new Error("DNS_CHALLENGE_PROVIDER_REQUIRED");
}

// Only one native operation at a time holds the scheduler lock. A durable
// receipt lets the next process complete cleanup even if the route was deleted.
export async function cleanupReceipt() {
	const receipt=await checkpoint<Receipt>("challenge");
	if(!receipt) return;
	const {providerId,organizationId,zoneId,name,value,recordId}=receipt;
	const {config,providerType}=await findDnsProviderInOrganization(providerId,organizationId);
	const client=getDnsClient(providerType);
	if(!client.appendTxt || providerType!==receipt.providerType || config.providerType!==providerType ||
		(config.providerType==="bind" && (await findServerById(config.serverId)).organizationId!==organizationId)) throw new Error("DNS_CHALLENGE_CLEANUP_FAILED");
	if(client.removeTxtValue){
		await client.removeTxtValue(config,zoneId,name,value);
		await saveCheckpoint("challenge");
		return;
	}
	const records=await client.listRecords(config,zoneId);
	const owned=records.find(r=>(!recordId || r.id===recordId) && r.type==="TXT" &&
		r.name.toLowerCase().replace(/\.$/,"")===name && r.content.replace(/^"|"$/g,"")===value);
	if(owned) await client.deleteRecord(config,zoneId,owned.id);
	await saveCheckpoint("challenge");
}

export function challengeAdapter(organizationId:string):DnsChallengeAdapter {
	return {
		async presentChallenge(host,value) {
			const {provider,client,zoneId,name}=await challengeTarget(organizationId,host);
			// Journal before the external write. A timeout can mean the provider
			// committed the record but never returned its ID. Never adopt a value
			// already present before this operation.
			const records=client.removeTxtValue ? await publicResolver().resolveTxt(name).catch(e=>{
				if(e.code!=="ENODATA" && e.code!=="ENOTFOUND") throw e;
				return [] as string[][];
			}).then(records=>records.map(parts=>parts.join(""))) :
				(await client.listRecords(provider.config,zoneId)).filter(r=>r.type==="TXT" && r.name.toLowerCase().replace(/\.$/,"")===name).map(r=>r.content.replace(/^"|"$/g,""));
			if(records.includes(value)) {
				await waitForTxt(publicResolver(),name,value);
				return;
			}
			const receipt:Receipt={organizationId,providerType:provider.providerType,providerId:provider.dnsProviderId,zoneId,name,value};
			await saveCheckpoint("challenge",receipt);
			const recordId=await client.appendTxt!(provider.config,zoneId,name,value);
			await saveCheckpoint("challenge",{...receipt,recordId});
			await waitForTxt(publicResolver(),name,value);
		},
		async cleanupChallenge(){ await cleanupReceipt(); },
	};
}
