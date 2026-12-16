-- ============================================================
-- HONEYBADGER Phase 1 (HB2) — Password login tests
-- Version: HB2-REVIEW-009
--
-- Execution order: REVIEW-002..008 live, then the
-- REVIEW-009 forward migration reviewed, approved and
-- executed, then these tests. Run before the forward
-- migration, the catalog assertions fail — expected.
--
-- Synthetic records only (example.invalid), inside one
-- transaction that ends in ROLLBACK. Every assertion
-- raises on failure and RAISE NOTICE on pass, in the
-- REVIEW-002..008 test style. Nothing here sends
-- email; the send cap is asserted at 0.
-- ============================================================

BEGIN;

-- ============================================================
-- A. CATALOG CHECKS
-- Still 25 HB2 tables and 5 functions; password
-- columns present on both tables; purpose defaults
-- are the set-password values; no live old-purpose
-- token survives; cap still 0.
-- ============================================================

DO $$
DECLARE
    v_table_count integer;
    v_function_count integer;
    v_column_count integer;
    v_live_old integer;
    v_cap jsonb;
BEGIN
    SELECT count(*) INTO v_table_count
      FROM information_schema.tables
     WHERE table_schema = 'public'
       AND table_type = 'BASE TABLE'
       AND table_name LIKE 'hb2\_%' ESCAPE '\';
    IF v_table_count <> 25 THEN
        RAISE EXCEPTION 'Expected 25 HB2 tables; found %', v_table_count;
    END IF;

    SELECT count(*) INTO v_function_count
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public'
       AND p.proname LIKE 'hb2\_%' ESCAPE '\';
    IF v_function_count <> 5 THEN
        RAISE EXCEPTION 'Expected 5 HB2 functions; found %', v_function_count;
    END IF;

    SELECT count(*) INTO v_column_count
      FROM information_schema.columns
     WHERE table_schema = 'public'
       AND table_name IN ('hb2_applicants', 'hb2_admin_allowlist')
       AND column_name IN
           ('password_hash', 'password_salt', 'password_updated_at');
    IF v_column_count <> 6 THEN
        RAISE EXCEPTION
            'Expected 6 password columns; found %', v_column_count;
    END IF;

    SELECT count(*) INTO v_live_old
      FROM public.hb2_login_tokens
     WHERE purpose <> 'set_password'
        OR (consumed_at IS NULL AND invalidated_at IS NULL
            AND purpose <> 'set_password');
    IF v_live_old <> 0 THEN
        RAISE EXCEPTION 'Old-purpose applicant tokens remain: %', v_live_old;
    END IF;

    SELECT count(*) INTO v_live_old
      FROM public.hb2_admin_login_tokens
     WHERE purpose <> 'admin_set_password';
    IF v_live_old <> 0 THEN
        RAISE EXCEPTION 'Old-purpose admin tokens remain: %', v_live_old;
    END IF;

    SELECT value INTO v_cap
      FROM public.hb2_settings
     WHERE key = 'global_daily_send_cap';
    IF v_cap IS DISTINCT FROM '0'::jsonb THEN
        RAISE EXCEPTION 'Global send cap is not 0: %', v_cap;
    END IF;

    RAISE NOTICE 'PASS: catalog (25 tables, 5 functions, 6 password columns, purposes retired, cap 0)';
END;
$$;

-- ============================================================
-- B. PASSWORD COLUMN SHAPE
-- All-absent and well-formed all-present accepted;
-- plaintext, partial and malformed credentials
-- rejected on both tables.
-- ============================================================

DO $$
DECLARE
    v_applicant uuid;
    v_admin uuid;
    v_hash text := 'pbkdf2-sha256$210000$' || repeat('a', 64);
    v_salt text := repeat('b', 32);
