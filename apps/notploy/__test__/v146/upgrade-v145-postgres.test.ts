import forge from "node-forge";
import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Keep the real database/client for this test even though the shared test
// setup mocks the server barrel's DB module for unit tests.
vi.mock("@notploy/server/db", async (importOriginal) => await importOriginal());

const mocks = vi.hoisted(() => ({
	missingDnsHosts: new Set<string>(),
	manageDomain: vi.fn(async (..._args: any[]) => undefined),
	updateServerTraefik: vi.fn(async (..._args: any[]) => undefined),
	manageForwardAuthDomain: vi.fn(async (..._args: any[]) => undefined),
	inventory: [] as any[],
}));

vi.mock("drizzle-orm", async (importOriginal) => {
	const actual = await importOriginal<any>();
	return actual;
});

vi.mock("@notploy/server/utils/dns/resolution", async (importOriginal) => {
	const actual = await importOriginal<any>();
	return {
		...actual,
		networkContext: vi.fn(async (hostname: string) => {
			if (hostname === "private.example.com")
				return {
					hostname,
					valid: true,
					registrableDomain: "example.com",
					publicCertificateEligible: true,
					publicDns: { status: "NXDOMAIN", addresses: [] },
					privateDns: { status: "NOERROR", addresses: ["10.0.0.7"] },
					detectedContext: "private",
					publicDnsSource: "PUBLIC",
					privateDnsSource: "PRIVATE",
					publicDnsConfidence: "verified",
					privateDnsConfidence: "verified",
				};
			return {
				hostname,
				valid: true,
				registrableDomain: "example.com",
				publicCertificateEligible: true,
				publicDns: { status: "NOERROR", addresses: ["93.184.216.34"] },
				privateDns: { status: "NOERROR", addresses: ["93.184.216.34"] },
				detectedContext: "public",
				publicDnsSource: "PUBLIC",
				privateDnsSource: "SYSTEM",
				publicDnsConfidence: "verified",
				privateDnsConfidence: "unverified",
			};
		}),
	};
});

vi.mock("@notploy/server/services/traefik-runtime", () => ({
	getStaticConfig: vi.fn(async (serverId: string | null) => ({
		config: {
			certificatesResolvers: {
				letsencrypt: {
					acme: {
						email:
							serverId === "srv-remote"
								? "remote@example.org"
								: "ops@example.org",
						storage: "/acme/acme.json",
						httpChallenge: { entryPoint: "web" },
					},
				},
			},
		},
		raw: "",
		parseError: false,
	})),
	getTraefikAcmeResolvers: vi.fn(() => [
		{
			name: "letsencrypt",
			storage: "/acme/acme.json",
			caServer: null,
			emailConfigured: true,
			challenge: "http",
		},
	]),
	readAcmeCertificates: vi.fn(async () => ({
		certificates: mocks.inventory,
		errors: [],
	})),
	validateTraefikRoutingConfig: vi.fn(async () => ({ ok: true, issues: [] })),
	failedHttpAuthorization: vi.fn(async () => false),
}));

vi.mock("@notploy/server/services/dns-challenge", () => ({
	challengeTarget: vi.fn(async (_org: string, hostname: string) => {
		if (mocks.missingDnsHosts.has(hostname))
			throw new Error("DNS_CHALLENGE_PROVIDER_REQUIRED");
		return {
			name: `_acme-challenge.${hostname}`,
			zone: "example.com",
			ns: ["ns.example.com"],
		};
	}),
	hasDnsChallengeProvider: vi.fn(
		async (_org: string, hostname: string) => !mocks.missingDnsHosts.has(hostname),
	),
}));

vi.mock("@notploy/server/services/certificate-runtime", () => ({
	clearCertificateRuntimeCache: vi.fn(),
	invalidateCertificateRuntimeCache: vi.fn(),
}));

