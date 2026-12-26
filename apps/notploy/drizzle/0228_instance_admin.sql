-- Additive, backward-compatible instance-level administrator flag.
-- Existing users default to false; self-hosted bootstrap selects the single
-- original owner at runtime, never all organization owners.
ALTER TABLE "user" ADD COLUMN IF NOT EXISTS "isInstanceAdmin" boolean DEFAULT false NOT NULL;