BEGIN
    INSERT INTO public.hb2_applicants (email_normalized, full_name)
    VALUES ('review009@example.invalid', 'Review 009 Synthetic')
    RETURNING id INTO v_applicant;

    UPDATE public.hb2_applicants
       SET password_hash = v_hash,
           password_salt = v_salt,
           password_updated_at = now()
     WHERE id = v_applicant;

    BEGIN
        UPDATE public.hb2_applicants
           SET password_hash = 'plaintext-password'
         WHERE id = v_applicant;
        RAISE EXCEPTION 'Plaintext password_hash was accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;

    BEGIN
        UPDATE public.hb2_applicants
           SET password_salt = NULL
         WHERE id = v_applicant;
        RAISE EXCEPTION 'Partial credential (salt null) was accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;

    BEGIN
        UPDATE public.hb2_applicants
           SET password_salt = 'not-hex'
         WHERE id = v_applicant;
        RAISE EXCEPTION 'Malformed password_salt was accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;

    INSERT INTO public.hb2_admin_allowlist (email_normalized, is_active)
    VALUES ('review009-admin@example.invalid', true)
    RETURNING id INTO v_admin;

    UPDATE public.hb2_admin_allowlist
       SET password_hash = v_hash,
           password_salt = v_salt,
           password_updated_at = now()
     WHERE id = v_admin;

    BEGIN
        UPDATE public.hb2_admin_allowlist
           SET password_updated_at = NULL
         WHERE id = v_admin;
        RAISE EXCEPTION 'Partial admin credential was accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;

    RAISE NOTICE 'PASS: password column shape (both tables)';
END;
$$;

-- ============================================================
-- C. PURPOSE VOCABULARY + CONSUMPTION
-- Old purposes rejected at insert; set-password
-- tokens consume exactly once; expired tokens do
-- not consume; inactive admin token is not burned.
-- ============================================================

DO $$
DECLARE
    v_applicant uuid;
    v_result uuid;
    v_admin_result text;
    v_hash text := repeat('c', 64);
    v_admin_hash text := repeat('d', 64);
    v_expired_hash text := repeat('e', 64);
BEGIN
    SELECT id INTO v_applicant
      FROM public.hb2_applicants
     WHERE email_normalized = 'review009@example.invalid';

    BEGIN
        INSERT INTO public.hb2_login_tokens
            (applicant_id, token_hash, purpose)
        VALUES (v_applicant, repeat('f', 64), 'sign_in');
        RAISE EXCEPTION 'Old sign_in purpose was accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;

    BEGIN
        INSERT INTO public.hb2_admin_login_tokens
            (email_normalized, token_hash, purpose)
        VALUES ('review009-admin@example.invalid',
                repeat('1', 64), 'admin_sign_in');
        RAISE EXCEPTION 'Old admin_sign_in purpose was accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;

    INSERT INTO public.hb2_login_tokens
        (applicant_id, token_hash, purpose)
    VALUES (v_applicant, v_hash, 'set_password');

    v_result := public.hb2_consume_login_token(v_hash);
    IF v_result IS DISTINCT FROM v_applicant THEN
        RAISE EXCEPTION 'Set-password token did not consume';
    END IF;

    v_result := public.hb2_consume_login_token(v_hash);
    IF v_result IS NOT NULL THEN
        RAISE EXCEPTION 'Set-password token consumed twice';
    END IF;

    INSERT INTO public.hb2_login_tokens
        (applicant_id, token_hash, purpose, created_at, expires_at)
    VALUES (v_applicant, v_expired_hash, 'set_password',
            now() - interval '20 minutes',
            now() - interval '10 minutes');

    v_result := public.hb2_consume_login_token(v_expired_hash);
    IF v_result IS NOT NULL THEN
        RAISE EXCEPTION 'Expired set-password token consumed';
    END IF;

    INSERT INTO public.hb2_admin_login_tokens
        (email_normalized, token_hash, purpose)
    VALUES ('review009-admin@example.invalid',
            v_admin_hash, 'admin_set_password');

    UPDATE public.hb2_admin_allowlist
       SET is_active = false
     WHERE email_normalized = 'review009-admin@example.invalid';

    v_admin_result :=
        public.hb2_consume_admin_login_token(v_admin_hash);
    IF v_admin_result IS NOT NULL THEN
        RAISE EXCEPTION 'Inactive admin token consumed';
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.hb2_admin_login_tokens
         WHERE token_hash = v_admin_hash
           AND consumed_at IS NOT NULL
    ) THEN
        RAISE EXCEPTION 'Inactive admin token was burned';
    END IF;

    UPDATE public.hb2_admin_allowlist
       SET is_active = true
     WHERE email_normalized = 'review009-admin@example.invalid';

    v_admin_result :=
        public.hb2_consume_admin_login_token(v_admin_hash);
    IF v_admin_result IS DISTINCT FROM
       'review009-admin@example.invalid' THEN
        RAISE EXCEPTION 'Admin set-password token did not consume';
    END IF;

    RAISE NOTICE 'PASS: purpose vocabulary + single-use consumption';
END;
$$;

ROLLBACK;