vi.mock("@notploy/server/services/application", () => ({
	findApplicationById: vi.fn(async (applicationId: string) => ({
		applicationId,
		appName: `app-${applicationId}`,
		serverId: applicationId === "app-remote" ? "srv-remote" : null,
	})),
}));
vi.mock("@notploy/server/services/preview-deployment", () => ({
	findPreviewDeploymentById: vi.fn(),
}));
vi.mock("@notploy/server/utils/traefik/lock", () => ({
	withTraefikLock: vi.fn(
		async (_key: unknown, callback: (lock: any) => Promise<unknown>) =>
			callback({ assertOwned: async () => undefined }),
	),
}));
vi.mock("@notploy/server/utils/traefik/domain", () => ({
	manageDomain: mocks.manageDomain,
}));
vi.mock("@notploy/server/utils/traefik/web-server", () => ({
	updateServerTraefik: mocks.updateServerTraefik,
}));
vi.mock("@notploy/server/utils/traefik/forward-auth", () => ({
	manageForwardAuthDomain: mocks.manageForwardAuthDomain,
}));

// Synthetic self-signed leaves are used only as fixture material. Public-chain
// trust verification is covered by the real TLS/HTTP integration suites; this
// test exercises the real database-backed upgrade and reconciliation path.
vi.mock("@notploy/server/utils/tls/certificate", async (importOriginal) => {
	const actual = await importOriginal<any>();
	return { ...actual, verifyChain: vi.fn(() => true) };
});

import { db } from "@notploy/server/db";
import { acquireLease, releaseLease } from "@notploy/server/services/acme-state";
import { reconcileTlsPlans } from "@notploy/server/services/tls-plan";

const leaf = (
	hostname: string,
	options: { notBefore: Date; notAfter: Date; serial?: string },
) => {
	const keys = forge.pki.rsa.generateKeyPair(2048);
	const cert = forge.pki.createCertificate();
	cert.publicKey = keys.publicKey;
	cert.serialNumber = options.serial ?? "0A1B";
	cert.validity.notBefore = options.notBefore;
	cert.validity.notAfter = options.notAfter;
	const attrs = [{ name: "commonName", value: hostname }];
	cert.setSubject(attrs);
	cert.setIssuer(attrs);
	cert.setExtensions([
		{
			name: "subjectAltName",
			altNames: [{ type: 2, value: hostname }],
		},
	]);
	cert.sign(keys.privateKey, forge.md.sha256.create());
	return forge.pki.certificateToPem(cert);
};

const now = Date.now();
const seeded = {
	validCert: leaf("valid.example.com", {
		notBefore: new Date(now - 86_400_000),
		notAfter: new Date(now + 60 * 86_400_000),
		serial: "0A01",
	}),
	expiredCert: leaf("expired.example.com", {
		notBefore: new Date(now - 90 * 86_400_000),
		notAfter: new Date(now - 86_400_000),
		serial: "0A02",
	}),
	customCert: leaf("custom.example.com", {
		notBefore: new Date(now - 86_400_000),
		notAfter: new Date(now + 60 * 86_400_000),
		serial: "0A03",
	}),
};

const exec = (query: ReturnType<typeof sql>) => db.execute(query);

