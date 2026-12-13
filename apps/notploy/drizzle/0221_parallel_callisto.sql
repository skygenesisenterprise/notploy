ALTER TYPE "public"."gitProviderType" ADD VALUE 'forgejo';--> statement-breakpoint
ALTER TYPE "public"."gitProviderType" ADD VALUE 'codeberg';--> statement-breakpoint
ALTER TYPE "public"."gitProviderType" ADD VALUE 'azuredevops';--> statement-breakpoint
ALTER TYPE "public"."gitProviderType" ADD VALUE 'bitbucketdatacenter';--> statement-breakpoint
ALTER TYPE "public"."gitProviderType" ADD VALUE 'gerrit';--> statement-breakpoint
ALTER TYPE "public"."gitProviderType" ADD VALUE 'codecommit';--> statement-breakpoint
ALTER TYPE "public"."gitProviderType" ADD VALUE 'securesourcemanager';--> statement-breakpoint
CREATE TABLE "git_forge_connection" (
	"gitForgeConnectionId" text PRIMARY KEY NOT NULL,
	"gitProviderId" text NOT NULL,
	"baseUrl" text,
	"internalUrl" text,
	"namespace" text,
	"region" text,
	"project" text,
	"location" text,
	"authMode" text DEFAULT 'token' NOT NULL,
	"username" text,
	"email" text,
	"accessToken" text,
	"refreshToken" text,
	"clientSecret" text,
	"expiresAt" integer,
	"lastAuthenticatedAt" integer
);
--> statement-breakpoint
ALTER TABLE "game_server" ALTER COLUMN "memoryLimit" SET DEFAULT '2147483648';--> statement-breakpoint
ALTER TABLE "game_server" ALTER COLUMN "memoryReservation" SET DEFAULT '1073741824';--> statement-breakpoint
ALTER TABLE "game_server" ADD COLUMN "rconPort" integer DEFAULT 25575 NOT NULL;--> statement-breakpoint
ALTER TABLE "git_forge_connection" ADD CONSTRAINT "git_forge_connection_gitProviderId_git_provider_gitProviderId_fk" FOREIGN KEY ("gitProviderId") REFERENCES "public"."git_provider"("gitProviderId") ON DELETE cascade ON UPDATE no action;