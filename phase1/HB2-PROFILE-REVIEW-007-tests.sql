-- ============================================================
-- HONEYBADGER Phase 1 (HB2) — Profiles / no AI admins tests
-- Version: HB2-PROFILE-REVIEW-007
--
-- Execution order: REVIEW-002..006 live, then the
-- REVIEW-007 forward migration reviewed, approved and
-- executed, then these tests. The forward migration is
-- assumed already applied: these tests assert the AI
-- admin tables are gone, the profile columns exist and
-- the job vocabulary no longer accepts 'agent_task';
-- they do not create or drop any of them. Run before
-- the forward migration, the catalog assertions fail —
-- that is expected, not a test bug.
--
-- Synthetic records only (example.invalid), inside one
-- transaction that ends in ROLLBACK. Every assertion
-- raises on failure and RAISE NOTICE on pass, in the
-- REVIEW-002..006 test style. Nothing here sends email
-- or publishes anything; the send cap is asserted at 0.
-- ============================================================

BEGIN;

-- ============================================================
-- A. CATALOG CHECKS
-- 22 HB2 tables (24 - 2), still 5 functions;
-- hb2_ai_admins and hb2_agent_actions absent (tables and
-- their indexes); profile columns present with the right
-- types, nullability and defaults; the three named
-- profile CHECK constraints present; the job_type check
-- no longer mentions 'agent_task'; RLS unchanged on the
-- new-column tables and hb2_jobs, zero policies, zero
-- browser-role grants; the send cap is still 0.
-- ============================================================

DO $$
DECLARE
    v_table_count integer;
    v_function_count integer;
    v_rls_count integer;
    v_policy_count integer;
    v_bad_privileges integer;
    v_column_count integer;
    v_constraint_count integer;
    v_index_count integer;
    v_cap jsonb;
