-- HONEYBADGER Stage 72A — read-only HB2 staging compatibility audit
-- Target: STAGING Supabase project only (wnpvtawsynfviaeoxdtk).
-- This script performs SELECTs only. It does not create, alter, seed, or delete anything.
-- Do not run against production as a substitute for the staging audit.

-- 1. PostgreSQL version and UUID generator availability.
SELECT current_setting('server_version') AS postgres_version,
       to_regprocedure('gen_random_uuid()') IS NOT NULL AS gen_random_uuid_available;

-- 2. Existing HB2 tables and RLS state (expected before migration: no hb2_* tables).
SELECT c.relname AS table_name,
       c.relrowsecurity AS rls_enabled,
       c.relforcerowsecurity AS force_rls
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relkind = 'r'
  AND c.relname LIKE 'hb2_%'
ORDER BY c.relname;

-- 3. Existing HB2 functions (expected before migration: none).
SELECT p.proname AS function_name,
       pg_get_function_identity_arguments(p.oid) AS arguments,
       pg_get_function_result(p.oid) AS result_type,
       p.prosecdef AS security_definer
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname LIKE 'hb2_%'
ORDER BY p.proname, arguments;

-- 4. Existing legacy tables: inventory only; do not modify them.
SELECT tablename
FROM pg_tables
WHERE schemaname = 'public'
  AND tablename LIKE 'hb_%'
ORDER BY tablename;

-- 5. Storage bucket catalog compatibility and current HB2 bucket state.
SELECT column_name, data_type
FROM information_schema.columns
WHERE table_schema = 'storage'
  AND table_name = 'buckets'
ORDER BY ordinal_position;

SELECT id, name, public, file_size_limit, allowed_mime_types
FROM storage.buckets
WHERE name = 'hb2-private-documents';

-- 6. Existing extension/function support. No extension changes are made.
SELECT extname, extversion
FROM pg_extension
ORDER BY extname;

-- 7. Role availability and schema privileges, for later migration review.
SELECT rolname
FROM pg_roles
WHERE rolname IN ('anon', 'authenticated', 'service_role', 'postgres')
ORDER BY rolname;

SELECT grantee, privilege_type
FROM information_schema.role_table_grants
WHERE table_schema = 'public'
  AND table_name LIKE 'hb2_%'
ORDER BY table_name, grantee, privilege_type;

-- 8. Existing global send cap if an HB2 settings table already exists.
-- This query is safe when the table is absent because it checks the catalog first.
SELECT to_regclass('public.hb2_settings') AS hb2_settings_relation;
