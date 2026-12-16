-- ============================================================
-- HONEYBADGER Phase 1 (HB2) — Research runs + evidence
-- tests
-- Version: HB2-REVIEW-008
--
-- Execution order: REVIEW-002..007 live, then the
-- REVIEW-008 forward migration reviewed, approved and
-- executed, then these tests. The forward migration is
-- assumed already applied; run before it, the catalog
-- assertions fail — that is expected, not a test bug.
--
-- Synthetic records only (example.invalid), inside one
-- transaction that ends in ROLLBACK. Every assertion
-- raises on failure and RAISE NOTICE on pass, in the
-- REVIEW-002..007 test style. Nothing here sends email
-- or publishes anything; the send cap is asserted at 0.
-- ============================================================

BEGIN;

-- ============================================================
-- A. CATALOG CHECKS
-- 25 HB2 tables (22 + 3), still 5 functions; the three
-- new tables present; RLS on all three, zero policies,
-- zero browser-role grants, service_role granted; the
-- send cap is still 0.
-- ============================================================

DO $$
DECLARE
    v_table_count integer;
    v_function_count integer;
    v_rls_count integer;
    v_policy_count integer;
    v_bad_privileges integer;
    v_service_grants integer;
    v_cap jsonb;
BEGIN
    SELECT count(*)
      INTO v_table_count
      FROM information_schema.tables
     WHERE table_schema = 'public'
       AND table_type = 'BASE TABLE'
       AND table_name LIKE 'hb2\_%' ESCAPE '\';

    IF v_table_count <> 25 THEN
        RAISE EXCEPTION
            'Expected 25 HB2 tables; found %', v_table_count;
    END IF;

    SELECT count(*)
      INTO v_table_count
      FROM information_schema.tables
     WHERE table_schema = 'public'
       AND table_type = 'BASE TABLE'
       AND table_name IN (
           'hb2_research_runs', 'hb2_research_steps',
           'hb2_evidence'
       );

    IF v_table_count <> 3 THEN
        RAISE EXCEPTION
            'Expected 3 REVIEW-008 tables; found %',
            v_table_count;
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
            'Expected 5 HB2 functions; found %',
            v_function_count;
    END IF;

    SELECT count(*)
      INTO v_rls_count
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public'
       AND c.relname IN (
           'hb2_research_runs', 'hb2_research_steps',
           'hb2_evidence'
       )
       AND c.relrowsecurity;

    IF v_rls_count <> 3 THEN
        RAISE EXCEPTION
            'RLS must be on all 3 REVIEW-008 tables; '
            'found %', v_rls_count;
    END IF;

    SELECT count(*)
      INTO v_policy_count
      FROM pg_policies
     WHERE schemaname = 'public'
       AND tablename IN (
           'hb2_research_runs', 'hb2_research_steps',
           'hb2_evidence'
       );

    IF v_policy_count <> 0 THEN
        RAISE EXCEPTION
            'Expected 0 RLS policies; found %',
            v_policy_count;
    END IF;

    SELECT count(*)
      INTO v_bad_privileges
      FROM information_schema.role_table_grants
     WHERE table_schema = 'public'
       AND table_name IN (
           'hb2_research_runs', 'hb2_research_steps',
           'hb2_evidence'
       )
       AND grantee IN ('PUBLIC', 'anon', 'authenticated');

    IF v_bad_privileges <> 0 THEN
        RAISE EXCEPTION
            'Browser roles hold % grants on REVIEW-008 '
            'tables; expected 0', v_bad_privileges;
    END IF;

    SELECT count(DISTINCT table_name)
      INTO v_service_grants
      FROM information_schema.role_table_grants
     WHERE table_schema = 'public'
       AND table_name IN (
           'hb2_research_runs', 'hb2_research_steps',
           'hb2_evidence'
       )
       AND grantee = 'service_role';

    IF v_service_grants <> 3 THEN
        RAISE EXCEPTION
            'service_role must hold grants on all 3 '
            'REVIEW-008 tables; found %', v_service_grants;
    END IF;

    SELECT value
      INTO v_cap
      FROM public.hb2_settings
     WHERE key = 'global_daily_send_cap';

    IF v_cap IS DISTINCT FROM '0'::jsonb THEN
        RAISE EXCEPTION
            'Global send cap must still be 0; found %',
            v_cap;
    END IF;

    RAISE NOTICE
        'PASS: 25 HB2 tables, 5 functions, RLS on with '
        'zero policies, zero browser grants, '
        'service_role granted, send cap still 0';
END;
$$;

