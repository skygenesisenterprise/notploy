import { and, eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * PostgreSQL + tRPC integration suite for Update Manager 2.0.
 * Requires an isolated PostgreSQL database migrated with the real project
 * migrator (`NOTPLOY_TEST_DATABASE_URL=1`). External GitHub/GHCR and Docker
 * calls are mocked; every database rule (singleton settings, one active
 * operation, idempotency, leases, reconciliation, events) uses real PostgreSQL.
 */
vi.mock("@/server/api/root", () => ({}));
vi.mock("@notploy/server/db", async (importOriginal) => await importOriginal());

const mocks = vi.hoisted(() => {
	process.env.NOTPLOY_UPDATE_HEALTH_TIMEOUT_MS = "1000";
	return { execLocal: vi.fn() };
});

vi.mock("@notploy/server/utils/process/execAsync", async (importOriginal) => {
	const actual = await importOriginal<any>();
	return {
		...actual,
		execAsync: mocks.execLocal,
	};
});

import { db } from "@notploy/server/db";
import {
	instanceUpdateEvent,
	instanceUpdateOperation,
	instanceUpdateSettings,
	member,
	organization,
	user,
} from "@notploy/server/db/schema";
import {
	appendUpdateEvent,
	claimUpdateOperationLease,
	clearArtifactCaches,
	createUpdateOperation,
	executeUpdateOperation,
	getActiveUpdateOperation,
	getUpdateOperationById,
	getUpdatePreferences,
	invalidateUpdateCache,
	listUpdateHistory,
	listUpdateOperationEvents,
	reconcileStaleUpdateOperations,
	renewUpdateOperationLease,
	startUpdateOperation,
	transitionUpdateOperation,
	updateUpdatePreferences,
} from "@notploy/server/services/update";
import { updatesRouter } from "@/server/api/routers/updates";

const suite = process.env.NOTPLOY_TEST_DATABASE_URL ? describe : describe.skip;

const IDS = {
	adminA: "update-v149-admin-a",
	adminB: "update-v149-admin-b",
	orgOwner: "update-v149-org-owner",
	member: "update-v149-member",
	org: "update-v149-org",
};

const DIGEST_NEW = `sha256:${"1".repeat(64)}`;
const DIGEST_OTHER = `sha256:${"2".repeat(64)}`;

let registryDigest = DIGEST_NEW;
let includeManifestAsset = true;
let pruneHealth = false;
let deployedImage = "ghcr.io/skygenesisenterprise/notploy:v1.4.8";
let deployedTag = "v1.4.8";
let deployedUpdateState = "";
let deployedTaskImage: string | null = null;
let deployedTaskState = "Running 1 minute ago";
let nextDeployedImage: string | null = null;
let nextUpdateState: string | null = null;
let nextTaskImage: string | null = null;
let missingService: string | null = null;

const jsonResponse = (
	body: unknown,
	options: { status?: number; headers?: Record<string, string> } = {},
) => {
	const status = options.status ?? 200;
	const text = typeof body === "string" ? body : JSON.stringify(body);
	return {
		ok: status >= 200 && status < 300,
		status,
		statusText: "",
		headers: new Headers(options.headers ?? {}),
		json: async () => (typeof body === "string" ? JSON.parse(body) : body),
		text: async () => text,
	} as unknown as Response;
};

const ghRelease = (tag: string) => {
	const prerelease = /-(alpha|beta|rc)\./.test(tag);
	const assets = [
		{
			name: "install.sh",
			browser_download_url: `https://example.test/${tag}/install.sh`,
			size: 10,
		},
		...(tag === "v1.4.9" && includeManifestAsset
			? [
					{
						name: "release-manifest.json",
						browser_download_url: `https://example.test/${tag}/manifest.json`,
						size: 100,
					},
				]
			: []),
	];
	return {
		tag_name: tag,
		draft: false,
		prerelease,
		name: `Notploy ${tag}`,
		html_url: `https://github.com/skygenesisenterprise/notploy/releases/tag/${tag}`,
		published_at: "2026-01-01T00:00:00Z",
		body: `Release notes for ${tag}`,
		assets,
	};
};

const manifestFor = (tag: string) => {
	const version = tag.replace(/^v/, "");
	return {
		schemaVersion: 1,
		product: "notploy",
		edition: "self",
		version,
		tag,
		channel: /-rc\./.test(tag) ? "candidate" : /-beta\./.test(tag) ? "beta" : "stable",
		prerelease: /-(alpha|beta|rc)\./.test(tag),
		commitSha: "a".repeat(40),
		imageRepository: "ghcr.io/skygenesisenterprise/notploy",
		imageDigest: DIGEST_NEW,
		architectures: ["linux/amd64", "linux/arm64"],
		requiredAssets: ["install.sh"],
		supportedDatabaseVersions: ["16", "17"],
		migrationRequirements: "required",
		backupRecommendation: "required",
		rollbackCompatibility: "unknown",
	};
};

const installFetchMock = () => {
	const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
		const url = String(input);
		if (url.includes("/releases?")) {
			return jsonResponse([
				ghRelease("v1.4.8"),
				ghRelease("v1.4.9"),
				ghRelease("v1.5.0-beta.2"),
				ghRelease("v1.5.0-rc.1"),
			]);
		}
		if (url.endsWith("/manifest.json")) {
			const tag = url.split("/").slice(-2)[0] ?? "v1.4.9";
			return jsonResponse(manifestFor(tag));
		}
		if (url.startsWith("https://ghcr.io/token")) {
			return jsonResponse({ token: "registry-token" });
		}
		if (url.includes("/manifests/v1.4.9")) {
			return jsonResponse(
				{ manifests: [{ platform: { architecture: "amd64", os: "linux" } }] },
				{ headers: { "docker-content-digest": registryDigest } },
			);
		}
		if (url.includes("/manifests/")) {
			return jsonResponse({}, { status: 404 });
		}
		return jsonResponse({}, { status: 404 });
	});
	vi.stubGlobal("fetch", fetchMock);
	return fetchMock;
};

