import { createHmac } from "node:crypto";
import { Readable } from "node:stream";
import type { NextApiRequest, NextApiResponse } from "next";
import { beforeEach, describe, expect, it, vi } from "vitest";

type DeliveryRow = {
	provider: string;
	resourceId: string;
	deliveryId: string;
	event: string;
	status: string;
	attempts: number;
	receivedAt: string;
	processedAt: string | null;
	errorMessage: string | null;
};

const mocks = vi.hoisted(() => ({
	composeFindFirst: vi.fn(),
	queueAdd: vi.fn(),
	deploy: vi.fn(),
	isCloud: false,
	deliveries: new Map<string, DeliveryRow>(),
}));

type Condition =
	| { field: string; value: unknown; op?: string }
	| { conditions: Condition[] }
	| undefined;

const fieldKey = (field: string) => field.split(".").pop() as keyof DeliveryRow;

const matchesCondition = (row: DeliveryRow, condition: Condition): boolean => {
	if (!condition) return true;
	if ("conditions" in condition) {
		return condition.conditions.every((child) => matchesCondition(row, child));
	}
	const key = fieldKey(condition.field);
	const actual = row[key];
	if (condition.op === "lt") return String(actual ?? "") < String(condition.value);
	return actual === condition.value;
};

const deliveryKey = (values: {
	provider: string;
	resourceId: string;
	deliveryId: string;
}) => `${values.provider}:${values.resourceId}:${values.deliveryId}`;

vi.mock("drizzle-orm", () => ({
	eq: vi.fn((field: string, value: unknown) => ({ field, value })),
	lt: vi.fn((field: string, value: unknown) => ({
		field,
		value,
		op: "lt",
	})),
	and: vi.fn((...conditions: Condition[]) => ({ conditions })),
	sql: vi.fn(() => ({ increment: 1 })),
}));

vi.mock("@/server/db/schema", () => ({
	compose: { refreshToken: "compose.refreshToken" },
}));

vi.mock("@notploy/server/db/schema/webhook-delivery", () => ({
	webhookDelivery: {
		provider: "webhookDelivery.provider",
		resourceId: "webhookDelivery.resourceId",
		deliveryId: "webhookDelivery.deliveryId",
		event: "webhookDelivery.event",
		status: "webhookDelivery.status",
		attempts: "webhookDelivery.attempts",
		receivedAt: "webhookDelivery.receivedAt",
		processedAt: "webhookDelivery.processedAt",
		errorMessage: "webhookDelivery.errorMessage",
	},
}));

vi.mock("@notploy/server/db", () => ({
	db: {
		query: {
			compose: {
				findFirst: mocks.composeFindFirst,
			},
		},
		insert: vi.fn(() => ({
			values: vi.fn((values: Partial<DeliveryRow>) => ({
				onConflictDoNothing: vi.fn(() => ({
					returning: vi.fn(async () => {
						const row = values as DeliveryRow;
						const key = deliveryKey(row);
						if (mocks.deliveries.has(key)) return [];
						mocks.deliveries.set(key, {
							provider: row.provider,
							resourceId: row.resourceId,
							deliveryId: row.deliveryId,
							event: row.event ?? "push",
							status: row.status ?? "received",
							attempts: row.attempts ?? 1,
							receivedAt: row.receivedAt ?? new Date().toISOString(),
							processedAt: null,
							errorMessage: null,
						});
						return [{ deliveryId: row.deliveryId }];
					}),
				})),
			})),
		})),
		select: vi.fn(() => ({
			from: vi.fn(() => ({
				where: vi.fn((condition: Condition) => ({
					limit: vi.fn(async () =>
						[...mocks.deliveries.values()].filter((row) =>
							matchesCondition(row, condition),
						),
					),
				})),
			})),
		})),
		update: vi.fn(() => ({
			set: vi.fn((values: Record<string, unknown>) => ({
				where: vi.fn((condition: Condition) => {
					const execute = async (withReturning: boolean) => {
						const matches = [...mocks.deliveries.values()].filter((row) =>
							matchesCondition(row, condition),
						);
						for (const row of matches) {
							if (values.status !== undefined) {
								row.status = values.status as string;
							}
							if (values.receivedAt !== undefined) {
								row.receivedAt = values.receivedAt as string;
							}
							if (values.processedAt !== undefined) {
								row.processedAt = values.processedAt as string | null;
							}
							if (values.errorMessage !== undefined) {
								row.errorMessage = values.errorMessage as string | null;
							}
							if (values.event !== undefined) {
								row.event = values.event as string;
							}
							if (
								values.attempts &&
								typeof values.attempts === "object" &&
								"increment" in values.attempts
							) {
								row.attempts += 1;
							} else if (typeof values.attempts === "number") {
								row.attempts = values.attempts;
							}
						}
						return withReturning
							? matches.map((row) => ({ deliveryId: row.deliveryId }))
							: [];
					};
					return {
						returning: vi.fn(() => execute(true)),
						then: (
							resolve: (value: unknown) => unknown,
							reject: (reason: unknown) => unknown,
						) => execute(false).then(resolve, reject),
					};
				}),
			})),
		})),
	},
}));

