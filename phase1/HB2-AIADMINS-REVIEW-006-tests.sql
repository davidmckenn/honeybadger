-- ============================================================
-- HONEYBADGER Phase 1 (HB2) — Template + AI admins tests
-- Version: HB2-AIADMINS-REVIEW-006
--
-- Execution order: REVIEW-002..005 live, then the
-- REVIEW-006 forward migration reviewed, approved and
-- executed, then these tests. The forward migration is
-- assumed already applied: these tests assert the two
-- new tables, the template columns and the extended job
-- vocabulary; they do not create any of them. Run before
-- the forward migration, the catalog assertions fail —
-- that is expected, not a test bug.
--
-- Synthetic records only (example.invalid), inside one
-- transaction that ends in ROLLBACK. Every assertion
-- raises on failure and RAISE NOTICE on pass, in the
-- REVIEW-002..005 test style. Nothing here sends email
-- or publishes anything; the send cap is asserted at 0.
-- ============================================================

BEGIN;

-- ============================================================
-- A. CATALOG CHECKS
-- 24 HB2 tables (22 + 2), still 5 functions; RLS on both
-- new tables, zero policies, zero browser-role grants;
-- template columns present with the right nullability and
-- default; the active-task partial unique index present;
-- the send cap is still 0.
-- ============================================================

DO $$
DECLARE
    v_table_count integer;
    v_function_count integer;
    v_rls_count integer;
    v_policy_count integer;
    v_bad_privileges integer;
    v_column_count integer;
    v_index_count integer;
    v_cap jsonb;
BEGIN
    SELECT count(*)
      INTO v_table_count
      FROM information_schema.tables
     WHERE table_schema = 'public'
       AND table_type = 'BASE TABLE'
       AND table_name LIKE 'hb2\_%' ESCAPE '\';

    IF v_table_count <> 24 THEN
        RAISE EXCEPTION
            'Expected 24 HB2 tables; found %', v_table_count;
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
       AND c.relname IN ('hb2_ai_admins', 'hb2_agent_actions')
       AND c.relkind = 'r'
       AND c.relrowsecurity;

    IF v_rls_count <> 2 THEN
        RAISE EXCEPTION
            'Expected RLS on both REVIEW-006 tables; found %',
            v_rls_count;
    END IF;

    SELECT count(*)
      INTO v_policy_count
      FROM pg_policies
     WHERE schemaname = 'public'
       AND tablename IN ('hb2_ai_admins', 'hb2_agent_actions');

    IF v_policy_count <> 0 THEN
        RAISE EXCEPTION
            'Expected zero policies on REVIEW-006 tables; '
            'found %', v_policy_count;
    END IF;

    SELECT count(*)
      INTO v_bad_privileges
      FROM information_schema.role_table_grants
     WHERE table_schema = 'public'
       AND table_name IN ('hb2_ai_admins', 'hb2_agent_actions')
       AND grantee IN ('PUBLIC', 'anon', 'authenticated');

    IF v_bad_privileges <> 0 THEN
        RAISE EXCEPTION
            'Browser roles hold % grants on REVIEW-006 '
            'tables; expected 0', v_bad_privileges;
    END IF;

    -- Template text + funding columns: nullable, no default.
    SELECT count(*)
      INTO v_column_count
      FROM information_schema.columns
     WHERE table_schema = 'public'
       AND table_name = 'hb2_opportunities'
       AND is_nullable = 'YES'
       AND column_default IS NULL
       AND column_name IN (
           'eligibility', 'benefits', 'requirements',
           'how_to_apply', 'funding_type'
       );

    IF v_column_count <> 5 THEN
        RAISE EXCEPTION
            'Expected 5 nullable template columns on '
            'hb2_opportunities; found %', v_column_count;
    END IF;

    -- template_version: NOT NULL with default 1.
    SELECT count(*)
      INTO v_column_count
      FROM information_schema.columns
     WHERE table_schema = 'public'
       AND table_name = 'hb2_opportunities'
       AND column_name = 'template_version'
       AND is_nullable = 'NO'
       AND column_default LIKE '1%';

    IF v_column_count <> 1 THEN
        RAISE EXCEPTION
            'template_version must be NOT NULL DEFAULT 1';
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

    IF v_index_count <> 4 THEN
        RAISE EXCEPTION
            'Expected 4 REVIEW-006 indexes; found %',
            v_index_count;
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
        'PASS: catalog — 24 tables, 5 functions, RLS, no '
        'policies or browser grants, template columns, '
        'indexes, cap 0';
END;
$$;

-- ============================================================
-- B. BEHAVIOR CHECKS
-- Synthetic source + opportunity with template fields;
-- funding vocabulary enforced; AI admin assignment
-- defaults (active, review_only), one-active-per-task,
-- revoked history does not block reassignment, revoked
-- pair check, autonomy/task vocabulary, agent action log
-- + cascade, agent_task job accepted, old job types
-- still accepted, unknown job type rejected.
-- ============================================================

DO $$
DECLARE
    v_source_id uuid;
    v_opportunity_id uuid;
    v_agent_id uuid;
    v_agent2_id uuid;
    v_count integer;
    v_row record;