const callerContext = (
	userId: string,
	isInstanceAdminFlag = false,
) =>
	({
		user: {
			id: userId,
			email: `${userId}@example.org`,
			role: "member",
			isInstanceAdmin: isInstanceAdminFlag,
			viaApiKey: false,
		},
		session: {
			id: `session-${userId}`,
			userId,
			activeOrganizationId: IDS.org,
		},
		db,
		req: {} as never,
		res: {} as never,
	}) as never;

const seed = async () => {
	await db.delete(instanceUpdateEvent);
	await db.delete(instanceUpdateOperation);
	await db.delete(instanceUpdateSettings);
	await db.delete(member);
	await db.delete(organization);
	await db.delete(user);
	await db.insert(user).values([
		{
			id: IDS.adminA,
			email: `${IDS.adminA}@example.org`,
			emailVerified: true,
			isInstanceAdmin: true,
			updatedAt: new Date(),
		},
		{
			id: IDS.adminB,
			email: `${IDS.adminB}@example.org`,
			emailVerified: true,
			isInstanceAdmin: true,
			updatedAt: new Date(),
		},
		{
			id: IDS.orgOwner,
			email: `${IDS.orgOwner}@example.org`,
			emailVerified: true,
			isInstanceAdmin: false,
			updatedAt: new Date(),
		},
		{
			id: IDS.member,
			email: `${IDS.member}@example.org`,
			emailVerified: true,
			isInstanceAdmin: false,
			updatedAt: new Date(),
		},
	]);
	await db.insert(organization).values({
		id: IDS.org,
		name: "Update Test Org",
		slug: "update-test-org",
		createdAt: new Date("2026-01-01T00:00:00Z"),
		ownerId: IDS.orgOwner,
	});
	await db.insert(member).values([
		{
			id: "update-v149-m-owner",
			organizationId: IDS.org,
			userId: IDS.orgOwner,
			role: "owner",
			createdAt: new Date(),
		},
		{
			id: "update-v149-m-admin-a",
			organizationId: IDS.org,
			userId: IDS.adminA,
			role: "member",
			createdAt: new Date(),
		},
		{
			id: "update-v149-m-admin-b",
			organizationId: IDS.org,
			userId: IDS.adminB,
			role: "member",
			createdAt: new Date(),
		},
		{
			id: "update-v149-m-member",
			organizationId: IDS.org,
			userId: IDS.member,
			role: "member",
			createdAt: new Date(),
		},
	]);
};

