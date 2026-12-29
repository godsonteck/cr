-- Scheduled and recurring campaigns: schema additions for due times and run state.
-- Additive and safe to rerun.
ALTER TABLE "email_campaigns" ADD COLUMN IF NOT EXISTS "recurrence" varchar(20) NOT NULL DEFAULT 'none';
ALTER TABLE "email_campaigns" ADD COLUMN IF NOT EXISTS "scheduled_at" timestamp;
ALTER TABLE "email_campaigns" ADD COLUMN IF NOT EXISTS "next_run_at" timestamp;
ALTER TABLE "email_campaigns" ADD COLUMN IF NOT EXISTS "last_run_at" timestamp;
ALTER TABLE "email_campaigns" ADD COLUMN IF NOT EXISTS "last_run_status" varchar(30);
ALTER TABLE "email_campaigns" ADD COLUMN IF NOT EXISTS "last_error" text;
ALTER TABLE "email_campaigns" ADD COLUMN IF NOT EXISTS "include_store_copy" boolean NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS "email_campaigns_due_idx" ON "email_campaigns" ("status", "next_run_at");
