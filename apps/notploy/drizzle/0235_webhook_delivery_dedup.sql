-- v1.4.10 webhook reliability: idempotent delivery tracking for the legacy
-- refresh-token webhook endpoints. Additive and backward compatible.
CREATE TABLE IF NOT EXISTS "webhook_delivery" (
	"provider" text NOT NULL,
	"deliveryId" text NOT NULL,
	"resourceId" text,
	"event" text NOT NULL,
	"receivedAt" text NOT NULL,
	CONSTRAINT "webhook_delivery_provider_deliveryId_pk" PRIMARY KEY ("provider", "deliveryId")
);

CREATE INDEX IF NOT EXISTS "webhook_delivery_receivedAt_idx"
	ON "webhook_delivery" ("receivedAt");
