-- ============================================================
-- HONEYBADGER Phase 1 (HB2) — Discovery logos behavior tests
-- Version: HB2-DISCOVERY-REVIEW-004
--
-- Execution order: REVIEW-002 and REVIEW-003 live, then the
-- REVIEW-004 forward migration reviewed, approved and
-- executed, then these tests. The forward migration is assumed
-- already applied: these tests assert the logo_url column and
-- the hb2-public-assets bucket row, they do not create either.
-- Run before the forward migration, the column and bucket
-- assertions fail — that is expected, not a test bug.
--
-- Synthetic records only, inside one transaction that ends in
-- ROLLBACK. Every assertion raises on failure and RAISE NOTICE
-- on pass, in the REVIEW-002/003 test style.
-- ============================================================

BEGIN;

-- ============================================================
-- A. CATALOG CHECKS
-- logo_url exists, is nullable text with no default and its
-- check constraint; the existing (status, deadline_at) index
-- is present and the deliberately-omitted homepage duplicate
-- is absent; REVIEW-004 added no table or function (still 17
-- and 5); RLS, policies and grants on hb2_opportunities are
-- unchanged; the send cap is still 0.
-- ============================================================

DO $$
DECLARE
    v_column_count integer;
    v_constraint_count integer;
    v_index_count integer;
    v_table_count integer;
    v_function_count integer;
    v_rls_count integer;
    v_policy_count integer;
    v_bad_privileges integer;
    v_service_privileges integer;
    v_cap jsonb;
BEGIN
    SELECT count(*)
      INTO v_column_count
      FROM information_schema.columns
     WHERE table_schema = 'public'
       AND table_name = 'hb2_opportunities'
       AND column_name = 'logo_url'
       AND data_type = 'text'
       AND is_nullable = 'YES'
       AND column_default IS NULL;

    IF v_column_count <> 1 THEN
        RAISE EXCEPTION
            'Expected nullable text logo_url with no default on '
            'hb2_opportunities; found % matching columns',
            v_column_count;
    END IF;

    SELECT count(*)
      INTO v_constraint_count
      FROM pg_constraint
     WHERE conrelid = 'public.hb2_opportunities'::regclass
       AND conname = 'hb2_opportunities_logo_url_check'
       AND contype = 'c';

    IF v_constraint_count <> 1 THEN
        RAISE EXCEPTION
            'Expected hb2_opportunities_logo_url_check constraint; '
            'found %', v_constraint_count;
    END IF;

    -- The index the closing-soon query relies on (REVIEW-002).
    SELECT count(*)
      INTO v_index_count
      FROM pg_indexes
     WHERE schemaname = 'public'
       AND tablename = 'hb2_opportunities'
       AND indexname = 'hb2_opportunities_status_deadline_idx'
       AND indexdef LIKE '%(status, deadline_at)%';

    IF v_index_count <> 1 THEN
        RAISE EXCEPTION
            'Expected hb2_opportunities_status_deadline_idx on '
            '(status, deadline_at); found %', v_index_count;
    END IF;

    -- REVIEW-004 deliberately did not create the partial
    -- homepage index; it would duplicate the index above.
    SELECT count(*)
      INTO v_index_count
      FROM pg_indexes
     WHERE schemaname = 'public'
       AND tablename = 'hb2_opportunities'
       AND indexname = 'hb2_opportunities_homepage_idx';

    IF v_index_count <> 0 THEN
        RAISE EXCEPTION
            'hb2_opportunities_homepage_idx exists; REVIEW-004 '
            'deliberately omitted it as redundant';
    END IF;

    -- REVIEW-002 created 16 HB2 tables, REVIEW-003 one more;
    -- REVIEW-004 adds none.
    SELECT count(*)
      INTO v_table_count
      FROM information_schema.tables
     WHERE table_schema = 'public'
       AND table_type = 'BASE TABLE'
       AND table_name LIKE 'hb2\_%' ESCAPE '\';

    IF v_table_count <> 17 THEN
        RAISE EXCEPTION
            'Expected 17 HB2 tables; found %', v_table_count;
    END IF;

    SELECT count(*)
      INTO v_function_count
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public'
       AND p.proname IN (
           'hb2_increment_rate_limit',
           'hb2_consume_login_token',
           'hb2_consume_admin_login_token',
           'hb2_claim_send_slot',
           'hb2_cleanup_expired_artifacts'
       );

    IF v_function_count <> 5 THEN
        RAISE EXCEPTION
            'Expected 5 HB2 functions; found %', v_function_count;
    END IF;

    -- RLS and policies on hb2_opportunities unchanged by
    -- REVIEW-004: RLS on, no policies.
    SELECT count(*)
      INTO v_rls_count
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public'
       AND c.relname = 'hb2_opportunities'
       AND c.relkind = 'r'
       AND c.relrowsecurity;

    IF v_rls_count <> 1 THEN
        RAISE EXCEPTION 'Expected RLS on hb2_opportunities';
    END IF;

    SELECT count(*)
      INTO v_policy_count
      FROM pg_policies
     WHERE schemaname = 'public'
       AND tablename = 'hb2_opportunities';

    IF v_policy_count <> 0 THEN
        RAISE EXCEPTION
            'Expected no RLS policies on hb2_opportunities; found %',
            v_policy_count;
    END IF;

    -- Browser roles (PUBLIC, anon, authenticated) hold no
    -- privileges on hb2_opportunities. Read from relacl
    -- directly, as REVIEW-002/003.
    SELECT count(*)
      INTO v_bad_privileges
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      CROSS JOIN LATERAL aclexplode(c.relacl) acl
     WHERE n.nspname = 'public'
       AND c.relname = 'hb2_opportunities'
       AND c.relkind = 'r'
       AND (
           acl.grantee = 0
           OR acl.grantee IN (
               SELECT oid FROM pg_roles
                WHERE rolname IN ('anon', 'authenticated')
           )
       );

    IF v_bad_privileges <> 0 THEN
        RAISE EXCEPTION
            'Unexpected browser-role grants on hb2_opportunities: %',
            v_bad_privileges;
    END IF;

    -- service_role holds exactly GRANT ALL on the table.
    -- PostgreSQL 17 GRANT ALL is 8 table privileges (incl.
    -- MAINTAIN), as established in REVIEW-003.
    SELECT count(*)
      INTO v_service_privileges
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      CROSS JOIN LATERAL aclexplode(c.relacl) acl
     WHERE n.nspname = 'public'
       AND c.relname = 'hb2_opportunities'
       AND c.relkind = 'r'
       AND acl.grantee = (
           SELECT oid FROM pg_roles WHERE rolname = 'service_role'
       );

    IF v_service_privileges <> 8 THEN
        RAISE EXCEPTION
            'Expected 8 service_role grant entries on '
            'hb2_opportunities; found %', v_service_privileges;
    END IF;

    -- REVIEW-004 must not have touched the send cap.
    SELECT value
      INTO v_cap
      FROM public.hb2_settings
     WHERE key = 'global_daily_send_cap';

    IF v_cap IS DISTINCT FROM '0'::jsonb THEN
        RAISE EXCEPTION
            'Expected global_daily_send_cap = 0; found %', v_cap;
    END IF;

    RAISE NOTICE
        'PASS: logo_url column, index decision, 17 tables, '
        '5 functions, RLS, no policies, grant matrix, cap zero';
