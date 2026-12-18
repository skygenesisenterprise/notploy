import { createHash } from "node:crypto";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { reconcileAcmeEmail } from "@notploy/server/services/acme-reconcile";
import { validateTraefikRoutingConfig } from "@notploy/server/services/traefik-runtime";
import { requireAcmeEmail } from "@notploy/server/services/acme-config";

const mocks = vi.hoisted(() => ({
	reload: vi.fn(),
	readDb: vi.fn(),
	save: vi.fn(),
	exec: vi.fn(),
	remote: vi.fn(),
	write: vi.fn(),
}));
vi.mock("@notploy/server/services/settings", () => ({reloadDockerResource:mocks.reload}));
vi.mock("@notploy/server/services/web-server-settings", () => ({
	getWebServerSettings:mocks.readDb,
	updateWebServerSettings:mocks.save,
	recoverDashboardAssignment:async()=>{},
}));
vi.mock("@notploy/server/utils/process/execAsync", () => ({
	execAsync:mocks.exec,execAsyncRemote:mocks.remote,writeFileRemote:mocks.write,
}));

const original = `certificatesResolvers:
  letsencrypt:
    acme:
      email: old@example.org
      storage: /data/acme.json
      httpChallenge:
        entryPoint: web
`;
const digest = (content:string)=>({stdout:createHash("sha256").update(content).digest("hex")});
let root:string;
let file:string;
beforeEach(()=>{
	vi.resetAllMocks();
	root=mkdtempSync(join(tmpdir(),"np-acme-"));
	vi.stubEnv("NOTPLOY_CONFIG_PATH",root);
	mkdirSync(join(root,"traefik"));
	file=join(root,"traefik","traefik.yml");
	writeFileSync(file,original);
	writeFileSync(join(root,"traefik","acme.json"),"preserved");
	mocks.readDb.mockResolvedValue({letsEncryptEmail:"different@example.org"});
	mocks.save.mockImplementation(async row=>row);
	mocks.exec.mockImplementation(async()=>digest(readFileSync(file,"utf8")));
});
afterEach(()=>{
	vi.unstubAllEnvs();
	rmSync(root,{recursive:true,force:true});
});
describe("ACME reconciliation",()=>{
	it("keeps native DNS-01 independent of the HTTP contact and validates read-only", async () => {
		const options = { https:true, certificateType:"letsencrypt", letsEncryptEmail:"different@example.org" };
		expect(await requireAcmeEmail(null,options.letsEncryptEmail)).toBe(options.letsEncryptEmail);
		expect(await validateTraefikRoutingConfig(options)).toMatchObject({ok:false,issues:["ACME_EMAIL_CONFIGURATION_MISMATCH"]});
		for (const overrides of [{fileCertificate:true},{https:false},{letsEncryptEmail:"OLD@example.org"}]){
			expect((await validateTraefikRoutingConfig({...options,...overrides})).ok).toBe(true);
		}
		expect(readFileSync(file,"utf8")).toBe(original);
		expect(mocks.reload).not.toHaveBeenCalled();
		expect(mocks.save).not.toHaveBeenCalled();
	});
	it("resolves a conflict explicitly and preserves the store",async()=>{
		expect(await reconcileAcmeEmail(" new@example.org ")).toMatchObject({state:"configured",email:"new@example.org"});
		expect(readFileSync(file,"utf8")).toContain("storage: /data/acme.json");
		expect(readFileSync(join(root,"traefik","acme.json"),"utf8")).toBe("preserved");
		expect(mocks.reload).toHaveBeenCalledTimes(1);
	});
	it("repairs only the DB when the mounted contact is already correct",async()=>{
		await reconcileAcmeEmail("old@example.org");
		expect(mocks.reload).not.toHaveBeenCalled();
		expect(mocks.save).toHaveBeenCalledTimes(1);
	});
	it("restores exact bytes and reloads if runtime verification fails",async()=>{
		mocks.exec.mockResolvedValueOnce(digest(original));
		await expect(reconcileAcmeEmail("new@example.org")).rejects.toThrow("RUNTIME_VERIFICATION");
		expect(readFileSync(file,"utf8")).toBe(original);
		expect(mocks.reload).toHaveBeenCalledTimes(2);
		expect(mocks.save).not.toHaveBeenCalled();
	});
	it("restores Traefik on database failure",async()=>{
		mocks.save.mockRejectedValueOnce(new Error("DB unavailable"));
		await expect(reconcileAcmeEmail("new@example.org")).rejects.toThrow("DB unavailable");
		expect(readFileSync(file,"utf8")).toBe(original);
	});
	it("restores Traefik even when the database remains offline",async()=>{
		mocks.readDb.mockResolvedValueOnce({letsEncryptEmail:"old@example.org"}).mockRejectedValue(new Error("offline"));
		mocks.save.mockRejectedValueOnce(new Error("offline"));
		await expect(reconcileAcmeEmail("new@example.org")).rejects.toThrow("ROLLBACK_FAILED");
		expect(readFileSync(file,"utf8")).toBe(original);
		expect(mocks.reload).toHaveBeenCalledTimes(2);
	});
	it("refuses a DB-only repair when the mounted file is stale",async()=>{
		mocks.exec.mockResolvedValueOnce(digest("different"));
		await expect(reconcileAcmeEmail("old@example.org")).rejects.toThrow("RUNTIME_VERIFICATION");
		expect(mocks.save).not.toHaveBeenCalled();
		expect(mocks.reload).not.toHaveBeenCalled();
	});
	it("reports when rollback itself fails",async()=>{
		mocks.reload.mockRejectedValue(new Error("unavailable"));
		await expect(reconcileAcmeEmail("new@example.org")).rejects.toThrow("ROLLBACK_FAILED");
	});
	it("isolates remote hosts from the instance DB",async()=>{
		let remote=original;
		mocks.remote.mockImplementation(async (_id,cmd)=>cmd.includes("sha256sum")?digest(remote):{stdout:remote});
		mocks.write.mockImplementation(async (_id,_path,content)=>{remote=content});
		expect(await reconcileAcmeEmail("ops@example.org","remote")).toMatchObject({source:"traefik",databaseEmail:null});
		expect(mocks.readDb).not.toHaveBeenCalled();
		expect(mocks.save).not.toHaveBeenCalled();
		expect(mocks.reload).toHaveBeenCalledWith("notploy-traefik","remote");
		expect(readFileSync(file,"utf8")).toBe(original);
	});
});
