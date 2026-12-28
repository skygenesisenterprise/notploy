import { createHmac, timingSafeEqual } from "node:crypto";
import type { NextApiRequest, NextApiResponse } from "next";
import { and, eq, lt, sql } from "drizzle-orm";
import { db } from "@notploy/server/db";
import { webhookDelivery } from "@notploy/server/db/schema/webhook-delivery";
import {
	GithubWebhookRequestError,
	readRawWebhookBody,
	verifyGithubSignature,
} from "./github-webhook";

export type WebhookProvider =
	| "github"
	| "gitlab"
	| "gitea"
	| "bitbucket"
	| "soft-serve";

export type WebhookSkipReason =
	| "AUTO_DEPLOY_DISABLED"
	| "UNSUPPORTED_EVENT"
	| "BRANCH_DELETED"
	| "TAG_NOT_ENABLED"
	| "BRANCH_MISMATCH"
	| "WATCH_PATHS_MISMATCH"
	| "DUPLICATE_DELIVERY"
	| "DOCKER_IMAGE_NOT_CONFIGURED"
	| "IMAGE_NAME_MISMATCH"
	| "IMAGE_TAG_MISMATCH";

const headerValue = (
	headers: NextApiRequest["headers"],
	name: string,
): string | null => {
	const value = headers[name];
	if (typeof value === "string") return value;
	if (Array.isArray(value) && typeof value[0] === "string") return value[0];
	return null;
};

export const getWebhookProvider = (
	headers: NextApiRequest["headers"],
): WebhookProvider | null => {
	if (headerValue(headers, "x-github-event")) return "github";
	if (headerValue(headers, "x-gitea-event")) return "gitea";
	if (headerValue(headers, "x-gitlab-event")) return "gitlab";
	if (headerValue(headers, "x-event-key")?.includes("repo:push")) {
		return "bitbucket";
	}
	if (headerValue(headers, "x-softserve-event")) return "soft-serve";
	return null;
};

export const getWebhookEvent = (
	headers: NextApiRequest["headers"],
	provider: WebhookProvider | null,
): string | null => {
	if (!provider) return null;
	switch (provider) {
		case "github":
			return headerValue(headers, "x-github-event");
		case "gitea":
			return headerValue(headers, "x-gitea-event");
		case "gitlab":
			return headerValue(headers, "x-gitlab-event");
		case "bitbucket":
			return headerValue(headers, "x-event-key");
		case "soft-serve":
			return headerValue(headers, "x-softserve-event");
	}
};

export const isPingEvent = (
	provider: WebhookProvider | null,
	event: string | null,
): boolean =>
	(provider === "github" || provider === "gitea") &&
	event?.toLowerCase() === "ping";

export const isPushEvent = (
	provider: WebhookProvider | null,
	event: string | null,
): boolean => {
	if (!provider || !event) return false;
	const normalized = event.toLowerCase();
	switch (provider) {
		case "github":
		case "gitea":
			return normalized === "push";
		case "gitlab":
			return normalized.includes("push");
		case "bitbucket":
			return normalized === "repo:push" || normalized.includes("repo:push");
		case "soft-serve":
			return normalized.includes("push");
	}
};

export const isTagRef = (body: any): boolean =>
	typeof body?.ref === "string" && body.ref.startsWith("refs/tags/");

export const isBranchDeleted = (body: any): boolean => body?.deleted === true;

export const getWebhookDeliveryId = (
	headers: NextApiRequest["headers"],
): string | null =>
	headerValue(headers, "webhook-id") ||
	headerValue(headers, "idempotency-key") ||
	headerValue(headers, "x-github-delivery") ||
	headerValue(headers, "x-gitea-delivery") ||
	headerValue(headers, "x-gitlab-event-uuid") ||
	headerValue(headers, "x-request-uuid") ||
	null;

export const getWebhookSecret = (
	githubWebhookSecret?: string | null,
): string | null =>
	githubWebhookSecret || process.env.NOTPLOY_WEBHOOK_SECRET || null;

const safeEqual = (a: string, b: string): boolean => {
	const first = Buffer.from(a);
	const second = Buffer.from(b);
	return (
		first.length === second.length && timingSafeEqual(first, second)
	);
};

/**
 * Verifies the provider signature when a secret is configured.
 *
 * A missing secret keeps the legacy token-only webhook working for providers
 * and self-hosted setups that did not configure one. When a secret exists
 * (GitHub App provider secret or `NOTPLOY_WEBHOOK_SECRET`), a missing or
 * invalid signature is always rejected.
 */
export const verifyWebhookSignature = async (options: {
	provider: WebhookProvider | null;
	headers: NextApiRequest["headers"];
	rawBody: string;
	secret: string | null;
}): Promise<boolean> => {
	const { provider, headers, rawBody, secret } = options;
	if (!secret) return true;
	if (provider === "github") {
		const signature = headerValue(headers, "x-hub-signature-256");
		if (!signature) return false;
		return verifyGithubSignature({
			secret,
			payload: rawBody,
			signature,
		});
	}
	if (provider === "gitea") {
		const signature = headerValue(headers, "x-gitea-signature");
		if (!signature) return false;
		const expected = createHmac("sha256", secret)
			.update(rawBody)
			.digest("hex");
		return safeEqual(signature.replace(/^sha256=/, ""), expected);
	}
	if (provider === "gitlab") {
		const token = headerValue(headers, "x-gitlab-token");
		if (!token) return false;
		return safeEqual(token, secret);
	}
	if (provider === "bitbucket") {
		const signature = headerValue(headers, "x-hub-signature");
		if (!signature) return false;
		const expected = createHmac("sha256", secret)
			.update(rawBody)
			.digest("hex");
		return safeEqual(signature.replace(/^sha256=/, ""), expected);
	}
	// Soft Serve has no shared-secret body signature header: the refresh token
	// in the URL remains its authentication factor.
	return true;
};