const seed = async () => {
	await exec(sql`
		INSERT INTO "user" ("id","firstName","lastName","email","email_verified","createdAt","expirationDate","updated_at")
		VALUES ('user-admin','Admin','User','admin@example.org',true,'2026-01-01T00:00:00.000Z','2027-01-01T00:00:00.000Z',NOW())
	`);
	await exec(sql`
		INSERT INTO "organization" ("id","name","created_at","owner_id")
		VALUES ('org-1','Example Org',NOW(),'user-admin')
	`);
	await exec(sql`
		INSERT INTO "member" ("id","organization_id","user_id","role","created_at")
		VALUES ('member-admin','org-1','user-admin','owner',NOW())
	`);
	await exec(sql`
		INSERT INTO "server" ("serverId","name","ipAddress","port","appName","createdAt","organizationId")
		VALUES ('srv-remote','Remote Server','203.0.113.20',22,'srv-remote',NOW(),'org-1')
	`);
	await exec(sql`
		INSERT INTO "project" ("projectId","name","createdAt","organizationId")
		VALUES ('proj-1','Legacy Project',NOW(),'org-1')
	`);
	await exec(sql`
		INSERT INTO "environment" ("environmentId","name","createdAt","projectId")
		VALUES ('env-1','production',NOW(),'proj-1')
	`);
	for (const [applicationId, serverId] of [
		["app-1", null],
		["app-2", null],
		["app-remote", "srv-remote"],
	] as const) {
		await exec(sql`
			INSERT INTO "application" (
				"applicationId","name","appName","refreshToken","sourceType","replicas",
				"applicationStatus","buildType","createEnvFile","autoDeploy","createdAt","environmentId","serverId"
			) VALUES (
				${applicationId}, ${`Legacy ${applicationId}`}, ${`app-${applicationId}`}, ${`refresh-${applicationId}`},
				'github', 1, 'done', 'nixpacks', true, true, NOW(), 'env-1', ${serverId}
			)
		`);
	}
	await exec(sql`
		INSERT INTO "compose" (
			"composeId","name","appName","refreshToken","sourceType","composeType","composeFile",
			"command","createEnvFile","enableSubmodules","composePath","suffix","randomize",
			"isolatedDeployment","isolatedDeploymentsVolume","pullImages","composeStatus","environmentId","createdAt"
		) VALUES (
			'comp-1','Legacy Compose','comp-legacy','refresh-comp','github','docker-compose','',
			'',true,false,'./docker-compose.yml','',false,false,false,false,'done','env-1',NOW()
		)
	`);
	await exec(sql`
		INSERT INTO "webServerSettings" ("id","host","https","certificateType","letsEncryptEmail")
		VALUES ('ws-1','panel.example.com',true,'letsencrypt','ops@example.org')
	`);
	await exec(sql`
		INSERT INTO "certificate" (
			"certificateId","name","certificateData","privateKey","certificatePath","autoRenew",
			"organizationId","serverId","notBefore","notAfter","issuer","commonName","subjectAltNames"
		) VALUES
			('cert-valid','valid.example.com',${seeded.validCert},'fixture-key','native-valid',true,'org-1',NULL,
				${new Date(now - 86_400_000).toISOString()},${new Date(now + 60 * 86_400_000).toISOString()},'Fixture CA','valid.example.com',ARRAY['valid.example.com']::text[]),
			('cert-expired','expired.example.com',${seeded.expiredCert},'fixture-key','native-expired',true,'org-1',NULL,
				${new Date(now - 90 * 86_400_000).toISOString()},${new Date(now - 86_400_000).toISOString()},'Fixture CA','expired.example.com',ARRAY['expired.example.com']::text[]),
			('cert-custom','custom.example.com',${seeded.customCert},'fixture-key','corp',false,'org-1',NULL,
				${new Date(now - 86_400_000).toISOString()},${new Date(now + 60 * 86_400_000).toISOString()},'Fixture CA','custom.example.com',ARRAY['custom.example.com']::text[])
	`);
	const domains: Array<{
		id: string;
		host: string;
		certificateType: string;
		domainType: string;
		applicationId: string | null;
		composeId: string | null;
		serviceName: string | null;
		customCertResolver?: string | null;
	}> = [
		{ id: "d-valid", host: "valid.example.com", certificateType: "letsencrypt", domainType: "application", applicationId: "app-1", composeId: null, serviceName: null },
		{ id: "d-expired", host: "expired.example.com", certificateType: "letsencrypt", domainType: "application", applicationId: "app-1", composeId: null, serviceName: null },
		{ id: "d-custom", host: "custom.example.com", certificateType: "custom", domainType: "application", applicationId: "app-1", composeId: null, serviceName: null, customCertResolver: "corp" },
		{ id: "d-compose", host: "compose.example.com", certificateType: "letsencrypt", domainType: "compose", applicationId: null, composeId: "comp-1", serviceName: "web" },
		{ id: "d-remote", host: "remote.example.com", certificateType: "letsencrypt", domainType: "application", applicationId: "app-remote", composeId: null, serviceName: null },
		{ id: "d-private", host: "private.example.com", certificateType: "letsencrypt", domainType: "application", applicationId: "app-2", composeId: null, serviceName: null },
		{ id: "d-default-cert", host: "default.example.com", certificateType: "letsencrypt", domainType: "application", applicationId: "app-2", composeId: null, serviceName: null },
	];
	for (const domain of domains) {
		await exec(sql`
			INSERT INTO "domain" (
				"domainId","host","https","certificateType","domainType","applicationId","composeId",
				"serviceName","customCertResolver","enabled","port","createdAt"
			) VALUES (
				${domain.id},${domain.host},true,${domain.certificateType},${domain.domainType},
				${domain.applicationId},${domain.composeId},${domain.serviceName},${domain.customCertResolver ?? null},true,3000,NOW()
			)
		`);
	}
};

