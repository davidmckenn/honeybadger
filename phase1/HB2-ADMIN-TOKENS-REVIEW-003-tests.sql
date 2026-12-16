-- ============================================================
-- HONEYBADGER Phase 1 (HB2) — Admin login tokens behavior tests
-- Version: HB2-ADMIN-TOKENS-REVIEW-003
-- Specification: HB2-PHASE1-SPEC-001 (incl. 2026-12-13 addendum);
-- user decision 2026-12-13: admin sign-in uses a token table.
--
-- Run only after the REVIEW-003 forward migration has been
-- reviewed, approved and executed (REVIEW-002 and its seed must
-- already be live). Synthetic records only, inside one
-- transaction that ends in ROLLBACK. Every assertion raises on
-- failure and RAISE NOTICE on pass.
-- ============================================================

BEGIN;

-- ============================================================
-- A. CATALOG CHECKS
-- ============================================================

DO $$
DECLARE
    v_table_count integer;
    v_function_count integer;
    v_rls_count integer;
    v_policy_count integer;
    v_bad_privileges integer;
    v_service_privileges integer;
    v_cap jsonb;
BEGIN
    -- REVIEW-002 created 16 HB2 tables; REVIEW-003 adds exactly one.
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

    SELECT count(*)
      INTO v_rls_count
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public'
       AND c.relname = 'hb2_admin_login_tokens'
       AND c.relkind = 'r'
       AND c.relrowsecurity;

    IF v_rls_count <> 1 THEN
        RAISE EXCEPTION 'Expected RLS on hb2_admin_login_tokens';
    END IF;

    SELECT count(*)
      INTO v_policy_count
      FROM pg_policies
     WHERE schemaname = 'public'
       AND tablename = 'hb2_admin_login_tokens';

    IF v_policy_count <> 0 THEN
        RAISE EXCEPTION
            'Expected no RLS policies on hb2_admin_login_tokens; found %',
            v_policy_count;
    END IF;

    -- Browser roles (PUBLIC, anon, authenticated) hold no privileges
    -- on the token table. Read from relacl directly, as REVIEW-002.
    SELECT count(*)
      INTO v_bad_privileges
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      CROSS JOIN LATERAL aclexplode(c.relacl) acl
     WHERE n.nspname = 'public'
       AND c.relname = 'hb2_admin_login_tokens'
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
            'Unexpected browser-role grants on hb2_admin_login_tokens: %',
            v_bad_privileges;
    END IF;

    -- service_role holds exactly GRANT ALL on the one table.
    -- PostgreSQL 17 GRANT ALL is 8 table privileges (incl. MAINTAIN).
    SELECT count(*)
      INTO v_service_privileges
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      CROSS JOIN LATERAL aclexplode(c.relacl) acl
     WHERE n.nspname = 'public'
       AND c.relname = 'hb2_admin_login_tokens'
       AND c.relkind = 'r'
       AND acl.grantee = (
           SELECT oid FROM pg_roles WHERE rolname = 'service_role'
       );

    IF v_service_privileges <> 8 THEN
        RAISE EXCEPTION
            'Expected 8 service_role grant entries; found %',
            v_service_privileges;
    END IF;

    -- Browser roles hold no EXECUTE on the consume or cleanup
    -- functions. proacl defaults to EXECUTE for PUBLIC when NULL,
    -- hence the coalesce.
    SELECT count(*)
      INTO v_bad_privileges
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
      CROSS JOIN LATERAL aclexplode(
          coalesce(p.proacl, acldefault('f', p.proowner))
      ) acl
     WHERE n.nspname = 'public'
       AND p.proname IN (
           'hb2_consume_admin_login_token',
           'hb2_cleanup_expired_artifacts'
       )
       AND acl.privilege_type = 'EXECUTE'
       AND (
           acl.grantee = 0
           OR acl.grantee IN (
               SELECT oid FROM pg_roles
                WHERE rolname IN ('anon', 'authenticated')
           )
       );

    IF v_bad_privileges <> 0 THEN
        RAISE EXCEPTION
            'Unexpected browser-role function EXECUTE grants: %',
            v_bad_privileges;
    END IF;

    -- service_role holds EXECUTE on both functions (the cleanup
    -- re-assertion in REVIEW-003 must not have widened or lost it).
    SELECT count(*)
      INTO v_service_privileges
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
      CROSS JOIN LATERAL aclexplode(
          coalesce(p.proacl, acldefault('f', p.proowner))
      ) acl
     WHERE n.nspname = 'public'
       AND p.proname IN (
           'hb2_consume_admin_login_token',
           'hb2_cleanup_expired_artifacts'
       )
       AND acl.privilege_type = 'EXECUTE'
       AND acl.grantee = (
           SELECT oid FROM pg_roles WHERE rolname = 'service_role'
       );

    IF v_service_privileges <> 2 THEN
        RAISE EXCEPTION
            'Expected 2 service_role function EXECUTE grants; found %',
            v_service_privileges;
    END IF;

    -- REVIEW-003 must not have touched the send cap.
    SELECT value
      INTO v_cap
      FROM public.hb2_settings
     WHERE key = 'global_daily_send_cap';

    IF v_cap IS DISTINCT FROM '0'::jsonb THEN
        RAISE EXCEPTION
            'Expected global_daily_send_cap = 0; found %', v_cap;
    END IF;

    RAISE NOTICE
        'PASS: 17 tables, 5 functions, RLS, no policies, grant matrix, cap zero';