END;
$$;

-- ============================================================
-- B. PUBLIC ASSETS BUCKET
-- Asserted, not created: the forward migration must already
-- have inserted the row. Exact settings, including the MIME
-- array with no SVG. If the bucket pre-existed with different
-- settings, the forward ON CONFLICT DO NOTHING kept them and
-- this section is where that surfaces.
-- ============================================================

DO $$
DECLARE
    v_bucket record;
BEGIN
    SELECT id, name, public, file_size_limit, allowed_mime_types
      INTO v_bucket
      FROM storage.buckets
     WHERE id = 'hb2-public-assets';

    IF NOT FOUND THEN
        RAISE EXCEPTION
            'Bucket hb2-public-assets not found; run the '
            'REVIEW-004 forward migration before these tests';
    END IF;

    IF v_bucket.name <> 'hb2-public-assets' THEN
        RAISE EXCEPTION
            'Expected bucket name hb2-public-assets; found %',
            v_bucket.name;
    END IF;

    IF v_bucket.public IS DISTINCT FROM true THEN
        RAISE EXCEPTION
            'Expected hb2-public-assets public = true; found %',
            v_bucket.public;
    END IF;

    IF v_bucket.file_size_limit IS DISTINCT FROM 2097152 THEN
        RAISE EXCEPTION
            'Expected hb2-public-assets file_size_limit = 2097152; '
            'found %', v_bucket.file_size_limit;
    END IF;

    IF v_bucket.allowed_mime_types IS DISTINCT FROM
        ARRAY['image/png', 'image/jpeg', 'image/webp']::text[] THEN
        RAISE EXCEPTION
            'Expected hb2-public-assets allowed_mime_types = '
            '{image/png,image/jpeg,image/webp}; found %',
            v_bucket.allowed_mime_types;
    END IF;

    -- Spelled out separately so the SVG exclusion can never
    -- pass by accident inside the exact-array check above.
    IF 'image/svg+xml' = ANY (v_bucket.allowed_mime_types) THEN
        RAISE EXCEPTION
            'image/svg+xml must not be allowed in hb2-public-assets';
    END IF;

    RAISE NOTICE
        'PASS: hb2-public-assets public, 2097152 limit, '
        'raster MIME types only, no SVG';
