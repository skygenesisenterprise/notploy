CREATE TABLE "github_device_authorization" (
	"githubDeviceAuthorizationId" text PRIMARY KEY NOT NULL,
	"gitProviderId" text NOT NULL,
	"organizationId" text NOT NULL,
	"userId" text NOT NULL,
	"deviceCode" text NOT NULL,
	"userCode" text NOT NULL,
	"verificationUri" text NOT NULL,
	"intervalSeconds" integer DEFAULT 5 NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"expiresAt" text NOT NULL,
	"lastPolledAt" text,
	"createdAt" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "github" ADD COLUMN "githubUserAccessToken" text;--> statement-breakpoint
ALTER TABLE "github" ADD COLUMN "githubUserRefreshToken" text;--> statement-breakpoint
ALTER TABLE "github" ADD COLUMN "githubUserTokenExpiresAt" text;--> statement-breakpoint
ALTER TABLE "github" ADD COLUMN "githubUserLogin" text;--> statement-breakpoint
ALTER TABLE "github" ADD COLUMN "githubReauthorizationRequiredAt" text;--> statement-breakpoint
ALTER TABLE "github_device_authorization" ADD CONSTRAINT "github_device_authorization_gitProviderId_git_provider_gitProviderId_fk" FOREIGN KEY ("gitProviderId") REFERENCES "public"."git_provider"("gitProviderId") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "github_device_authorization_provider_idx" ON "github_device_authorization" USING btree ("gitProviderId");--> statement-breakpoint
CREATE INDEX "github_device_authorization_status_idx" ON "github_device_authorization" USING btree ("status");