vi.mock("@notploy/server", () => ({
	get IS_CLOUD() {
		return mocks.isCloud;
	},
	getBitbucketHeaders: vi.fn(() => ({})),
	shouldDeploy: (
		watchPaths: string[] | null,
		files: (string | null | undefined)[] | null | undefined,
	) => {
		if (!watchPaths || watchPaths.length === 0) return true;
		const list = (files ?? []).filter(
			(file): file is string => typeof file === "string",
		);
		return list.some((file) =>
			watchPaths.some((pattern) => {
				const regex = new RegExp(
					`^${pattern
						.replace(/[.+^${}()|[\]\\]/g, "\\$&")
						.replace(/\*\*/g, ".*")
						.replace(/\*/g, "[^/]*")}$`,
				);
				return regex.test(file);
			}),
		);
	},
}));

vi.mock("@/server/queues/queueSetup", () => ({
	myQueue: { add: mocks.queueAdd },
}));

vi.mock("@/server/utils/deploy", () => ({
	deploy: mocks.deploy,
}));

vi.mock("@/server/utils/github-webhook", () => {
	class GithubWebhookRequestError extends Error {
		readonly status: number;
		constructor(message: string, status: number) {
			super(message);
			this.status = status;
		}
	}
	return {
		GithubWebhookRequestError,
		readRawWebhookBody: async (req: any) => {
			const chunks: Buffer[] = [];
			for await (const chunk of req) {
				chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
			}
			if (chunks.length === 0) {
				throw new GithubWebhookRequestError("Empty payload", 400);
			}
			return Buffer.concat(chunks).toString("utf8");
		},
		verifyGithubSignature: async ({
			secret,
			payload,
			signature,
		}: {
			secret: string;
			payload: string;
			signature: string;
		}) =>
			signature ===
			`sha256=${createHmac("sha256", secret).update(payload).digest("hex")}`,
	};
});

import handler from "@/pages/api/deploy/compose/[refreshToken]";

const TOKEN = "valid-token-for-test";
const WEBHOOK_SECRET = "topsecret";

const composeRow = (overrides: Record<string, unknown> = {}) => ({
	composeId: "compose-1",
	refreshToken: TOKEN,
	sourceType: "github",
	autoDeploy: true,
	triggerType: "push",
	branch: "main",
	gitlabBranch: "main",
	bitbucketBranch: "main",
	giteaBranch: "main",
	customGitBranch: "main",
	watchPaths: null,
	serverId: null,
	bitbucketRepositorySlug: null,
	bitbucketRepository: null,
	bitbucket: null,
	github: null,
	environment: { project: true },
	...overrides,
});