/** Reads the raw body (signature is computed on the exact bytes sent). */
export const readWebhookBody = async (
	req: NextApiRequest,
): Promise<{ rawBody: string; body: any }> => {
	const rawBody = await readRawWebhookBody(req as any);
	let body: any;
	try {
		body = JSON.parse(rawBody);
	} catch {
		throw new GithubWebhookRequestError("Invalid JSON payload", 400);
	}
	return { rawBody, body };
};

export const MAX_WEBHOOK_DELIVERY_ATTEMPTS = 5;
export const WEBHOOK_DELIVERY_STALE_AFTER_MS = 10 * 60 * 1000;

export type WebhookDeliveryClaim = "claimed" | "duplicate" | "retried";

/**
 * Atomically claims a delivery for one target resource. A new delivery is
 * claimed; an identical in-flight/processed delivery is a duplicate; a failed
 * delivery (or one left in receive by a crashed worker past the grace period)
 * is reclaimed for another attempt. Without a delivery id, deduplication is not
 * possible and the request is allowed through.
 */
export const claimWebhookDelivery = async (options: {
	provider: string;
	deliveryId: string | null;
	event: string;
	resourceId: string;
}): Promise<WebhookDeliveryClaim> => {
	if (!options.deliveryId) return "claimed";
	const inserted = await db
		.insert(webhookDelivery)
		.values({
			provider: options.provider,
			deliveryId: options.deliveryId,
			event: options.event,
			resourceId: options.resourceId,
			status: "received",
			attempts: 1,
			receivedAt: new Date().toISOString(),
		})
		.onConflictDoNothing()
		.returning({ deliveryId: webhookDelivery.deliveryId });
	if (inserted.length > 0) return "claimed";

	const [existing] = await db
		.select()
		.from(webhookDelivery)
		.where(
			and(
				eq(webhookDelivery.provider, options.provider),
				eq(webhookDelivery.resourceId, options.resourceId),
				eq(webhookDelivery.deliveryId, options.deliveryId),
			),
		)
		.limit(1);

	// The conflicting row can disappear only if a cleanup removed it between
	// the insert and the select; try again with a fresh claim.
	if (!existing) return "retried";
	if (existing.attempts >= MAX_WEBHOOK_DELIVERY_ATTEMPTS) return "duplicate";

	const staleBefore = new Date(
		Date.now() - WEBHOOK_DELIVERY_STALE_AFTER_MS,
	).toISOString();
	const isFailed = existing.status === "failed";
	const stale =
		existing.status === "received" &&
		(!existing.receivedAt || existing.receivedAt < staleBefore);
	if (!isFailed && !stale) return "duplicate";

	const reclaimed = await db
		.update(webhookDelivery)
		.set({
			status: "received",
			attempts: sql`${webhookDelivery.attempts} + 1`,
			receivedAt: new Date().toISOString(),
			processedAt: null,
			errorMessage: null,
		})
		.where(
			and(
				eq(webhookDelivery.provider, options.provider),
				eq(webhookDelivery.resourceId, options.resourceId),
				eq(webhookDelivery.deliveryId, options.deliveryId),
				isFailed
					? eq(webhookDelivery.status, "failed")
					: and(
							eq(webhookDelivery.status, "received"),
							lt(webhookDelivery.receivedAt, staleBefore),
						),
			),
		)
		.returning({ deliveryId: webhookDelivery.deliveryId });

	return reclaimed.length > 0 ? "retried" : "duplicate";
};

/** Marks a claimed delivery processed, ignored, or failed for retry/diagnostics. */
export const completeWebhookDelivery = async (options: {
	provider: string;
	resourceId: string;
	deliveryId: string | null;
	status: "processed" | "ignored" | "failed";
	errorMessage?: string | null;
}): Promise<void> => {
	if (!options.deliveryId) return;
	await db
		.update(webhookDelivery)
		.set({
			status: options.status,
			processedAt: options.status === "failed" ? null : new Date().toISOString(),
			errorMessage: options.errorMessage ?? null,
		})
		.where(
			and(
				eq(webhookDelivery.provider, options.provider),
				eq(webhookDelivery.resourceId, options.resourceId),
				eq(webhookDelivery.deliveryId, options.deliveryId),
			),
		);
};

export const sendWebhookSkipped = (
	res: NextApiResponse,
	reason: WebhookSkipReason,
	message: string,
) => {
	res.status(200).json({ status: "skipped", reason, message });
};

export const sendWebhookQueued = (
	res: NextApiResponse,
	message = "Deployment has been queued",
) => {
	res.status(202).json({ status: "queued", message });
};

export const sendWebhookError = (
	res: NextApiResponse,
	status: number,
	reason: string,
	message: string,
) => {
	res.status(status).json({ status: "error", reason, message });
};
