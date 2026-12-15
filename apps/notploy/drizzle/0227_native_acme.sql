ALTER TABLE "domain" ADD COLUMN IF NOT EXISTS "tlsPlan" jsonb;
--> statement-breakpoint
ALTER TABLE "webServerSettings" ADD COLUMN IF NOT EXISTS "tlsPlan" jsonb;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS native_acme (
  id text PRIMARY KEY,
  payload text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "forward_auth_settings" ADD COLUMN IF NOT EXISTS "tlsPlan" jsonb;
