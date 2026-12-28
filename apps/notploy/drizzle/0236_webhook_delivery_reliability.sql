-- v1.4.10 webhook reliability: scope deduplication to the target resource and
-- keep retry/processing state so failed or interrupted deliveries recover.
ALTER TABLE "webhook_delivery" ADD COLUMN IF NOT EXISTS "status" text NOT NULL DEFAULT 'received';
ALTER TABLE "webhook_delivery" ADD COLUMN IF NOT EXISTS "attempts" integer NOT NULL DEFAULT 1;
ALTER TABLE "webhook_delivery" ADD COLUMN IF NOT EXISTS "processedAt" text;
ALTER TABLE "webhook_delivery" ADD COLUMN IF NOT EXISTS "errorMessage" text;

UPDATE "webhook_delivery" SET "resourceId" = '' WHERE "resourceId" IS NULL;
ALTER TABLE "webhook_delivery" ALTER COLUMN "resourceId" SET NOT NULL;

ALTER TABLE "webhook_delivery" DROP CONSTRAINT IF EXISTS "webhook_delivery_provider_deliveryId_pk";
ALTER TABLE "webhook_delivery" ADD CONSTRAINT "webhook_delivery_provider_resource_delivery_pk"
	PRIMARY KEY ("provider", "resourceId", "deliveryId");
