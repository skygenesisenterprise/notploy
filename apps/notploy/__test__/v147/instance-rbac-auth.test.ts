import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Exercises the REAL authentication context construction used by
 * `validateRequest` (`buildSessionAuthContext` / `buildApiKeyAuthContext`):
 * - the organization role comes from `member.role`;
 * - the instance flag comes from the persisted `user.isInstanceAdmin` column.
 * This proves the two scopes are not conflated while building the request
 * context (not a hand-injected `ctx.user.role`).
 *
 * Modules are loaded dynamically so the skipped (non-database) suite never
 * initializes the real database or Better Auth instances.
 */

// Use the real PostgreSQL database instead of the global unit-test mock.
vi.mock("@notploy/server/db", async (importOriginal) => await importOriginal());

const suite = process.env.NOTPLOY_TEST_DATABASE_URL ? describe : describe.skip;

const ORG_A = "auth-org-a";
const USER_OWNER = "auth-user-owner";
const USER_ADMIN = "auth-user-instance-admin";
const KEY_ID = "auth-api-key-1";

let db: typeof import("@notploy/server/db").db;
let schema: typeof import("@notploy/server/db/schema");
let buildSessionAuthContext: typeof import("@notploy/server/lib/auth").buildSessionAuthContext;
let buildApiKeyAuthContext: typeof import("@notploy/server/lib/auth").buildApiKeyAuthContext;
let settingsRouter: typeof import("@/server/api/routers/settings").settingsRouter;
let eq: typeof import("drizzle-orm").eq;

suite("v1.4.7 real authentication context separates instance and organization roles", () => {
	beforeEach(async () => {
		vi.resetAllMocks();
		vi.stubEnv("NOTPLOY_INSTANCE_ADMIN_EMAILS", "");
		vi.stubEnv("NOTPLOY_INSTANCE_ADMIN_IDS", "");

		({ db } = await import("@notploy/server/db"));
		schema = await import("@notploy/server/db/schema");
		({ eq } = await import("drizzle-orm"));
		({
			buildSessionAuthContext,
			buildApiKeyAuthContext,
		} = await import("@notploy/server/lib/auth"));
		({ settingsRouter } = await import("@/server/api/routers/settings"));

		await db.delete(schema.apikey);
		await db.delete(schema.member);
		await db.delete(schema.organization);
		await db.delete(schema.user);

		await db.insert(schema.user).values([
			{
				id: USER_OWNER,
				email: "owner@example.org",
				emailVerified: true,
				isInstanceAdmin: false,
				updatedAt: new Date(),
			},
			{
				id: USER_ADMIN,
				email: "instance-admin@example.org",
				emailVerified: true,
				isInstanceAdmin: true,
				updatedAt: new Date(),
			},
		]);
		await db.insert(schema.organization).values({
			id: ORG_A,
			name: "Auth Org",
			slug: "auth-org-a",
			createdAt: new Date(),
			ownerId: USER_OWNER,
		});
		await db.insert(schema.member).values([
			{
				id: "auth-member-owner",
				organizationId: ORG_A,
				userId: USER_OWNER,
				role: "owner",
				createdAt: new Date(),
			},
			{
				id: "auth-member-admin",
				organizationId: ORG_A,
				userId: USER_ADMIN,
				role: "member",
				createdAt: new Date(),
			},
		]);
		await db.insert(schema.apikey).values({
			id: KEY_ID,
			name: "owner-key",
			key: "hashed-key",
			referenceId: USER_ADMIN,
			configId: "default",
			createdAt: new Date(),
			updatedAt: new Date(),
			metadata: JSON.stringify({ organizationId: ORG_A }),
		});
	});

	it("keeps the instance flag from the persisted user, independent of the organization role", async () => {
		// Organization owner without persisted global flag: role=owner but no
		// instance privilege.
		const owner = await buildSessionAuthContext({
			session: { userId: USER_OWNER, activeOrganizationId: ORG_A },
			user: { id: USER_OWNER, email: "owner@example.org" },
		});
		expect(owner.user).toMatchObject({
			id: USER_OWNER,
			role: "owner",
			isInstanceAdmin: false,
		});
		await expect(
			settingsRouter
				.createCaller({ ...(owner as any), db, req: {}, res: {} })
				.updateAcmeEmail({ letsEncryptEmail: "forged@example.org" }),
		).rejects.toMatchObject({ code: "FORBIDDEN" });

		// Persisted instance admin whose active organization role is member:
		// role=member but instance privilege is preserved.
		const admin = await buildSessionAuthContext({
			session: { userId: USER_ADMIN, activeOrganizationId: ORG_A },
			user: { id: USER_ADMIN, email: "instance-admin@example.org" },
		});
		expect(admin.user).toMatchObject({
			id: USER_ADMIN,
			role: "member",
			isInstanceAdmin: true,
		});
		await expect(
			settingsRouter
				.createCaller({ ...(admin as any), db, req: {}, res: {} })
				.updateServerIp({ serverIp: "198.51.100.77" }),
		).resolves.toMatchObject({ serverIp: "198.51.100.77" });
	});

	it("never lets an API key inherit its creator's instance privileges", async () => {
		const context = await buildApiKeyAuthContext(KEY_ID);
		expect(context.user).toMatchObject({
			id: USER_ADMIN,
			role: "member",
			isInstanceAdmin: false,
			viaApiKey: true,
		});
		expect(context.apiKey).toMatchObject({ id: KEY_ID });

		// Even when the owning user is a persisted instance administrator, the
		// API key cannot exercise instance-level settings operations.
		await expect(
			settingsRouter
				.createCaller({ ...(context as any), db, req: {}, res: {} })
				.updateServerIp({ serverIp: "198.51.100.77" }),
		).rejects.toMatchObject({ code: "FORBIDDEN" });

		await db
			.update(schema.user)
			.set({ isInstanceAdmin: false })
			.where(eq(schema.user.id, USER_ADMIN));
		const downgraded = await buildApiKeyAuthContext(KEY_ID);
		expect(downgraded.user).toMatchObject({
			id: USER_ADMIN,
			role: "member",
			isInstanceAdmin: false,
			viaApiKey: true,
		});
	});
});
