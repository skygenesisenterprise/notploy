import crypto from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/server/api/root", () => ({}));
vi.mock("@notploy/server/lib/auth", () => ({}));
vi.mock("@notploy/server/db", async (importOriginal) => await importOriginal());

const mocks = vi.hoisted(() => ({
	execRemote: vi.fn(),
	execLocal: vi.fn(),
	writeRemote: vi.fn(),
}));

vi.mock("@notploy/server/utils/process/execAsync", async (importOriginal) => {
	const actual = await importOriginal<any>();
	return {
		...actual,
		execAsyncRemote: mocks.execRemote,
		execAsync: mocks.execLocal,
		writeFileRemote: mocks.writeRemote,
	};
});

vi.mock("@notploy/server/utils/dns/resolution", async (importOriginal) => {
	const actual = await importOriginal<any>();
	return {
		...actual,
		networkContext: vi.fn(async (hostname: string) => ({
			hostname,
			valid: true,
			registrableDomain: "example.org",
			publicCertificateEligible: true,
			publicDns: { status: "NOERROR", addresses: ["93.184.216.34"] },
			privateDns: { status: "NOERROR", addresses: ["93.184.216.34"] },
			detectedContext: "public",
			publicDnsSource: "PUBLIC",
			privateDnsSource: "SYSTEM",
			publicDnsConfidence: "verified",
			privateDnsConfidence: "unverified",
		})),
	};
});

import { db } from "@notploy/server/db";
import {
	applications,
	certificates,
	compose,
	domains,
	dnsProvider,
	environments,
	member,
	organization,
	projects,
	server,
	user,
	webServerSettings,
} from "@notploy/server/db/schema";
import { certificateRouter } from "@/server/api/routers/certificate";
import { dnsProviderRouter } from "@/server/api/routers/dns-provider";
import { domainRouter } from "@/server/api/routers/domain";
import { serverRouter } from "@/server/api/routers/server";
import { settingsRouter } from "@/server/api/routers/settings";
import { resolveAcmeEmail } from "@notploy/server/services/acme-config";
import {
	domainTarget,
	planDomain,
	reconcileTlsPlans,
} from "@notploy/server/services/tls-plan";
import { getWebServerSettings } from "@notploy/server/services/web-server-settings";

const suite = process.env.NOTPLOY_TEST_DATABASE_URL ? describe : describe.skip;
const configPath = process.env.NOTPLOY_CONFIG_PATH!;

const writeLocalTraefik = (email?: string | null) => {
	mkdirSync(path.join(configPath, "traefik"), { recursive: true });
	mkdirSync(path.join(configPath, "traefik", "dynamic"), { recursive: true });
	writeFileSync(
		path.join(configPath, "traefik", "traefik.yml"),
		`entryPoints:
  web:
    address: ":80"
  websecure:
    address: ":443"
certificatesResolvers:
  letsencrypt:
    acme:
${email ? `      email: ${email}\n` : ""}      storage: /acme/acme.json
      httpChallenge:
        entryPoint: web
`,
	);
};

const localTraefikFile = () => path.join(configPath, "traefik", "traefik.yml");

const callerContext = (
	userId: string,
	organizationId: string,
	role = "owner",
	isInstanceAdmin = false,
) =>
	({
		user: {
			id: userId,
			email: `${userId}@example.org`,
			role,
			isInstanceAdmin,
			ownerId: userId,
		},
		session: {
			id: `session-${userId}`,
			userId,
			activeOrganizationId: organizationId,
		},
		db,
		req: {} as never,
		res: {} as never,
	}) as never;

interface SeededOrg {
	userId: string;
	orgId: string;
	projectId: string;
	environmentId: string;
	composeId: string;
	applicationId: string;
	serverId: string;
}

