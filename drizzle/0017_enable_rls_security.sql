-- Enable Row Level Security (RLS) on all public tables and revoke direct
-- Data API (anon / authenticated) access. All application database access runs
-- server-side through Drizzle ORM over DATABASE_URL using privileged roles.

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
--> statement-breakpoint
REVOKE ALL ON ALL SEQUENCES IN SCHEMA "public" FROM anon, authenticated;
--> statement-breakpoint
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA "public" FROM anon, authenticated;
--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA "public" REVOKE ALL ON TABLES FROM anon, authenticated;
--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA "public" REVOKE ALL ON SEQUENCES FROM anon, authenticated;
--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA "public" REVOKE ALL ON FUNCTIONS FROM anon, authenticated;
