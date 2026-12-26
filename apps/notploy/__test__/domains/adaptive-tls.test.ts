import { describe,expect,it,vi } from "vitest";
import { analyzeHostname } from "@notploy/server/utils/domain-scope";
import { classifyViews,discoverChallenge,dnsStatus,isGlobalAddress,resolver,resolveAddresses,type DnsResolutionResult } from "@notploy/server/utils/dns/resolution";
import { routerTls,selectChallenge,hostRule } from "@notploy/server/utils/tls/strategy";
import { completeOrder,retryPolicy,waitForTxt,type PendingOrder } from "@notploy/server/utils/tls/order";
import { hostnameMatchesCertificate,validateCertificate,verifyChain } from "@notploy/server/utils/tls/certificate";
import { execFileSync } from "node:child_process";
import { mkdtempSync,readFileSync,rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const local:DnsResolutionResult={status:"NOERROR",addresses:["10.2.3.4","fd00::1"]};
const pub:DnsResolutionResult={status:"NOERROR",addresses:["8.8.8.8","2606:4700:4700::1111"]};
const view=(publicDns:DnsResolutionResult,privateDns=local,hostname="app.internal.dev.example.co.uk")=>({
	...analyzeHostname(hostname),publicDns,privateDns,detectedContext:classifyViews(publicDns,privateDns)
});

describe("independent DNS views",()=>{
	it.each(["192.168.1.1","172.16.0.1","100.64.1.1","127.0.0.1","fe80::1","fc00::1","::1","::ffff:10.0.0.9","169.254.1.1","224.0.0.1"])("classifies %s as non-global",ip=>expect(isGlobalAddress(ip)).toBe(false));
	it.each(["app.lan","localhost","x.home.arpa","a.test","*.co.uk","a..com","**.example.com","*.*.example.com","host;echo","192.0.2.1"])("rejects public ACME for %s",name=>expect(analyzeHostname(name).publicCertificateEligible).toBe(false));
	it("does not infer exposure from environment labels",()=>{
		expect(view(pub)).toMatchObject({detectedContext:"hybrid",registrableDomain:"example.co.uk",publicCertificateEligible:true});
		// Unknown HTTP-01 capability on a public address gets a controlled
		// HTTP-01 attempt; it must not require a DNS provider.
		expect(selectChallenge(view(pub),"unknown",true)).toBe("traefik-http-01");
		expect(selectChallenge(view(pub),"compatible",true)).toBe("traefik-http-01");
		expect(selectChallenge(view(pub,pub),"unavailable",true)).toBe("native-dns-01");
		expect(selectChallenge(view(pub,pub,"*.example.com"),"compatible",true)).toBe("native-dns-01");
	});
	it.each(["NXDOMAIN","NODATA"] as const)("supports private FQDN with %s",status=>{
		const ctx=view({status,addresses:[]});
		expect(ctx.detectedContext).toBe("private");
		expect(selectChallenge(ctx,"unknown",true)).toBe("native-dns-01");
	});
	it.each([["ESERVFAIL","SERVFAIL"],["EREFUSED","REFUSED"],["ETIMEOUT","TIMEOUT"],["ECONNRESET","NETWORK_ERROR"]])("does not misclassify %s",(code,status)=>{
		const ctx=view({status:dnsStatus({code}),addresses:[]});
		expect(ctx.publicDns.status).toBe(status);
		expect(ctx.detectedContext).toBe("unknown");
		expect(()=>selectChallenge(ctx,"unknown",true)).toThrow("DNS_LOOKUP_FAILED");
	});
	it("keeps resolver instances and family results independent",async()=>{
		const a=resolver("127.0.0.1:8053"),b=resolver("[::1]:8054");
		expect(a.getServers()).not.toEqual(b.getServers());
		vi.spyOn(a,"resolve4").mockRejectedValue({code:"ENODATA"});
		vi.spyOn(a,"resolve6").mockImplementation(async()=>["fd00::2"]);
		expect(await resolveAddresses(a,"example.com")).toEqual({status:"NOERROR",families:["NODATA","NOERROR"],addresses:["fd00::2"]});
	});
	it("finds closest delegated SOA and rejects CNAME cycles",async()=>{
		const r={resolveCname:vi.fn().mockResolvedValueOnce(["alias.example.net."]).mockResolvedValueOnce(["value.sub.example.net"]).mockResolvedValue([]),
			resolveSoa:vi.fn().mockRejectedValueOnce({code:"ENODATA"}).mockResolvedValue({}),resolveNs:vi.fn().mockResolvedValue(["ns.example.net"])};
		expect(await discoverChallenge(r,"*.example.com")).toMatchObject({zone:"sub.example.net",name:"value.sub.example.net"});
		r.resolveCname.mockResolvedValue(["alias.example.net"]);
		await expect(discoverChallenge(r,"example.com")).rejects.toThrow("DNS_DELEGATION_INVALID");
	});
});

describe("native DNS-01",()=>{
	it("requires the exact joined TXT value",async()=>{
		const r={resolveTxt:vi.fn().mockResolvedValue([["a","b"],["other"]])};
		await waitForTxt(r,"name","ab",1);
		await expect(waitForTxt(r,"name","a",1)).rejects.toThrow("DNS_CHALLENGE_PROPAGATION_FAILED");
	});
	it("resumes a wildcard order and cleans only its value after failed propagation",async()=>{
		const order={status:"pending",url:"order-1"};
		const client={createOrder:vi.fn().mockResolvedValue(order),getOrder:vi.fn().mockResolvedValue(order),
			getAuthorizations:vi.fn().mockResolvedValue([{identifier:{value:"example.com"},challenges:[{type:"dns-01"}]}]),
			getChallengeKeyAuthorization:vi.fn().mockResolvedValue("owned"),completeChallenge:vi.fn(),getCertificate:vi.fn().mockResolvedValue("chain")};
		const txt=new Set(["another-challenge"]);
		const adapter={presentChallenge:async(_:string,v:string)=>{txt.add(v);throw new Error("timeout");},
			cleanupChallenge:async(_:string,v:string)=>{txt.delete(v);}};
		let pending:PendingOrder|undefined;
		const run=()=>completeOrder(client as unknown as Parameters<typeof completeOrder>[0],["*.example.com","example.com"],adapter,pending,async p=>{pending=p;});
		await expect(run()).rejects.toThrow("timeout");
		expect([...txt]).toEqual(["another-challenge"]);
		expect(client.completeChallenge).not.toHaveBeenCalled();
		client.getOrder.mockResolvedValue({...order,status:"valid"});
		expect((await run()).certificateData).toBe("chain");
		expect(client.createOrder).toHaveBeenCalledTimes(1);
	});
	it("honors Retry-After without returning upstream secrets",()=>{
		expect(retryPolicy({message:"secret",response:{status:429,headers:{"retry-after":"7200"}}},0,0)).toEqual({code:"ACME_RATE_LIMITED",next:7200000});
	});
	it("preserves external resolvers and suppresses ACME on file-owned routes",()=>{
		const host="app.dev.example.com";
		expect(routerTls({host,certificateType:"none"})).toEqual({});
		expect(routerTls({host,certificateType:"custom",customCertResolver:"corp"})).toEqual({certResolver:"corp"});
		expect(routerTls({host,certificateType:"letsencrypt",tlsPlan:{strategy:"native-dns-01",hostname:host,organizationId:"org",serverId:null}})).toEqual({});
		expect(hostnameMatchesCertificate(host,"*.example.com")).toBe(false);
		expect(hostnameMatchesCertificate(host,"*.dev.example.com")).toBe(true);
		expect(hostRule("*.dev.example.com")).toContain("^[^.]+\\.dev\\.example\\.com$");
	});
	it.each(["rsa:2048","ec"])("parses %s keys, checks SAN precedence and rejects untrusted chains",kind=>{
		const dir=mkdtempSync(join(tmpdir(),"notploy-cert-"));
		try {
			const key=join(dir,"test.key");
			const cert=execFileSync("openssl",["req","-x509","-newkey",kind,...(kind==="ec"?["-pkeyopt","ec_paramgen_curve:prime256v1"]:[]),"-nodes","-keyout",key,"-subj","/CN=wrong.example.com","-addext","subjectAltName=DNS:*.dev.example.com"],{encoding:"utf8",stdio:["ignore","pipe","pipe"]});
			const material=readFileSync(key,"utf8");
			expect(validateCertificate(cert,material,{requiredHostnames:["app.dev.example.com"]}).valid).toBe(true);
			expect(validateCertificate(cert,material,{requiredHostnames:["wrong.example.com"]}).valid).toBe(false);
			expect(verifyChain(cert,true)).toBe(false);
		}finally{rmSync(dir,{recursive:true,force:true});}
	});
});