const row = async <T>(query: ReturnType<typeof sql>): Promise<T> => {
	const rows = (await db.execute(query)) as unknown as T[];
	return rows[0] as T;
};

const countRows = async (table: string) =>
	Number(
		(
			await row<{ count: string }>(
				sql.raw(`SELECT count(*)::text AS count FROM "${table}"`),
			)
		).count,
	);

const tlsPlanFor = async (domainId: string) =>
	row<{ tlsPlan: any }>(
		sql`SELECT "tlsPlan" FROM "domain" WHERE "domainId" = ${domainId}`,
	).then((r) => r.tlsPlan);

describe.skipIf(!process.env.NOTPLOY_TEST_DATABASE_URL)(
	"PostgreSQL-backed v1.4.5 to v1.4.6 upgrade (v1.4.6)",
	() => {
		beforeEach(async () => {
			vi.clearAllMocks();
			mocks.missingDnsHosts = new Set<string>(["private.example.com"]);
			mocks.inventory = [];
			await exec(sql`SET client_min_messages TO WARNING`);
			await exec(sql`
				TRUNCATE TABLE
					"native_acme","domain","certificate","dns_provider","webServerSettings",
					"forward_auth_settings","deployment","compose","application","environment",
					"project","server","member","organization","user"
				RESTART IDENTITY CASCADE
			`);
			await seed();
		});

		it("reconciles existing v1.4.5 data without deleting, duplicating or replacing records", async () => {
			const before = {
				domains: await countRows("domain"),
				applications: await countRows("application"),
				compose: await countRows("compose"),
				certificates: await countRows("certificate"),
				organizations: await countRows("organization"),
				members: await countRows("member"),
			};
			expect(before).toEqual({
				domains: 7,
				applications: 3,
				compose: 1,
				certificates: 3,
				organizations: 1,
				members: 1,
			});

			await reconcileTlsPlans();

			// Existing records are preserved.
			expect(await countRows("domain")).toBe(before.domains);
			expect(await countRows("application")).toBe(before.applications);
			expect(await countRows("compose")).toBe(before.compose);
			expect(await countRows("certificate")).toBe(before.certificates);
			expect(await countRows("organization")).toBe(before.organizations);
			expect(await countRows("member")).toBe(before.members);

			// ACME contact email stays intact.
			expect(
				await row<{ letsEncryptEmail: string }>(
					sql`SELECT "letsEncryptEmail" FROM "webServerSettings" WHERE "id" = 'ws-1'`,
				),
			).toMatchObject({ letsEncryptEmail: "ops@example.org" });

			// Existing valid managed certificate is reused (no new order).
			expect(await tlsPlanFor("d-valid")).toMatchObject({
				strategy: "native-dns-01",
				renewalOwner: "native-acme",
				certificateId: "cert-valid",
			});

			// Expired managed certificate is never reused and enters the
			// recovery lifecycle instead.
			const expiredPlan = await tlsPlanFor("d-expired");
			expect(expiredPlan).toMatchObject({ strategy: "traefik-http-01" });
			expect(expiredPlan.certificateId ?? null).toBeNull();

			// Custom certificate and resolver remain untouched.
			expect(
				await row<{ certificateData: string }>(
					sql`SELECT "certificateData" FROM "certificate" WHERE "certificateId" = 'cert-custom'`,
				),
			).toMatchObject({ certificateData: seeded.customCert });
			const customDomain = await row<{
				certificateType: string;
				customCertResolver: string;
				tlsPlan: unknown;
			}>(
				sql`SELECT "certificateType","customCertResolver","tlsPlan" FROM "domain" WHERE "domainId" = 'd-custom'`,
			);
			expect(customDomain).toEqual({
				certificateType: "custom",
				customCertResolver: "corp",
				tlsPlan: null,
			});
			expect(
				mocks.manageDomain.mock.calls.some(
					(call: any[]) => call[1]?.host === "custom.example.com",
				),
			).toBe(false);

			// Legacy dashboard route without a TLS plan recovers its owner.
			expect(
				await row<{ tlsPlan: any }>(
					sql`SELECT "tlsPlan" FROM "webServerSettings" WHERE "id" = 'ws-1'`,
				),
			).toMatchObject({
				tlsPlan: {
					strategy: "traefik-http-01",
					organizationId: "org-1",
					hostname: "panel.example.com",
				},
			});

			// Existing Compose route only marks redeployRequired, never restarts.
			expect(await tlsPlanFor("d-compose")).toMatchObject({
				strategy: "traefik-http-01",
				redeployRequired: true,
			});
			expect(
				mocks.manageDomain.mock.calls.some(
					(call: any[]) => call[1]?.host === "compose.example.com",
				),
			).toBe(false);

			// Remote server route resolves its remote target.
			expect(await tlsPlanFor("d-remote")).toMatchObject({
				strategy: "traefik-http-01",
				serverId: "srv-remote",
			});

			// A route presenting TRAEFIK DEFAULT CERT (no Traefik inventory
			// entry) still gets an eligible, non-destructive recovery plan.
			expect(await tlsPlanFor("d-default-cert")).toMatchObject({
				strategy: "traefik-http-01",
				renewalOwner: "traefik-acme",
			});

			// Missing DNS prerequisite is persisted as an explicit waiting plan.
			expect(await tlsPlanFor("d-private")).toMatchObject({
				strategy: "native-dns-01",
				renewalOwner: "native-acme",
				recoveryBlockedCode: "DNS_CHALLENGE_PROVIDER_REQUIRED",
			});
			const privateDomain = await row<{ https: boolean }>(
				sql`SELECT "https" FROM "domain" WHERE "domainId" = 'd-private'`,
			);
			expect(privateDomain.https).toBe(true);

			// Prerequisite becoming available resumes recovery automatically and
			// clears the waiting marker.
			mocks.missingDnsHosts.delete("private.example.com");
			await reconcileTlsPlans();
			const recoveredPlan = await tlsPlanFor("d-private");
			expect(recoveredPlan).toMatchObject({
				strategy: "native-dns-01",
				renewalOwner: "native-acme",
			});
			expect(recoveredPlan.recoveryBlockedCode ?? null).toBeNull();

			// Repeated startup does not duplicate rows or plans.
			await reconcileTlsPlans();
			expect(await countRows("domain")).toBe(before.domains);
			expect(await countRows("certificate")).toBe(before.certificates);
			expect(await countRows("application")).toBe(before.applications);
			expect(await tlsPlanFor("d-private")).toMatchObject({
				strategy: "native-dns-01",
				renewalOwner: "native-acme",
			});

			// Ambiguous multi-organization dashboard ownership stays blocked.
			await exec(sql`
				INSERT INTO "organization" ("id","name","created_at","owner_id")
				VALUES ('org-2','Second Org',NOW(),'user-admin')
			`);
			await exec(sql`
				UPDATE "webServerSettings" SET "tlsPlan" = NULL WHERE "id" = 'ws-1'
			`);
			await reconcileTlsPlans();
			expect(
				await row<{ tlsPlan: unknown }>(
					sql`SELECT "tlsPlan" FROM "webServerSettings" WHERE "id" = 'ws-1'`,
				),
			).toEqual({ tlsPlan: null });
		});

		it("prevents two backend workers from processing the same certificate concurrently", async () => {
			const lease = await acquireLease("plan:shared-cert", 60_000);
			expect(lease).not.toBeNull();
			// A second worker cannot acquire the same plan lease concurrently.
			expect(await acquireLease("plan:shared-cert", 60_000)).toBeNull();
			// Releasing with the owning token makes the work available again.
			expect(await releaseLease("plan:shared-cert", lease!.ownerToken)).toBe(
				true,
			);
			const second = await acquireLease("plan:shared-cert", 60_000);
			expect(second).not.toBeNull();
			await releaseLease("plan:shared-cert", second!.ownerToken);
		});
	},
);
