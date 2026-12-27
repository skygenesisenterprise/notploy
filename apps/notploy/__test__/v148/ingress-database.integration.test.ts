import { cpSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { and, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@notploy/server/db", async (importOriginal) => await importOriginal());
vi.mock("@notploy/server/utils/servers/remote-docker", () => ({
	getRemoteDocker: vi.fn(async () => {
		throw new Error("docker-offline");
	}),
}));

import { db } from "@notploy/server/db";
import {
	certificates,
	compose,
	domains,
	environments,
	ingressPendingCleanup,
	ingressRouteManifest,
	member,
	organization,
	projects,
	server,
	serverPortAllocation,
	user,
} from "@notploy/server/db/schema";
import {
	allocatePrivatePort,
	markComposeAllocationsPendingCleanup,
	releasePendingCleanupAllocations,
	releaseUnusedComposeAllocations,
	PortAllocationError,
} from "@notploy/server/services/port-allocation";
import {
	cleanupComposeIngress,
	reconcilePendingIngressCleanups,
} from "@notploy/server/services/ingress-routes";
import {
	buildCentralizedOwnership,
	deactivateCentralizedManifests,
	persistCentralizedManifest,
} from "@notploy/server/utils/traefik/centralized";
import * as schema from "@notploy/server/db/schema";

const suite =
	process.env.DATABASE_URL && process.env.NOTPLOY_TEST_DATABASE_URL
		? describe
		: describe.skip;

const ORG_A = "v148-org-a";
const ORG_B = "v148-org-b";
const USER_ID = "v148-user";
const PROJECT_A = "v148-project-a";
const ENV_A = "v148-env-a";
const WORKLOAD_SERVER = "v148-workload-server";
const SECOND_SERVER = "v148-second-server";
const DRIZZLE_DIR = path.resolve(process.cwd(), "drizzle");

const admin = postgres(process.env.DATABASE_URL ?? "", { max: 1, onnotice: () => {} });

const resetDatabase = async () => {
	await db.delete(ingressRouteManifest);
	await db.delete(ingressPendingCleanup);
	await db.delete(serverPortAllocation);
	await db.delete(domains);
	await db.delete(compose);
	await db.delete(environments);
	await db.delete(projects);
	await db.delete(member);
	await db.delete(certificates);
	await db.delete(server);
	await db.delete(organization);
	await db.delete(user);
};

const seedBase = async () => {
	await db.insert(user).values({
		id: USER_ID,
		email: "v148@example.org",
		emailVerified: true,
		updatedAt: new Date(),
	});
	await db.insert(organization).values({
		id: ORG_A,
		name: "v148 org A",
		slug: "v148-org-a",
		createdAt: new Date(),
		ownerId: USER_ID,
	});
	await db.insert(organization).values({
		id: ORG_B,
		name: "v148 org B",
		slug: "v148-org-b",
		createdAt: new Date(),
		ownerId: USER_ID,
	});
	await db.insert(member).values({
		id: "v148-member",
		organizationId: ORG_A,
		userId: USER_ID,
		role: "owner",
		createdAt: new Date(),
	});
	await db.insert(projects).values({
		projectId: PROJECT_A,
		name: "v148 project",
		organizationId: ORG_A,
	});
	await db.insert(environments).values({
		environmentId: ENV_A,
		name: "production",
		projectId: PROJECT_A,
		isDefault: true,
	});
	await db.insert(server).values({
		serverId: WORKLOAD_SERVER,
		name: "v148 workload",
		ipAddress: "10.10.10.200",
		port: 22,
		createdAt: new Date().toISOString(),
		organizationId: ORG_A,
		ingressMode: "centralized",
		privateRoutingAddress: "10.10.10.200",
		networkTransport: "private-network",
		portAllocationRangeStart: 32000,
		portAllocationRangeEnd: 32009,
	});
	await db.insert(server).values({
		serverId: SECOND_SERVER,
		name: "v148 second workload",
		ipAddress: "10.10.10.201",
		port: 22,
		createdAt: new Date().toISOString(),
		organizationId: ORG_A,
		ingressMode: "centralized",
		privateRoutingAddress: "10.10.10.201",
		networkTransport: "private-network",
		portAllocationRangeStart: 32100,
		portAllocationRangeEnd: 32109,
	});
};

const insertCompose = async (
	composeId: string,
	appName: string,
	serverId: string | null = WORKLOAD_SERVER,
) => {
	await db.insert(compose).values({
		composeId,
		name: appName,
		appName,
		environmentId: ENV_A,
		serverId,
	});
};

beforeEach(async () => {
	await resetDatabase();
	await seedBase();
});

suite("v1.4.8 PostgreSQL integration (real database)", () => {
	it("registers migrations 0230-0232 and creates the expected schema constraints", async () => {
		expect(process.env.NOTPLOY_TEST_DATABASE_URL).toBeTruthy();
		const journal = JSON.parse(
			readFileSync(path.join(DRIZZLE_DIR, "meta", "_journal.json"), "utf8"),
		) as { entries: Array<{ idx: number; tag: string }> };
		expect(journal.entries.find((e) => e.idx === 230)?.tag).toBe(
			"0230_ingress_routing",
		);
		expect(journal.entries.find((e) => e.idx === 231)?.tag).toBe(
			"0231_ingress_cleanup_safety",
		);
		expect(journal.entries.find((e) => e.idx === 232)?.tag).toBe(
			"0232_ingress_manifest_cleanup",
		);
		expect(journal.entries.find((e) => e.idx === 233)?.tag).toBe(
			"0233_ingress_cleanup_ownership",
		);

		const columns = await admin`
			select table_name, column_name
			from information_schema.columns
			where table_name in ('server','domain','compose','server_port_allocation','ingress_pending_cleanup','ingress_route_manifest')
		`;
		const names = new Set(columns.map((row) => `${row.table_name}.${row.column_name}`));
		for (const expected of [
			"server.ingressMode",
			"server.ingressServerId",
			"server.privateRoutingAddress",
			"server.networkTransport",
			"server.portAllocationRangeStart",
			"server.portAllocationRangeEnd",
			"domain.ingressServerId",
			"domain.upstreamUrl",
			"compose.ingressStatus",
			"compose.ingressError",
			"server_port_allocation.pendingCleanup",
			"ingress_pending_cleanup.generation",
			"ingress_pending_cleanup.routers",
			"ingress_pending_cleanup.leaseUntil",
			"ingress_route_manifest.routers",
			"ingress_route_manifest.generation",
			"ingress_route_manifest.deploymentRevision",
			"ingress_pending_cleanup.deploymentRevision",
			"ingress_pending_cleanup.workloadAction",
		]) {
			expect(names.has(expected), `missing ${expected}`).toBe(true);
		}

		const indexes = await admin`
			select indexname from pg_indexes
			where tablename in ('server_port_allocation','ingress_pending_cleanup','ingress_route_manifest')
		`;
		const indexNames = new Set(indexes.map((row) => row.indexname));
		expect(indexNames.has("server_port_allocation_port_unique")).toBe(true);
		expect(indexNames.has("server_port_allocation_service_unique")).toBe(true);
		expect(indexNames.has("ingress_pending_cleanup_compose_generation_unique")).toBe(true);
		expect(indexNames.has("ingress_route_manifest_file_generation_unique")).toBe(true);
		expect(indexNames.has("ingress_pending_cleanup_due_idx")).toBe(true);

		const manifestIndexes = await admin`
			select indexdef from pg_indexes
			where tablename = 'ingress_route_manifest'
				and indexname = 'ingress_route_manifest_file_generation_unique'
		`;
		expect(manifestIndexes[0]?.indexdef).toContain("ingressServerId");
		expect(manifestIndexes[0]?.indexdef).toContain("NULLS NOT DISTINCT");

		const fks = await admin`
			select conname, confdeltype
			from pg_constraint
			where conrelid = '"server_port_allocation"'::regclass and contype = 'f'
		`;
		const byConf = new Map(fks.map((row) => [row.confdeltype, true]));
		// compose FK is SET NULL ('n'), server FK is RESTRICT ('r').
		expect(byConf.get("n")).toBe(true);
		expect(byConf.get("r")).toBe(true);
	});

	it("applies migrations idempotently on an already migrated database", async () => {
		const sql = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
		try {
			await migrate(drizzle(sql), { migrationsFolder: DRIZZLE_DIR });
			await migrate(drizzle(sql), { migrationsFolder: DRIZZLE_DIR });
		} finally {
			await sql.end();
		}
		await insertCompose("v148-idem", "np-idem");
		const row = await db.query.compose.findFirst({
			where: eq(compose.composeId, "v148-idem"),
		});
		expect(row?.ingressStatus).toBe("not_applicable");
	});

	it("upgrades a v1.4.7 schema with realistic fixtures and preserves distributed behavior", async () => {
		const upgradeDbName = `notploy_v147_upgrade_${Date.now()}`;
		await admin.unsafe(`CREATE DATABASE "${upgradeDbName}"`);
		const upgradeUrl = process.env.DATABASE_URL!.replace(
			/\/[^/?]+(\?|$)/,
			`/${upgradeDbName}$1`,
		);
		const tmpDir = mkdtempSync(path.join(os.tmpdir(), "notploy-v147-migrations-"));
		const sql = postgres(upgradeUrl, { max: 1, onnotice: () => {} });
		try {
			// Build the v1.4.7 migration set (up to 0229) exactly as shipped.
			mkdirSync(path.join(tmpDir, "meta"), { recursive: true });
			const journal = JSON.parse(
				readFileSync(path.join(DRIZZLE_DIR, "meta", "_journal.json"), "utf8"),
			) as {
				version: string;
				dialect: string;
				entries: Array<{ idx: number; version: string; when: number; tag: string; breakpoints: boolean }>;
			};
			const v147Entries = journal.entries.filter((entry) => entry.idx <= 229);
			for (const entry of v147Entries) {
				cpSync(
					path.join(DRIZZLE_DIR, `${entry.tag}.sql`),
					path.join(tmpDir, `${entry.tag}.sql`),
				);
			}
			writeFileSync(
				path.join(tmpDir, "meta", "_journal.json"),
				JSON.stringify({ ...journal, entries: v147Entries }),
			);
			await migrate(drizzle(sql), { migrationsFolder: tmpDir });

			const v147Db = drizzle(sql, { schema });
			await v147Db.insert(user).values({
				id: "v147-u",
				email: "v147@example.org",
				emailVerified: true,
				updatedAt: new Date(),
			});
			await v147Db.insert(organization).values({
				id: "v147-org",
				name: "v147 org",
				slug: "v147-org",
				createdAt: new Date(),
				ownerId: "v147-u",
			});
			await v147Db.insert(member).values({
				id: "v147-m",
				organizationId: "v147-org",
				userId: "v147-u",
				role: "owner",
				createdAt: new Date(),
			});
			await v147Db.insert(projects).values({
				projectId: "v147-project",
				name: "v147 project",
				organizationId: "v147-org",
			});
			await v147Db.insert(environments).values({
				environmentId: "v147-env",
				name: "production",
				projectId: "v147-project",
				isDefault: true,
			});
			// Tables affected by 0230-0232 use raw SQL so the fixture matches the
			// exact v1.4.7 column set (new columns do not exist yet).
			const nowIso = new Date().toISOString();
			await sql`insert into "server" ("serverId","name","ipAddress","port","username","appName","createdAt","organizationId") values ('v147-server','v147 distributed','203.0.113.10',22,'root','server-v147-legacy',${nowIso},'v147-org')`;
			await sql`insert into "compose" ("composeId","name","appName","environmentId","serverId","createdAt") values ('v147-compose','legacy compose','np-legacy','v147-env','v147-server',${nowIso})`;
			const legacyPlan = {
				strategy: "traefik-http-01",
				renewalOwner: "traefik-acme",
				hostname: "legacy.example.org",
				organizationId: "v147-org",
				serverId: "v147-server",
				redeployRequired: false,
			};
			await sql`insert into "domain" ("domainId","host","https","port","serviceName","domainType","createdAt","composeId","certificateType","tlsPlan","enabled") values ('v147-domain','legacy.example.org',true,3000,'web','compose',${nowIso},'v147-compose','letsencrypt',${JSON.stringify(legacyPlan)}::jsonb,true)`;
			await sql`insert into "certificate" ("certificateId","name","certificateData","privateKey","certificatePath","organizationId","serverId") values ('v147-cert','legacy cert','-----BEGIN CERTIFICATE-----\nlegacy\n-----END CERTIFICATE-----','legacy-private-key-material','legacy-cert-path','v147-org','v147-server')`;

			// Upgrade 0000..0229 -> full current schema through the real migrator.
			await migrate(drizzle(sql), { migrationsFolder: DRIZZLE_DIR });

			const legacyServer = await sql`select * from "server" where "serverId" = 'v147-server'`;
			expect(legacyServer).toHaveLength(1);
			expect(legacyServer[0]!.ingressMode).toBe("distributed");
			expect(legacyServer[0]!.ingressServerId).toBeNull();
			expect(legacyServer[0]!.networkTransport).toBe("private-network");
			expect(legacyServer[0]!.portAllocationRangeStart).toBe(32000);
			expect(legacyServer[0]!.portAllocationRangeEnd).toBe(32999);

			const legacyCompose = await sql`select * from "compose" where "composeId" = 'v147-compose'`;
			expect(legacyCompose[0]!.ingressStatus).toBe("not_applicable");
			expect(legacyCompose[0]!.ingressError).toBeNull();

			const legacyDomain = await sql`select * from "domain" where "domainId" = 'v147-domain'`;
			expect(legacyDomain[0]!.host).toBe("legacy.example.org");
			expect(legacyDomain[0]!.ingressServerId).toBeNull();
			expect(legacyDomain[0]!.tlsPlan.strategy).toBe("traefik-http-01");

			const legacyCert = await sql`select "certificateId" from "certificate" where "certificateId" = 'v147-cert'`;
			expect(legacyCert).toHaveLength(1);

			const allocations = await sql`select * from "server_port_allocation"`;
			expect(allocations).toHaveLength(0);

			// Re-running the migrator after upgrade must be a no-op success.
			await migrate(drizzle(sql), { migrationsFolder: DRIZZLE_DIR });
			const stillThere = await sql`select "serverId" from "server" where "serverId" = 'v147-server'`;
			expect(stillThere).toHaveLength(1);
		} finally {
			await sql.end().catch(() => undefined);
			rmSync(tmpDir, { recursive: true, force: true });
			await admin.unsafe(`DROP DATABASE IF EXISTS "${upgradeDbName}" WITH (FORCE)`);
		}
	}, 120_000);

	it("serializes concurrent and identical port allocation requests", async () => {
		const total = 6;
		for (let index = 0; index < total; index++) {
			await insertCompose(`v148-concurrent-${index}`, `np-concurrent-${index}`);
		}
		const results = await Promise.all(
			Array.from({ length: total }, (_, index) =>
				allocatePrivatePort({
					organizationId: ORG_A,
					serverId: WORKLOAD_SERVER,
					composeId: `v148-concurrent-${index}`,
					serviceName: "web",
					containerPort: 3000,
				}),
			),
		);
		const ports = new Set(results.map((row) => row.allocatedPort));
		expect(ports.size).toBe(total);
		for (const port of ports) {
			expect(port).toBeGreaterThanOrEqual(32000);
			expect(port).toBeLessThanOrEqual(32009);
		}

		// Identical concurrent requests must converge on one reservation.
		const identical = await Promise.all(
			Array.from({ length: 5 }, () =>
				allocatePrivatePort({
					organizationId: ORG_A,
					serverId: WORKLOAD_SERVER,
					composeId: "v148-concurrent-0",
					serviceName: "web",
					containerPort: 3000,
				}),
			),
		);
		expect(new Set(identical.map((row) => row.id)).size).toBe(1);
		expect(new Set(identical.map((row) => row.allocatedPort)).size).toBe(1);
	});

	it("reports range exhaustion and rolls back failed allocations", async () => {
		await db
			.update(server)
			.set({ portAllocationRangeStart: 32000, portAllocationRangeEnd: 32001 })
			.where(eq(server.serverId, WORKLOAD_SERVER));
		await insertCompose("v148-ex-1", "np-ex-1");
		await insertCompose("v148-ex-2", "np-ex-2");
		await insertCompose("v148-ex-3", "np-ex-3");
		const first = await allocatePrivatePort({
			organizationId: ORG_A,
			serverId: WORKLOAD_SERVER,
			composeId: "v148-ex-1",
			serviceName: "web",
			containerPort: 3000,
		});
		const second = await allocatePrivatePort({
			organizationId: ORG_A,
			serverId: WORKLOAD_SERVER,
			composeId: "v148-ex-2",
			serviceName: "web",
			containerPort: 3000,
		});
		expect(new Set([first.allocatedPort, second.allocatedPort]).size).toBe(2);
		await expect(
			allocatePrivatePort({
				organizationId: ORG_A,
				serverId: WORKLOAD_SERVER,
				composeId: "v148-ex-3",
				serviceName: "web",
				containerPort: 3000,
			}),
		).rejects.toMatchObject({ code: "PORT_ALLOCATION_EXHAUSTED" });
		const rows = await db.query.serverPortAllocation.findMany();
		expect(rows).toHaveLength(2);

		// Organization isolation: a foreign organization cannot reserve on this server.
		await expect(
			allocatePrivatePort({
				organizationId: ORG_B,
				serverId: WORKLOAD_SERVER,
				composeId: "v148-ex-3",
				serviceName: "web",
				containerPort: 3000,
			}),
		).rejects.toBeInstanceOf(PortAllocationError);
		// The failed request left nothing behind.
		expect(await db.query.serverPortAllocation.findMany()).toHaveLength(2);
	});

	it("rejects workload server changes while an allocation is still reserved", async () => {
		await insertCompose("v148-move", "np-move");
		const original = await allocatePrivatePort({
			organizationId: ORG_A,
			serverId: WORKLOAD_SERVER,
			composeId: "v148-move",
			serviceName: "web",
			containerPort: 3000,
		});
		await expect(
			allocatePrivatePort({
				organizationId: ORG_A,
				serverId: SECOND_SERVER,
				composeId: "v148-move",
				serviceName: "web",
				containerPort: 3000,
			}),
		).rejects.toMatchObject({
			code: "PORT_ALLOCATION_SERVER_CHANGE_REQUIRES_MIGRATION",
		});
		const row = await db.query.serverPortAllocation.findFirst({
			where: eq(serverPortAllocation.id, original.id),
		});
		expect(row?.serverId).toBe(WORKLOAD_SERVER);
		expect(row?.pendingCleanup).toBe(false);
	});

	it("preserves reservations across compose deletion and rejects unsafe server deletion", async () => {
		await insertCompose("v148-delete", "np-delete");
		const allocation = await allocatePrivatePort({
			organizationId: ORG_A,
			serverId: WORKLOAD_SERVER,
			composeId: "v148-delete",
			serviceName: "web",
			containerPort: 3000,
		});

		// Compose FK ON DELETE SET NULL keeps the allocation row.
		await db.delete(compose).where(eq(compose.composeId, "v148-delete"));
		const afterComposeDelete = await db.query.serverPortAllocation.findFirst({
			where: eq(serverPortAllocation.id, allocation.id),
		});
		expect(afterComposeDelete).toBeTruthy();
		expect(afterComposeDelete?.composeId).toBeNull();
		expect(afterComposeDelete?.allocatedPort).toBe(allocation.allocatedPort);

		// Server deletion is blocked by the RESTRICT foreign key while reserved.
		await expect(
			admin`delete from "server" where "serverId" = ${WORKLOAD_SERVER}`,
		).rejects.toThrow();

		// Another workload cannot reuse the reserved port.
		await db
			.update(server)
			.set({ portAllocationRangeStart: allocation.allocatedPort, portAllocationRangeEnd: allocation.allocatedPort })
			.where(eq(server.serverId, WORKLOAD_SERVER));
		await insertCompose("v148-reuse", "np-reuse");
		await expect(
			allocatePrivatePort({
				organizationId: ORG_A,
				serverId: WORKLOAD_SERVER,
				composeId: "v148-reuse",
				serviceName: "web",
				containerPort: 3000,
			}),
		).rejects.toMatchObject({ code: "PORT_ALLOCATION_EXHAUSTED" });
	});

	it("persists durable cleanup intent, keeps ports reserved, and survives compose deletion", async () => {
		await insertCompose("v148-cleanup", "np-cleanup");
		await db.insert(domains).values({
			domainId: "v148-cleanup-domain",
			host: "cleanup.example.org",
			composeId: "v148-cleanup",
			serviceName: "web",
			port: 3000,
			https: false,
			certificateType: "none",
			domainType: "compose",
			enabled: true,
		});
		const allocation = await allocatePrivatePort({
			organizationId: ORG_A,
			serverId: WORKLOAD_SERVER,
			composeId: "v148-cleanup",
			serviceName: "web",
			containerPort: 3000,
		});

		const result = await cleanupComposeIngress("v148-cleanup", {
			organizationId: ORG_A,
		});
		// Traefik runtime is unavailable in this environment: removal cannot be
		// verified, so cleanup stays pending rather than claiming success.
		expect(result.cleaned).toBe(false);
		expect(result.pending).toBe(true);

		const reserved = await db.query.serverPortAllocation.findFirst({
			where: eq(serverPortAllocation.id, allocation.id),
		});
		expect(reserved?.pendingCleanup).toBe(true);
		expect(reserved?.composeId).toBeNull();

		const tombstone = await db.query.ingressPendingCleanup.findMany({
			where: and(eq(ingressPendingCleanup.composeId, "v148-cleanup")),
		});
		expect(tombstone).toHaveLength(1);
		expect(tombstone[0]?.routers.length).toBeGreaterThan(0);
		expect(tombstone[0]?.services.length).toBeGreaterThan(0);
		expect(tombstone[0]?.allocationIds).toContain(allocation.id);
		expect(tombstone[0]?.file).toBe("compose-np-cleanup");

		// Deleting the Compose row must not remove the tombstone or reservation.
		await db.delete(compose).where(eq(compose.composeId, "v148-cleanup"));
		const tombstoneAfter = await db.query.ingressPendingCleanup.findMany({
			where: eq(ingressPendingCleanup.composeId, "v148-cleanup"),
		});
		expect(tombstoneAfter).toHaveLength(1);

		// Duplicate tombstones for the same cleanup generation are rejected.
		await expect(
			db.insert(ingressPendingCleanup).values({
				organizationId: ORG_A,
				composeId: "v148-cleanup",
				appName: "np-cleanup",
				generation: tombstone[0]!.generation,
			}),
		).rejects.toThrow();

		// A repeated cleanup request after deletion must not release reserved ports.
		const repeated = await cleanupComposeIngress("v148-cleanup", {
			organizationId: ORG_A,
		});
		expect(repeated.cleaned).toBe(true);
		const stillReserved = await db.query.serverPortAllocation.findFirst({
			where: eq(serverPortAllocation.id, allocation.id),
		});
		expect(stillReserved?.pendingCleanup).toBe(true);

		// Only verified cleanup releases the reservation.
		await releasePendingCleanupAllocations(tombstone[0]!.allocationIds);
		expect(
			await db.query.serverPortAllocation.findFirst({
				where: eq(serverPortAllocation.id, allocation.id),
			}),
		).toBeUndefined();
	});

	it("records and verifies an ownership manifest generation", async () => {
		await db.insert(ingressRouteManifest).values({
			organizationId: ORG_A,
			composeId: "v148-manifest",
			appName: "np-manifest",
			workloadServerId: WORKLOAD_SERVER,
			ingressServerId: null,
			generation: "gen-1",
			file: "compose-np-manifest",
			routers: ["np-manifest-1-web"],
			services: ["np-manifest-service-1"],
		});
		const row = await db.query.ingressRouteManifest.findFirst({
			where: eq(ingressRouteManifest.composeId, "v148-manifest"),
		});
		expect(row?.routers).toEqual(["np-manifest-1-web"]);
		expect(row?.active).toBe(true);
	});

	it("upgrades multiple historical 0231 pending-cleanup rows without losing obligations", async () => {
		const legacyDbName = `notploy_v148_legacy_${Date.now()}`;
		await admin.unsafe(`CREATE DATABASE "${legacyDbName}"`);
		const legacyUrl = process.env.DATABASE_URL!.replace(
			/\/[^/?]+(\?|$)/,
			`/${legacyDbName}$1`,
		);
		const tmpDir = mkdtempSync(path.join(os.tmpdir(), "notploy-v148-0231-"));
		const sql = postgres(legacyUrl, { max: 1, onnotice: () => {} });
		try {
			mkdirSync(path.join(tmpDir, "meta"), { recursive: true });
			const journal = JSON.parse(
				readFileSync(path.join(DRIZZLE_DIR, "meta", "_journal.json"), "utf8"),
			) as {
				version: string;
				dialect: string;
				entries: Array<{ idx: number; version: string; when: number; tag: string; breakpoints: boolean }>;
			};
			const legacyEntries = journal.entries.filter((entry) => entry.idx <= 231);
			for (const entry of legacyEntries) {
				cpSync(
					path.join(DRIZZLE_DIR, `${entry.tag}.sql`),
					path.join(tmpDir, `${entry.tag}.sql`),
				);
			}
			writeFileSync(
				path.join(tmpDir, "meta", "_journal.json"),
				JSON.stringify({ ...journal, entries: legacyEntries }),
			);
			await migrate(drizzle(sql), { migrationsFolder: tmpDir });
			const nowIso = new Date().toISOString();
			const legacyDb = drizzle(sql, { schema });
			await legacyDb.insert(user).values({
				id: "legacy-u",
				email: "legacy@example.org",
				emailVerified: true,
				updatedAt: new Date(),
			});
			await legacyDb.insert(organization).values({
				id: "legacy-org",
				name: "legacy",
				slug: "legacy-org",
				createdAt: new Date(),
				ownerId: "legacy-u",
			});
			await legacyDb.insert(projects).values({
				projectId: "legacy-project",
				name: "legacy",
				organizationId: "legacy-org",
			});
			await legacyDb.insert(environments).values({
				environmentId: "legacy-env",
				name: "production",
				projectId: "legacy-project",
				isDefault: true,
			});
			await legacyDb.insert(server).values({
				serverId: "legacy-server",
				name: "legacy server",
				ipAddress: "203.0.113.20",
				port: 22,
				createdAt: nowIso,
				organizationId: "legacy-org",
			});
			await legacyDb.insert(compose).values({
				composeId: "legacy-compose",
				name: "legacy compose",
				appName: "np-legacy-cleanup",
				environmentId: "legacy-env",
				serverId: "legacy-server",
			});
			await sql`insert into "server_port_allocation" ("id","organizationId","serverId","composeId","serviceName","containerPort","allocatedPort","protocol","createdAt","updatedAt","pendingCleanup") values ('legacy-alloc-1','legacy-org','legacy-server','legacy-compose','web',3000,32001,'tcp',${nowIso},${nowIso},true)`;
			await sql`insert into "server_port_allocation" ("id","organizationId","serverId","composeId","serviceName","containerPort","allocatedPort","protocol","createdAt","updatedAt","pendingCleanup") values ('legacy-alloc-2','legacy-org','legacy-server','legacy-compose','api',3000,32002,'tcp',${nowIso},${nowIso},true)`;
			// Two valid 0231-era cleanup rows for the same Compose application.
			await sql`insert into "ingress_pending_cleanup" ("id","organizationId","composeId","appName","allocationIds","attempts","createdAt","updatedAt") values ('legacy-cleanup-1','legacy-org','legacy-compose','np-legacy-cleanup','["legacy-alloc-1"]'::jsonb,0,${nowIso},${nowIso})`;
			await sql`insert into "ingress_pending_cleanup" ("id","organizationId","composeId","appName","allocationIds","attempts","createdAt","updatedAt") values ('legacy-cleanup-2','legacy-org','legacy-compose','np-legacy-cleanup','["legacy-alloc-2"]'::jsonb,0,${nowIso},${nowIso})`;

			// Apply 0232 and 0233 through the real migrator.
			await migrate(drizzle(sql), { migrationsFolder: DRIZZLE_DIR });

			const rows = await sql`select "id", "generation", "workloadAction", "deploymentRevision" from "ingress_pending_cleanup" order by "id"`;
			expect(rows).toHaveLength(2);
			expect(rows[0]!.generation).toBe("legacy:legacy-cleanup-1");
			expect(rows[1]!.generation).toBe("legacy:legacy-cleanup-2");
			expect(rows[0]!.workloadAction).toBe("delete");
			expect(rows[0]!.deploymentRevision).toBeNull();
			const allocations = await sql`select "id", "pendingCleanup" from "server_port_allocation" order by "id"`;
			expect(allocations).toHaveLength(2);
			expect(allocations.every((row) => row.pendingCleanup === true)).toBe(true);

			// A distinct deployment revision cannot corrupt ownership; an exact
			// duplicate historical generation is still rejected.
			await expect(
				sql`insert into "ingress_pending_cleanup" ("id","organizationId","composeId","appName","generation","createdAt","updatedAt") values ('dup','legacy-org','legacy-compose','np-legacy-cleanup','legacy:legacy-cleanup-1',${nowIso},${nowIso})`,
			).rejects.toThrow();
			await sql`insert into "ingress_pending_cleanup" ("id","organizationId","composeId","appName","generation","deploymentRevision","createdAt","updatedAt") values ('new-rev','legacy-org','legacy-compose','np-legacy-cleanup','legacy:legacy-cleanup-1','deploy-new',${nowIso},${nowIso})`;
		} finally {
			await sql.end().catch(() => undefined);
			rmSync(tmpDir, { recursive: true, force: true });
			await admin.unsafe(`DROP DATABASE IF EXISTS "${legacyDbName}" WITH (FORCE)`);
		}
	}, 120_000);

	it("scopes manifest uniqueness per ingress server and protects newer ownership with CAS", async () => {
		await db.insert(ingressRouteManifest).values({
			organizationId: ORG_A,
			composeId: "compose-owner-a",
			appName: "np-shared",
			ingressServerId: null,
			deploymentRevision: "rev-1",
			generation: "gen-shared",
			file: "compose-np-shared",
			active: true,
		});
		// Same file/generation on another ingress server does not conflict.
		await db.insert(ingressRouteManifest).values({
			organizationId: ORG_B,
			composeId: "compose-owner-b",
			appName: "np-shared",
			ingressServerId: SECOND_SERVER,
			deploymentRevision: "rev-1",
			generation: "gen-shared",
			file: "compose-np-shared",
			active: true,
		});
		await expect(
			db.insert(ingressRouteManifest).values({
				organizationId: ORG_A,
				composeId: "compose-owner-duplicate",
				appName: "np-shared",
				ingressServerId: null,
				deploymentRevision: "rev-1",
				generation: "gen-shared",
				file: "compose-np-shared",
			}),
		).rejects.toThrow();

		// Newer deployment generation for the same file/Compose.
		await db.insert(ingressRouteManifest).values({
			organizationId: ORG_A,
			composeId: "compose-owner-a",
			appName: "np-shared",
			ingressServerId: null,
			deploymentRevision: "rev-2",
			generation: "gen-2",
			file: "compose-np-shared",
			active: true,
		});
		// Wrong deployment revision deactivates nothing.
		expect(
			await deactivateCentralizedManifests({
				composeId: "compose-owner-a",
				file: "compose-np-shared",
				generation: "gen-shared",
				deploymentRevision: "rev-wrong",
				organizationId: ORG_A,
				ingressServerId: null,
			}),
		).toBe(0);
		// Exact historical identity deactivates only the old generation.
		expect(
			await deactivateCentralizedManifests({
				composeId: "compose-owner-a",
				file: "compose-np-shared",
				generation: "gen-shared",
				deploymentRevision: "rev-1",
				organizationId: ORG_A,
				ingressServerId: null,
			}),
		).toBe(1);
		const rows = await db.query.ingressRouteManifest.findMany({
			where: eq(ingressRouteManifest.file, "compose-np-shared"),
		});
		const newer = rows.find((row) => row.generation === "gen-2");
		expect(newer?.active).toBe(true);
	});

	it("persists manifests atomically and rejects cross-organization ownership conflicts", async () => {
		const ownership = buildCentralizedOwnership({
			appName: "np-conflict",
			config: {
				http: {
					routers: {
						"np-conflict-1-web": {
							rule: "Host(`conflict.example.org`)",
							service: "np-conflict-service-1",
						},
					},
					services: {},
				},
			},
			organizationId: ORG_A,
			composeId: "compose-conflict-a",
			workloadServerId: WORKLOAD_SERVER,
			ingressServerId: null,
			allocationIds: [],
			deploymentRevision: "rev-a",
		});
		await persistCentralizedManifest({
			ownership,
			composeId: "compose-conflict-a",
			workloadServerId: WORKLOAD_SERVER,
			ingressServerId: null,
			organizationId: ORG_A,
		});
		const conflicting = {
			...ownership,
			organizationId: ORG_B,
			composeId: "compose-conflict-b",
			deploymentRevision: "rev-b",
		};
		await expect(
			persistCentralizedManifest({
				ownership: conflicting,
				composeId: "compose-conflict-b",
				workloadServerId: WORKLOAD_SERVER,
				ingressServerId: null,
				organizationId: ORG_B,
			}),
		).rejects.toThrow("INGRESS_MANIFEST_OWNERSHIP_CONFLICT");
		const active = await db.query.ingressRouteManifest.findFirst({
			where: and(
				eq(ingressRouteManifest.file, ownership.file),
				eq(ingressRouteManifest.active, true),
			),
		});
		expect(active?.composeId).toBe("compose-conflict-a");
		expect(active?.organizationId).toBe(ORG_A);
	});

	it("never releases unused allocations while a manifest or pending cleanup references them", async () => {
		await insertCompose("v148-release-guard", "np-release-guard");
		const allocation = await allocatePrivatePort({
			organizationId: ORG_A,
			serverId: WORKLOAD_SERVER,
			composeId: "v148-release-guard",
			serviceName: "web",
			containerPort: 3000,
		});
		await db.insert(ingressRouteManifest).values({
			organizationId: ORG_A,
			composeId: "v148-release-guard",
			appName: "np-release-guard",
			ingressServerId: null,
			generation: "gen-guard",
			file: "compose-np-release-guard",
			allocationIds: [allocation.id],
			active: true,
		});
		await releaseUnusedComposeAllocations("v148-release-guard");
		expect(
			await db.query.serverPortAllocation.findFirst({
				where: eq(serverPortAllocation.id, allocation.id),
			}),
		).toBeTruthy();
		await deactivateCentralizedManifests({
			composeId: "v148-release-guard",
			file: "compose-np-release-guard",
			generation: "gen-guard",
			deploymentRevision: null,
			organizationId: ORG_A,
			ingressServerId: null,
		});
		await releaseUnusedComposeAllocations("v148-release-guard");
		expect(
			await db.query.serverPortAllocation.findFirst({
				where: eq(serverPortAllocation.id, allocation.id),
			}),
		).toBeUndefined();
	});

	it("keeps allocations and tombstone when reconciliation cannot verify workload cleanup", async () => {
		await insertCompose("v148-reconcile", "np-reconcile");
		await db.insert(domains).values({
			domainId: "v148-reconcile-domain",
			host: "reconcile.example.org",
			composeId: "v148-reconcile",
			serviceName: "web",
			port: 3000,
			https: false,
			certificateType: "none",
			domainType: "compose",
			enabled: true,
		});
		const allocation = await allocatePrivatePort({
			organizationId: ORG_A,
			serverId: WORKLOAD_SERVER,
			composeId: "v148-reconcile",
			serviceName: "web",
			containerPort: 3000,
		});
		await cleanupComposeIngress("v148-reconcile", { organizationId: ORG_A });
		await db
			.update(ingressPendingCleanup)
			.set({ nextRetryAt: null })
			.where(eq(ingressPendingCleanup.composeId, "v148-reconcile"));
		const result = await reconcilePendingIngressCleanups();
		expect(result.failed).toBeGreaterThanOrEqual(1);
		const tombstone = await db.query.ingressPendingCleanup.findFirst({
			where: eq(ingressPendingCleanup.composeId, "v148-reconcile"),
		});
		expect(tombstone).toBeTruthy();
		expect(tombstone?.attempts).toBeGreaterThanOrEqual(1);
		expect(tombstone?.leaseOwner).toBeNull();
		expect(tombstone?.bindingRemoved).toBe(false);
		const reserved = await db.query.serverPortAllocation.findFirst({
			where: eq(serverPortAllocation.id, allocation.id),
		});
		expect(reserved?.pendingCleanup).toBe(true);
	});
});

// Keep admin connection from keeping the worker alive.
process.on("beforeExit", () => {
	void admin.end();
});