-- ============================================================
-- B. BEHAVIOUR CHECKS
-- Synthetic run/step/evidence lifecycle: defaults,
-- vocabularies rejected outside the lists, counters and
-- cost bounded, dedupe enforced per run, confirmed
-- verdict requires quote + hash + https source, http
-- source and over-length quote and bad hash rejected,
-- confidence bounded, FK cascade (steps die with run)
-- and SET NULL (evidence survives run/opportunity
-- deletion), cap still 0 at the end.
-- ============================================================

DO $$
DECLARE
    v_run_id uuid;
    v_source_id uuid;
    v_opportunity_id uuid;
    v_evidence_id uuid;
    v_count integer;
    v_cap jsonb;
BEGIN
    -- A run with defaults only.
    INSERT INTO public.hb2_research_runs (goal)
    VALUES ('Synthetic test goal example.invalid')
    RETURNING id INTO v_run_id;

    SELECT count(*)
      INTO v_count
      FROM public.hb2_research_runs
     WHERE id = v_run_id
       AND status = 'planning'
       AND request_source = 'admin'
       AND model_calls = 0 AND fetch_count = 0
       AND evidence_count = 0 AND draft_count = 0
       AND cost_estimate_usd = 0;

    IF v_count <> 1 THEN
        RAISE EXCEPTION 'Run defaults are wrong';
    END IF;

    -- Status / request_source vocabularies enforced.
    BEGIN
        INSERT INTO public.hb2_research_runs (goal, status)
        VALUES ('Synthetic bad status', 'published');
        RAISE EXCEPTION 'Bad run status was accepted';
    EXCEPTION WHEN check_violation THEN
        NULL; -- expected
    END;

    BEGIN
        INSERT INTO public.hb2_research_runs
            (goal, request_source)
        VALUES ('Synthetic bad source', 'agent');
        RAISE EXCEPTION 'Bad request_source was accepted';
    EXCEPTION WHEN check_violation THEN
        NULL; -- expected
    END;

    -- Empty and over-length goals rejected.
    BEGIN
        INSERT INTO public.hb2_research_runs (goal)
        VALUES ('   ');
        RAISE EXCEPTION 'Empty goal was accepted';
    EXCEPTION WHEN check_violation THEN
        NULL; -- expected
    END;

    BEGIN
        INSERT INTO public.hb2_research_runs (goal)
        VALUES (repeat('a', 501));
        RAISE EXCEPTION 'Over-length goal was accepted';
    EXCEPTION WHEN check_violation THEN
        NULL; -- expected
    END;

    -- Negative counters and cost rejected.
    BEGIN
        UPDATE public.hb2_research_runs
           SET model_calls = -1
         WHERE id = v_run_id;
        RAISE EXCEPTION 'Negative counter was accepted';
    EXCEPTION WHEN check_violation THEN
        NULL; -- expected
    END;

    BEGIN
        UPDATE public.hb2_research_runs
           SET cost_estimate_usd = -0.01
         WHERE id = v_run_id;
        RAISE EXCEPTION 'Negative cost was accepted';
    EXCEPTION WHEN check_violation THEN
        NULL; -- expected
    END;

    -- Steps: valid insert, vocabulary, dedupe per run.
    INSERT INTO public.hb2_research_steps
        (run_id, step_type, dedupe_key)
    VALUES (v_run_id, 'planner', 'plan:synthetic');

    BEGIN
        INSERT INTO public.hb2_research_steps
            (run_id, step_type, dedupe_key)
        VALUES (v_run_id, 'searcher', 'plan:synthetic');
        RAISE EXCEPTION 'Duplicate dedupe_key was accepted';
    EXCEPTION WHEN unique_violation THEN
        NULL; -- expected
    END;

    BEGIN
        INSERT INTO public.hb2_research_steps
            (run_id, step_type)
        VALUES (v_run_id, 'drafter');
        RAISE EXCEPTION
            'Non-research step_type was accepted';
    EXCEPTION WHEN check_violation THEN
        NULL; -- expected
    END;

    BEGIN
        INSERT INTO public.hb2_research_steps
            (run_id, step_type, status)
        VALUES (v_run_id, 'searcher', 'published');
        RAISE EXCEPTION 'Bad step status was accepted';
    EXCEPTION WHEN check_violation THEN
        NULL; -- expected
    END;

    -- Evidence needs a synthetic source + opportunity.
    INSERT INTO public.hb2_sources (name, source_type)
    VALUES ('REVIEW-008 synthetic source', 'manual')
    RETURNING id INTO v_source_id;

    INSERT INTO public.hb2_opportunities
        (source_id, title, organization, category,
         source_url)
    VALUES (
        v_source_id, 'Synthetic opportunity',
        'Example Org', 'job',
        'https://example.invalid/synthetic-job'
    )
    RETURNING id INTO v_opportunity_id;

    -- Pending evidence without proof is valid.
    INSERT INTO public.hb2_evidence
        (run_id, opportunity_id, fact_key, fact_value)
    VALUES (
        v_run_id, v_opportunity_id, 'deadline',
        '2027-01-31'
    )
    RETURNING id INTO v_evidence_id;

    -- Confirmed without quote/hash/source is rejected.
    BEGIN
        UPDATE public.hb2_evidence
           SET verdict = 'confirmed'
         WHERE id = v_evidence_id;
        RAISE EXCEPTION
            'Confirmed verdict without proof was accepted';
    EXCEPTION WHEN check_violation THEN
        NULL; -- expected
    END;

    -- Confirmed with full proof is accepted.
    UPDATE public.hb2_evidence
       SET verdict = 'confirmed',
           quote = 'Applications close 31 January 2027.',
           quote_hash = repeat('f', 64),
           source_url =
               'https://example.invalid/synthetic-job',
           source_domain = 'example.invalid',
           official_domain_match = true,
           confidence = 0.95,
           extractor_version = 'synthetic-test'
     WHERE id = v_evidence_id;

    -- http source, bad hash, over-length quote,
    -- out-of-range confidence, bad fact_key and bad
    -- verdict are all rejected.
    BEGIN
        INSERT INTO public.hb2_evidence
            (fact_key, source_url)
        VALUES ('apply_url', 'http://example.invalid/x');
        RAISE EXCEPTION 'http source_url was accepted';
    EXCEPTION WHEN check_violation THEN
        NULL; -- expected
    END;

    BEGIN
        INSERT INTO public.hb2_evidence
            (fact_key, quote_hash)
        VALUES ('deadline', 'not-a-hash');
        RAISE EXCEPTION 'Bad quote_hash was accepted';
    EXCEPTION WHEN check_violation THEN
        NULL; -- expected
    END;

    BEGIN
        INSERT INTO public.hb2_evidence (fact_key, quote)
        VALUES ('eligibility', repeat('a', 501));
        RAISE EXCEPTION 'Over-length quote was accepted';
    EXCEPTION WHEN check_violation THEN
        NULL; -- expected
    END;

    BEGIN
        INSERT INTO public.hb2_evidence
            (fact_key, confidence)
        VALUES ('funding', 1.5);
        RAISE EXCEPTION
            'Out-of-range confidence was accepted';
    EXCEPTION WHEN check_violation THEN
        NULL; -- expected
    END;

    BEGIN
        INSERT INTO public.hb2_evidence (fact_key)
        VALUES ('salary');
        RAISE EXCEPTION 'Bad fact_key was accepted';
    EXCEPTION WHEN check_violation THEN
        NULL; -- expected
    END;

    BEGIN
        INSERT INTO public.hb2_evidence (fact_key, verdict)
        VALUES ('deadline', 'approved');
        RAISE EXCEPTION 'Bad verdict was accepted';
    EXCEPTION WHEN check_violation THEN
        NULL; -- expected
    END;

    -- Deleting the opportunity nulls the evidence link;
    -- the evidence record survives.
    DELETE FROM public.hb2_opportunities
     WHERE id = v_opportunity_id;

    SELECT count(*)
      INTO v_count
      FROM public.hb2_evidence
     WHERE id = v_evidence_id
       AND opportunity_id IS NULL
       AND verdict = 'confirmed';

    IF v_count <> 1 THEN
        RAISE EXCEPTION
            'Evidence did not survive opportunity '
            'deletion with NULL link';
    END IF;

    -- Deleting the run cascades steps, nulls evidence.
    DELETE FROM public.hb2_research_runs
     WHERE id = v_run_id;

    SELECT count(*)
      INTO v_count
      FROM public.hb2_research_steps
     WHERE run_id = v_run_id;

    IF v_count <> 0 THEN
        RAISE EXCEPTION
            'Steps survived run deletion; found %',
            v_count;
    END IF;

    SELECT count(*)
      INTO v_count
      FROM public.hb2_evidence
     WHERE id = v_evidence_id AND run_id IS NULL;

    IF v_count <> 1 THEN
        RAISE EXCEPTION
            'Evidence did not survive run deletion '
            'with NULL link';
    END IF;

    SELECT value
      INTO v_cap
      FROM public.hb2_settings
     WHERE key = 'global_daily_send_cap';

    IF v_cap IS DISTINCT FROM '0'::jsonb THEN
        RAISE EXCEPTION
            'Global send cap must still be 0; found %',
            v_cap;
    END IF;

    RAISE NOTICE
        'PASS: run/step/evidence defaults, vocabularies, '
        'bounds, dedupe, confirmed-requires-proof, '
        'cascade and SET NULL behaviour, cap still 0';
END;
$$;

ROLLBACK;