const createResponse = () => {
	const res = {
		statusCode: 0,
		body: null as unknown,
		status: vi.fn(),
		json: vi.fn(),
	} as unknown as NextApiResponse & {
		statusCode: number;
		body: unknown;
		status: ReturnType<typeof vi.fn>;
		json: ReturnType<typeof vi.fn>;
	};
	res.status.mockImplementation((code: number) => {
		res.statusCode = code;
		return res;
	});
	res.json.mockImplementation((body: unknown) => {
		res.body = body;
		return res;
	});
	return res;
};

const callHandler = async ({
	token = TOKEN,
	headers = {},
	body = {},
	method = "POST",
}: {
	token?: string;
	headers?: Record<string, string>;
	body?: unknown;
	method?: string;
} = {}) => {
	const raw = body === undefined ? "" : JSON.stringify(body);
	const req = Readable.from(
		raw.length > 0 ? [Buffer.from(raw)] : [],
	) as unknown as NextApiRequest;
	(req as any).method = method;
	(req as any).query = { refreshToken: token };
	(req as any).headers = headers;
	const res = createResponse();
	await handler(req, res);
	return res;
};

const githubPush = (
	branch: string,
	files: string[] = ["src/index.ts"],
	extraHeaders: Record<string, string> = {},
	extraBody: Record<string, unknown> = {},
) => ({
	headers: { "x-github-event": "push", ...extraHeaders },
	body: {
		ref: `refs/heads/${branch}`,
		head_commit: { id: "abc123", message: "feat: test" },
		commits: [{ added: [], modified: files, removed: [] }],
		...extraBody,
	},
});

