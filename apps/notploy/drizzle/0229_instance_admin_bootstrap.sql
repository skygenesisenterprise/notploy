-- One-shot marker for the self-hosted instance administrator bootstrap.
-- Ensures voluntary revocation of `user."isInstanceAdmin"` is never undone by a
-- later request or restart; recovery requires an explicit operator action.
CREATE TABLE IF NOT EXISTS "instance_admin_bootstrap" (
	"id" text PRIMARY KEY,
	"promotedUserId" text,
	"completed_at" timestamp NOT NULL DEFAULT now()
);