beforeEach(async () => {
	vi.clearAllMocks();
	registryDigest = DIGEST_NEW;
	includeManifestAsset = true;
	pruneHealth = false;
	deployedImage = "ghcr.io/skygenesisenterprise/notploy:v1.4.8";
	deployedTag = "v1.4.8";
	deployedUpdateState = "";
	deployedTaskImage = null;
	deployedTaskState = "Running 1 minute ago";
	nextDeployedImage = null;
	nextUpdateState = null;
	nextTaskImage = null;
	missingService = null;
	vi.stubEnv("IS_CLOUD", "");
	vi.stubEnv("RELEASE_TAG", "v1.4.8");
	vi.stubEnv("NOTPLOY_VERSION", "");
	vi.stubEnv("NOTPLOY_INSTALLATION_TYPE", "swarm");
	vi.stubEnv("NOTPLOY_INSTANCE_ADMIN_EMAILS", "");
	vi.stubEnv("NOTPLOY_INSTANCE_ADMIN_IDS", "");
	vi.stubEnv("NOTPLOY_UPDATE_HEALTH_TIMEOUT_MS", "1000");
	invalidateUpdateCache();
	clearArtifactCaches();
	vi.spyOn(console, "warn").mockImplementation(() => undefined);
	installFetchMock();
	mocks.execLocal.mockImplementation(async (command: string) => {
		const cmd = String(command);
		if (cmd.includes("docker version")) return { stdout: "27.0.1\n", stderr: "" };
		if (cmd.includes("docker info"))
			return { stdout: "true\n", stderr: "" };
		if (cmd.includes("docker pull")) return { stdout: "", stderr: "" };
		if (cmd.includes("docker image inspect"))
			return {
				stdout: JSON.stringify([
					`ghcr.io/skygenesisenterprise/notploy@${DIGEST_NEW}`,
				]),
				stderr: "",
			};
		if (cmd.includes("docker service inspect")) {
			const service = cmd.trim().split(/\s+/).at(-1) ?? "";
			if (missingService && service === missingService) {
				throw new Error(`No such service: ${service}`);
			}
			return {
				stdout: JSON.stringify([
					{
						Spec: {
							Mode: { Replicated: { Replicas: 1 } },
							TaskTemplate: {
								ContainerSpec: {
									Image: deployedImage,
									Env: [`RELEASE_TAG=${deployedTag}`],
								},
							},
						},
						UpdateStatus: deployedUpdateState
							? { State: deployedUpdateState }
							: null,
					},
				]),
				stderr: "",
			};
		}
		if (cmd.includes("docker service update")) {
			const imageMatch = cmd.match(/--image (\S+)/);
			const tagMatch = cmd.match(/--env-add RELEASE_TAG=(\S+)/);
			deployedImage = nextDeployedImage ?? imageMatch?.[1] ?? deployedImage;
			deployedTag = tagMatch?.[1] ?? deployedTag;
			deployedUpdateState = nextUpdateState ?? "completed";
			deployedTaskImage = nextTaskImage ?? deployedImage;
			deployedTaskState = "Running 1 minute ago";
			return { stdout: "", stderr: "" };
		}
		if (cmd.includes("docker service ps"))
			return {
				stdout: `${JSON.stringify({
					CurrentState: pruneHealth ? "Pending 1 second ago" : deployedTaskState,
					DesiredState: "Running",
					Error: "",
					Image: deployedTaskImage ?? deployedImage,
					Node: "node-1",
					Slot: 1,
				})}\n`,
				stderr: "",
			};
		if (cmd.includes("docker ps -q"))
			return { stdout: "abcdef123456\n", stderr: "" };
		if (cmd.includes("docker exec")) return { stdout: "", stderr: "" };
		return { stdout: "", stderr: "" };
	});

	if (process.env.NOTPLOY_TEST_DATABASE_URL) {
		await seed();
	}
});