const seedOrganization = async (
	key: string,
	createdAt = new Date(),
	isInstanceAdmin = false,
): Promise<SeededOrg> => {
	const userId = `multiorg-user-${key}`;
	const orgId = `multiorg-org-${key}`;
	const projectId = `multiorg-project-${key}`;
	const environmentId = `multiorg-env-${key}`;
	const composeId = `multiorg-compose-${key}`;
	const applicationId = `multiorg-application-${key}`;
	const serverId = `multiorg-server-${key}`;

	await db.insert(user).values({
		id: userId,
		email: `${userId}@example.org`,
		emailVerified: true,
		isInstanceAdmin,
		updatedAt: new Date(),
	});
	await db.insert(organization).values({
		id: orgId,
		name: `Organization ${key}`,
		slug: `organization-${key}`,
		createdAt,
		ownerId: userId,
	});
	await db.insert(member).values({
		id: `multiorg-member-${key}`,
		organizationId: orgId,
		userId,
		role: "owner",
		createdAt,
	});
	await db.insert(projects).values({
		projectId,
		name: `Project ${key}`,
		organizationId: orgId,
	});
	await db.insert(environments).values({
		environmentId,
		name: "production",
		projectId,
		isDefault: true,
	});
	await db.insert(server).values({
		serverId,
		name: `server-${key}`,
		ipAddress: key === "a" ? "203.0.113.10" : "203.0.113.20",
		port: 22,
		createdAt: createdAt.toISOString(),
		organizationId: orgId,
	});
	await db.insert(compose).values({
		composeId,
		name: `compose-${key}`,
		environmentId,
		serverId: null,
	});
	await db.insert(applications).values({
		applicationId,
		name: `application-${key}`,
		appName: `application-${key}`,
		environmentId,
		serverId: null,
	});
	return {
		userId,
		orgId,
		projectId,
		environmentId,
		composeId,
		applicationId,
		serverId,
	};
};

let orgA: SeededOrg;

beforeEach(async () => {
	vi.clearAllMocks();
	vi.stubEnv("NOTPLOY_HTTP01", "verified");
	vi.stubEnv("NOTPLOY_REMOTE_ACME_INHERITANCE", "");
	writeLocalTraefik();
	mocks.execRemote.mockResolvedValue({ stdout: "", stderr: "" });
	mocks.writeRemote.mockResolvedValue(undefined);
	mocks.execLocal.mockImplementation(async (command: string) => {
		if (String(command).includes("sha256sum")) {
			return {
				stdout: `${crypto
					.createHash("sha256")
					.update(readFileSync(localTraefikFile()))
					.digest("hex")}  /etc/traefik/traefik.yml`,
				stderr: "",
			};
		}
		if (String(command).includes('RESOURCE_NAME="notploy-traefik"')) {
			return { stdout: "standalone\n", stderr: "" };
		}
		return { stdout: "", stderr: "" };
	});

	await db.delete(domains);
	await db.delete(compose);
	await db.delete(applications);
	await db.delete(environments);
	await db.delete(projects);
	await db.delete(certificates);
	await db.delete(server);
	await db.delete(dnsProvider);
	await db.delete(member);
	await db.delete(organization);
	await db.delete(user);
	await db.delete(webServerSettings);

	// Organization A's owner is the legitimate instance administrator (the
	// persisted self-hosted bootstrap flag). Organization B's owner is not.
	orgA = await seedOrganization("a", new Date("2026-01-01T00:00:00Z"), true);
});

afterEach(() => {
	vi.unstubAllEnvs();
});

const configureGlobalEmail = async (email: string) => {
	const settings = settingsRouter.createCaller(
		callerContext(orgA.userId, orgA.orgId, "owner", true),
	);
	await settings.updateAcmeEmail({ letsEncryptEmail: email });
};