END;
$$;

-- ============================================================
-- C. LOGO_URL CHECK BEHAVIOR
-- Synthetic source and opportunities, rolled back with the
-- transaction. NULL and https accepted, including exactly
-- 2048 characters; http, uppercase scheme, data: and 2049
-- characters rejected by the check constraint.
-- ============================================================

DO $$
DECLARE
    v_source_id uuid;
BEGIN
    INSERT INTO public.hb2_sources (name, source_type)
    VALUES ('hb2-review004-synthetic', 'manual')
    RETURNING id INTO v_source_id;

    -- NULL logo_url accepted (also the pre-REVIEW-004 shape).
    INSERT INTO public.hb2_opportunities (
        source_id, title, organization, category, source_url,
        logo_url
    ) VALUES (
        v_source_id, 'REVIEW-004 synthetic null logo',
        'Synthetic Organisation', 'job',
        'https://example.invalid/review004/null-logo',
        NULL
    );

    -- Ordinary https logo_url accepted.
    INSERT INTO public.hb2_opportunities (
        source_id, title, organization, category, source_url,
        logo_url
    ) VALUES (
        v_source_id, 'REVIEW-004 synthetic https logo',
        'Synthetic Organisation', 'job',
        'https://example.invalid/review004/https-logo',
        'https://example.invalid/review004/logo.png'
    );

    -- Exactly 2048 characters accepted:
    -- 'https://example.invalid/' is 24 characters, plus 2024.
    INSERT INTO public.hb2_opportunities (
        source_id, title, organization, category, source_url,
        logo_url
    ) VALUES (
        v_source_id, 'REVIEW-004 synthetic max-length logo',
        'Synthetic Organisation', 'job',
        'https://example.invalid/review004/max-logo',
        'https://example.invalid/' || repeat('a', 2024)
    );

    BEGIN
        INSERT INTO public.hb2_opportunities (
            source_id, title, organization, category, source_url,
            logo_url
        ) VALUES (
            v_source_id, 'REVIEW-004 synthetic http logo',
            'Synthetic Organisation', 'job',
            'https://example.invalid/review004/http-logo',
            'http://example.invalid/review004/logo.png'
        );
        RAISE EXCEPTION 'http:// logo_url was accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;

    BEGIN
        INSERT INTO public.hb2_opportunities (
            source_id, title, organization, category, source_url,
            logo_url
        ) VALUES (
            v_source_id, 'REVIEW-004 synthetic uppercase logo',
            'Synthetic Organisation', 'job',
            'https://example.invalid/review004/uppercase-logo',
            'HTTPS://example.invalid/review004/logo.png'
        );
        RAISE EXCEPTION 'Uppercase-scheme logo_url was accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;

    BEGIN
        INSERT INTO public.hb2_opportunities (
            source_id, title, organization, category, source_url,
            logo_url
        ) VALUES (
            v_source_id, 'REVIEW-004 synthetic data logo',
            'Synthetic Organisation', 'job',
            'https://example.invalid/review004/data-logo',
            'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4='
        );
        RAISE EXCEPTION 'data: logo_url was accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;

    BEGIN
        -- 2049 characters: one over the cap.
        INSERT INTO public.hb2_opportunities (
            source_id, title, organization, category, source_url,
            logo_url
        ) VALUES (
            v_source_id, 'REVIEW-004 synthetic overlong logo',
            'Synthetic Organisation', 'job',
            'https://example.invalid/review004/overlong-logo',
            'https://example.invalid/' || repeat('a', 2025)
        );
        RAISE EXCEPTION 'Overlong logo_url was accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;

    RAISE NOTICE
        'PASS: logo_url accepts NULL and https up to 2048 chars, '
        'rejects http, uppercase scheme, data: and 2049 chars';
END;
$$;

ROLLBACK;