END;
$$;

-- ============================================================
-- B. CONSUME BEHAVIOR
-- Synthetic admins only; the real allowlist row is not touched.
-- ============================================================

INSERT INTO public.hb2_admin_allowlist (email_normalized, is_active, created_by)
VALUES
    ('review003-active@example.invalid', true, 'review-003-tests'),
    ('review003-inactive@example.invalid', false, 'review-003-tests');

DO $$
DECLARE
    v_email text;
    v_consumed_at timestamptz;
BEGIN
    -- Happy path: issue (hash only) and consume returns the email.
    INSERT INTO public.hb2_admin_login_tokens (email_normalized, token_hash)
    VALUES ('review003-active@example.invalid', repeat('a', 64));

    v_email := public.hb2_consume_admin_login_token(repeat('a', 64));
    IF v_email IS DISTINCT FROM 'review003-active@example.invalid' THEN
        RAISE EXCEPTION 'Consume happy path returned %', v_email;
    END IF;

    SELECT consumed_at INTO v_consumed_at
      FROM public.hb2_admin_login_tokens
     WHERE token_hash = repeat('a', 64);
    IF v_consumed_at IS NULL THEN
        RAISE EXCEPTION 'Consumed token has no consumed_at';
    END IF;

    -- Single-use: the same link a second time returns NULL.
    v_email := public.hb2_consume_admin_login_token(repeat('a', 64));
    IF v_email IS NOT NULL THEN
        RAISE EXCEPTION 'Reused token returned %', v_email;
    END IF;

    -- Unknown hash returns NULL.
    v_email := public.hb2_consume_admin_login_token(repeat('b', 64));
    IF v_email IS NOT NULL THEN
        RAISE EXCEPTION 'Unknown token returned %', v_email;
    END IF;

    -- Expired token returns NULL and stays unconsumed.
    INSERT INTO public.hb2_admin_login_tokens (
        email_normalized, token_hash, created_at, expires_at
    ) VALUES (
        'review003-active@example.invalid', repeat('c', 64),
        now() - interval '11 minutes', now() - interval '1 minute'
    );
    v_email := public.hb2_consume_admin_login_token(repeat('c', 64));
    IF v_email IS NOT NULL THEN
        RAISE EXCEPTION 'Expired token returned %', v_email;
    END IF;

    -- Invalidated token returns NULL.
    INSERT INTO public.hb2_admin_login_tokens (
        email_normalized, token_hash, invalidated_at
    ) VALUES (
        'review003-active@example.invalid', repeat('d', 64), now()
    );
    v_email := public.hb2_consume_admin_login_token(repeat('d', 64));
    IF v_email IS NOT NULL THEN
        RAISE EXCEPTION 'Invalidated token returned %', v_email;
    END IF;

    RAISE NOTICE 'PASS: consume happy path, single-use, unknown, expired, invalidated';
END;
$$;

DO $$
DECLARE
    v_email text;
    v_consumed_at timestamptz;