suite("v1.4.7 instance-wide Web Server and ACME configuration", () => {
	it("shares one global ACME email across independent organizations and blocks non-admin changes", async () => {
		await configureGlobalEmail("global@example.org");
		const persisted = await getWebServerSettings();
		expect(persisted?.letsEncryptEmail).toBe("global@example.org");
		expect(readFileSync(localTraefikFile(), "utf8")).toContain(
			"email: global@example.org",
		);

		// Organization B is created after the instance-wide email is configured.
		// It never configures an email and must immediately inherit the global one.
		const orgB = await seedOrganization(
			"b",
			new Date("2026-02-01T00:00:00Z"),
		);
		const callerA = domainRouter.createCaller(
			callerContext(orgA.userId, orgA.orgId),
		);
		const callerB = domainRouter.createCaller(
			callerContext(orgB.userId, orgB.orgId),
		);

		const resolvedA = await resolveAcmeEmail(null, undefined, orgA.orgId);
		const resolvedB = await resolveAcmeEmail(null, undefined, orgB.orgId);
		expect(resolvedA).toMatchObject({
			state: "configured",
			email: "global@example.org",
			provenance: "instance-settings",
		});
		expect(resolvedB).toMatchObject({
			state: "configured",
			email: "global@example.org",
			provenance: "instance-settings",
		});

		const settingsA = settingsRouter.createCaller(
			callerContext(orgA.userId, orgA.orgId, "owner", true),
		);
		const settingsB = settingsRouter.createCaller(
			callerContext(orgB.userId, orgB.orgId),
		);
		await expect(settingsA.getAcmeEmailStatus()).resolves.toMatchObject({
			state: "configured",
			email: "global@example.org",
		});
		await expect(settingsB.getAcmeEmailStatus()).resolves.toMatchObject({
			state: "configured",
			email: "global@example.org",
		});

		// Both independent organizations create and update managed HTTPS domains
		// without ACME_EMAIL_NOT_CONFIGURED, for Compose and applications.
		const domainA = await callerA.create({
			host: "app-a.example.org",
			composeId: orgA.composeId,
			domainType: "compose",
			https: true,
			certificateType: "letsencrypt",
			port: 3000,
			serviceName: "web",
		} as never);
		expect(domainA.tlsPlan).toMatchObject({
			strategy: "traefik-http-01",
			hostname: "app-a.example.org",
			organizationId: orgA.orgId,
			serverId: null,
		});
		await expect(
			callerA.update({
				domainId: domainA.domainId,
				host: "app-a-updated.example.org",
			} as never),
		).resolves.toMatchObject({
			host: "app-a-updated.example.org",
			tlsPlan: expect.objectContaining({
				strategy: "traefik-http-01",
				hostname: "app-a-updated.example.org",
				organizationId: orgA.orgId,
			}),
		});

		const domainB = await callerB.create({
			host: "app-b.example.org",
			composeId: orgB.composeId,
			domainType: "compose",
			https: true,
			certificateType: "letsencrypt",
			port: 3000,
			serviceName: "web",
		} as never);
		expect(domainB.tlsPlan).toMatchObject({
			strategy: "traefik-http-01",
			hostname: "app-b.example.org",
			organizationId: orgB.orgId,
			serverId: null,
		});
		await expect(
			callerB.update({
				domainId: domainB.domainId,
				host: "app-b-updated.example.org",
			} as never),
		).resolves.toMatchObject({
			host: "app-b-updated.example.org",
			tlsPlan: expect.objectContaining({
				strategy: "traefik-http-01",
				hostname: "app-b-updated.example.org",
				organizationId: orgB.orgId,
			}),
		});

		// Application routes use the same instance-wide ACME resolution and the
		// same domain planning path as Compose services.
		await expect(
			domainTarget({ applicationId: orgB.applicationId }),
		).resolves.toEqual({ organizationId: orgB.orgId, serverId: null });
		await expect(
			planDomain({
				host: "application-b.example.org",
				https: true,
				certificateType: "letsencrypt",
				applicationId: orgB.applicationId,
			}),
		).resolves.toMatchObject({
			strategy: "traefik-http-01",
			hostname: "application-b.example.org",
			organizationId: orgB.orgId,
			serverId: null,
		});

		// Switching the active organization never changes resolution, and a
		// non-admin member cannot modify the instance-wide configuration.
		// Organization B's owner/admin/member have no instance privilege: their
		// organization role must never grant global Control Plane access.
		const ownerBCaller = settingsRouter.createCaller(
			callerContext(orgB.userId, orgB.orgId, "owner"),
		);
		await expect(
			ownerBCaller.updateAcmeEmail({ letsEncryptEmail: "attacker@example.org" }),
		).rejects.toMatchObject({ code: "FORBIDDEN" });
		await expect(
			ownerBCaller.updateServerIp({ serverIp: "198.51.100.98" }),
		).rejects.toMatchObject({ code: "FORBIDDEN" });
		const adminBCaller = settingsRouter.createCaller(
			callerContext("multiorg-admin-user-b", orgB.orgId, "admin"),
		);
		await expect(
			adminBCaller.updateAcmeEmail({ letsEncryptEmail: "attacker@example.org" }),
		).rejects.toMatchObject({ code: "FORBIDDEN" });
		const memberCaller = settingsRouter.createCaller(
			callerContext("multiorg-member-user-b", orgB.orgId, "member"),
		);
		await expect(
			memberCaller.updateAcmeEmail({ letsEncryptEmail: "attacker@example.org" }),
		).rejects.toMatchObject({ code: "FORBIDDEN" });
		await expect(
			memberCaller.updateServerIp({ serverIp: "198.51.100.99" }),
		).rejects.toMatchObject({ code: "FORBIDDEN" });
		// The legitimate instance admin keeps access even when its active
		// organization role is downgraded to member.
		const instanceMember = settingsRouter.createCaller(
			callerContext(orgA.userId, orgB.orgId, "member", true),
		);
		await expect(
			instanceMember.updateServerIp({ serverIp: "198.51.100.97" }),
		).resolves.toMatchObject({ serverIp: "198.51.100.97" });
		await instanceMember.updateServerIp({ serverIp: "10.10.10.164" });
		expect((await getWebServerSettings())?.letsEncryptEmail).toBe(
			"global@example.org",
		);
	});

	it("propagates global settings changes and reconciles existing domains without certificate reissuance", async () => {
		const orgB = await seedOrganization(
			"b",
			new Date("2026-02-01T00:00:00Z"),
		);
		await configureGlobalEmail("first@example.org");

		const callerA = domainRouter.createCaller(
			callerContext(orgA.userId, orgA.orgId),
		);
		const callerB = domainRouter.createCaller(
			callerContext(orgB.userId, orgB.orgId),
		);
		const domainA = await callerA.create({
			host: "existing-a.example.org",
			composeId: orgA.composeId,
			domainType: "compose",
			https: true,
			certificateType: "letsencrypt",
			port: 3000,
			serviceName: "web",
		} as never);
		const domainB = await callerB.create({
			host: "existing-b.example.org",
			composeId: orgB.composeId,
			domainType: "compose",
			https: true,
			certificateType: "letsencrypt",
			port: 3000,
			serviceName: "web",
		} as never);

		await db.insert(certificates).values({
			certificateId: "multiorg-existing-cert-a",
			name: "existing-a-cert",
			certificateData: "existing-certificate-material",
			privateKey: "existing-private-key-material",
			certificatePath: "multiorg-existing-a",
			organizationId: orgA.orgId,
			serverId: null,
		});
		const certificateCountBefore = (
			await db.query.certificates.findMany()
		).length;

		await configureGlobalEmail("second@example.org");
		expect((await getWebServerSettings())?.letsEncryptEmail).toBe(
			"second@example.org",
		);
		expect(readFileSync(localTraefikFile(), "utf8")).toContain(
			"email: second@example.org",
		);

		await reconcileTlsPlans({ persist: true });

		const rowsAfter = await db.query.domains.findMany();
		expect(rowsAfter).toHaveLength(2);
		for (const [domainId, organizationId, host, original] of [
			[domainA.domainId, orgA.orgId, "existing-a.example.org", domainA],
			[domainB.domainId, orgB.orgId, "existing-b.example.org", domainB],
		] as const) {
			const row = rowsAfter.find((entry) => entry.domainId === domainId);
			expect(row).toBeTruthy();
			expect(row?.host).toBe(host);
			expect(row?.tlsPlan).toEqual(original.tlsPlan);
			expect(row?.tlsPlan).toMatchObject({
				strategy: "traefik-http-01",
				organizationId,
				hostname: host,
				redeployRequired: true,
			});
		}
		const rowsCertificates = await db.query.certificates.findMany();
		expect(rowsCertificates).toHaveLength(certificateCountBefore);
		expect(rowsCertificates[0]).toMatchObject({
			certificateId: "multiorg-existing-cert-a",
			organizationId: orgA.orgId,
		});

		// Both organizations benefit from the changed email for new plans and
		// for an existing domain update without recreation or reissuance.
		await expect(resolveAcmeEmail(null, undefined, orgA.orgId)).resolves.toMatchObject({
			email: "second@example.org",
			state: "configured",
		});
		await expect(resolveAcmeEmail(null, undefined, orgB.orgId)).resolves.toMatchObject({
			email: "second@example.org",
			state: "configured",
		});
		const settingsB = settingsRouter.createCaller(
			callerContext(orgB.userId, orgB.orgId),
		);
		await expect(settingsB.getAcmeEmailStatus()).resolves.toMatchObject({
			email: "second@example.org",
			state: "configured",
		});
		const updatedB = await callerB.update({
			domainId: domainB.domainId,
			host: "existing-b-updated.example.org",
		} as never);
		expect(updatedB.tlsPlan).toMatchObject({
			strategy: "traefik-http-01",
			hostname: "existing-b-updated.example.org",
			organizationId: orgB.orgId,
		});
		const createdA = await callerA.create({
			host: "new-a.example.org",
			composeId: orgA.composeId,
			domainType: "compose",
			https: true,
			certificateType: "letsencrypt",
			port: 3000,
			serviceName: "web",
		} as never);
		expect(createdA.tlsPlan).toMatchObject({
			strategy: "traefik-http-01",
			organizationId: orgA.orgId,
		});
		const certificateCountAfter = (
			await db.query.certificates.findMany()
		).length;
		expect(certificateCountAfter).toBe(certificateCountBefore);
	});

	it("keeps DNS credentials, certificates, servers and domains isolated between organizations", async () => {
		const orgB = await seedOrganization(
			"b",
			new Date("2026-02-01T00:00:00Z"),
		);
		await configureGlobalEmail("global@example.org");

		const callerA = domainRouter.createCaller(
			callerContext(orgA.userId, orgA.orgId),
		);
		const callerB = domainRouter.createCaller(
			callerContext(orgB.userId, orgB.orgId),
		);
		const domainA = await callerA.create({
			host: "private-a.example.org",
			composeId: orgA.composeId,
			domainType: "compose",
			https: true,
			certificateType: "letsencrypt",
			port: 3000,
			serviceName: "web",
		} as never);

		// Domain/service isolation: organization B cannot target, read, update
		// or delete organization A's service or domain even with owner role.
		await expect(
			callerB.create({
				host: "hijack.example.org",
				composeId: orgA.composeId,
				domainType: "compose",
				https: true,
				certificateType: "letsencrypt",
				port: 3000,
				serviceName: "web",
			} as never),
		).rejects.toMatchObject({ code: "UNAUTHORIZED" });
		await expect(
			callerB.one({ domainId: domainA.domainId }),
		).rejects.toMatchObject({ code: "UNAUTHORIZED" });
		await expect(
			callerB.update({
				domainId: domainA.domainId,
				host: "hijacked.example.org",
			} as never),
		).rejects.toMatchObject({ code: "UNAUTHORIZED" });
		await expect(
			callerB.delete({ domainId: domainA.domainId }),
		).rejects.toMatchObject({ code: "UNAUTHORIZED" });
		await expect(
			callerB.generateDomain({ appName: "hijack", serverId: orgA.serverId }),
		).rejects.toMatchObject({ code: "UNAUTHORIZED" });
		await expect(
			callerB.canGenerateTraefikMeDomains({ serverId: orgA.serverId }),
		).rejects.toMatchObject({ code: "UNAUTHORIZED" });

		// Organization A's domain remains unchanged after the attempts.
		const persistedDomainA = await db.query.domains.findFirst({
			where: eq(domains.domainId, domainA.domainId),
		});
		expect(persistedDomainA?.host).toBe("private-a.example.org");

		// Infrastructure/server isolation.
		const serverB = serverRouter.createCaller(
			callerContext(orgB.userId, orgB.orgId),
		);
		await expect(
			serverB.one({ serverId: orgA.serverId }),
		).rejects.toMatchObject({ code: "UNAUTHORIZED" });

		// DNS credentials isolation: only organization A can read/update/delete
		// its provider, and the secret is never returned in clear text.
		const dnsA = dnsProviderRouter.createCaller(
			callerContext(orgA.userId, orgA.orgId),
		);
		const dnsB = dnsProviderRouter.createCaller(
			callerContext(orgB.userId, orgB.orgId),
		);
		const providerA = await dnsA.create({
			name: "org-a-provider",
			config: { providerType: "cloudflare", apiToken: "fictional-a-token" },
		});
		expect(JSON.stringify(providerA)).not.toContain("fictional-a-token");
		await expect(dnsA.one({ dnsProviderId: providerA.dnsProviderId })).resolves.toMatchObject({
			dnsProviderId: providerA.dnsProviderId,
			organizationId: orgA.orgId,
		});
		await expect(dnsB.one({ dnsProviderId: providerA.dnsProviderId })).rejects.toMatchObject({
			code: "UNAUTHORIZED",
		});
		await expect(
			dnsB.update({
				dnsProviderId: providerA.dnsProviderId,
				name: "stolen",
				config: { providerType: "cloudflare", apiToken: "fictional-b-token" },
			}),
		).rejects.toMatchObject({ code: "UNAUTHORIZED" });
		await expect(
			dnsB.remove({ dnsProviderId: providerA.dnsProviderId }),
		).rejects.toMatchObject({ code: "UNAUTHORIZED" });
		await expect(dnsB.all()).resolves.toEqual([]);
		expect(
			(await dnsA.all()).map((provider) => provider.dnsProviderId),
		).toEqual([providerA.dnsProviderId]);

		// Certificate isolation: organization B cannot read, update or delete
		// organization A's certificate.
		await db.insert(certificates).values({
			certificateId: "multiorg-cert-a-only",
			name: "org-a-cert",
			certificateData: "org-a-certificate-material",
			privateKey: "org-a-private-key-material",
			certificatePath: "multiorg-org-a-cert",
			organizationId: orgA.orgId,
			serverId: null,
		});
		const certsB = certificateRouter.createCaller(
			callerContext(orgB.userId, orgB.orgId),
		);
		await expect(
			certsB.one({ certificateId: "multiorg-cert-a-only" }),
		).rejects.toMatchObject({ code: "UNAUTHORIZED" });
		await expect(
			certsB.update({
				certificateId: "multiorg-cert-a-only",
				name: "stolen-cert",
			}),
		).rejects.toMatchObject({ code: "UNAUTHORIZED" });
		await expect(
			certsB.remove({ certificateId: "multiorg-cert-a-only" }),
		).rejects.toMatchObject({ code: "UNAUTHORIZED" });
		const certStillThere = await db.query.certificates.findFirst({
			where: eq(certificates.certificateId, "multiorg-cert-a-only"),
		});
		expect(certStillThere?.organizationId).toBe(orgA.orgId);
		expect(certStillThere?.name).toBe("org-a-cert");

		// Organization B can still manage its own domain normally.
		const ownDomainB = await callerB.create({
			host: "own-b.example.org",
			composeId: orgB.composeId,
			domainType: "compose",
			https: true,
			certificateType: "letsencrypt",
			port: 3000,
			serviceName: "web",
		} as never);
		expect(ownDomainB.tlsPlan).toMatchObject({
			organizationId: orgB.orgId,
			strategy: "traefik-http-01",
		});
	});
});
