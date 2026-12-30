import { db } from '../src/database';

async function runMigration() {
  console.log('🔄 Running migration...');
  
  // Create enums
  const enums = [
    `CREATE TYPE "public"."admin_role" AS ENUM('Super Admin', 'Store Manager', 'Inventory Dispatcher')`,
    `CREATE TYPE "public"."category_type" AS ENUM('all', 'skincare', 'makeup', 'fragrances', 'body-care', 'beauty-tools', 'rice-grains', 'cooking-oils', 'seasoning-spices', 'beverages', 'snacks-sweets', 'household-care', 'daily-essentials', 'new-arrivals', 'best-sellers', 'offers')`,
    `CREATE TYPE "public"."delivery_method" AS ENUM('accra-express', 'standard-delivery', 'intercity', 'store-pickup')`,
    `CREATE TYPE "public"."department" AS ENUM('beauty', 'groceries')`,
    `CREATE TYPE "public"."discount_type" AS ENUM('percentage', 'fixed')`,
    `CREATE TYPE "public"."order_status" AS ENUM('Confirmed', 'Processing', 'Packing Order', 'Out for Delivery', 'Delivered', 'Cancelled')`,
    `CREATE TYPE "public"."payment_method" AS ENUM('paystack', 'momo-mtn', 'momo-telecel', 'momo-at', 'cash-on-delivery', 'card', 'apple-pay')`,
    `CREATE TYPE "public"."payment_status" AS ENUM('paid', 'pending', 'failed')`,
    `CREATE TYPE "public"."routine_step" AS ENUM('cleanse', 'treat', 'hydrate', 'protect')`,
  ];

  for (const enumSql of enums) {
    try {
      await db.execute(enumSql);
      console.log('✅ Enum created');
    } catch (e: any) {
      if (e.code === '42710') console.log('⚠️ Enum already exists');
      else console.error('Enum error:', e.message);
    }
  }

  // Create tables
  const tables = [
    `CREATE TABLE "admin_sessions" ("id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL, "admin_name" varchar(100) NOT NULL, "admin_role" "admin_role" NOT NULL, "email" varchar(255) NOT NULL, "pin_hash" varchar(255) NOT NULL, "is_active" boolean DEFAULT true NOT NULL, "last_login_at" timestamp, "created_at" timestamp DEFAULT now() NOT NULL)`,
    `CREATE TABLE "notifications" ("id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL, "user_id" uuid, "type" varchar(30) NOT NULL, "title" varchar(200) NOT NULL, "message" text NOT NULL, "action_url" varchar(255), "is_read" boolean DEFAULT false NOT NULL, "created_at" timestamp DEFAULT now() NOT NULL)`,
    `CREATE TABLE "brands" ("id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL, "name" varchar(100) NOT NULL, "is_active" boolean DEFAULT true NOT NULL, "created_at" timestamp DEFAULT now() NOT NULL, CONSTRAINT "brands_name_unique" UNIQUE("name"))`,
    `CREATE TABLE "carts" ("id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL, "user_id" uuid, "session_id" varchar(100), "items" jsonb DEFAULT '[]'::jsonb NOT NULL, "promo_code" varchar(50), "discount_amount" numeric(10, 2) DEFAULT '0', "has_free_shipping_coupon" boolean DEFAULT false, "selected_samples" jsonb DEFAULT '[]'::jsonb, "created_at" timestamp DEFAULT now() NOT NULL, "updated_at" timestamp DEFAULT now() NOT NULL)`,
    `CREATE TABLE "categories" ("id" "category_type" PRIMARY KEY NOT NULL, "slug" varchar(100) NOT NULL, "name" varchar(100) NOT NULL, "department" "department" NOT NULL, "image" text NOT NULL, "description" text NOT NULL, "is_active" boolean DEFAULT true NOT NULL, "sort_order" integer DEFAULT 0, "created_at" timestamp DEFAULT now() NOT NULL, "updated_at" timestamp DEFAULT now() NOT NULL, CONSTRAINT "categories_slug_unique" UNIQUE("slug"))`,
    `CREATE TABLE "flash_deals" ("id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL, "title" varchar(200) NOT NULL, "subtitle" varchar(300), "description" text, "badge_text" varchar(100), "discount_percentage" integer NOT NULL, "hours_remaining" integer DEFAULT 0 NOT NULL, "minutes_remaining" integer DEFAULT 0 NOT NULL, "seconds_remaining" integer DEFAULT 0 NOT NULL, "is_active" boolean DEFAULT true NOT NULL, "expires_at" timestamp NOT NULL, "background_gradient" varchar(200), "created_at" timestamp DEFAULT now() NOT NULL, "updated_at" timestamp DEFAULT now() NOT NULL)`,
    `CREATE TABLE "orders" ("id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL, "order_number" varchar(50) NOT NULL, "user_id" uuid, "items" jsonb NOT NULL, "subtotal" numeric(10, 2) NOT NULL, "shipping_fee" numeric(10, 2) NOT NULL, "discount" numeric(10, 2) DEFAULT '0' NOT NULL, "total" numeric(10, 2) NOT NULL, "payment_method" "payment_method" NOT NULL, "payment_status" "payment_status" DEFAULT 'pending' NOT NULL, "delivery_method" "delivery_method" NOT NULL, "shipping_address" jsonb NOT NULL, "status" "order_status" DEFAULT 'Confirmed' NOT NULL, "estimated_delivery_time" varchar(100), "applied_promo_code" varchar(50), "rider_info" jsonb, "created_at" timestamp DEFAULT now() NOT NULL, "updated_at" timestamp DEFAULT now() NOT NULL, CONSTRAINT "orders_order_number_unique" UNIQUE("order_number"))`,
    `CREATE TABLE "products" ("id" varchar(100) PRIMARY KEY NOT NULL, "name" varchar(255) NOT NULL, "brand" varchar(100) NOT NULL, "department" "department" NOT NULL, "category" "category_type" NOT NULL, "category_label" varchar(100) NOT NULL, "price" numeric(10, 2) NOT NULL, "original_price" numeric(10, 2), "discount_badge" varchar(20), "unit" varchar(100) NOT NULL, "image" text NOT NULL, "images" jsonb DEFAULT '[]'::jsonb NOT NULL, "description" text NOT NULL, "highlights" jsonb DEFAULT '[]'::jsonb NOT NULL, "badge" varchar(50), "in_stock" boolean DEFAULT true NOT NULL, "is_published" boolean DEFAULT true NOT NULL, "stock_count" integer DEFAULT 0 NOT NULL, "rating" numeric(3, 1) DEFAULT '5.0' NOT NULL, "review_count" integer DEFAULT 0 NOT NULL, "origin" varchar(100), "routine_step" "routine_step", "skin_type" jsonb DEFAULT '[]'::jsonb, "skin_concern" jsonb DEFAULT '[]'::jsonb, "pack_size" varchar(50), "storage_info" text, "shelf_life" varchar(50), "variants" jsonb DEFAULT '[]'::jsonb, "details" jsonb, "created_at" timestamp DEFAULT now() NOT NULL, "updated_at" timestamp DEFAULT now() NOT NULL)`,
    `CREATE TABLE "promo_codes" ("id" varchar(100) PRIMARY KEY NOT NULL, "code" varchar(50) NOT NULL, "discount_type" "discount_type" NOT NULL, "discount_value" numeric(10, 2) NOT NULL, "min_spend" numeric(10, 2), "free_shipping" boolean DEFAULT false NOT NULL, "is_active" boolean DEFAULT true NOT NULL, "usage_count" integer DEFAULT 0 NOT NULL, "max_usage" integer, "description" text, "expiry_date" timestamp, "created_at" timestamp DEFAULT now() NOT NULL, "updated_at" timestamp DEFAULT now() NOT NULL, CONSTRAINT "promo_codes_code_unique" UNIQUE("code"))`,
    `CREATE TABLE "reviews" ("id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL, "product_id" varchar(100) NOT NULL, "user_id" uuid, "author_name" varchar(100) NOT NULL, "rating" integer NOT NULL, "title" varchar(200), "comment" text NOT NULL, "verified_purchase" boolean DEFAULT false NOT NULL, "skin_type" varchar(50), "helpful_count" integer DEFAULT 0 NOT NULL, "admin_reply" text, "is_approved" boolean DEFAULT true NOT NULL, "created_at" timestamp DEFAULT now() NOT NULL, "updated_at" timestamp DEFAULT now() NOT NULL)`,
    `CREATE TABLE "store_settings" ("id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL, "key" varchar(100) NOT NULL, "value" jsonb NOT NULL, "updated_at" timestamp DEFAULT now() NOT NULL, CONSTRAINT "store_settings_key_unique" UNIQUE("key"))`,
    `CREATE TABLE "users" ("id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL, "email" varchar(255) NOT NULL, "full_name" varchar(100) NOT NULL, "phone" varchar(50) NOT NULL, "password_hash" varchar(255), "saved_addresses" jsonb DEFAULT '[]'::jsonb, "saved_item_ids" jsonb DEFAULT '[]'::jsonb, "is_active" boolean DEFAULT true NOT NULL, "created_at" timestamp DEFAULT now() NOT NULL, "updated_at" timestamp DEFAULT now() NOT NULL, CONSTRAINT "users_email_unique" UNIQUE("email"))`,
    `CREATE TABLE "wishlists" ("id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL, "user_id" uuid, "session_id" varchar(100), "product_id" varchar(100) NOT NULL, "created_at" timestamp DEFAULT now() NOT NULL)`,
  ];

  for (const tableSql of tables) {
    try {
      await db.execute(tableSql);
      console.log('✅ Table created');
    } catch (e: any) {
      if (e.code === '42P07') console.log('⚠️ Table already exists');
      else console.error('Table error:', e.message);
    }
  }

  // Foreign keys and indexes
  const fksAndIndexes = [
    `ALTER TABLE "carts" ADD CONSTRAINT "carts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action`,
    `ALTER TABLE "orders" ADD CONSTRAINT "orders_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action`,
    `ALTER TABLE "reviews" ADD CONSTRAINT "reviews_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action`,
    `ALTER TABLE "reviews" ADD CONSTRAINT "reviews_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action`,
    `ALTER TABLE "wishlists" ADD CONSTRAINT "wishlists_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action`,
    `ALTER TABLE "wishlists" ADD CONSTRAINT "wishlists_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action`,
    `CREATE INDEX "carts_user_id_idx" ON "carts" USING btree ("user_id")`,
    `CREATE INDEX "notifications_user_id_idx" ON "notifications" USING btree ("user_id")`,
    `CREATE INDEX "notifications_created_at_idx" ON "notifications" USING btree ("created_at")`,
    `CREATE INDEX "notifications_read_idx" ON "notifications" USING btree ("is_read")`,
    `CREATE INDEX "carts_session_id_idx" ON "carts" USING btree ("session_id")`,
    `CREATE INDEX "flash_deals_active_idx" ON "flash_deals" USING btree ("is_active")`,
    `CREATE INDEX "flash_deals_expires_at_idx" ON "flash_deals" USING btree ("expires_at")`,
    `CREATE INDEX "orders_user_id_idx" ON "orders" USING btree ("user_id")`,
    `CREATE INDEX "orders_status_idx" ON "orders" USING btree ("status")`,
    `CREATE INDEX "orders_created_at_idx" ON "orders" USING btree ("created_at")`,
    `CREATE UNIQUE INDEX "orders_order_number_idx" ON "orders" USING btree ("order_number")`,
    `CREATE INDEX "products_category_idx" ON "products" USING btree ("category")`,
    `CREATE INDEX "products_department_idx" ON "products" USING btree ("department")`,
    `CREATE INDEX "products_published_idx" ON "products" USING btree ("is_published")`,
    `CREATE INDEX "products_brand_idx" ON "products" USING btree ("brand")`,
    `CREATE UNIQUE INDEX "promo_codes_code_idx" ON "promo_codes" USING btree ("code")`,
    `CREATE INDEX "promo_codes_active_idx" ON "promo_codes" USING btree ("is_active")`,
    `CREATE INDEX "reviews_product_id_idx" ON "reviews" USING btree ("product_id")`,
    `CREATE INDEX "reviews_user_id_idx" ON "reviews" USING btree ("user_id")`,
    `CREATE INDEX "reviews_approved_idx" ON "reviews" USING btree ("is_approved")`,
    `CREATE UNIQUE INDEX "users_email_idx" ON "users" USING btree ("email")`,
    `CREATE INDEX "wishlists_user_id_idx" ON "wishlists" USING btree ("user_id")`,
    `CREATE INDEX "wishlists_session_id_idx" ON "wishlists" USING btree ("session_id")`,
    `CREATE UNIQUE INDEX "wishlists_unique_user_product" ON "wishlists" USING btree ("user_id","product_id")`,
    `CREATE UNIQUE INDEX "wishlists_unique_session_product" ON "wishlists" USING btree ("session_id","product_id")`,
  ];

  for (const sql of fksAndIndexes) {
    try {
      await db.execute(sql);
      console.log('✅ Index/FK created');
    } catch (e: any) {
      if (e.code === '42P07' || e.code === '42710') console.log('⚠️ Already exists');
      else console.error('FK/Index error:', e.message);
    }
  }

  // Compatibility columns added after the original schema. These statements
  // are idempotent and preserve existing production data.
  const compatibilityColumns = [
    `ALTER TABLE "admin_sessions" ADD COLUMN IF NOT EXISTS "phone" varchar(30) NOT NULL DEFAULT ''`,
    `ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "options" jsonb DEFAULT '[]'::jsonb`,
    `ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "delivery_price" numeric(10, 2)`,
    `ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "barcode" varchar(128)`,
    `ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "serial_number" varchar(128)`,
    `ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "seo_title" varchar(70)`,
    `ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "seo_description" varchar(160)`,
    `ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "seo_slug" varchar(160)`,
    `ALTER TABLE "flash_deals" ADD COLUMN IF NOT EXISTS "product_ids" jsonb NOT NULL DEFAULT '[]'::jsonb`,
    `ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "payment_reference" varchar(100)`,
    `ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "payment_sender_phone" varchar(50)`,
    `ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "order_source" varchar(20) NOT NULL DEFAULT 'website'`,
    `ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "admin_notes" jsonb NOT NULL DEFAULT '[]'::jsonb`,
    `ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "idempotency_key" varchar(160)`,
    `ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "cashier_name" varchar(100)`,
    `ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "customer_received_at" timestamp`,
    `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "profile_image" text`,
    `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "admin_notes" text`,
    `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "loyalty_points" integer NOT NULL DEFAULT 0`,
    `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "is_wholesale" boolean NOT NULL DEFAULT false`,
    `ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "wholesale_price" numeric(10, 2)`,
    `ALTER TYPE "order_status" ADD VALUE IF NOT EXISTS 'Refunded'`,
    `ALTER TYPE "order_status" ADD VALUE IF NOT EXISTS 'Cancelled'`,
    `ALTER TYPE "payment_status" ADD VALUE IF NOT EXISTS 'failed'`,
    `ALTER TYPE "admin_role" ADD VALUE IF NOT EXISTS 'Cashier'`,
    `ALTER TABLE "reviews" ADD COLUMN IF NOT EXISTS "images" jsonb DEFAULT '[]'::jsonb`,
  ];

  for (const columnSql of compatibilityColumns) {
    try {
      await db.execute(columnSql);
      console.log('✅ Compatibility column verified');
    } catch (e: any) {
      console.error('Compatibility column error:', e.message);
    }
  }

  for (const posSql of [
    `CREATE TABLE IF NOT EXISTS "review_helpful_votes" ("review_id" uuid NOT NULL REFERENCES "reviews"("id") ON DELETE CASCADE, "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE, "created_at" timestamp DEFAULT now() NOT NULL, CONSTRAINT "review_helpful_votes_review_user_unique" UNIQUE ("review_id", "user_id"))`,
    `CREATE UNIQUE INDEX IF NOT EXISTS "orders_idempotency_key_idx" ON "orders" ("idempotency_key") WHERE "idempotency_key" IS NOT NULL`,
    `CREATE TABLE IF NOT EXISTS "pos_payments" ("id" uuid PRIMARY KEY DEFAULT gen_random_uuid(), "order_id" uuid NOT NULL UNIQUE REFERENCES "orders"("id") ON DELETE RESTRICT, "method" "payment_method" NOT NULL, "status" varchar(20) NOT NULL, "amount" numeric(10,2) NOT NULL, "reference" varchar(100), "cash_received" numeric(10,2), "change_given" numeric(10,2), "cashier_name" varchar(100), "created_at" timestamp DEFAULT now() NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS "inventory_movements" ("id" uuid PRIMARY KEY DEFAULT gen_random_uuid(), "product_id" varchar(100) NOT NULL REFERENCES "products"("id") ON DELETE RESTRICT, "variant_id" varchar(100), "order_id" uuid REFERENCES "orders"("id") ON DELETE RESTRICT, "movement_type" varchar(30) NOT NULL, "quantity" integer NOT NULL, "quantity_before" integer NOT NULL, "quantity_after" integer NOT NULL, "actor_name" varchar(100), "reason" text, "created_at" timestamp DEFAULT now() NOT NULL)`,
    `CREATE INDEX IF NOT EXISTS "inventory_movements_product_idx" ON "inventory_movements" ("product_id")`,
    `CREATE INDEX IF NOT EXISTS "inventory_movements_order_idx" ON "inventory_movements" ("order_id")`,
    `CREATE TABLE IF NOT EXISTS "audit_logs" ("id" uuid PRIMARY KEY DEFAULT gen_random_uuid(), "action" varchar(80) NOT NULL, "entity_type" varchar(40) NOT NULL, "entity_id" varchar(100) NOT NULL, "actor_name" varchar(100), "metadata" jsonb NOT NULL DEFAULT '{}'::jsonb, "created_at" timestamp DEFAULT now() NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS "pos_shifts" ("id" uuid PRIMARY KEY DEFAULT gen_random_uuid(), "device_id" varchar(100) NOT NULL, "cashier_name" varchar(100) NOT NULL, "status" varchar(20) NOT NULL DEFAULT 'OPEN', "opening_cash" numeric(10,2) NOT NULL, "expected_cash" numeric(10,2), "actual_cash" numeric(10,2), "difference" numeric(10,2), "opened_at" timestamp DEFAULT now() NOT NULL, "closed_at" timestamp, "notes" text)`,
    `CREATE INDEX IF NOT EXISTS "pos_shifts_device_idx" ON "pos_shifts" ("device_id")`,
    `UPDATE "products" AS p SET "variants" = (SELECT jsonb_agg(CASE WHEN COALESCE(NULLIF(trim(item->>'description'), ''), '') = '' THEN jsonb_set(item, '{description}', to_jsonb(p."description")) ELSE item END) FROM jsonb_array_elements(COALESCE(p."variants", '[]'::jsonb)) AS item) WHERE jsonb_array_length(COALESCE(p."variants", '[]'::jsonb)) > 0`,
  ]) { try { await db.execute(posSql); console.log('✅ POS transaction schema verified'); } catch (e: any) { console.error('POS transaction schema error:', e.message); } }

  // Exact product scans use the btree index; variation barcode lookups use
  // jsonb containment. Both are safe to create repeatedly in production.
  for (const indexSql of [
    `CREATE UNIQUE INDEX IF NOT EXISTS "products_barcode_idx" ON "products" ("barcode")`,
    `CREATE UNIQUE INDEX IF NOT EXISTS "products_serial_number_idx" ON "products" ("serial_number")`,
    `CREATE INDEX IF NOT EXISTS "products_variants_serial_number_idx" ON "products" USING gin ("variants" jsonb_path_ops)`,
    `CREATE INDEX IF NOT EXISTS "products_variants_barcode_idx" ON "products" USING gin ("variants" jsonb_path_ops)`,
  ]) {
    try { await db.execute(indexSql); console.log('✅ POS barcode index verified'); }
    catch (e: any) { console.error('POS barcode index error:', e.message); }
  }

  await db.execute(`
    DO $$
    BEGIN
      IF EXISTS (
        SELECT 1 FROM "orders"
        WHERE "payment_reference" IS NOT NULL
        GROUP BY "payment_reference"
        HAVING COUNT(*) > 1
      ) THEN
        RAISE EXCEPTION 'Duplicate non-null payment references must be resolved before migration.';
      END IF;
    END
    $$;
  `);
  await db.execute(`CREATE UNIQUE INDEX IF NOT EXISTS "orders_payment_reference_idx" ON "orders" ("payment_reference")`);

  // Resend email center: campaign history, per-recipient delivery log, and
  // unsubscribe suppression list. Safe to run repeatedly against production.
  for (const emailSql of [
    `CREATE TABLE IF NOT EXISTS "email_campaigns" (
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
      "recurrence" varchar(20) NOT NULL DEFAULT 'none',
      "scheduled_at" timestamp,
      "next_run_at" timestamp,
      "last_run_at" timestamp,
      "last_run_status" varchar(30),
      "last_error" text,
      "include_store_copy" boolean NOT NULL DEFAULT false,
      "created_by" varchar(100),
      "created_at" timestamp DEFAULT now() NOT NULL,
      "completed_at" timestamp
    )`,
    `ALTER TABLE "email_campaigns" ADD COLUMN IF NOT EXISTS "recurrence" varchar(20) NOT NULL DEFAULT 'none'`,
    `ALTER TABLE "email_campaigns" ADD COLUMN IF NOT EXISTS "scheduled_at" timestamp`,
    `ALTER TABLE "email_campaigns" ADD COLUMN IF NOT EXISTS "next_run_at" timestamp`,
    `ALTER TABLE "email_campaigns" ADD COLUMN IF NOT EXISTS "last_run_at" timestamp`,
    `ALTER TABLE "email_campaigns" ADD COLUMN IF NOT EXISTS "last_run_status" varchar(30)`,
    `ALTER TABLE "email_campaigns" ADD COLUMN IF NOT EXISTS "last_error" text`,
    `ALTER TABLE "email_campaigns" ADD COLUMN IF NOT EXISTS "include_store_copy" boolean NOT NULL DEFAULT false`,
    `CREATE TABLE IF NOT EXISTS "email_logs" (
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
    )`,
    `CREATE TABLE IF NOT EXISTS "email_suppressions" (
      "email" varchar(255) PRIMARY KEY,
      "reason" varchar(100) NOT NULL DEFAULT 'unsubscribed',
      "source" varchar(50),
      "created_at" timestamp DEFAULT now() NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS "email_campaigns_created_at_idx" ON "email_campaigns" ("created_at")`,
    `CREATE INDEX IF NOT EXISTS "email_campaigns_due_idx" ON "email_campaigns" ("status", "next_run_at")`,
    `CREATE INDEX IF NOT EXISTS "email_logs_created_at_idx" ON "email_logs" ("created_at")`,
    `CREATE INDEX IF NOT EXISTS "email_logs_kind_idx" ON "email_logs" ("kind")`,
    `CREATE INDEX IF NOT EXISTS "email_logs_recipient_idx" ON "email_logs" ("recipient")`,
    `CREATE INDEX IF NOT EXISTS "email_logs_campaign_id_idx" ON "email_logs" ("campaign_id")`,
  ]) {
    try { await db.execute(emailSql); }
    catch (e: any) { console.error('Email center schema error:', e.message); }
  }
  console.log('✅ Email center schema verified');

  // Self-service password reset: only SHA-256 token hashes are stored.
  for (const passwordResetSql of [
    `CREATE TABLE IF NOT EXISTS "password_reset_tokens" (
      "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
      "token_hash" varchar(64) NOT NULL,
      "expires_at" timestamp NOT NULL,
      "used_at" timestamp,
      "created_at" timestamp DEFAULT now() NOT NULL
    )`,
    `CREATE UNIQUE INDEX IF NOT EXISTS "password_reset_tokens_token_hash_idx" ON "password_reset_tokens" ("token_hash")`,
    `CREATE INDEX IF NOT EXISTS "password_reset_tokens_user_id_idx" ON "password_reset_tokens" ("user_id")`,
    `CREATE INDEX IF NOT EXISTS "password_reset_tokens_expires_at_idx" ON "password_reset_tokens" ("expires_at")`,
  ]) {
    try { await db.execute(passwordResetSql); }
    catch (e: any) { console.error('Password reset schema error:', e.message); }
  }
  console.log('✅ Password reset schema verified');

  // Distributed rate limiting: target-based buckets that hold across IPs and
  // serverless instances (email, phone, reset token, account, endpoint-wide).
  for (const rateLimitSql of [
    `CREATE TABLE IF NOT EXISTS "rate_limits" (
      "key" varchar(255) PRIMARY KEY NOT NULL,
      "count" integer DEFAULT 0 NOT NULL,
      "expires_at" timestamp NOT NULL,
      "created_at" timestamp DEFAULT now() NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS "rate_limits_expires_at_idx" ON "rate_limits" ("expires_at")`,
  ]) {
    try { await db.execute(rateLimitSql); }
    catch (e: any) { console.error('Rate limit schema error:', e.message); }
  }
  console.log('✅ Rate limit schema verified');

  // Ensure Row Level Security is enabled on every public table and revoke
  // direct Data API privileges from anon and authenticated roles.
  await db.execute(`
    DO $$
    DECLARE
      tbl RECORD;
    BEGIN
      FOR tbl IN
        SELECT tablename
        FROM pg_tables
        WHERE schemaname = 'public'
      LOOP
        EXECUTE format('ALTER TABLE "public".%I ENABLE ROW LEVEL SECURITY', tbl.tablename);
        EXECUTE format('REVOKE ALL ON TABLE "public".%I FROM anon, authenticated', tbl.tablename);
        EXECUTE format('DROP POLICY IF EXISTS "service_role_full_access" ON "public".%I', tbl.tablename);
        EXECUTE format(
          'CREATE POLICY "service_role_full_access" ON "public".%I FOR ALL TO service_role USING (true) WITH CHECK (true)',
          tbl.tablename
        );
      END LOOP;
    END
    $$;
  `);
  await db.execute(`REVOKE ALL ON ALL SEQUENCES IN SCHEMA "public" FROM anon, authenticated`);
  await db.execute(`REVOKE ALL ON ALL FUNCTIONS IN SCHEMA "public" FROM anon, authenticated`);
  await db.execute(`ALTER DEFAULT PRIVILEGES IN SCHEMA "public" REVOKE ALL ON TABLES FROM anon, authenticated`);
  await db.execute(`ALTER DEFAULT PRIVILEGES IN SCHEMA "public" REVOKE ALL ON SEQUENCES FROM anon, authenticated`);
  await db.execute(`ALTER DEFAULT PRIVILEGES IN SCHEMA "public" REVOKE ALL ON FUNCTIONS FROM anon, authenticated`);
  console.log('✅ Row Level Security verified on all public tables');

  console.log('Migration completed!');
}

runMigration()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error('Migration failed:', e);
    process.exit(1);
  });