BEGIN
    -- Inactive admin: consume returns NULL and does not burn the
    -- token (allowlist check is inside the function).
    INSERT INTO public.hb2_admin_login_tokens (email_normalized, token_hash)
    VALUES ('review003-inactive@example.invalid', repeat('e', 64));

    v_email := public.hb2_consume_admin_login_token(repeat('e', 64));
    IF v_email IS NOT NULL THEN
        RAISE EXCEPTION 'Inactive-admin token returned %', v_email;
    END IF;

    SELECT consumed_at INTO v_consumed_at
      FROM public.hb2_admin_login_tokens
     WHERE token_hash = repeat('e', 64);
    IF v_consumed_at IS NOT NULL THEN
        RAISE EXCEPTION 'Inactive-admin token was burned';
    END IF;

    -- Reactivated inside the window: the same link now works.
    UPDATE public.hb2_admin_allowlist
       SET is_active = true
     WHERE email_normalized = 'review003-inactive@example.invalid';

    v_email := public.hb2_consume_admin_login_token(repeat('e', 64));
    IF v_email IS DISTINCT FROM 'review003-inactive@example.invalid' THEN
        RAISE EXCEPTION 'Reactivated-admin token returned %', v_email;
    END IF;

    -- Email with no allowlist row at all: NULL, not consumed.
    INSERT INTO public.hb2_admin_login_tokens (email_normalized, token_hash)
    VALUES ('review003-unknown@example.invalid', repeat('f', 64));

    v_email := public.hb2_consume_admin_login_token(repeat('f', 64));
    IF v_email IS NOT NULL THEN
        RAISE EXCEPTION 'Unknown-admin token returned %', v_email;
    END IF;

    SELECT consumed_at INTO v_consumed_at
      FROM public.hb2_admin_login_tokens
     WHERE token_hash = repeat('f', 64);
    IF v_consumed_at IS NOT NULL THEN
        RAISE EXCEPTION 'Unknown-admin token was burned';
    END IF;

    RAISE NOTICE 'PASS: inactive/unknown admin rejected without burning the token';
END;
$$;

DO $$
DECLARE
    v_live integer;
    v_email text;
BEGIN
    -- Reissue invalidation, using the Worker's update shape: every
    -- older live token for the email is invalidated before the new
    -- one is inserted, so only the newest link can ever work.
    INSERT INTO public.hb2_admin_login_tokens (email_normalized, token_hash)
    VALUES
        ('review003-active@example.invalid', repeat('1', 64)),
        ('review003-active@example.invalid', repeat('2', 64));

    UPDATE public.hb2_admin_login_tokens
       SET invalidated_at = now()
     WHERE email_normalized = 'review003-active@example.invalid'
       AND consumed_at IS NULL
       AND invalidated_at IS NULL;

    INSERT INTO public.hb2_admin_login_tokens (email_normalized, token_hash)
    VALUES ('review003-active@example.invalid', repeat('3', 64));

    SELECT count(*) INTO v_live
      FROM public.hb2_admin_login_tokens
     WHERE email_normalized = 'review003-active@example.invalid'
       AND consumed_at IS NULL
       AND invalidated_at IS NULL
       AND expires_at > now();
    IF v_live <> 1 THEN
        RAISE EXCEPTION 'Expected exactly 1 live token after reissue; found %',
            v_live;
    END IF;

    v_email := public.hb2_consume_admin_login_token(repeat('1', 64));
    IF v_email IS NOT NULL THEN
        RAISE EXCEPTION 'Superseded token returned %', v_email;
    END IF;

    v_email := public.hb2_consume_admin_login_token(repeat('3', 64));
    IF v_email IS DISTINCT FROM 'review003-active@example.invalid' THEN
        RAISE EXCEPTION 'Newest token returned %', v_email;
    END IF;

    RAISE NOTICE 'PASS: reissue invalidates older live tokens';
END;
$$;

-- ============================================================
-- C. CONSTRAINT REJECTION
-- Each insert must fail; success of any one fails the script.
-- ============================================================

