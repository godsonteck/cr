-- Resend email center: campaign history, per-recipient delivery log, and
-- unsubscribe suppression list. Additive and safe to rerun.
CREATE TABLE IF NOT EXISTS "email_campaigns" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "subject" varchar(200) NOT NULL,
  "preview_text" varchar(300),
  "body_text" text NOT NULL,
  "cta_label" varchar(80),
  "cta_url" varchar(500),
  "audience" varchar(30) NOT NULL,
  "status" varchar(20) NOT NULL DEFAULT 'sending',
  "total_recipients" integer NOT NULL DEFAULT 0,
  "sent_count" integer NOT NULL DEFAULT 0,
  "failed_count" integer NOT NULL DEFAULT 0,
  "skipped_count" integer NOT NULL DEFAULT 0,
  "created_by" varchar(100),
  "created_at" timestamp DEFAULT now() NOT NULL,
  "completed_at" timestamp
);

CREATE TABLE IF NOT EXISTS "email_logs" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "campaign_id" uuid REFERENCES "email_campaigns"("id") ON DELETE SET NULL,
  "user_id" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "order_id" uuid REFERENCES "orders"("id") ON DELETE SET NULL,
  "recipient" varchar(255) NOT NULL,
  "recipient_name" varchar(120),
  "subject" varchar(255) NOT NULL,
  "kind" varchar(40) NOT NULL,
  "status" varchar(20) NOT NULL DEFAULT 'sent',
  "resend_id" varchar(100),
  "error" text,
  "created_by" varchar(100),
  "metadata" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "created_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "email_suppressions" (
  "email" varchar(255) PRIMARY KEY,
  "reason" varchar(100) NOT NULL DEFAULT 'unsubscribed',
  "source" varchar(50),
  "created_at" timestamp DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "email_campaigns_created_at_idx" ON "email_campaigns" ("created_at");
CREATE INDEX IF NOT EXISTS "email_logs_created_at_idx" ON "email_logs" ("created_at");
CREATE INDEX IF NOT EXISTS "email_logs_kind_idx" ON "email_logs" ("kind");
CREATE INDEX IF NOT EXISTS "email_logs_recipient_idx" ON "email_logs" ("recipient");
CREATE INDEX IF NOT EXISTS "email_logs_campaign_id_idx" ON "email_logs" ("campaign_id");

ALTER TABLE "email_campaigns" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "email_logs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "email_suppressions" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "email_campaigns" FROM anon, authenticated;
REVOKE ALL ON TABLE "email_logs" FROM anon, authenticated;
REVOKE ALL ON TABLE "email_suppressions" FROM anon, authenticated;