describe("Compose webhook /api/deploy/compose/[refreshToken]", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		vi.unstubAllEnvs();
		mocks.isCloud = false;
		mocks.deliveries.clear();
		mocks.queueAdd.mockResolvedValue({ id: "job-1" });
		mocks.deploy.mockResolvedValue({ ok: true });
	});

	it("rejects non-POST methods with 405", async () => {
		const res = await callHandler({ method: "GET" });
		expect(res.statusCode).toBe(405);
		expect(res.body).toMatchObject({
			status: "error",
			reason: "METHOD_NOT_ALLOWED",
		});
		expect(mocks.composeFindFirst).not.toHaveBeenCalled();
	});

	it("returns 404 for ping with an unknown token", async () => {
		mocks.composeFindFirst.mockResolvedValue(undefined);
		const res = await callHandler({
			token: "unknown-token",
			headers: { "x-github-event": "ping" },
			body: { zen: "Keep it logically awesome." },
		});
		expect(res.statusCode).toBe(404);
		expect(res.body).toMatchObject({
			status: "error",
			reason: "NOT_FOUND",
			message: "Compose Not Found",
		});
		expect(mocks.queueAdd).not.toHaveBeenCalled();
	});

	it("returns 200 for ping with a valid token", async () => {
		mocks.composeFindFirst.mockResolvedValue(composeRow());
		const res = await callHandler({
			headers: { "x-github-event": "ping" },
			body: { zen: "Keep it logically awesome." },
		});
		expect(res.statusCode).toBe(200);
		expect(res.body).toEqual({ message: "Ping received, webhook is active" });
		expect(mocks.queueAdd).not.toHaveBeenCalled();
	});

	it("returns 404 when the refresh token does not exist", async () => {
		mocks.composeFindFirst.mockResolvedValue(undefined);
		const res = await callHandler({
			token: "unknown-token",
			...githubPush("main"),
		});
		expect(res.statusCode).toBe(404);
		expect(res.body).toMatchObject({ reason: "NOT_FOUND" });
		expect(mocks.queueAdd).not.toHaveBeenCalled();
	});

	it("returns 200 skipped when autoDeploy is disabled", async () => {
		mocks.composeFindFirst.mockResolvedValue(composeRow({ autoDeploy: false }));
		const res = await callHandler(githubPush("main"));
		expect(res.statusCode).toBe(200);
		expect(res.body).toEqual({
			status: "skipped",
			reason: "AUTO_DEPLOY_DISABLED",
			message: "Automatic deployments are disabled for this compose",
		});
		expect(mocks.queueAdd).not.toHaveBeenCalled();
	});

	it("returns 200 skipped BRANCH_MISMATCH for a different branch", async () => {
		mocks.composeFindFirst.mockResolvedValue(composeRow());
		const res = await callHandler(githubPush("develop"));
		expect(res.statusCode).toBe(200);
		expect(res.body).toMatchObject({
			status: "skipped",
			reason: "BRANCH_MISMATCH",
		});
		expect(mocks.queueAdd).not.toHaveBeenCalled();
	});

	it("returns 200 skipped BRANCH_MISMATCH when a push payload has no branch", async () => {
		mocks.composeFindFirst.mockResolvedValue(composeRow());
		const res = await callHandler({
			headers: { "x-github-event": "push" },
			body: {
				head_commit: { id: "abc123", message: "test" },
				commits: [],
			},
		});
		expect(res.statusCode).toBe(200);
		expect(res.body).toMatchObject({ reason: "BRANCH_MISMATCH" });
		expect(mocks.queueAdd).not.toHaveBeenCalled();
	});

	it("returns 200 skipped UNSUPPORTED_EVENT for a non-push event", async () => {
		mocks.composeFindFirst.mockResolvedValue(composeRow());
		const res = await callHandler({
			headers: { "x-github-event": "release" },
			body: { action: "published", release: { tag_name: "v1.0.0" } },
		});
		expect(res.statusCode).toBe(200);
		expect(res.body).toMatchObject({
			status: "skipped",
			reason: "UNSUPPORTED_EVENT",
		});
		expect(mocks.queueAdd).not.toHaveBeenCalled();
	});

	it("returns 200 skipped TAG_NOT_ENABLED for a tag push by default", async () => {
		mocks.composeFindFirst.mockResolvedValue(composeRow());
		const res = await callHandler({
			headers: { "x-github-event": "push" },
			body: {
				ref: "refs/tags/v1.4.9",
				head_commit: { id: "abc123", message: "release v1.4.9" },
				commits: [{ modified: ["src/index.ts"] }],
			},
		});
		expect(res.statusCode).toBe(200);
		expect(res.body).toMatchObject({ reason: "TAG_NOT_ENABLED" });
		expect(mocks.queueAdd).not.toHaveBeenCalled();
	});

	it("accepts a tag push when triggerType is tag", async () => {
		mocks.composeFindFirst.mockResolvedValue(
			composeRow({ triggerType: "tag" }),
		);
		const res = await callHandler({
			headers: { "x-github-event": "push" },
			body: {
				ref: "refs/tags/v1.4.9",
				head_commit: { id: "abc123", message: "release v1.4.9" },
				commits: [{ modified: ["src/index.ts"] }],
			},
		});
		expect(res.statusCode).toBe(202);
		expect(res.body).toEqual({
			status: "queued",
			message: "Deployment has been queued",
		});
		expect(mocks.queueAdd).toHaveBeenCalledTimes(1);
	});

	it("returns 200 skipped BRANCH_DELETED when a branch is deleted", async () => {
		mocks.composeFindFirst.mockResolvedValue(composeRow());
		const res = await callHandler({
			headers: { "x-github-event": "push" },
			body: { ref: "refs/heads/main", deleted: true, commits: [] },
		});
		expect(res.statusCode).toBe(200);
		expect(res.body).toMatchObject({ reason: "BRANCH_DELETED" });
		expect(mocks.queueAdd).not.toHaveBeenCalled();
	});

	it("returns 200 skipped WATCH_PATHS_MISMATCH when no changed file matches", async () => {
		mocks.composeFindFirst.mockResolvedValue(
			composeRow({ watchPaths: ["src/**"] }),
		);
		const res = await callHandler(githubPush("main", ["docs/readme.md"]));
		expect(res.statusCode).toBe(200);
		expect(res.body).toMatchObject({
			status: "skipped",
			reason: "WATCH_PATHS_MISMATCH",
		});
		expect(mocks.queueAdd).not.toHaveBeenCalled();
	});

	it("queues a deployment and returns 202 queued", async () => {
		mocks.composeFindFirst.mockResolvedValue(
			composeRow({ watchPaths: ["src/**"] }),
		);
		const res = await callHandler(githubPush("main", ["src/index.ts"]));
		expect(res.statusCode).toBe(202);
		expect(res.body).toEqual({
			status: "queued",
			message: "Deployment has been queued",
		});
		expect(mocks.queueAdd).toHaveBeenCalledTimes(1);
		expect(mocks.queueAdd).toHaveBeenCalledWith(
			"deployments",
			expect.objectContaining({
				composeId: "compose-1",
				applicationType: "compose",
				type: "deploy",
			}),
			expect.any(Object),
		);
	});

	it("ignores a duplicate delivery id without queueing twice", async () => {
		mocks.composeFindFirst.mockResolvedValue(composeRow());
		const req = githubPush("main", ["src/index.ts"], {
			"x-github-delivery": "delivery-1",
		});
		const first = await callHandler(req);
		const second = await callHandler(req);
		expect(first.statusCode).toBe(202);
		expect(second.statusCode).toBe(200);
		expect(second.body).toMatchObject({
			status: "skipped",
			reason: "DUPLICATE_DELIVERY",
		});
		expect(mocks.queueAdd).toHaveBeenCalledTimes(1);
	});

	it("scopes GitLab event UUID deduplication to each compose resource", async () => {
		mocks.composeFindFirst
			.mockResolvedValueOnce(
				composeRow({ composeId: "compose-1", sourceType: "gitlab" }),
			)
			.mockResolvedValueOnce(
				composeRow({ composeId: "compose-2", sourceType: "gitlab" }),
			);
		const req = {
			headers: {
				"x-gitlab-event": "Push Hook",
				"x-gitlab-event-uuid": "shared-event-uuid",
			},
			body: {
				ref: "refs/heads/main",
				commits: [{ modified: ["src/index.ts"] }],
			},
		};
		const first = await callHandler(req);
		const second = await callHandler(req);
		expect(first.statusCode).toBe(202);
		expect(second.statusCode).toBe(202);
		expect(mocks.queueAdd).toHaveBeenCalledTimes(2);
	});

	it("prefers webhook-id over GitLab event UUID when present", async () => {
		mocks.composeFindFirst.mockResolvedValue(
			composeRow({ sourceType: "gitlab" }),
		);
		const req = {
			headers: {
				"x-gitlab-event": "Push Hook",
				"webhook-id": "delivery-1",
				"x-gitlab-event-uuid": "shared-event-uuid",
			},
			body: {
				ref: "refs/heads/main",
				commits: [{ modified: ["src/index.ts"] }],
			},
		};
		const first = await callHandler(req);
		const second = await callHandler({
			...req,
			headers: { ...req.headers, "webhook-id": "delivery-2" },
		});
		expect(first.statusCode).toBe(202);
		expect(second.statusCode).toBe(202);
		expect(mocks.queueAdd).toHaveBeenCalledTimes(2);
	});

	it("retries a failed delivery when the provider sends it again", async () => {
		mocks.composeFindFirst.mockResolvedValue(composeRow());
		mocks.queueAdd.mockRejectedValueOnce(new Error("queue down"));
		const req = githubPush("main", ["src/index.ts"], {
			"x-github-delivery": "delivery-retry",
		});
		const first = await callHandler(req);
		expect(first.statusCode).toBe(500);
		expect(first.body).toMatchObject({ reason: "ENQUEUE_FAILED" });
		expect(
			mocks.deliveries.get("github:compose-1:delivery-retry")?.status,
		).toBe("failed");

		const second = await callHandler(req);
		expect(second.statusCode).toBe(202);
		expect(mocks.queueAdd).toHaveBeenCalledTimes(2);
		expect(
			mocks.deliveries.get("github:compose-1:delivery-retry")?.attempts,
		).toBe(2);
	});

	it("reclaims a delivery left in receive by a crashed worker after the grace period", async () => {
		mocks.composeFindFirst.mockResolvedValue(composeRow());
		mocks.deliveries.set("github:compose-1:delivery-stale", {
			provider: "github",
			resourceId: "compose-1",
			deliveryId: "delivery-stale",
			event: "push",
			status: "received",
			attempts: 1,
			receivedAt: new Date(Date.now() - 11 * 60 * 1000).toISOString(),
			processedAt: null,
			errorMessage: null,
		});
		const res = await callHandler(
			githubPush("main", ["src/index.ts"], {
				"x-github-delivery": "delivery-stale",
			}),
		);
		expect(res.statusCode).toBe(202);
		expect(mocks.queueAdd).toHaveBeenCalledTimes(1);
	});

	it("awaits Cloud deploy and retries it on failure", async () => {
		mocks.isCloud = true;
		mocks.composeFindFirst.mockResolvedValue(
			composeRow({ serverId: "srv-1" }),
		);
		mocks.deploy.mockRejectedValueOnce(new Error("server unreachable"));
		const req = githubPush("main", ["src/index.ts"], {
			"x-github-delivery": "delivery-cloud",
		});
		const first = await callHandler(req);
		expect(first.statusCode).toBe(500);
		expect(mocks.deploy).toHaveBeenCalledTimes(1);
		expect(
			mocks.deliveries.get("github:compose-1:delivery-cloud")?.status,
		).toBe("failed");

		const second = await callHandler(req);
		expect(second.statusCode).toBe(202);
		expect(mocks.deploy).toHaveBeenCalledTimes(2);
		expect(mocks.queueAdd).not.toHaveBeenCalled();
	});

	it("rejects a GitHub push with no signature when a webhook secret exists", async () => {
		mocks.composeFindFirst.mockResolvedValue(
			composeRow({ github: { githubWebhookSecret: WEBHOOK_SECRET } }),
		);
		const res = await callHandler(githubPush("main"));
		expect(res.statusCode).toBe(401);
		expect(res.body).toMatchObject({
			status: "error",
			reason: "INVALID_SIGNATURE",
		});
		expect(mocks.queueAdd).not.toHaveBeenCalled();
	});

	it("rejects a GitHub push with an invalid signature", async () => {
		mocks.composeFindFirst.mockResolvedValue(
			composeRow({ github: { githubWebhookSecret: WEBHOOK_SECRET } }),
		);
		const res = await callHandler(
			githubPush("main", ["src/index.ts"], {
				"x-hub-signature-256": "sha256=invalid",
			}),
		);
		expect(res.statusCode).toBe(401);
		expect(mocks.queueAdd).not.toHaveBeenCalled();
	});

	it("accepts a GitHub push with a valid signature", async () => {
		mocks.composeFindFirst.mockResolvedValue(
			composeRow({ github: { githubWebhookSecret: WEBHOOK_SECRET } }),
		);
		const req = githubPush("main");
		const signature = `sha256=${createHmac("sha256", WEBHOOK_SECRET)
			.update(JSON.stringify(req.body))
			.digest("hex")}`;
		const res = await callHandler({
			...req,
			headers: { ...req.headers, "x-hub-signature-256": signature },
		});
		expect(res.statusCode).toBe(202);
		expect(mocks.queueAdd).toHaveBeenCalledTimes(1);
	});

	it("verifies the Bitbucket X-Hub-Signature when a secret exists", async () => {
		vi.stubEnv("NOTPLOY_WEBHOOK_SECRET", "bitbucket-secret");
		mocks.composeFindFirst.mockResolvedValue(
			composeRow({ sourceType: "bitbucket", bitbucketBranch: "main" }),
		);
		const body = {
			push: {
				changes: [
					{
						new: {
							name: "main",
							target: { hash: "abc123", message: "test" },
						},
					},
				],
			},
		};
		const invalid = await callHandler({
			headers: {
				"x-event-key": "repo:push",
				"x-hub-signature": "sha256=invalid",
			},
			body,
		});
		expect(invalid.statusCode).toBe(401);
		expect(mocks.queueAdd).not.toHaveBeenCalled();

		const signature = `sha256=${createHmac("sha256", "bitbucket-secret")
			.update(JSON.stringify(body))
			.digest("hex")}`;
		const valid = await callHandler({
			headers: {
				"x-event-key": "repo:push",
				"x-hub-signature": signature,
			},
			body,
		});
		expect(valid.statusCode).toBe(202);
		expect(mocks.queueAdd).toHaveBeenCalledTimes(1);
	});

	it("rejects a provider that does not match the compose source", async () => {
		mocks.composeFindFirst.mockResolvedValue(
			composeRow({ sourceType: "gitlab" }),
		);
		const res = await callHandler(githubPush("main"));
		expect(res.statusCode).toBe(400);
		expect(res.body).toMatchObject({ reason: "INVALID_PROVIDER" });
		expect(mocks.queueAdd).not.toHaveBeenCalled();
	});

	it("rejects a git compose request without any provider header", async () => {
		mocks.composeFindFirst.mockResolvedValue(composeRow());
		const res = await callHandler({ headers: {}, body: {} });
		expect(res.statusCode).toBe(400);
		expect(res.body).toMatchObject({ reason: "MISSING_PROVIDER_HEADER" });
	});

	it("accepts a matching GitLab push on gitlabBranch", async () => {
		mocks.composeFindFirst.mockResolvedValue(
			composeRow({ sourceType: "gitlab", gitlabBranch: "develop" }),
		);
		const res = await callHandler({
			headers: { "x-gitlab-event": "Push Hook" },
			body: {
				ref: "refs/heads/develop",
				commits: [{ modified: ["src/index.ts"] }],
			},
		});
		expect(res.statusCode).toBe(202);
		expect(mocks.queueAdd).toHaveBeenCalledTimes(1);
	});

	it("accepts a matching Gitea push on giteaBranch", async () => {
		mocks.composeFindFirst.mockResolvedValue(
			composeRow({ sourceType: "gitea", giteaBranch: "main" }),
		);
		const res = await callHandler({
			headers: { "x-gitea-event": "push" },
			body: {
				ref: "refs/heads/main",
				commits: [{ modified: ["src/index.ts"] }],
			},
		});
		expect(res.statusCode).toBe(202);
		expect(mocks.queueAdd).toHaveBeenCalledTimes(1);
	});

	it("rejects a Bitbucket push on a different branch", async () => {
		mocks.composeFindFirst.mockResolvedValue(
			composeRow({ sourceType: "bitbucket", bitbucketBranch: "develop" }),
		);
		const res = await callHandler({
			headers: { "x-event-key": "repo:push" },
			body: {
				push: {
					changes: [
						{
							new: {
								name: "main",
								target: { hash: "abc123", message: "test" },
							},
						},
					],
				},
			},
		});
		expect(res.statusCode).toBe(200);
		expect(res.body).toMatchObject({ reason: "BRANCH_MISMATCH" });
		expect(mocks.queueAdd).not.toHaveBeenCalled();
	});

	it("accepts a matching custom Git provider push on customGitBranch", async () => {
		mocks.composeFindFirst.mockResolvedValue(
			composeRow({ sourceType: "git", customGitBranch: "main" }),
		);
		const res = await callHandler(githubPush("main"));
		expect(res.statusCode).toBe(202);
		expect(mocks.queueAdd).toHaveBeenCalledTimes(1);
	});

	it("accepts a raw compose request with a valid token and POST body", async () => {
		mocks.composeFindFirst.mockResolvedValue(
			composeRow({ sourceType: "raw" }),
		);
		const res = await callHandler({ headers: {}, body: {} });
		expect(res.statusCode).toBe(202);
		expect(mocks.queueAdd).toHaveBeenCalledTimes(1);
	});
});