DO $$
BEGIN
    BEGIN
        INSERT INTO public.hb2_admin_login_tokens (
            email_normalized, token_hash, purpose
        ) VALUES (
            'review003-active@example.invalid', repeat('4', 64), 'sign_in'
        );
        RAISE EXCEPTION 'Wrong purpose was accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;

    BEGIN
        INSERT INTO public.hb2_admin_login_tokens (email_normalized, token_hash)
        VALUES ('review003-active@example.invalid', repeat('x', 64));
        RAISE EXCEPTION 'Non-hex token hash was accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;

    BEGIN
        INSERT INTO public.hb2_admin_login_tokens (email_normalized, token_hash)
        VALUES ('review003-active@example.invalid', repeat('A', 64));
        RAISE EXCEPTION 'Uppercase token hash was accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;

    BEGIN
        INSERT INTO public.hb2_admin_login_tokens (email_normalized, token_hash)
        VALUES ('review003-active@example.invalid', repeat('a', 63));
        RAISE EXCEPTION 'Short token hash was accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;

    BEGIN
        INSERT INTO public.hb2_admin_login_tokens (email_normalized, token_hash)
        VALUES ('REVIEW003-ACTIVE@example.invalid', repeat('5', 64));
        RAISE EXCEPTION 'Uppercase email was accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;

    BEGIN
        INSERT INTO public.hb2_admin_login_tokens (email_normalized, token_hash)
        VALUES ('not-an-email', repeat('6', 64));
        RAISE EXCEPTION 'Email without @ was accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;

    BEGIN
        INSERT INTO public.hb2_admin_login_tokens (email_normalized, token_hash)
        VALUES (repeat('a', 245) || '@example.invalid', repeat('7', 64));
        RAISE EXCEPTION 'Over-length email was accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;

    BEGIN
        INSERT INTO public.hb2_admin_login_tokens (
            email_normalized, token_hash, consumed_at, invalidated_at
        ) VALUES (
            'review003-active@example.invalid', repeat('8', 64), now(), now()
        );
        RAISE EXCEPTION 'Consumed-and-invalidated token was accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;

    BEGIN
        INSERT INTO public.hb2_admin_login_tokens (
            email_normalized, token_hash, created_at, expires_at
        ) VALUES (
            'review003-active@example.invalid', repeat('9', 64),
            now(), now()
        );
        RAISE EXCEPTION 'Non-positive token lifetime was accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;

    BEGIN
        INSERT INTO public.hb2_admin_login_tokens (
            email_normalized, token_hash, requested_ip_hash
        ) VALUES (
            'review003-active@example.invalid', repeat('0', 64), 'not-a-hash'
        );
        RAISE EXCEPTION 'Non-hex requested_ip_hash was accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;

    BEGIN
        -- repeat('a', 64) already exists from Section B.
        INSERT INTO public.hb2_admin_login_tokens (email_normalized, token_hash)
        VALUES ('review003-active@example.invalid', repeat('a', 64));
        RAISE EXCEPTION 'Duplicate token hash was accepted';
    EXCEPTION WHEN unique_violation THEN NULL;
    END;

    RAISE NOTICE 'PASS: purpose, hash, email, lifecycle, expiry and unique checks';
END;
$$;

-- ============================================================
-- D. CLEANUP COMPATIBILITY
-- The extended cleanup prunes admin tokens expired more than
-- 7 days ago and keeps recent ones. The returned total also
-- counts other artifact tables, so assert on the rows, not the
-- exact total. Everything here rolls back.
-- ============================================================

DO $$
DECLARE
    v_old integer;
    v_recent integer;
    v_affected integer;
BEGIN
    INSERT INTO public.hb2_admin_login_tokens (
        email_normalized, token_hash, created_at, expires_at
    ) VALUES
        (
            'review003-active@example.invalid', repeat('b', 64),
            now() - interval '8 days 10 minutes',
            now() - interval '8 days'
        ),
        (
            'review003-active@example.invalid',
            repeat('c', 63) || 'd',
            now() - interval '1 day 10 minutes',
            now() - interval '1 day'
        );

    v_affected := public.hb2_cleanup_expired_artifacts();
    IF v_affected < 1 THEN
        RAISE EXCEPTION 'Cleanup affected % rows; expected at least 1',
            v_affected;
    END IF;

    SELECT count(*) INTO v_old
      FROM public.hb2_admin_login_tokens
     WHERE token_hash = repeat('b', 64);
    IF v_old <> 0 THEN
        RAISE EXCEPTION 'Admin token expired 8 days ago survived cleanup';
    END IF;

    SELECT count(*) INTO v_recent
      FROM public.hb2_admin_login_tokens
     WHERE token_hash = repeat('c', 63) || 'd';
    IF v_recent <> 1 THEN
        RAISE EXCEPTION 'Admin token expired 1 day ago was pruned early';
    END IF;

    RAISE NOTICE 'PASS: cleanup prunes admin tokens on 7-day retention';
END;
$$;

ROLLBACK;
