import {
	index,
	integer,
	pgTable,
	primaryKey,
	text,
} from "drizzle-orm/pg-core";

/**
 * One row per accepted webhook delivery on the legacy refresh-token endpoints
 * (`/api/deploy/[refreshToken]` and `/api/deploy/compose/[refreshToken]`).
 *
 * The key includes the target resource: some providers reuse one delivery id
 * across several webhooks (GitLab's X-Gitlab-Event-UUID), and two projects
 * must still be able to receive the same event. Identical deliveries for the
 * same resource are deduplicated.
 *
 * `status`/`attempts`/`processedAt` let a failed enqueue be retried and a
 * delivery left behind by a crashed worker be reclaimed after a grace period,
 * so an accepted webhook is never silently lost.
 */
export const webhookDelivery = pgTable(
	"webhook_delivery",
	{
		/** Provider that produced the delivery: github, gitlab, gitea, ... */
		provider: text("provider").notNull(),
		/** Provider delivery identifier (X-GitHub-Delivery, X-Request-UUID, ...). */
		deliveryId: text("deliveryId").notNull(),
		/** Compose or application that accepted the delivery. */
		resourceId: text("resourceId").notNull(),
		/** Event name, for diagnostics. */
		event: text("event").notNull(),
		/** received, processed, ignored or failed. */
		status: text("status").notNull().default("received"),
		/** Number of times this delivery was claimed. */
		attempts: integer("attempts").notNull().default(1),
		/** Last time the delivery was accepted. */
		receivedAt: text("receivedAt")
			.notNull()
			.$defaultFn(() => new Date().toISOString()),
		/** Set when the delivery reached a terminal state (processed/ignored). */
		processedAt: text("processedAt"),
		/** Short diagnostic code for a failed delivery. */
		errorMessage: text("errorMessage"),
	},
	(t) => ({
		pk: primaryKey({
			columns: [t.provider, t.resourceId, t.deliveryId],
		}),
		receivedIdx: index("webhook_delivery_receivedAt_idx").on(t.receivedAt),
	}),
);

export type WebhookDelivery = typeof webhookDelivery.$inferSelect;
export type NewWebhookDelivery = typeof webhookDelivery.$inferInsert;