BEGIN
    SELECT count(*)
      INTO v_table_count
      FROM information_schema.tables
     WHERE table_schema = 'public'
       AND table_type = 'BASE TABLE'
       AND table_name LIKE 'hb2\_%' ESCAPE '\';

    IF v_table_count <> 22 THEN
        RAISE EXCEPTION
            'Expected 22 HB2 tables; found %', v_table_count;
    END IF;

    SELECT count(*)
      INTO v_table_count
      FROM information_schema.tables
     WHERE table_schema = 'public'
       AND table_type = 'BASE TABLE'
       AND table_name IN ('hb2_ai_admins', 'hb2_agent_actions');

    IF v_table_count <> 0 THEN
        RAISE EXCEPTION
            'AI admin tables still present; found %',
            v_table_count;
    END IF;

    SELECT count(*)
      INTO v_index_count
      FROM pg_indexes
     WHERE schemaname = 'public'
       AND indexname IN (
           'hb2_ai_admins_active_task_unique_idx',
           'hb2_ai_admins_status_task_idx',
           'hb2_agent_actions_admin_created_idx',
           'hb2_agent_actions_created_idx'
       );

    IF v_index_count <> 0 THEN
        RAISE EXCEPTION
            'AI admin indexes still present; found %',
            v_index_count;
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

    -- Profile columns: avatar_url / display_name nullable
    -- text with no default, on both account tables.
    SELECT count(*)
      INTO v_column_count
      FROM information_schema.columns
     WHERE table_schema = 'public'
       AND data_type = 'text'
       AND is_nullable = 'YES'
       AND column_default IS NULL
       AND (table_name, column_name) IN (
           ('hb2_applicants', 'avatar_url'),
           ('hb2_admin_allowlist', 'display_name'),
           ('hb2_admin_allowlist', 'avatar_url')
       );

    IF v_column_count <> 3 THEN
        RAISE EXCEPTION
            'Expected 3 nullable profile text columns; '
            'found %', v_column_count;
    END IF;

    -- use_email_photo: boolean, NOT NULL, DEFAULT true,
    -- on both account tables.
    SELECT count(*)
      INTO v_column_count
      FROM information_schema.columns
     WHERE table_schema = 'public'
       AND column_name = 'use_email_photo'
       AND table_name IN (
           'hb2_applicants', 'hb2_admin_allowlist'
       )
       AND data_type = 'boolean'
       AND is_nullable = 'NO'
       AND column_default LIKE 'true%';

    IF v_column_count <> 2 THEN
        RAISE EXCEPTION
            'use_email_photo must be boolean NOT NULL '
            'DEFAULT true on both tables; found %',
            v_column_count;
    END IF;

    SELECT count(*)
      INTO v_constraint_count
      FROM pg_constraint c
      JOIN pg_class t ON t.oid = c.conrelid
      JOIN pg_namespace n ON n.oid = t.relnamespace
     WHERE n.nspname = 'public'
       AND c.contype = 'c'
       AND c.conname IN (
           'hb2_applicants_avatar_url_check',
           'hb2_admin_allowlist_display_name_check',
           'hb2_admin_allowlist_avatar_url_check'
       );

    IF v_constraint_count <> 3 THEN
        RAISE EXCEPTION
            'Expected 3 named profile CHECK constraints; '
            'found %', v_constraint_count;
    END IF;

    -- The restored job_type check must not accept
    -- 'agent_task' (behavior is asserted in section B;
    -- this catches a definition that still lists it).
    SELECT count(*)
      INTO v_constraint_count
      FROM pg_constraint c
      JOIN pg_class t ON t.oid = c.conrelid
      JOIN pg_namespace n ON n.oid = t.relnamespace
     WHERE n.nspname = 'public'
       AND t.relname = 'hb2_jobs'
       AND c.conname = 'hb2_jobs_job_type_check'
       AND pg_get_constraintdef(c.oid) LIKE '%agent_task%';

    IF v_constraint_count <> 0 THEN
        RAISE EXCEPTION
            'hb2_jobs_job_type_check still lists agent_task';
    END IF;

    -- RLS unchanged on the tables this migration touched.
    SELECT count(*)
      INTO v_rls_count
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public'
       AND c.relname IN (
           'hb2_applicants', 'hb2_admin_allowlist', 'hb2_jobs'
       )
       AND c.relkind = 'r'
       AND c.relrowsecurity;

    IF v_rls_count <> 3 THEN
        RAISE EXCEPTION
            'Expected RLS on hb2_applicants, '
            'hb2_admin_allowlist and hb2_jobs; found %',
            v_rls_count;
    END IF;

    SELECT count(*)
      INTO v_policy_count
      FROM pg_policies
     WHERE schemaname = 'public'
       AND tablename IN (
           'hb2_applicants', 'hb2_admin_allowlist', 'hb2_jobs'
       );

    IF v_policy_count <> 0 THEN
        RAISE EXCEPTION
            'Expected zero policies on REVIEW-007 tables; '
            'found %', v_policy_count;
    END IF;

    SELECT count(*)
      INTO v_bad_privileges
      FROM information_schema.role_table_grants
     WHERE table_schema = 'public'
       AND table_name IN (
           'hb2_applicants', 'hb2_admin_allowlist', 'hb2_jobs'
       )
       AND grantee IN ('PUBLIC', 'anon', 'authenticated');

    IF v_bad_privileges <> 0 THEN
        RAISE EXCEPTION
            'Browser roles hold % grants on REVIEW-007 '
            'tables; expected 0', v_bad_privileges;
    END IF;

    SELECT value
      INTO v_cap
      FROM public.hb2_settings
     WHERE key = 'global_daily_send_cap';

    IF v_cap IS DISTINCT FROM '0'::jsonb THEN
        RAISE EXCEPTION
            'Global send cap must still be 0; found %', v_cap;
    END IF;

    RAISE NOTICE
        'PASS: catalog — 22 tables, AI admin tables and '
        'indexes absent, 5 functions, profile columns and '
        'named checks, job check without agent_task, RLS, '
        'no policies or browser grants, cap 0';
END;
$$;

-- ============================================================
-- B. BEHAVIOR CHECKS
-- Synthetic applicant + admin rows: profile defaults
-- (avatar_url NULL, display_name NULL, use_email_photo
-- true), explicit https avatar accepted, http avatar
-- rejected on both tables, over-length avatar rejected,
-- display_name length bound (120 ok, 121 rejected),
-- use_email_photo opt-out accepted, 'agent_task' job
-- rejected by the restored check, valid job types still
-- accepted.
-- ============================================================

DO $$
DECLARE
    v_applicant_id uuid;
    v_admin_id uuid;
    v_row record;
