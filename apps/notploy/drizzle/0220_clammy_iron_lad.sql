CREATE TYPE "public"."gameType" AS ENUM('minecraft');--> statement-breakpoint
CREATE TYPE "public"."gameVariant" AS ENUM('paper');--> statement-breakpoint
ALTER TYPE "public"."serviceType" ADD VALUE 'game-server';--> statement-breakpoint
CREATE TABLE "game_server" (
	"gameServerId" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"appName" text NOT NULL,
	"description" text,
	"environmentId" text NOT NULL,
	"serverId" text,
	"gameType" "gameType" DEFAULT 'minecraft' NOT NULL,
	"variant" "gameVariant" DEFAULT 'paper' NOT NULL,
	"version" text DEFAULT 'latest' NOT NULL,
	"resolvedVersion" text,
	"image" text DEFAULT 'itzg/minecraft-server:java21' NOT NULL,
	"memoryLimit" text DEFAULT '2147483648' NOT NULL,
	"memoryReservation" text DEFAULT '1073741824',
	"cpuLimit" text,
	"cpuReservation" text,
	"rconPort" integer DEFAULT 25575 NOT NULL,
	"motd" text,
	"difficulty" text DEFAULT 'easy' NOT NULL,
	"gamemode" text DEFAULT 'survival' NOT NULL,
	"maxPlayers" integer DEFAULT 20 NOT NULL,
	"onlineMode" boolean DEFAULT true NOT NULL,
	"whitelistEnabled" boolean DEFAULT false NOT NULL,
	"settings" jsonb,
	"eulaAccepted" boolean DEFAULT false NOT NULL,
	"eulaAcceptedAt" text,
	"eulaAcceptedBy" text,
	"rconPassword" text,
	"env" text,
	"dataVolumeName" text NOT NULL,
	"gameServerStatus" "applicationStatus" DEFAULT 'idle' NOT NULL,
	"createdAt" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "port" ALTER COLUMN "applicationId" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "deployment" ADD COLUMN "gameServerId" text;--> statement-breakpoint
ALTER TABLE "mount" ADD COLUMN "gameServerId" text;--> statement-breakpoint
ALTER TABLE "port" ADD COLUMN "gameServerId" text;--> statement-breakpoint
ALTER TABLE "volume_backup" ADD COLUMN "gameServerId" text;--> statement-breakpoint
ALTER TABLE "game_server" ADD CONSTRAINT "game_server_environmentId_environment_environmentId_fk" FOREIGN KEY ("environmentId") REFERENCES "public"."environment"("environmentId") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "game_server" ADD CONSTRAINT "game_server_serverId_server_serverId_fk" FOREIGN KEY ("serverId") REFERENCES "public"."server"("serverId") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deployment" ADD CONSTRAINT "deployment_gameServerId_game_server_gameServerId_fk" FOREIGN KEY ("gameServerId") REFERENCES "public"."game_server"("gameServerId") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mount" ADD CONSTRAINT "mount_gameServerId_game_server_gameServerId_fk" FOREIGN KEY ("gameServerId") REFERENCES "public"."game_server"("gameServerId") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "port" ADD CONSTRAINT "port_gameServerId_game_server_gameServerId_fk" FOREIGN KEY ("gameServerId") REFERENCES "public"."game_server"("gameServerId") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "volume_backup" ADD CONSTRAINT "volume_backup_gameServerId_game_server_gameServerId_fk" FOREIGN KEY ("gameServerId") REFERENCES "public"."game_server"("gameServerId") ON DELETE cascade ON UPDATE no action;
