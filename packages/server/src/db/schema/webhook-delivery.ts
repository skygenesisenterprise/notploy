import { index, pgTable, primaryKey, text } from "drizzle-orm/pg-core";

/**
 * One row per accepted webhook delivery on the legacy refresh-token endpoints
 * (`/api/deploy/[refreshToken]` and `/api/deploy/compose/[refreshToken]`).
 *
 * GitHub (and several other providers) can send the same delivery again, either
 * through a manual redelivery or because two webhooks target the same URL. The
 * composite primary key makes the claim atomic: exactly one request wins and
 * the duplicate is acknowledged without queueing a second deployment.
 */
export const webhookDelivery = pgTable(
	"webhook_delivery",
	{
		/** Provider that produced the delivery: github, gitlab, gitea, ... */
		provider: text("provider").notNull(),
		/** Provider delivery identifier (X-GitHub-Delivery, X-Request-UUID, ...). */
		deliveryId: text("deliveryId").notNull(),
		/** Compose or application that accepted the delivery. */
		resourceId: text("resourceId"),
		/** Event name, for diagnostics. */
		event: text("event").notNull(),
		receivedAt: text("receivedAt")
			.notNull()
			.$defaultFn(() => new Date().toISOString()),
	},
	(t) => ({
		pk: primaryKey({ columns: [t.provider, t.deliveryId] }),
		receivedIdx: index("webhook_delivery_receivedAt_idx").on(t.receivedAt),
	}),
);

export type WebhookDelivery = typeof webhookDelivery.$inferSelect;
export type NewWebhookDelivery = typeof webhookDelivery.$inferInsert;
