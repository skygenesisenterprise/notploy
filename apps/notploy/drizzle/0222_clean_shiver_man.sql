ALTER TABLE "github" ADD COLUMN "githubAppMode" text DEFAULT 'custom' NOT NULL;--> statement-breakpoint
ALTER TABLE "github" ADD COLUMN "githubOfficialAccountLogin" text;--> statement-breakpoint
ALTER TABLE "github" ADD COLUMN "githubConnectionRequestId" text;--> statement-breakpoint
ALTER TABLE "github" ADD COLUMN "githubConnectionRequestExpiresAt" integer;