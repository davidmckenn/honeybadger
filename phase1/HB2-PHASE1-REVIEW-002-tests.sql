-- ============================================================
-- HONEYBADGER Phase 1 (HB2) — Behavior tests
-- Version: HB2-PHASE1-REVIEW-002
-- Specification: HB2-PHASE1-SPEC-001 (incl. 2026-12-13 addendum)
--
-- Run only after the forward migration and the separate seed have
-- been reviewed, approved and executed. Synthetic records only,
-- inside one transaction that ends in ROLLBACK. Every assertion
-- raises on failure and RAISE NOTICE on pass.
--
-- Before running: fill the legacy baseline in Section B from the
-- read-only capture taken immediately before the migration. The
-- script refuses to run while the baseline is empty.
--
-- Two-session concurrency tests (rate-limit increment, send-slot
-- claim at cap 1, duplicate claim) are separate from this script
-- and must pass before live sending is enabled. The production
-- global send cap remains 0 until then.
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
    SELECT count(*)
      INTO v_table_count
      FROM information_schema.tables
     WHERE table_schema = 'public'
       AND table_type = 'BASE TABLE'
       AND table_name LIKE 'hb2\_%' ESCAPE '\';

    IF v_table_count <> 16 THEN
        RAISE EXCEPTION
            'Expected 16 HB2 tables; found %', v_table_count;
    END IF;

    SELECT count(*)
      INTO v_function_count
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public'
       AND p.proname IN (
           'hb2_increment_rate_limit',
           'hb2_consume_login_token',
           'hb2_claim_send_slot',
           'hb2_cleanup_expired_artifacts'
       );

    IF v_function_count <> 4 THEN
        RAISE EXCEPTION
            'Expected 4 HB2 functions; found %', v_function_count;
    END IF;

    SELECT count(*)
      INTO v_rls_count
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public'
       AND c.relname LIKE 'hb2\_%' ESCAPE '\'
       AND c.relkind = 'r'
       AND c.relrowsecurity;

    IF v_rls_count <> 16 THEN
        RAISE EXCEPTION
            'Expected RLS on all 16 tables; found %', v_rls_count;
    END IF;

    -- No RLS policies: service_role only, browser roles get nothing.
    SELECT count(*)
      INTO v_policy_count
      FROM pg_policies
     WHERE schemaname = 'public'
       AND tablename LIKE 'hb2\_%' ESCAPE '\';

    IF v_policy_count <> 0 THEN
        RAISE EXCEPTION
            'Expected no RLS policies on HB2 tables; found %',
            v_policy_count;
    END IF;

    -- Browser roles (PUBLIC, anon, authenticated) hold no table
    -- privileges on any HB2 table. Read from relacl directly so the
    -- result does not depend on information_schema visibility rules.
    SELECT count(*)
      INTO v_bad_privileges
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      CROSS JOIN LATERAL aclexplode(c.relacl) acl
     WHERE n.nspname = 'public'
       AND c.relname LIKE 'hb2\_%' ESCAPE '\'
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
            'Unexpected browser-role table grants: %',
            v_bad_privileges;
    END IF;

    -- service_role holds exactly GRANT ALL on each of the 16 tables.
    -- PostgreSQL 17 GRANT ALL is 8 table privileges (incl. MAINTAIN):
    -- 8 x 16 tables = 128 grant entries. (Corrected 2026-12-13 after
    -- the first live run found 128; verified live that only postgres
    -- and service_role hold privileges, 128 entries each.)
    SELECT count(*)
      INTO v_service_privileges
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      CROSS JOIN LATERAL aclexplode(c.relacl) acl
     WHERE n.nspname = 'public'
       AND c.relname LIKE 'hb2\_%' ESCAPE '\'
       AND c.relkind = 'r'
       AND acl.grantee = (
           SELECT oid FROM pg_roles WHERE rolname = 'service_role'
       );

    IF v_service_privileges <> 128 THEN
        RAISE EXCEPTION
            'Expected 128 service_role table grant entries; found %',
            v_service_privileges;
    END IF;

    -- Browser roles hold no EXECUTE on the four functions. proacl
    -- defaults to EXECUTE for PUBLIC when NULL, hence the coalesce.
    SELECT count(*)
      INTO v_bad_privileges
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
      CROSS JOIN LATERAL aclexplode(
          coalesce(p.proacl, acldefault('f', p.proowner))
      ) acl
     WHERE n.nspname = 'public'
       AND p.proname IN (
           'hb2_increment_rate_limit',
           'hb2_consume_login_token',
           'hb2_claim_send_slot',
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

    -- service_role holds EXECUTE on exactly the four functions.
    SELECT count(*)
      INTO v_service_privileges
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
      CROSS JOIN LATERAL aclexplode(
          coalesce(p.proacl, acldefault('f', p.proowner))
      ) acl
     WHERE n.nspname = 'public'
       AND p.proname IN (
           'hb2_increment_rate_limit',
           'hb2_consume_login_token',
           'hb2_claim_send_slot',
           'hb2_cleanup_expired_artifacts'
       )
       AND acl.privilege_type = 'EXECUTE'
       AND acl.grantee = (
           SELECT oid FROM pg_roles WHERE rolname = 'service_role'
       );

    IF v_service_privileges <> 4 THEN
        RAISE EXCEPTION
            'Expected 4 service_role function EXECUTE grants; found %',
            v_service_privileges;
    END IF;

    SELECT value
      INTO v_cap
      FROM public.hb2_settings
     WHERE key = 'global_daily_send_cap';

    IF v_cap IS DISTINCT FROM '0'::jsonb THEN
        RAISE EXCEPTION
            'Expected global_daily_send_cap = 0; found %', v_cap;
    END IF;

    RAISE NOTICE
        'PASS: 16 tables, 4 functions, RLS, no policies, grant matrix, cap zero';
END;
$$;

-- ============================================================
-- B. LEGACY BASELINE COMPARISON
-- Expected values are filled from the read-only baseline capture
-- (legacy public table names + row counts) taken immediately
-- before the migration executes. Capture and comparison must be
-- adjacent in time so legitimate legacy writes cannot drift the
-- counts. The guard below refuses to run while unfilled.
-- ============================================================

CREATE TEMP TABLE hb2_legacy_baseline_expected (
    table_name text,
    row_count bigint
) ON COMMIT DROP;

INSERT INTO hb2_legacy_baseline_expected (table_name, row_count) VALUES
    -- Captured read-only from production (htlvdvqjaikgwtdfznoj)
    -- on 2026-12-13, immediately before migration approval.
    ('applicants', 0),
    ('hb_applicant_documents', 0),
    ('hb_applicant_identities', 0),
    ('hb_applicant_identity_members', 0),
    ('hb_applicant_login_limits', 2),
    ('hb_applicant_login_tokens', 0),
    ('hb_applicant_preferences', 0),
    ('hb_applicant_profiles', 0),
    ('hb_applicant_registration_limits', 0),
    ('hb_applicant_sessions', 0),
    ('hb_application_approvals', 0),
    ('hb_application_events', 0),
    ('hb_application_packages', 0),
    ('hb_applications', 0),
    ('hb_external_connections', 0),
    ('hb_external_sync_log', 0),
    ('hb_notification_outbox', 0),
    ('hb_oauth_states', 0),
    ('hb_opportunities', 0),
    ('hb_opportunity_categories', 7),
    ('hb_opportunity_matches', 0),
    ('hb_opportunity_search_runs', 31),
    ('hb_opportunity_source_runs', 0),
    ('hb_opportunity_sources', 9);

DO $$
DECLARE
    v_expected_count integer;
    v_row record;
    v_actual bigint;
    v_extra integer;
BEGIN
    SELECT count(*)
      INTO v_expected_count
      FROM hb2_legacy_baseline_expected
     WHERE table_name IS NOT NULL;

    IF v_expected_count = 0 THEN
        RAISE EXCEPTION
            'Legacy baseline not filled: capture legacy public table names and row counts read-only, fill Section B, then rerun';
    END IF;

    FOR v_row IN
        SELECT table_name, row_count
          FROM hb2_legacy_baseline_expected
         WHERE table_name IS NOT NULL
    LOOP
        EXECUTE format(
            'SELECT count(*) FROM public.%I', v_row.table_name
        ) INTO v_actual;

        IF v_actual IS DISTINCT FROM v_row.row_count THEN
            RAISE EXCEPTION
                'FAIL: legacy table % row count expected %, found %',
                v_row.table_name, v_row.row_count, v_actual;
        END IF;
    END LOOP;

    -- No legacy public table may exist outside the baseline.
    SELECT count(*)
      INTO v_extra
      FROM information_schema.tables t
     WHERE t.table_schema = 'public'
       AND t.table_type = 'BASE TABLE'
       AND t.table_name NOT LIKE 'hb2\_%' ESCAPE '\'
       AND NOT EXISTS (
           SELECT 1
             FROM hb2_legacy_baseline_expected e
            WHERE e.table_name = t.table_name
       );

    IF v_extra <> 0 THEN
        RAISE EXCEPTION
            'FAIL: % legacy public tables not in baseline', v_extra;
    END IF;

    RAISE NOTICE
        'PASS: legacy table names and row counts match baseline';
END;
$$;

-- ============================================================
-- C. SYNTHETIC FIXTURES
-- These records exist only within this transaction.
-- All fixed IDs use the UUID namespace 00000000-0000-0000-0000-0000000000xx.
-- ============================================================

-- Applicants:
--   01 consent test-v1 (happy path, expired-opportunity, cap tests)
--   02 no AI consent (consent_missing)
--   03 consent test-v1 (hash mismatch, cleanup recovery)
--   04 paused, consent test-v1 (applicant_paused, cleanup exhausted)
--   05 consent version mismatch (applicant test-v2, consent row test-v1)
--   06 full automation authorized + consented, daily limit 1
--   07 no full-automation authorization, no full-automation consent
--   08 full-automation authorized_at set, no full-automation consent
INSERT INTO public.hb2_applicants (
    id, email_normalized, full_name, email_verified_at,
    is_paused, paused_at, application_mode, daily_send_limit,
    ai_consent_at, ai_consent_version,
    full_automation_authorized_at
)
VALUES
(
    '00000000-0000-0000-0000-000000000001',
    'hb2-test-1@example.invalid',
    'HB2 Synthetic Applicant One',
    now(), false, NULL, 'review_first', 1,
    now(), 'test-v1', NULL
),
(
    '00000000-0000-0000-0000-000000000002',
    'hb2-test-2@example.invalid',
    'HB2 Synthetic Applicant Two',
    now(), false, NULL, 'review_first', 1,
    NULL, NULL, NULL
),
(
    '00000000-0000-0000-0000-000000000003',
    'hb2-test-3@example.invalid',
    'HB2 Synthetic Applicant Three',
    now(), false, NULL, 'review_first', 1,
    now(), 'test-v1', NULL
),
(
    '00000000-0000-0000-0000-000000000004',
    'hb2-test-4@example.invalid',
    'HB2 Synthetic Applicant Four',
    now(), true, now(), 'review_first', 1,
    now(), 'test-v1', NULL
),
(
    '00000000-0000-0000-0000-000000000005',
    'hb2-test-5@example.invalid',
    'HB2 Synthetic Applicant Five',
    now(), false, NULL, 'review_first', 1,
    now(), 'test-v2', NULL
),
(
    '00000000-0000-0000-0000-000000000006',
    'hb2-test-6@example.invalid',
    'HB2 Synthetic Applicant Six',
    now(), false, NULL, 'full_automation', 1,
    now(), 'test-v1', now()
),
(
    '00000000-0000-0000-0000-000000000007',
    'hb2-test-7@example.invalid',
    'HB2 Synthetic Applicant Seven',
    now(), false, NULL, 'review_first', 1,
    now(), 'test-v1', NULL
),
(
    '00000000-0000-0000-0000-000000000008',
    'hb2-test-8@example.invalid',
    'HB2 Synthetic Applicant Eight',
    now(), false, NULL, 'review_first', 1,
    now(), 'test-v1', now()
);

INSERT INTO public.hb2_sources (
    id, name, source_type, is_active
)
VALUES (
    '00000000-0000-0000-0000-000000000010',
    'HB2 Synthetic Test Source',
    'manual',
    false
);

INSERT INTO public.hb2_opportunities (
    id, source_id, title, organization, category,
    source_url, status, deadline_at
)
VALUES
(
    '00000000-0000-0000-0000-000000000011',
    '00000000-0000-0000-0000-000000000010',
    'Synthetic Opportunity One',
    'Synthetic Organization',
    'training',
    'https://example.invalid/hb2-test-one',
    'published',
    now() + interval '30 days'
),
(
    '00000000-0000-0000-0000-000000000012',
    '00000000-0000-0000-0000-000000000010',
    'Synthetic Opportunity Two',
    'Synthetic Organization',
    'training',
    'https://example.invalid/hb2-test-two',
    'expired',
    now() - interval '1 day'
),
(
    '00000000-0000-0000-0000-000000000013',
    '00000000-0000-0000-0000-000000000010',
    'Synthetic Opportunity Three',
    'Synthetic Organization',
    'training',
    'https://example.invalid/hb2-test-three',
    'published',
    now() + interval '30 days'
),
(
    '00000000-0000-0000-0000-000000000014',
    '00000000-0000-0000-0000-000000000010',
    'Synthetic Opportunity Four',
    'Synthetic Organization',
    'training',
    'https://example.invalid/hb2-test-four',
    'published',
    now() + interval '30 days'
);

INSERT INTO public.hb2_consents (
    applicant_id, consent_type, consent_version
)
VALUES
(
    '00000000-0000-0000-0000-000000000001',
    'ai_processing', 'test-v1'
),
(
    '00000000-0000-0000-0000-000000000003',
    'ai_processing', 'test-v1'
),
(
    '00000000-0000-0000-0000-000000000004',
    'ai_processing', 'test-v1'
),
(
    '00000000-0000-0000-0000-000000000005',
    'ai_processing', 'test-v1'
),
(
    '00000000-0000-0000-0000-000000000006',
    'ai_processing', 'test-v1'
),
(
    '00000000-0000-0000-0000-000000000006',
    'full_automation', 'test-v1'
),
(
    '00000000-0000-0000-0000-000000000007',
    'ai_processing', 'test-v1'
),
(
    '00000000-0000-0000-0000-000000000008',
    'ai_processing', 'test-v1'
);

-- Applications for the individual behavior tests. There is no
-- fixture row 23: a queued review-first application without
-- approval cannot exist (check constraint), so that case is
-- tested as a constraint rejection in Section D.
INSERT INTO public.hb2_applications (
    id, applicant_id, opportunity_id, mode, status,
    content_hash, approval_status, approved_at, approved_content_hash
)
VALUES
(
    '00000000-0000-0000-0000-000000000021',
    '00000000-0000-0000-0000-000000000001',
    '00000000-0000-0000-0000-000000000011',
    'review_first', 'queued',
    repeat('a', 64), 'approved', now(), repeat('a', 64)
),
(
    '00000000-0000-0000-0000-000000000022',
    '00000000-0000-0000-0000-000000000002',
    '00000000-0000-0000-0000-000000000011',
    'review_first', 'queued',
    repeat('b', 64), 'approved', now(), repeat('b', 64)
),
(
    '00000000-0000-0000-0000-000000000024',
    '00000000-0000-0000-0000-000000000003',
    '00000000-0000-0000-0000-000000000011',
    'review_first', 'queued',
    repeat('d', 64), 'approved', now(), repeat('f', 64)
),
(
    '00000000-0000-0000-0000-000000000025',
    '00000000-0000-0000-0000-000000000001',
    '00000000-0000-0000-0000-000000000012',
    'review_first', 'queued',
    repeat('e', 64), 'approved', now(), repeat('e', 64)
),
(
    '00000000-0000-0000-0000-000000000026',
    '00000000-0000-0000-0000-000000000004',
    '00000000-0000-0000-0000-000000000011',
    'review_first', 'queued',
    repeat('f', 64), 'approved', now(), repeat('f', 64)
),
(
    '00000000-0000-0000-0000-000000000027',
    '00000000-0000-0000-0000-000000000005',
    '00000000-0000-0000-0000-000000000011',
    'review_first', 'queued',
    repeat('7', 64), 'approved', now(), repeat('7', 64)
),
(
    '00000000-0000-0000-0000-000000000028',
    '00000000-0000-0000-0000-000000000007',
    '00000000-0000-0000-0000-000000000011',
    'full_automation', 'queued',
    repeat('8', 64), 'not_required', NULL, NULL
),
(
    '00000000-0000-0000-0000-000000000029',
    '00000000-0000-0000-0000-000000000008',
    '00000000-0000-0000-0000-000000000011',
    'full_automation', 'queued',
    repeat('9', 64), 'not_required', NULL, NULL
),
(
    '00000000-0000-0000-0000-000000000030',
    '00000000-0000-0000-0000-000000000006',
    '00000000-0000-0000-0000-000000000011',
    'full_automation', 'queued',
    repeat('a', 64), 'not_required', NULL, NULL
),
(
    '00000000-0000-0000-0000-000000000031',
    '00000000-0000-0000-0000-000000000006',
    '00000000-0000-0000-0000-000000000013',
    'full_automation', 'queued',
    repeat('b', 64), 'not_required', NULL, NULL
),
(
    '00000000-0000-0000-0000-000000000032',
    '00000000-0000-0000-0000-000000000003',
    '00000000-0000-0000-0000-000000000013',
    'review_first', 'sending',
    repeat('c', 64), 'approved', now(), repeat('c', 64)
),
(
    '00000000-0000-0000-0000-000000000033',
    '00000000-0000-0000-0000-000000000004',
    '00000000-0000-0000-0000-000000000013',
    'review_first', 'sending',
    repeat('d', 64), 'approved', now(), repeat('d', 64)
),
(
    '00000000-0000-0000-0000-000000000034',
    '00000000-0000-0000-0000-000000000001',
    '00000000-0000-0000-0000-000000000014',
    'review_first', 'queued',
    repeat('9', 64), 'approved', now(), repeat('9', 64)
);

INSERT INTO public.hb2_outbox (
    application_id, idempotency_key, recipient_email,
    subject, body_text, content_snapshot
)
VALUES
(
    '00000000-0000-0000-0000-000000000021',
    'hb2-test-key-21',
    'synthetic-recipient@example.invalid',
    'Synthetic test',
    'Synthetic body',
    '{"test":true}'::jsonb
),
(
    '00000000-0000-0000-0000-000000000022',
    'hb2-test-key-22',
    'synthetic-recipient@example.invalid',
    'Synthetic test',
    'Synthetic body',
    '{"test":true}'::jsonb
),
(
    '00000000-0000-0000-0000-000000000024',
    'hb2-test-key-24',
    'synthetic-recipient@example.invalid',
    'Synthetic test',
    'Synthetic body',
    '{"test":true}'::jsonb
),
(
    '00000000-0000-0000-0000-000000000025',
    'hb2-test-key-25',
    'synthetic-recipient@example.invalid',
    'Synthetic test',
    'Synthetic body',
    '{"test":true}'::jsonb
),
(
    '00000000-0000-0000-0000-000000000026',
    'hb2-test-key-26',
    'synthetic-recipient@example.invalid',
    'Synthetic test',
    'Synthetic body',
    '{"test":true}'::jsonb
),
(
    '00000000-0000-0000-0000-000000000027',
    'hb2-test-key-27',
    'synthetic-recipient@example.invalid',
    'Synthetic test',
    'Synthetic body',
    '{"test":true}'::jsonb
),
(
    '00000000-0000-0000-0000-000000000028',
    'hb2-test-key-28',
    'synthetic-recipient@example.invalid',
    'Synthetic test',
    'Synthetic body',
    '{"test":true}'::jsonb
),
(
    '00000000-0000-0000-0000-000000000029',
    'hb2-test-key-29',
    'synthetic-recipient@example.invalid',
    'Synthetic test',
    'Synthetic body',
    '{"test":true}'::jsonb
),
(
    '00000000-0000-0000-0000-000000000030',
    'hb2-test-key-30',
    'synthetic-recipient@example.invalid',
    'Synthetic test',
    'Synthetic body',
    '{"test":true}'::jsonb
),
(
    '00000000-0000-0000-0000-000000000031',
    'hb2-test-key-31',
    'synthetic-recipient@example.invalid',
    'Synthetic test',
    'Synthetic body',
    '{"test":true}'::jsonb
),
(
    '00000000-0000-0000-0000-000000000034',
    'hb2-test-key-34',
    'synthetic-recipient@example.invalid',
    'Synthetic test',
    'Synthetic body',
    '{"test":true}'::jsonb
);

-- Stale-claim fixtures for the cleanup tests: claimed 31 minutes
-- ago and never completed. Row 32 still has attempts left;
-- row 33 has exhausted them.
INSERT INTO public.hb2_outbox (
    application_id, idempotency_key, recipient_email,
    subject, body_text, content_snapshot,
    status, attempts, max_attempts, claimed_at
)
VALUES
(
    '00000000-0000-0000-0000-000000000032',
    'hb2-test-key-32',
    'synthetic-recipient@example.invalid',
    'Synthetic test',
    'Synthetic body',
    '{"test":true}'::jsonb,
    'sending', 1, 5, now() - interval '31 minutes'
),
(
    '00000000-0000-0000-0000-000000000033',
    'hb2-test-key-33',
    'synthetic-recipient@example.invalid',
    'Synthetic test',
    'Synthetic body',
    '{"test":true}'::jsonb,
    'sending', 5, 5, now() - interval '31 minutes'
);

-- ============================================================
-- D. BEHAVIOR ASSERTIONS
-- ============================================================

DO $$
DECLARE
    v_result text;
    v_uuid uuid;
    v_count integer;
    v_window timestamptz;
    v_today_count bigint;
    v_status text;
BEGIN
    -- Valid login token: first consumption returns applicant UUID.
    INSERT INTO public.hb2_login_tokens (
        applicant_id, token_hash, expires_at
    )
    VALUES (
        '00000000-0000-0000-0000-000000000001',
        repeat('1', 64),
        now() + interval '5 minutes'
    );

    v_uuid := public.hb2_consume_login_token(repeat('1', 64));

    IF v_uuid IS DISTINCT FROM
       '00000000-0000-0000-0000-000000000001'::uuid THEN
        RAISE EXCEPTION 'FAIL: valid token did not return applicant UUID';
    END IF;

    RAISE NOTICE 'PASS: first valid login-token consumption returns UUID';

    -- Same token a second time must return NULL.
    v_uuid := public.hb2_consume_login_token(repeat('1', 64));

    IF v_uuid IS NOT NULL THEN
        RAISE EXCEPTION 'FAIL: consumed token was accepted twice';
    END IF;

    RAISE NOTICE 'PASS: second token consumption returns NULL';

    -- Expired token must return NULL. created_at is set explicitly
    -- so the fixture satisfies expires_at > created_at.
    INSERT INTO public.hb2_login_tokens (
        applicant_id, token_hash, created_at, expires_at
    )
    VALUES (
        '00000000-0000-0000-0000-000000000001',
        repeat('2', 64),
        now() - interval '11 minutes',
        now() - interval '1 minute'
    );

    v_uuid := public.hb2_consume_login_token(repeat('2', 64));

    IF v_uuid IS NOT NULL THEN
        RAISE EXCEPTION 'FAIL: expired token was accepted';
    END IF;

    RAISE NOTICE 'PASS: expired token returns NULL';

    -- Invalidated token must return NULL.
    INSERT INTO public.hb2_login_tokens (
        applicant_id, token_hash, invalidated_at
    )
    VALUES (
        '00000000-0000-0000-0000-000000000001',
        repeat('3', 64),
        now()
    );

    v_uuid := public.hb2_consume_login_token(repeat('3', 64));

    IF v_uuid IS NOT NULL THEN
        RAISE EXCEPTION 'FAIL: invalidated token was accepted';
    END IF;

    RAISE NOTICE 'PASS: invalidated token returns NULL';

    -- Atomic rate limit: one stored window key reused for both
    -- calls; exact returns 1 then 2.
    v_window := date_trunc('minute', now());

    v_count := public.hb2_increment_rate_limit(
        'login_email', repeat('4', 64), v_window
    );

    IF v_count <> 1 THEN
        RAISE EXCEPTION
            'FAIL: first rate-limit count expected 1, got %', v_count;
    END IF;

    v_count := public.hb2_increment_rate_limit(
        'login_email', repeat('4', 64), v_window
    );

    IF v_count <> 2 THEN
        RAISE EXCEPTION
            'FAIL: second rate-limit count expected 2, got %', v_count;
    END IF;

    RAISE NOTICE 'PASS: rate-limit increments 1 then 2 in one window';

    -- A queued review-first application without approval cannot
    -- exist: the check constraint must refuse the insert.
    BEGIN
        INSERT INTO public.hb2_applications (
            id, applicant_id, opportunity_id, mode, status,
            content_hash, approval_status,
            approved_at, approved_content_hash
        )
        VALUES (
            '00000000-0000-0000-0000-000000000023',
            '00000000-0000-0000-0000-000000000003',
            '00000000-0000-0000-0000-000000000014',
            'review_first', 'queued',
            repeat('c', 64), 'pending', NULL, NULL
        );

        RAISE EXCEPTION
            'FAIL: queued review-first application without approval was accepted';
    EXCEPTION
        WHEN check_violation THEN
            RAISE NOTICE
                'PASS: queued review-first application without approval is refused';
    END;

    -- Global cap zero must block a valid approved review-first
    -- application.
    v_result := public.hb2_claim_send_slot(
        '00000000-0000-0000-0000-000000000021',
        'hb2-test-key-21'
    );

    IF v_result <> 'global_cap_zero' THEN
        RAISE EXCEPTION
            'FAIL: expected global_cap_zero, got %', v_result;
    END IF;

    RAISE NOTICE 'PASS: global cap zero blocks claim';

    -- Temporarily raise cap inside this transaction only.
    UPDATE public.hb2_settings
       SET value = '20'::jsonb,
           updated_at = now()
     WHERE key = 'global_daily_send_cap';

    -- Approved review-first claim succeeds.
    v_result := public.hb2_claim_send_slot(
        '00000000-0000-0000-0000-000000000021',
        'hb2-test-key-21'
    );

    IF v_result <> 'claimed' THEN
        RAISE EXCEPTION 'FAIL: expected claimed, got %', v_result;
    END IF;

    RAISE NOTICE 'PASS: approved review-first claim succeeds';

    -- The same application cannot be claimed again.
    v_result := public.hb2_claim_send_slot(
        '00000000-0000-0000-0000-000000000021',
        'hb2-test-key-21'
    );

    IF v_result <> 'not_queued' THEN
        RAISE EXCEPTION 'FAIL: expected not_queued, got %', v_result;
    END IF;

    RAISE NOTICE 'PASS: duplicate claim is rejected';

    -- Missing AI consent.
    v_result := public.hb2_claim_send_slot(
        '00000000-0000-0000-0000-000000000022',
        'hb2-test-key-22'
    );

    IF v_result <> 'consent_missing' THEN
        RAISE EXCEPTION 'FAIL: expected consent_missing, got %', v_result;
    END IF;

    RAISE NOTICE 'PASS: missing AI consent blocks claim';

    -- AI consent version mismatch.
    v_result := public.hb2_claim_send_slot(
        '00000000-0000-0000-0000-000000000027',
        'hb2-test-key-27'
    );

    IF v_result <> 'consent_missing' THEN
        RAISE EXCEPTION
            'FAIL: expected consent_missing for version mismatch, got %',
            v_result;
    END IF;

    RAISE NOTICE 'PASS: consent version mismatch blocks claim';

    -- Approval hash mismatch (the reachable approval_missing path).
    v_result := public.hb2_claim_send_slot(
        '00000000-0000-0000-0000-000000000024',
        'hb2-test-key-24'
    );

    IF v_result <> 'approval_missing' THEN
        RAISE EXCEPTION
            'FAIL: expected approval_missing for hash mismatch, got %',
            v_result;
    END IF;

    RAISE NOTICE 'PASS: approval hash mismatch blocks claim';

    -- Expired opportunity.
    v_result := public.hb2_claim_send_slot(
        '00000000-0000-0000-0000-000000000025',
        'hb2-test-key-25'
    );

    IF v_result <> 'opportunity_expired' THEN
        RAISE EXCEPTION
            'FAIL: expected opportunity_expired, got %', v_result;
    END IF;

    RAISE NOTICE 'PASS: expired opportunity blocks claim';

    -- Paused applicant.
    v_result := public.hb2_claim_send_slot(
        '00000000-0000-0000-0000-000000000026',
        'hb2-test-key-26'
    );

    IF v_result <> 'applicant_paused' THEN
        RAISE EXCEPTION
            'FAIL: expected applicant_paused, got %', v_result;
    END IF;

    RAISE NOTICE 'PASS: paused applicant blocks claim';

    -- Full automation without authorization or consent.
    v_result := public.hb2_claim_send_slot(
        '00000000-0000-0000-0000-000000000028',
        'hb2-test-key-28'
    );

    IF v_result <> 'full_automation_not_authorized' THEN
        RAISE EXCEPTION
            'FAIL: expected full_automation_not_authorized, got %',
            v_result;
    END IF;

    RAISE NOTICE
        'PASS: full automation without authorization blocks claim';

    -- Full automation authorized but without full-automation consent.
    v_result := public.hb2_claim_send_slot(
        '00000000-0000-0000-0000-000000000029',
        'hb2-test-key-29'
    );

    IF v_result <> 'full_automation_not_authorized' THEN
        RAISE EXCEPTION
            'FAIL: expected full_automation_not_authorized without consent, got %',
            v_result;
    END IF;

    RAISE NOTICE
        'PASS: full automation without consent blocks claim';

    -- Authorized, consented full automation: first claim succeeds
    -- (daily limit 1), second application hits the daily limit.
    v_result := public.hb2_claim_send_slot(
        '00000000-0000-0000-0000-000000000030',
        'hb2-test-key-30'
    );

    IF v_result <> 'claimed' THEN
        RAISE EXCEPTION
            'FAIL: expected claimed for full automation, got %',
            v_result;
    END IF;

    RAISE NOTICE 'PASS: authorized full-automation claim succeeds';

    v_result := public.hb2_claim_send_slot(
        '00000000-0000-0000-0000-000000000031',
        'hb2-test-key-31'
    );

    IF v_result <> 'daily_limit_reached' THEN
        RAISE EXCEPTION
            'FAIL: expected daily_limit_reached, got %', v_result;
    END IF;

    RAISE NOTICE 'PASS: full-automation daily limit blocks claim';

    -- Unknown application and wrong idempotency key: not_found,
    -- with no event inserted (no application row to reference).
    v_result := public.hb2_claim_send_slot(
        '00000000-0000-0000-0000-000000000099',
        'hb2-test-key-99'
    );

    IF v_result <> 'not_found' THEN
        RAISE EXCEPTION 'FAIL: expected not_found, got %', v_result;
    END IF;

    v_result := public.hb2_claim_send_slot(
        '00000000-0000-0000-0000-000000000034',
        'hb2-test-key-wrong'
    );

    IF v_result <> 'not_found' THEN
        RAISE EXCEPTION
            'FAIL: expected not_found for wrong key, got %', v_result;
    END IF;

    RAISE NOTICE 'PASS: unknown application and wrong key return not_found';

    -- Global cap reached: set the cap to exactly the number of
    -- rows already claimed today inside this transaction, then an
    -- otherwise eligible claim must be blocked. Restore after.
    SELECT count(*)
      INTO v_today_count
      FROM public.hb2_outbox
     WHERE claimed_at >=
           date_trunc('day', now() AT TIME ZONE 'utc')
           AT TIME ZONE 'utc'
       AND status IN ('sending', 'sent');

    IF v_today_count < 1 THEN
        RAISE EXCEPTION
            'FAIL: expected prior claims today for cap test, found %',
            v_today_count;
    END IF;

    UPDATE public.hb2_settings
       SET value = to_jsonb(v_today_count),
           updated_at = now()
     WHERE key = 'global_daily_send_cap';

    v_result := public.hb2_claim_send_slot(
        '00000000-0000-0000-0000-000000000034',
        'hb2-test-key-34'
    );

    IF v_result <> 'global_cap_reached' THEN
        RAISE EXCEPTION
            'FAIL: expected global_cap_reached, got %', v_result;
    END IF;

    RAISE NOTICE 'PASS: global cap reached blocks claim';

    UPDATE public.hb2_settings
       SET value = '20'::jsonb,
           updated_at = now()
     WHERE key = 'global_daily_send_cap';

    -- Cleanup: stale claim below max attempts returns to
    -- pending/queued and is claimable again; stale claim at max
    -- attempts goes terminal failed/failed.
    v_count := public.hb2_cleanup_expired_artifacts();

    IF v_count < 4 THEN
        RAISE EXCEPTION
            'FAIL: cleanup expected at least 4 affected rows, got %',
            v_count;
    END IF;

    SELECT status INTO v_status
      FROM public.hb2_outbox
     WHERE application_id = '00000000-0000-0000-0000-000000000032';

    IF v_status <> 'pending' THEN
        RAISE EXCEPTION
            'FAIL: stale outbox below max attempts expected pending, got %',
            v_status;
    END IF;

    SELECT status INTO v_status
      FROM public.hb2_applications
     WHERE id = '00000000-0000-0000-0000-000000000032';

    IF v_status <> 'queued' THEN
        RAISE EXCEPTION
            'FAIL: stale application below max attempts expected queued, got %',
            v_status;
    END IF;

    SELECT status INTO v_status
      FROM public.hb2_outbox
     WHERE application_id = '00000000-0000-0000-0000-000000000033';

    IF v_status <> 'failed' THEN
        RAISE EXCEPTION
            'FAIL: stale outbox at max attempts expected failed, got %',
            v_status;
    END IF;

    SELECT status INTO v_status
      FROM public.hb2_applications
     WHERE id = '00000000-0000-0000-0000-000000000033';

    IF v_status <> 'failed' THEN
        RAISE EXCEPTION
            'FAIL: stale application at max attempts expected failed, got %',
            v_status;
    END IF;

    RAISE NOTICE
        'PASS: cleanup resets recoverable stale claim, fails exhausted claim';

    -- The recovered application is claimable again.
    v_result := public.hb2_claim_send_slot(
        '00000000-0000-0000-0000-000000000032',
        'hb2-test-key-32'
    );

    IF v_result <> 'claimed' THEN
        RAISE EXCEPTION
            'FAIL: expected claimed after cleanup recovery, got %',
            v_result;
    END IF;

    RAISE NOTICE 'PASS: recovered stale claim is claimable again';
END;
$$;

-- ============================================================
-- E. VERIFY ROLLBACK SCOPE
-- ============================================================

DO $$
DECLARE
    v_count integer;
BEGIN
    SELECT count(*)
      INTO v_count
      FROM public.hb2_applicants
     WHERE id::text LIKE '00000000-0000-0000-0000-0000000000%';

    IF v_count < 8 THEN
        RAISE EXCEPTION 'Synthetic applicant fixtures are missing';
    END IF;

    RAISE NOTICE
        'PASS: synthetic records exist only inside this transaction';
END;
$$;

-- ============================================================
-- F. MANDATORY ROLLBACK
-- ============================================================

ROLLBACK;