BEGIN
    INSERT INTO public.hb2_sources (name, source_type)
    VALUES ('Synthetic REVIEW-006 source', 'manual')
    RETURNING id INTO v_source_id;

    INSERT INTO public.hb2_opportunities (
        source_id, title, organization, category,
        source_url, eligibility, benefits, requirements,
        how_to_apply, funding_type
    ) VALUES (
        v_source_id, 'Synthetic Scholarship',
        'Synthetic Institute', 'scholarship',
        'https://example.invalid/scholarship-006',
        'Open to synthetic applicants.',
        'Full tuition covered.',
        'A synthetic degree.',
        'Apply through the official link.',
        'fully_funded'
    )
    RETURNING id INTO v_opportunity_id;

    SELECT template_version, status INTO v_row
      FROM public.hb2_opportunities
     WHERE id = v_opportunity_id;

    IF v_row.template_version <> 1 OR v_row.status <> 'draft' THEN
        RAISE EXCEPTION
            'Template defaults wrong: %', v_row;
    END IF;

    -- Funding vocabulary is bounded.
    BEGIN
        UPDATE public.hb2_opportunities
           SET funding_type = 'free_money'
         WHERE id = v_opportunity_id;
        RAISE EXCEPTION 'Invalid funding_type was accepted';
    EXCEPTION WHEN check_violation THEN
        NULL; -- expected
    END;

    -- Assign an AI admin: defaults active + review_only.
    INSERT INTO public.hb2_ai_admins (
        task, display_name, assigned_by
    ) VALUES (
        'scholarship', 'Scholarships AI Admin',
        'superadmin@example.invalid'
    )
    RETURNING id INTO v_agent_id;

    SELECT status, autonomy, revoked_at INTO v_row
      FROM public.hb2_ai_admins
     WHERE id = v_agent_id;

    IF v_row.status <> 'active'
       OR v_row.autonomy <> 'review_only'
       OR v_row.revoked_at IS NOT NULL THEN
        RAISE EXCEPTION
            'AI admin defaults wrong: %', v_row;
    END IF;

    -- One ACTIVE agent per task.
    BEGIN
        INSERT INTO public.hb2_ai_admins (
            task, display_name, assigned_by
        ) VALUES (
            'scholarship', 'Second Scholarships Agent',
            'superadmin@example.invalid'
        );
        RAISE EXCEPTION
            'Second active agent for one task was accepted';
    EXCEPTION WHEN unique_violation THEN
        NULL; -- expected
    END;

    -- Task and autonomy vocabularies are bounded.
    BEGIN
        INSERT INTO public.hb2_ai_admins (
            task, display_name, assigned_by
        ) VALUES (
            'marketing', 'Marketing Agent',
            'superadmin@example.invalid'
        );
        RAISE EXCEPTION 'Invalid task was accepted';
    EXCEPTION WHEN check_violation THEN
        NULL; -- expected
    END;

    BEGIN
        UPDATE public.hb2_ai_admins
           SET autonomy = 'full_control'
         WHERE id = v_agent_id;
        RAISE EXCEPTION 'Invalid autonomy was accepted';
    EXCEPTION WHEN check_violation THEN
        NULL; -- expected
    END;

    -- Revoked pair: revoked requires revoked_at.
    BEGIN
        UPDATE public.hb2_ai_admins
           SET status = 'revoked'
         WHERE id = v_agent_id;
        RAISE EXCEPTION
            'Revoked without revoked_at was accepted';
    EXCEPTION WHEN check_violation THEN
        NULL; -- expected
    END;

    -- Action log rows attach to the agent.
    INSERT INTO public.hb2_agent_actions (
        ai_admin_id, action, target_type, target_id, details
    ) VALUES (
        v_agent_id, 'reviewed', 'opportunity',
        v_opportunity_id, '{"score": 82}'::jsonb
    );

    -- Target pair: type and id together or neither.
    BEGIN
        INSERT INTO public.hb2_agent_actions (
            ai_admin_id, action, target_type
        ) VALUES (v_agent_id, 'reviewed', 'opportunity');
        RAISE EXCEPTION
            'Target type without id was accepted';
    EXCEPTION WHEN check_violation THEN
        NULL; -- expected
    END;

    -- Revoke, then reassign the same task: history kept.
    UPDATE public.hb2_ai_admins
       SET status = 'revoked', revoked_at = now(),
           updated_at = now()
     WHERE id = v_agent_id;

    INSERT INTO public.hb2_ai_admins (
        task, display_name, autonomy, assigned_by
    ) VALUES (
        'scholarship', 'Scholarships AI Admin',
        'publish_approved', 'superadmin@example.invalid'
    )
    RETURNING id INTO v_agent2_id;

    SELECT count(*) INTO v_count
      FROM public.hb2_ai_admins
     WHERE task = 'scholarship';

    IF v_count <> 2 THEN
        RAISE EXCEPTION
            'Expected revoked history + new agent; found %',
            v_count;
    END IF;

    -- agent_task jobs are accepted; old types still work;
    -- unknown types are rejected.
    INSERT INTO public.hb2_jobs (job_type, payload, dedupe_key)
    VALUES (
        'agent_task',
        jsonb_build_object(
            'ai_admin_id', v_agent2_id,
            'trigger', 'daily_scan'
        ),
        'agent-task:synthetic-006'
    );

    INSERT INTO public.hb2_jobs (job_type, payload)
    VALUES ('match_applicant', '{}'::jsonb);

    BEGIN
        INSERT INTO public.hb2_jobs (job_type, payload)
        VALUES ('send_everything', '{}'::jsonb);
        RAISE EXCEPTION 'Unknown job_type was accepted';
    EXCEPTION WHEN check_violation THEN
        NULL; -- expected
    END;

    -- Deleting an agent cascades its action log only.
    DELETE FROM public.hb2_ai_admins WHERE id = v_agent_id;

    SELECT count(*) INTO v_count
      FROM public.hb2_agent_actions
     WHERE ai_admin_id = v_agent_id;

    IF v_count <> 0 THEN
        RAISE EXCEPTION
            'Agent actions survived agent deletion: %',
            v_count;
    END IF;

    RAISE NOTICE
        'PASS: template fields + funding vocabulary, AI '
        'admin defaults, one-active-per-task, revocation '
        'history, action log cascade, agent_task jobs';
END;
$$;

ROLLBACK;