BEGIN
    INSERT INTO public.hb2_applicants (
        email_normalized, full_name
    ) VALUES (
        'profile-007@example.invalid', 'Synthetic Applicant'
    )
    RETURNING id INTO v_applicant_id;

    INSERT INTO public.hb2_admin_allowlist (email_normalized)
    VALUES ('admin-007@example.invalid')
    RETURNING id INTO v_admin_id;

    SELECT avatar_url, use_email_photo INTO v_row
      FROM public.hb2_applicants
     WHERE id = v_applicant_id;

    IF v_row.avatar_url IS NOT NULL
       OR v_row.use_email_photo IS NOT TRUE THEN
        RAISE EXCEPTION
            'Applicant profile defaults wrong: %', v_row;
    END IF;

    SELECT display_name, avatar_url, use_email_photo INTO v_row
      FROM public.hb2_admin_allowlist
     WHERE id = v_admin_id;

    IF v_row.display_name IS NOT NULL
       OR v_row.avatar_url IS NOT NULL
       OR v_row.use_email_photo IS NOT TRUE THEN
        RAISE EXCEPTION
            'Admin profile defaults wrong: %', v_row;
    END IF;

    -- Explicit https avatar + display name accepted;
    -- email-photo opt-out accepted on both tables.
    UPDATE public.hb2_applicants
       SET avatar_url =
               'https://example.invalid/avatar-007.png',
           use_email_photo = false,
           updated_at = now()
     WHERE id = v_applicant_id;

    UPDATE public.hb2_admin_allowlist
       SET display_name = 'Synthetic Admin',
           avatar_url =
               'https://example.invalid/admin-007.png',
           use_email_photo = false,
           updated_at = now()
     WHERE id = v_admin_id;

    -- http (non-https) avatar rejected on both tables.
    BEGIN
        UPDATE public.hb2_applicants
           SET avatar_url =
                   'http://example.invalid/avatar-007.png'
         WHERE id = v_applicant_id;
        RAISE EXCEPTION 'http applicant avatar_url was accepted';
    EXCEPTION WHEN check_violation THEN
        NULL; -- expected
    END;

    BEGIN
        UPDATE public.hb2_admin_allowlist
           SET avatar_url =
                   'http://example.invalid/admin-007.png'
         WHERE id = v_admin_id;
        RAISE EXCEPTION 'http admin avatar_url was accepted';
    EXCEPTION WHEN check_violation THEN
        NULL; -- expected
    END;

    -- Over-length https avatar rejected (2048 bound).
    BEGIN
        UPDATE public.hb2_applicants
           SET avatar_url =
                   'https://example.invalid/'
                   || repeat('a', 2048)
         WHERE id = v_applicant_id;
        RAISE EXCEPTION
            'Over-length applicant avatar_url was accepted';
    EXCEPTION WHEN check_violation THEN
        NULL; -- expected
    END;

    -- display_name: 120 characters ok, 121 rejected.
    UPDATE public.hb2_admin_allowlist
       SET display_name = repeat('a', 120),
           updated_at = now()
     WHERE id = v_admin_id;

    BEGIN
        UPDATE public.hb2_admin_allowlist
           SET display_name = repeat('a', 121)
         WHERE id = v_admin_id;
        RAISE EXCEPTION
            'Over-length display_name was accepted';
    EXCEPTION WHEN check_violation THEN
        NULL; -- expected
    END;

    -- Clearing back to NULL is accepted (absence is valid).
    UPDATE public.hb2_applicants
       SET avatar_url = NULL, use_email_photo = true,
           updated_at = now()
     WHERE id = v_applicant_id;

    UPDATE public.hb2_admin_allowlist
       SET display_name = NULL, avatar_url = NULL,
           use_email_photo = true, updated_at = now()
     WHERE id = v_admin_id;

    -- agent_task jobs are rejected by the restored check;
    -- REVIEW-005 job types still work.
    BEGIN
        INSERT INTO public.hb2_jobs (job_type, payload)
        VALUES ('agent_task', '{}'::jsonb);
        RAISE EXCEPTION 'agent_task job was accepted';
    EXCEPTION WHEN check_violation THEN
        NULL; -- expected
    END;

    INSERT INTO public.hb2_jobs (job_type, payload)
    VALUES ('discovery_run', '{}'::jsonb);

    INSERT INTO public.hb2_jobs (job_type, payload)
    VALUES ('match_applicant', '{}'::jsonb);

    RAISE NOTICE
        'PASS: profile defaults, https avatar accepted, '
        'http and over-length avatars rejected, '
        'display_name length bound, email-photo opt-out, '
        'agent_task rejected, valid job types accepted';
END;
$$;

ROLLBACK;
