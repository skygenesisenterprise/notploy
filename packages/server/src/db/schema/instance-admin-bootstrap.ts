import { pgTable, text, timestamp } from "drizzle-orm/pg-core";

/**
 * One-shot marker for the self-hosted instance administrator bootstrap.
 *
 * The marker is inserted once when the upgrade bootstrap runs (even when an
 * instance administrator already exists). Its presence permanently disables
 * automatic promotion, so a deliberate revocation of `user.isInstanceAdmin`
 * is never silently undone on a later request or restart. Recovery after
 * revocation requires an explicit operator action (environment allow-list or
 * SQL), documented in the release notes.
 */
export const instanceAdminBootstrap = pgTable("instance_admin_bootstrap", {
	id: text("id").primaryKey(),
	promotedUserId: text("promotedUserId"),
	completedAt: timestamp("completed_at").notNull().defaultNow(),
});