afterEach(() => {
	vi.unstubAllEnvs();
	vi.restoreAllMocks();
});

suite("Update Manager 2.0 PostgreSQL + tRPC integration", () => {
	it("migration 0234 creates the tables, defaults and unique guarantees", async () => {
		const prefs = await getUpdatePreferences();
		expect(prefs).toMatchObject({
			channel: "stable",
			updatePolicy: "notify_only",
			pinnedVersion: null,
			automaticUpdatesEnabled: false,
			backupBeforeUpdate: true,
		});
		const rows = await db.select().from(instanceUpdateSettings);
		expect(rows).toHaveLength(1);
		expect(rows[0]?.id).toBe("singleton");

		// Verify the real unique indexes through pg_indexes.
		const { sql } = await import("drizzle-orm");
		const indexRows = await db
			.execute(
				sql`select indexname from pg_indexes where tablename in ('instance_update_operation','instance_update_settings','instance_update_event')`,
			)
			.then((result: any) => result.rows ?? result);
		const names = (indexRows as Array<{ indexname: string }>).map(
			(row) => row.indexname,
		);
		expect(names).toContain("instance_update_operation_active_unique");
		expect(names).toContain("instance_update_operation_idempotency_unique");
		expect(names).toContain("instance_update_event_operationId_idx");
	});

	it("shares instance-wide preferences between administrators and persists them", async () => {
		const adminA = updatesRouter.createCaller(callerContext(IDS.adminA, true));
		const adminB = updatesRouter.createCaller(callerContext(IDS.adminB, true));
		await expect(adminA.access()).resolves.toEqual({
			canManage: true,
			edition: "self",
		});
		await expect(
			adminA.updateSettings({ channel: "candidate", notificationsEnabled: false }),
		).resolves.toMatchObject({
			preferences: { channel: "candidate", notificationsEnabled: false },
		});
		await expect(adminB.getSettings()).resolves.toMatchObject({
			channel: "candidate",
			notificationsEnabled: false,
		});
		// A fresh row read (simulating another process/restart) keeps the value.
		clearArtifactCaches();
		invalidateUpdateCache();
		const preferences = await getUpdatePreferences();
		expect(preferences.channel).toBe("candidate");
		const all = await db.select().from(instanceUpdateSettings);
		expect(all).toHaveLength(1);

		await expect(
			adminB.updateSettings({ automaticUpdatesEnabled: true }),
		).rejects.toMatchObject({ code: "BAD_REQUEST" });
		expect((await getUpdatePreferences()).automaticUpdatesEnabled).toBe(false);
	});

	it("authorizes only Self instance administrators on the update router", async () => {
		const orgOwner = updatesRouter.createCaller(callerContext(IDS.orgOwner));
		const member = updatesRouter.createCaller(callerContext(IDS.member));
		for (const caller of [orgOwner, member]) {
			await expect(caller.access()).resolves.toEqual({
				canManage: false,
				edition: "self",
			});
			for (const call of [
				() => caller.getOverview(),
				() => caller.getSettings(),
				() => caller.updateSettings({ channel: "alpha" }),
				() => caller.listReleases({}),
				() => caller.updateSettings({ channel: "beta" }),
				() => caller.pinVersion({ version: "v1.4.8" }),
				() => caller.unpinVersion(),
				() => caller.getRecoveryOptions(),
				() => caller.getHistory({}),
				() => caller.start({ tag: "v1.4.9" }),
			]) {
				await expect(call()).rejects.toMatchObject({ code: "FORBIDDEN" });
			}
		}
	});

	it("discovers a newer stable, blocks pinned installs and respects channel boundaries", async () => {
		const admin = updatesRouter.createCaller(callerContext(IDS.adminA, true));
		const overview = await admin.getOverview();
		expect(overview.installed.version).toBe("1.4.8");
		expect(overview.latestEligible?.tag).toBe("v1.4.9");
		expect(overview.updateAvailable).toBe(true);

		await admin.pinVersion({ version: "v1.4.8" });
		const pinned = await admin.getOverview();
		expect(pinned.preferences.pinnedVersion).toBe("v1.4.8");
		expect(pinned.updateAvailable).toBe(false);
		const pinnedTarget = await admin.getRelease({ tag: "v1.4.9" });
		expect(pinnedTarget.release.eligibility.blockers).toContain(
			"UPDATE_VERSION_PINNED",
		);
		await expect(
			startUpdateOperation({
				packageVersion: "1.4.8",
				targetTag: "v1.4.9",
				deferExecution: true,
			}),
		).rejects.toMatchObject({ code: "UPDATE_VERSION_PINNED" });
		await admin.unpinVersion();
		await expect(admin.getOverview()).resolves.toMatchObject({
			updateAvailable: true,
			preferences: { pinnedVersion: null },
		});

		// Beta installation switched to Stable: no downgrade, ahead of channel.
		vi.stubEnv("RELEASE_TAG", "v1.5.0-beta.2");
		const beta = updatesRouter.createCaller(callerContext(IDS.adminB, true));
		await beta.updateSettings({ channel: "stable" });
		const ahead = await beta.getOverview();
		expect(ahead.installed.version).toBe("1.5.0-beta.2");
		expect(ahead.updateAvailable).toBe(false);
		expect(ahead.aheadOfChannel).toBe(true);

		// Candidate channel allows rc, Stable never does.
		await beta.updateSettings({ channel: "stable" });
		const releaseRc = await beta.getRelease({ tag: "v1.5.0-rc.1" });
		expect(releaseRc.release.eligibility.blockers).toContain(
			"UPDATE_CHANNEL_MISMATCH",
		);
		await beta.updateSettings({ channel: "candidate" });
		const candidateRc = await beta.getRelease({ tag: "v1.5.0-rc.1" });
		expect(candidateRc.release.eligibility.blockers).not.toContain(
			"UPDATE_CHANNEL_MISMATCH",
		);
		vi.stubEnv("RELEASE_TAG", "v1.4.8");
	});

	it("enforces one active operation, idempotency, leases and stale reconciliation", async () => {
		const base = {
			targetVersion: "1.4.9",
			targetTag: "v1.4.9",
			targetImageDigest: DIGEST_NEW,
			channel: "stable" as const,
			installationType: "swarm",
			sourceVersion: "1.4.8",
			requestedBy: IDS.adminA,
		};
		const first = await createUpdateOperation({
			...base,
			idempotencyKey: "idem-key-0001",
		});
		// Idempotent replay returns the same operation even while active.
		await expect(
			createUpdateOperation({ ...base, idempotencyKey: "idem-key-0001" }),
		).resolves.toMatchObject({ id: first.id });

		// Distinct request while active is rejected by the DB-backed rule.
		await expect(
			createUpdateOperation({ ...base, idempotencyKey: "idem-key-0002" }),
		).rejects.toMatchObject({ code: "UPDATE_ALREADY_RUNNING" });

		// Concurrent distinct creates: exactly one can win.
		await db.delete(instanceUpdateEvent);
		await db.delete(instanceUpdateOperation);
		const settled = await Promise.allSettled([
			createUpdateOperation({ ...base, idempotencyKey: "race-key-a" }),
			createUpdateOperation({ ...base, idempotencyKey: "race-key-b" }),
		]);
		const fulfilled = settled.filter(
			(result) => result.status === "fulfilled",
		);
		expect(fulfilled).toHaveLength(1);
		const winner = (fulfilled[0] as PromiseFulfilledResult<any>).value;

		// Lease ownership and expiration.
		await expect(
			claimUpdateOperationLease(winner.id, "executor-a", 30_000),
		).resolves.toMatchObject({ executionOwner: "executor-a" });
		await expect(
			claimUpdateOperationLease(winner.id, "executor-b", 30_000),
		).resolves.toBeNull();
		await expect(
			renewUpdateOperationLease(winner.id, "executor-a", 30_000),
		).resolves.toBe(true);
		await db
			.update(instanceUpdateOperation)
			.set({ leaseUntil: new Date(Date.now() - 60_000) })
			.where(eq(instanceUpdateOperation.id, winner.id));

		// Expired lease can be claimed by another worker; the stale owner cannot
		// advance the operation.
		await expect(
			claimUpdateOperationLease(winner.id, "executor-b", 30_000),
		).resolves.toMatchObject({ executionOwner: "executor-b" });
		await expect(
			transitionUpdateOperation({
				id: winner.id,
				owner: "executor-a",
				expectedStatuses: ["queued"],
				next: "preflight",
			}),
		).rejects.toMatchObject({ code: "UPDATE_ALREADY_RUNNING" });

		// Reconcile another expired operation: visible as manual intervention,
		// active slot released, persisted across reads.
		await db
			.update(instanceUpdateOperation)
			.set({ leaseUntil: new Date(Date.now() - 60_000) })
			.where(eq(instanceUpdateOperation.id, winner.id));
		const reconciled = await reconcileStaleUpdateOperations();
		expect(reconciled.map((row) => row.id)).toContain(winner.id);
		const staleRow = await getUpdateOperationById(winner.id);
		// The real infrastructure was inspected: both services were still on the
		// source release, so the operation closes as failed instead of manual.
		expect(staleRow?.status).toBe("failed");
		expect(staleRow?.errorCode).toBe("UPDATE_RECOVERY_REQUIRED");
		expect(staleRow?.activeKey).toBeNull();
		expect(await getActiveUpdateOperation()).toBeNull();
		const history = await listUpdateHistory(10);
		expect(history[0]?.id).toBe(winner.id);
		const events = await listUpdateOperationEvents(winner.id);
		expect(events.some((event) => event.level === "error")).toBe(true);
	});

	it("persists operation stages and sanitizes diagnostics events", async () => {
		const op = await createUpdateOperation({
			targetVersion: "1.4.9",
			targetTag: "v1.4.9",
			channel: "stable",
			installationType: "swarm",
			sourceVersion: "1.4.8",
		});
		await claimUpdateOperationLease(op.id, "owner-x", 60_000);
		await transitionUpdateOperation({
			id: op.id,
			owner: "owner-x",
			expectedStatuses: ["queued"],
			next: "preflight",
		});
		const downloading = await transitionUpdateOperation({
			id: op.id,
			owner: "owner-x",
			expectedStatuses: ["preflight"],
			next: "downloading",
			message: "Downloading image token=ghp_abcdefghijklmnopqrstuvwxyz012345",
			metadata: { password: "hidden", token: "secret", targetTag: "v1.4.9" },
		});
		expect(downloading.currentStage).toBe("downloading");
		// Invalid transition is rejected by the state machine.
		await expect(
			transitionUpdateOperation({
				id: op.id,
				owner: "owner-x",
				expectedStatuses: ["downloading"],
				next: "queued",
			}),
		).rejects.toMatchObject({ code: "UPDATE_RECOVERY_REQUIRED" });

		const event = await appendUpdateEvent({
			operationId: op.id,
			stage: "downloading",
			message: "postgres://user:supersecret@db:5432/notploy failed",
			metadata: { authorization: "Bearer abcdefghijklmnop", note: "ok" },
		});
		if (!event) throw new Error("Expected an update event to be persisted");
		expect(event.message).not.toContain("supersecret");
		expect(event.message).toContain("[redacted]");
		expect(JSON.stringify(event.metadata)).not.toContain("abcdefghijklmnop");
		expect(event.metadata).toEqual({ note: "ok" });

		const all = await listUpdateOperationEvents(op.id);
		const serialized = JSON.stringify(all);
		expect(serialized).not.toContain("ghp_");
		expect(serialized).not.toContain("hidden");
		expect(serialized).not.toContain("secret");
	});

	it("revalidates the image digest at execution time and fails a changed artifact", async () => {
		includeManifestAsset = false;
		invalidateUpdateCache();
		clearArtifactCaches();
		const { operation } = await startUpdateOperation({
			packageVersion: "1.4.8",
			targetTag: "v1.4.9",
			deferExecution: true,
			requestedBy: IDS.adminA,
		});
		expect(operation.targetImageDigest).toBe(DIGEST_NEW);

		// Registry now resolves the tag to another digest between plan and run.
		registryDigest = DIGEST_OTHER;
		clearArtifactCaches();
		await executeUpdateOperation(operation.id, "executor-changed");
		const failed = await getUpdateOperationById(operation.id);
		expect(failed?.status).toBe("failed");
		expect(failed?.errorCode).toBe("UPDATE_ARTIFACT_CHANGED");
		expect(failed?.activeKey).toBeNull();
		const events = await listUpdateOperationEvents(operation.id);
		expect(events.some((event) => event.stage === "preflight")).toBe(true);
		expect(events.some((event) => event.level === "error")).toBe(true);
	});

	it("completes a simulated Swarm update through the persistent executor", async () => {
		invalidateUpdateCache();
		clearArtifactCaches();
		const { operation } = await startUpdateOperation({
			packageVersion: "1.4.8",
			targetTag: "v1.4.9",
			deferExecution: true,
			requestedBy: IDS.adminA,
		});
		await executeUpdateOperation(operation.id, "executor-success");
		const completed = await getUpdateOperationById(operation.id);
		expect(completed?.status).toBe("completed");
		expect(completed?.currentStage).toBe("completed");
		expect(completed?.activeKey).toBeNull();
		expect(completed?.completedAt).not.toBeNull();
		const events = await listUpdateOperationEvents(operation.id);
		const stages = events.map((event) => event.stage);
		for (const stage of [
			"preflight",
			"downloading",
			"verifying",
			"backing_up",
			"migrating",
			"installing",
			"restarting",
			"health_checking",
			"completed",
		]) {
			expect(stages).toContain(stage);
		}
		const serviceUpdates = mocks.execLocal.mock.calls
			.map(([command]) => String(command))
			.filter((command) => command.includes("docker service update"));
		expect(serviceUpdates).toHaveLength(2);
		expect(serviceUpdates[serviceUpdates.length - 1]).toContain("notploy-api");
		expect(serviceUpdates[serviceUpdates.length - 1]).toContain(`@${DIGEST_NEW}`);

		const admin = updatesRouter.createCaller(callerContext(IDS.adminA, true));
		const history = await admin.getHistory({ limit: 5 });
		expect(history.operations[0]).toMatchObject({
			id: operation.id,
			status: "completed",
		});
		const eventsResponse = await admin.getEvents({ operationId: operation.id });
		expect(eventsResponse.events.length).toBeGreaterThan(5);
		const recovery = await admin.getRecoveryOptions({
			operationId: operation.id,
		});
		expect(recovery).toBeTruthy();
	});

	it("marks health check failure as failed and never reports a partial update as success", async () => {
		pruneHealth = true;
		invalidateUpdateCache();
		clearArtifactCaches();
		const { operation } = await startUpdateOperation({
			packageVersion: "1.4.8",
			targetTag: "v1.4.9",
			deferExecution: true,
			requestedBy: IDS.adminA,
		});
		await executeUpdateOperation(operation.id, "executor-health");
		const failed = await getUpdateOperationById(operation.id);
		expect(failed?.status).toBe("failed");
		expect(["UPDATE_MIGRATION_FAILED", "UPDATE_HEALTHCHECK_FAILED"]).toContain(
			failed?.errorCode,
		);
		expect(failed?.activeKey).toBeNull();
		expect(await getActiveUpdateOperation()).toBeNull();
	});

	it("persists rolled_back and manual intervention states and blocks ambiguous retries", async () => {
		invalidateUpdateCache();
		clearArtifactCaches();
		const rolled = await startUpdateOperation({
			packageVersion: "1.4.8",
			targetTag: "v1.4.9",
			deferExecution: true,
			requestedBy: IDS.adminA,
		});
		// Docker restores the previous service image and reports rollback_completed.
		nextDeployedImage = "ghcr.io/skygenesisenterprise/notploy:v1.4.8";
		nextUpdateState = "rollback_completed";
		await executeUpdateOperation(rolled.operation.id, "executor-rolled-back");
		const rolledRow = await getUpdateOperationById(rolled.operation.id);
		expect(rolledRow?.status).toBe("rolled_back");
		expect(rolledRow?.activeKey).toBeNull();
		expect(rolledRow?.errorCode).toBe("UPDATE_RECOVERY_REQUIRED");
		const rolledEvents = await listUpdateOperationEvents(rolled.operation.id);
		expect(rolledEvents.some((event) => event.stage === "health_checking")).toBe(true);
		expect(rolledEvents.some((event) => event.stage === "rolled_back")).toBe(true);

		const paused = await startUpdateOperation({
			packageVersion: "1.4.8",
			targetTag: "v1.4.9",
			deferExecution: true,
			requestedBy: IDS.adminA,
		});
		nextDeployedImage = null;
		nextUpdateState = "paused";
		await executeUpdateOperation(paused.operation.id, "executor-paused");
		const pausedRow = await getUpdateOperationById(paused.operation.id);
		expect(pausedRow?.status).toBe("manual_intervention_required");
		expect(pausedRow?.errorCode).toBe("UPDATE_RECOVERY_REQUIRED");
		expect(pausedRow?.activeKey).toBeNull();

		// A new install is refused while the previous outcome requires manual
		// verification, unless the administrator explicitly acknowledges it.
		await expect(
			createUpdateOperation({
				targetVersion: "1.4.9",
				targetTag: "v1.4.9",
				channel: "stable",
				installationType: "swarm",
				sourceVersion: "1.4.8",
			}),
		).rejects.toMatchObject({ code: "UPDATE_RECOVERY_REQUIRED" });
		const acknowledged = await createUpdateOperation({
			targetVersion: "1.4.9",
			targetTag: "v1.4.9",
			channel: "stable",
			installationType: "swarm",
			sourceVersion: "1.4.8",
			manualRecoveryAcknowledged: true,
		});
		expect(acknowledged.id).not.toBe(paused.operation.id);
	});

	it("never replays a finished operation and keeps history after restart-like reloads", async () => {
		invalidateUpdateCache();
		clearArtifactCaches();
		const op = await createUpdateOperation({
			targetVersion: "1.4.9",
			targetTag: "v1.4.9",
			channel: "stable",
			installationType: "swarm",
			sourceVersion: "1.4.8",
			idempotencyKey: "finished-key-1",
		});
		await claimUpdateOperationLease(op.id, "owner-y", 60_000);
		await transitionUpdateOperation({
			id: op.id,
			owner: "owner-y",
			expectedStatuses: ["queued"],
			next: "failed",
			message: "Simulated failure",
			patch: { errorCode: "UPDATE_PREFLIGHT_FAILED", errorMessage: "Simulated" },
		});
		// A finished operation can be processed idempotently only once; history remains.
		await executeUpdateOperation(op.id, "owner-z");
		const persisted = await getUpdateOperationById(op.id);
		expect(persisted?.status).toBe("failed");
		await expect(
			createUpdateOperation({
				targetVersion: "1.4.9",
				targetTag: "v1.4.9",
				channel: "stable",
				installationType: "swarm",
				sourceVersion: "1.4.8",
				idempotencyKey: "finished-key-1",
			}),
		).resolves.toMatchObject({ id: op.id, status: "failed" });
		// New operation is allowed because the terminal one released the active slot.
		const next = await createUpdateOperation({
			targetVersion: "1.4.9",
			targetTag: "v1.4.9",
			channel: "stable",
			installationType: "swarm",
			sourceVersion: "1.4.8",
		});
		expect(next.id).not.toBe(op.id);
		const rows = await db
			.select()
			.from(instanceUpdateOperation)
			.where(and(eq(instanceUpdateOperation.activeKey, "active")));
		expect(rows).toHaveLength(1);
	});
});
