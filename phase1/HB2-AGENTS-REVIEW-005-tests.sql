-- ============================================================
-- HONEYBADGER Phase 1 (HB2) — Agent automation behavior tests
-- Version: HB2-AGENTS-REVIEW-005
--
-- Execution order: REVIEW-002, REVIEW-003 and REVIEW-004 live,
-- then the REVIEW-005 forward migration reviewed, approved and
-- executed, then these tests. The forward migration is assumed
-- already applied: these tests assert the five new tables and
-- the outcome columns, they do not create either. Run before
-- the forward migration, the catalog assertions fail — that is
-- expected, not a test bug.
--
-- Synthetic records only (example.invalid), inside one
-- transaction that ends in ROLLBACK. Every assertion raises on
-- failure and RAISE NOTICE on pass, in the REVIEW-002/003/004
-- test style. Nothing here sends email: the one outbox row is
-- synthetic, the claim call is expected to return 'not_queued'
-- (draft application, cap 0), and everything rolls back.
-- ============================================================

BEGIN;

-- ============================================================
-- A. CATALOG CHECKS
-- 22 HB2 tables (17 + 5), still 5 functions (REVIEW-005 adds
-- and modifies none); RLS on all five new tables, zero
-- policies, zero browser-role grants, service_role GRANT ALL
-- on each; the ten new indexes present; the memories unique
-- index is NULLS NOT DISTINCT; outcome columns present and
-- nullable with no default; hb2_outbox unchanged (no kind
-- column, application_id still uniquely constrained alone);
-- the send cap is still 0. The legacy (non-hb2_) public table
-- count is reported by NOTICE only: REVIEW-005 creates no
-- legacy object, but no legacy baseline is asserted here —
-- compare the notice against the baseline captured at
-- execution review, as in REVIEW-002 Section B.
-- ============================================================

DO $$
DECLARE
    v_table_count integer;
    v_legacy_count integer;
    v_function_count integer;
    v_rls_count integer;
    v_policy_count integer;
    v_bad_privileges integer;
    v_service_privileges integer;
    v_index_count integer;
    v_column_count integer;
    v_constraint_count integer;
    v_cap jsonb;
BEGIN
    -- REVIEW-002 created 16 HB2 tables, REVIEW-003 one more,
    -- REVIEW-004 none, REVIEW-005 five.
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
      INTO v_legacy_count
      FROM information_schema.tables
     WHERE table_schema = 'public'
       AND table_type = 'BASE TABLE'
       AND table_name NOT LIKE 'hb2\_%' ESCAPE '\';

    RAISE NOTICE
        'INFO: % legacy (non-hb2_) public tables; compare with '
        'the execution-review baseline', v_legacy_count;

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
       AND c.relname IN (
           'hb2_jobs', 'hb2_memories', 'hb2_matches',
           'hb2_notifications', 'hb2_follow_ups'
       )
       AND c.relkind = 'r'
       AND c.relrowsecurity;

    IF v_rls_count <> 5 THEN
        RAISE EXCEPTION
            'Expected RLS on all 5 REVIEW-005 tables; found %',
            v_rls_count;
    END IF;

    SELECT count(*)
      INTO v_policy_count
      FROM pg_policies
     WHERE schemaname = 'public'
       AND tablename IN (
           'hb2_jobs', 'hb2_memories', 'hb2_matches',
           'hb2_notifications', 'hb2_follow_ups'
       );

    IF v_policy_count <> 0 THEN
        RAISE EXCEPTION
            'Expected no RLS policies on REVIEW-005 tables; '
            'found %', v_policy_count;
    END IF;

    -- Browser roles (PUBLIC, anon, authenticated) hold no
    -- privileges on any REVIEW-005 table. Read from relacl
    -- directly, as REVIEW-002/003/004.
    SELECT count(*)
      INTO v_bad_privileges
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      CROSS JOIN LATERAL aclexplode(c.relacl) acl
     WHERE n.nspname = 'public'
       AND c.relname IN (
           'hb2_jobs', 'hb2_memories', 'hb2_matches',
           'hb2_notifications', 'hb2_follow_ups'
       )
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
            'Unexpected browser-role grants on REVIEW-005 '
            'tables: %', v_bad_privileges;
    END IF;

    -- service_role holds exactly GRANT ALL on each of the five
    -- tables. PostgreSQL 17 GRANT ALL is 8 table privileges
    -- (incl. MAINTAIN), as established in REVIEW-003: 5 * 8.
    SELECT count(*)
      INTO v_service_privileges
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      CROSS JOIN LATERAL aclexplode(c.relacl) acl
     WHERE n.nspname = 'public'
       AND c.relname IN (
           'hb2_jobs', 'hb2_memories', 'hb2_matches',
           'hb2_notifications', 'hb2_follow_ups'
       )
       AND c.relkind = 'r'
       AND acl.grantee = (
           SELECT oid FROM pg_roles WHERE rolname = 'service_role'
       );

    IF v_service_privileges <> 40 THEN
        RAISE EXCEPTION
            'Expected 40 service_role grant entries across the '
            '5 REVIEW-005 tables; found %', v_service_privileges;
    END IF;

    SELECT count(*)
      INTO v_index_count
      FROM pg_indexes
     WHERE schemaname = 'public'
       AND indexname IN (
           'hb2_jobs_dedupe_active_unique_idx',
           'hb2_jobs_claim_idx',
           'hb2_jobs_running_locked_idx',
           'hb2_matches_applicant_status_score_idx',
           'hb2_matches_opportunity_idx',
           'hb2_notifications_applicant_read_created_idx',
           'hb2_notifications_application_idx',
           'hb2_notifications_opportunity_idx',
           'hb2_follow_ups_status_due_idx',
           'hb2_follow_ups_application_idx'
       );

    IF v_index_count <> 10 THEN
        RAISE EXCEPTION
            'Expected 10 REVIEW-005 indexes; found %',
            v_index_count;
    END IF;

    -- The memories uniqueness must treat NULL owner_id values
    -- as equal, or duplicate system memories would accumulate.
    SELECT count(*)
      INTO v_index_count
      FROM pg_index i
      JOIN pg_class idx ON idx.oid = i.indexrelid
      JOIN pg_namespace n ON n.oid = idx.relnamespace
     WHERE n.nspname = 'public'
       AND idx.relname = 'hb2_memories_owner_key_unique'
       AND i.indisunique
       AND i.indnullsnotdistinct;

    IF v_index_count <> 1 THEN
        RAISE EXCEPTION
            'Expected hb2_memories_owner_key_unique to be a '
            'NULLS NOT DISTINCT unique index';
    END IF;

    -- Outcome columns: nullable, no default, exact types.
    SELECT count(*)
      INTO v_column_count
      FROM information_schema.columns
     WHERE table_schema = 'public'
       AND table_name = 'hb2_applications'
       AND is_nullable = 'YES'
       AND column_default IS NULL
       AND (
           (column_name = 'outcome' AND data_type = 'text')
           OR (
               column_name = 'outcome_recorded_at'
               AND data_type = 'timestamp with time zone'
           )
       );

    IF v_column_count <> 2 THEN
        RAISE EXCEPTION
            'Expected nullable outcome and outcome_recorded_at '
            'with no defaults on hb2_applications; found % '
            'matching columns', v_column_count;
    END IF;

    -- hb2_outbox deliberately unchanged by REVIEW-005: no kind
    -- column, and application_id still carries a unique
    -- constraint on that column alone (one outbox row per
    -- application; see the forward header decision).
    SELECT count(*)
      INTO v_column_count
      FROM information_schema.columns
     WHERE table_schema = 'public'
       AND table_name = 'hb2_outbox'
       AND column_name = 'kind';

    IF v_column_count <> 0 THEN
        RAISE EXCEPTION
            'hb2_outbox.kind exists; REVIEW-005 deliberately '
            'did not alter hb2_outbox';
    END IF;

    SELECT count(*)
      INTO v_constraint_count
      FROM pg_constraint c
      JOIN pg_attribute a
        ON a.attrelid = c.conrelid
       AND a.attname = 'application_id'
     WHERE c.conrelid = 'public.hb2_outbox'::regclass
       AND c.contype = 'u'
       AND c.conkey::text = '{' || a.attnum::text || '}';

    IF v_constraint_count <> 1 THEN
        RAISE EXCEPTION
            'Expected exactly one unique constraint on '
            'hb2_outbox(application_id) alone; found %',
            v_constraint_count;
    END IF;

    -- REVIEW-005 must not have touched the send cap.
    SELECT value
      INTO v_cap
      FROM public.hb2_settings
     WHERE key = 'global_daily_send_cap';

    IF v_cap IS DISTINCT FROM '0'::jsonb THEN
        RAISE EXCEPTION
            'Expected global_daily_send_cap = 0; found %', v_cap;
    END IF;

    RAISE NOTICE
        'PASS: 22 HB2 tables, 5 functions, RLS on 5 new tables, '
        'no policies, grant matrix, 10 indexes, NULLS NOT '
        'DISTINCT memories unique, outcome columns, outbox '
        'unchanged, cap zero';
END;
$$;

-- ============================================================
-- B. JOBS AND MEMORIES BEHAVIOR
-- Defaults, full job_type/status vocabularies accepted,
-- invalid vocabulary and bound violations rejected, dedupe
-- partial-unique lifecycle (active blocks, terminal frees,
-- NULL never deduplicates), lock pair check; memories
-- defaults, NULLS NOT DISTINCT duplicate rejection for system
-- memories, owner pair check, confidence bounds.
-- ============================================================

DO $$
DECLARE
    v_job_id uuid;
    v_job record;
    v_type text;
    v_owner_id uuid := gen_random_uuid();
    v_other_owner_id uuid := gen_random_uuid();
    v_confidence numeric;
BEGIN
    -- Defaults on a bare insert.
    INSERT INTO public.hb2_jobs (job_type, dedupe_key)
    VALUES ('match_applicant', 'review005:dedupe')
    RETURNING id INTO v_job_id;

    SELECT status, payload, priority, attempts, max_attempts,
           locked_at, locked_by, last_error
      INTO v_job
      FROM public.hb2_jobs
     WHERE id = v_job_id;

    IF v_job.status <> 'queued'
       OR v_job.payload <> '{}'::jsonb
       OR v_job.priority <> 100
       OR v_job.attempts <> 0
       OR v_job.max_attempts <> 5
       OR v_job.locked_at IS NOT NULL
       OR v_job.locked_by IS NOT NULL
       OR v_job.last_error IS NOT NULL THEN
        RAISE EXCEPTION 'hb2_jobs defaults are wrong: %', v_job;
    END IF;

    -- A second active job with the same dedupe_key is rejected.
    BEGIN
        INSERT INTO public.hb2_jobs (job_type, dedupe_key)
        VALUES ('match_applicant', 'review005:dedupe');
        RAISE EXCEPTION 'Duplicate active dedupe_key was accepted';
    EXCEPTION WHEN unique_violation THEN NULL;
    END;

    -- Once the first job is done, the key may be queued again.
    UPDATE public.hb2_jobs SET status = 'done' WHERE id = v_job_id;

    INSERT INTO public.hb2_jobs (job_type, dedupe_key)
    VALUES ('match_applicant', 'review005:dedupe')
    RETURNING id INTO v_job_id;

    -- Running also blocks: claim it, then retry the key.
    UPDATE public.hb2_jobs
       SET status = 'running',
           locked_at = now(),
           locked_by = 'review005-worker'
     WHERE id = v_job_id;

    BEGIN
        INSERT INTO public.hb2_jobs (job_type, dedupe_key)
        VALUES ('match_applicant', 'review005:dedupe');
        RAISE EXCEPTION
            'Duplicate running dedupe_key was accepted';
    EXCEPTION WHEN unique_violation THEN NULL;
    END;

    -- Dead frees the key again.
    UPDATE public.hb2_jobs
       SET status = 'dead', locked_at = NULL, locked_by = NULL
     WHERE id = v_job_id;

    INSERT INTO public.hb2_jobs (job_type, dedupe_key)
    VALUES ('match_applicant', 'review005:dedupe');

    -- NULL dedupe_key never deduplicates.
    INSERT INTO public.hb2_jobs (job_type) VALUES ('discovery_run');
    INSERT INTO public.hb2_jobs (job_type) VALUES ('discovery_run');

    -- Every job_type and status in the vocabulary is accepted.
    FOR v_type IN
        SELECT unnest(ARRAY[
            'discovery_run', 'match_applicant',
            'match_opportunity', 'draft_application',
            'follow_up_check', 'deadline_reminder',
            'outcome_check', 'memory_update',
            'email_reply_process'
        ])
    LOOP
        INSERT INTO public.hb2_jobs (job_type) VALUES (v_type);
    END LOOP;

    FOR v_type IN
        SELECT unnest(ARRAY[
            'queued', 'running', 'done', 'failed', 'dead'
        ])
    LOOP
        INSERT INTO public.hb2_jobs (job_type, status)
        VALUES ('discovery_run', v_type);
    END LOOP;

    -- Invalid vocabulary and bound violations are rejected.
    BEGIN
        INSERT INTO public.hb2_jobs (job_type)
        VALUES ('send_everything');
        RAISE EXCEPTION 'Invalid job_type was accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;

    BEGIN
        INSERT INTO public.hb2_jobs (job_type, status)
        VALUES ('discovery_run', 'paused');
        RAISE EXCEPTION 'Invalid job status was accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;

    BEGIN
        INSERT INTO public.hb2_jobs (job_type, payload)
        VALUES ('discovery_run', '[]'::jsonb);
        RAISE EXCEPTION 'Non-object job payload was accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;

    BEGIN
        INSERT INTO public.hb2_jobs (job_type, attempts)
        VALUES ('discovery_run', -1);
        RAISE EXCEPTION 'Negative attempts was accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;

    BEGIN
        INSERT INTO public.hb2_jobs (job_type, max_attempts)
        VALUES ('discovery_run', 0);
        RAISE EXCEPTION 'Zero max_attempts was accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;

    BEGIN
        INSERT INTO public.hb2_jobs (job_type, locked_at)
        VALUES ('discovery_run', now());
        RAISE EXCEPTION 'locked_at without locked_by was accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;

    BEGIN
        INSERT INTO public.hb2_jobs (job_type, locked_by)
        VALUES ('discovery_run', 'review005-worker');
        RAISE EXCEPTION 'locked_by without locked_at was accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;

    BEGIN
        INSERT INTO public.hb2_jobs (job_type, dedupe_key)
        VALUES ('discovery_run', '   ');
        RAISE EXCEPTION 'Blank dedupe_key was accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;

    -- Memories: system memory defaults, then the NULLS NOT
    -- DISTINCT proof — a duplicate system fact (owner_id NULL
    -- on both rows) must conflict.
    INSERT INTO public.hb2_memories (
        owner_type, memory_type, key, value, source
    ) VALUES (
        'system', 'fact', 'review005.system_fact',
        '{"v": 1}'::jsonb, 'system'
    )
    RETURNING confidence INTO v_confidence;

    IF v_confidence <> 1 THEN
        RAISE EXCEPTION
            'Expected default memory confidence 1; found %',
            v_confidence;
    END IF;

    BEGIN
        INSERT INTO public.hb2_memories (
            owner_type, memory_type, key, value, source
        ) VALUES (
            'system', 'fact', 'review005.system_fact',
            '{"v": 2}'::jsonb, 'system'
        );
        RAISE EXCEPTION
            'Duplicate system memory was accepted; NULLS NOT '
            'DISTINCT is not in effect';
    EXCEPTION WHEN unique_violation THEN NULL;
    END;

    -- Same key under a different memory_type is a different fact.
    INSERT INTO public.hb2_memories (
        owner_type, memory_type, key, source
    ) VALUES (
        'system', 'pattern', 'review005.system_fact', 'inferred'
    );

    -- Owned memory: duplicate for the same owner conflicts,
    -- the same key for a different owner does not.
    INSERT INTO public.hb2_memories (
        owner_type, owner_id, memory_type, key, source
    ) VALUES (
        'applicant', v_owner_id, 'preference',
        'review005.location', 'explicit'
    );

    BEGIN
        INSERT INTO public.hb2_memories (
            owner_type, owner_id, memory_type, key, source
        ) VALUES (
            'applicant', v_owner_id, 'preference',
            'review005.location', 'inferred'
        );
        RAISE EXCEPTION 'Duplicate owned memory was accepted';
    EXCEPTION WHEN unique_violation THEN NULL;
    END;

    INSERT INTO public.hb2_memories (
        owner_type, owner_id, memory_type, key, source
    ) VALUES (
        'applicant', v_other_owner_id, 'preference',
        'review005.location', 'explicit'
    );

    -- Confidence bounds: 0 and 1 accepted, outside rejected.
    INSERT INTO public.hb2_memories (
        owner_type, memory_type, key, confidence, source
    ) VALUES (
        'system', 'fact', 'review005.confidence_zero', 0, 'system'
    );

    INSERT INTO public.hb2_memories (
        owner_type, memory_type, key, confidence, source
    ) VALUES (
        'system', 'fact', 'review005.confidence_one', 1, 'system'
    );

    BEGIN
        INSERT INTO public.hb2_memories (
            owner_type, memory_type, key, confidence, source
        ) VALUES (
            'system', 'fact', 'review005.confidence_low',
            -0.01, 'system'
        );
        RAISE EXCEPTION 'Confidence below 0 was accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;

    BEGIN
        INSERT INTO public.hb2_memories (
            owner_type, memory_type, key, confidence, source
        ) VALUES (
            'system', 'fact', 'review005.confidence_high',
            1.01, 'system'
        );
        RAISE EXCEPTION 'Confidence above 1 was accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;

    -- Owner pair: system must be ownerless, others must name
    -- an owner.
    BEGIN
        INSERT INTO public.hb2_memories (
            owner_type, owner_id, memory_type, key, source
        ) VALUES (
            'system', v_owner_id, 'fact',
            'review005.system_owned', 'system'
        );
        RAISE EXCEPTION 'System memory with owner_id was accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;

    BEGIN
        INSERT INTO public.hb2_memories (
            owner_type, memory_type, key, source
        ) VALUES (
            'applicant', 'fact', 'review005.ownerless', 'explicit'
        );
        RAISE EXCEPTION
            'Applicant memory without owner_id was accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;

    -- Invalid vocabulary and blank key are rejected.
    BEGIN
        INSERT INTO public.hb2_memories (
            owner_type, owner_id, memory_type, key, source
        ) VALUES (
            'admin', v_owner_id, 'fact',
            'review005.bad_owner', 'system'
        );
        RAISE EXCEPTION 'Invalid owner_type was accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;

    BEGIN
        INSERT INTO public.hb2_memories (
            owner_type, memory_type, key, source
        ) VALUES (
            'system', 'secret', 'review005.bad_type', 'system'
        );
        RAISE EXCEPTION 'Invalid memory_type was accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;

    BEGIN
        INSERT INTO public.hb2_memories (
            owner_type, memory_type, key, source
        ) VALUES (
            'system', 'fact', 'review005.bad_source', 'guessed'
        );
        RAISE EXCEPTION 'Invalid memory source was accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;

    BEGIN
        INSERT INTO public.hb2_memories (
            owner_type, memory_type, key, source
        ) VALUES ('system', 'fact', '   ', 'system');
        RAISE EXCEPTION 'Blank memory key was accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;

    RAISE NOTICE
        'PASS: job defaults, vocabularies, dedupe lifecycle, '
        'lock pair, memory NULLS NOT DISTINCT uniqueness, '
        'owner pair, confidence bounds';
END;
$$;

-- ============================================================
-- C. MATCHES, NOTIFICATIONS, FOLLOW-UPS, OUTCOME, OUTBOX,
--    CASCADES
-- Synthetic source/applicant/opportunities/application.
-- Match uniqueness and score bounds, notification and
-- follow-up vocabulary/defaults, outcome pair behavior, the
-- documented outbox block (second row for one application
-- rejected; claim on a draft returns 'not_queued'), and FK
-- cascade / SET NULL sanity.
-- ============================================================

DO $$
DECLARE
    v_source_id uuid;
    v_applicant_id uuid;
    v_applicant2_id uuid;
    v_opp1_id uuid;
    v_opp2_id uuid;
    v_opp3_id uuid;
    v_opp4_id uuid;
    v_opp_x_id uuid;
    v_application_id uuid;
    v_application2_id uuid;
    v_notification_id uuid;
    v_row record;
    v_claim text;
    v_count integer;
BEGIN
    INSERT INTO public.hb2_sources (name, source_type)
    VALUES ('hb2-review005-synthetic', 'manual')
    RETURNING id INTO v_source_id;

    INSERT INTO public.hb2_applicants (email_normalized, full_name)
    VALUES (
        'review005-applicant@example.invalid',
        'REVIEW-005 Synthetic Applicant'
    )
    RETURNING id INTO v_applicant_id;

    INSERT INTO public.hb2_opportunities (
        source_id, title, organization, category, source_url
    ) VALUES (
        v_source_id, 'REVIEW-005 synthetic opportunity 1',
        'Synthetic Organisation', 'job',
        'https://example.invalid/review005/opp-1'
    )
    RETURNING id INTO v_opp1_id;

    INSERT INTO public.hb2_opportunities (
        source_id, title, organization, category, source_url
    ) VALUES (
        v_source_id, 'REVIEW-005 synthetic opportunity 2',
        'Synthetic Organisation', 'job',
        'https://example.invalid/review005/opp-2'
    )
    RETURNING id INTO v_opp2_id;

    INSERT INTO public.hb2_opportunities (
        source_id, title, organization, category, source_url
    ) VALUES (
        v_source_id, 'REVIEW-005 synthetic opportunity 3',
        'Synthetic Organisation', 'job',
        'https://example.invalid/review005/opp-3'
    )
    RETURNING id INTO v_opp3_id;

    INSERT INTO public.hb2_opportunities (
        source_id, title, organization, category, source_url
    ) VALUES (
        v_source_id, 'REVIEW-005 synthetic opportunity 4',
        'Synthetic Organisation', 'job',
        'https://example.invalid/review005/opp-4'
    )
    RETURNING id INTO v_opp4_id;

    INSERT INTO public.hb2_applications (
        applicant_id, opportunity_id, mode
    ) VALUES (v_applicant_id, v_opp1_id, 'review_first')
    RETURNING id INTO v_application_id;

    -- Matches: defaults, uniqueness, score bounds, vocabulary.
    INSERT INTO public.hb2_matches (
        applicant_id, opportunity_id, score, reasons
    ) VALUES (
        v_applicant_id, v_opp1_id, 85, '["skills"]'::jsonb
    )
    RETURNING status INTO v_claim;

    IF v_claim <> 'new' THEN
        RAISE EXCEPTION
            'Expected default match status new; found %', v_claim;
    END IF;

    BEGIN
        INSERT INTO public.hb2_matches (
            applicant_id, opportunity_id, score
        ) VALUES (v_applicant_id, v_opp1_id, 90);
        RAISE EXCEPTION 'Duplicate match pair was accepted';
    EXCEPTION WHEN unique_violation THEN NULL;
    END;

    BEGIN
        INSERT INTO public.hb2_matches (
            applicant_id, opportunity_id, score
        ) VALUES (v_applicant_id, v_opp2_id, -1);
        RAISE EXCEPTION 'Match score below 0 was accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;

    BEGIN
        INSERT INTO public.hb2_matches (
            applicant_id, opportunity_id, score
        ) VALUES (v_applicant_id, v_opp2_id, 101);
        RAISE EXCEPTION 'Match score above 100 was accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;

    -- Score bounds 0 and 100 are accepted.
    INSERT INTO public.hb2_matches (
        applicant_id, opportunity_id, score
    ) VALUES (v_applicant_id, v_opp2_id, 0);

    INSERT INTO public.hb2_matches (
        applicant_id, opportunity_id, score
    ) VALUES (v_applicant_id, v_opp3_id, 100);

    BEGIN
        INSERT INTO public.hb2_matches (
            applicant_id, opportunity_id, score, status
        ) VALUES (v_applicant_id, v_opp4_id, 50, 'archived');
        RAISE EXCEPTION 'Invalid match status was accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;

    BEGIN
        INSERT INTO public.hb2_matches (
            applicant_id, opportunity_id, score, reasons
        ) VALUES (
            v_applicant_id, v_opp4_id, 50, '{}'::jsonb
        );
        RAISE EXCEPTION 'Non-array match reasons was accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;

    -- Notifications: defaults, vocabulary, title, FK.
    INSERT INTO public.hb2_notifications (
        applicant_id, kind, title, application_id, opportunity_id
    ) VALUES (
        v_applicant_id, 'match_found',
        'REVIEW-005 synthetic match', v_application_id, v_opp1_id
    )
    RETURNING id, body, read_at, emailed_at INTO v_row;

    IF v_row.body <> ''
       OR v_row.read_at IS NOT NULL
       OR v_row.emailed_at IS NOT NULL THEN
        RAISE EXCEPTION
            'hb2_notifications defaults are wrong: %', v_row;
    END IF;

    BEGIN
        INSERT INTO public.hb2_notifications (
            applicant_id, kind, title
        ) VALUES (v_applicant_id, 'marketing', 'Synthetic');
        RAISE EXCEPTION 'Invalid notification kind was accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;

    BEGIN
        INSERT INTO public.hb2_notifications (
            applicant_id, kind, title
        ) VALUES (v_applicant_id, 'match_found', '   ');
        RAISE EXCEPTION 'Blank notification title was accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;

    BEGIN
        INSERT INTO public.hb2_notifications (
            applicant_id, kind, title
        ) VALUES (
            gen_random_uuid(), 'match_found', 'Synthetic'
        );
        RAISE EXCEPTION
            'Notification for missing applicant was accepted';
    EXCEPTION WHEN foreign_key_violation THEN NULL;
    END;

    -- Follow-ups: defaults, vocabulary, sent_at tie to done.
    INSERT INTO public.hb2_follow_ups (
        application_id, due_at, kind
    ) VALUES (
        v_application_id, now() + interval '7 days', 'check_in'
    )
    RETURNING status INTO v_claim;

    IF v_claim <> 'scheduled' THEN
        RAISE EXCEPTION
            'Expected default follow-up status scheduled; '
            'found %', v_claim;
    END IF;

    BEGIN
        INSERT INTO public.hb2_follow_ups (
            application_id, due_at, kind
        ) VALUES (v_application_id, now(), 'nag');
        RAISE EXCEPTION 'Invalid follow-up kind was accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;

    BEGIN
        INSERT INTO public.hb2_follow_ups (
            application_id, due_at, kind, status
        ) VALUES (
            v_application_id, now(), 'check_in', 'sent'
        );
        RAISE EXCEPTION 'Invalid follow-up status was accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;

    BEGIN
        INSERT INTO public.hb2_follow_ups (
            application_id, due_at, kind, sent_at
        ) VALUES (
            v_application_id, now(), 'thank_you', now()
        );
        RAISE EXCEPTION
            'sent_at on a scheduled follow-up was accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;

    UPDATE public.hb2_follow_ups
       SET status = 'done', sent_at = now()
     WHERE application_id = v_application_id;

    -- Outcome columns: set together, vocabulary, pair check,
    -- clear together.
    UPDATE public.hb2_applications
       SET outcome = 'interview', outcome_recorded_at = now()
     WHERE id = v_application_id;

    BEGIN
        UPDATE public.hb2_applications
           SET outcome = 'hired', outcome_recorded_at = now()
         WHERE id = v_application_id;
        RAISE EXCEPTION 'Invalid outcome was accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;

    BEGIN
        UPDATE public.hb2_applications
           SET outcome = 'offer', outcome_recorded_at = NULL
         WHERE id = v_application_id;
        RAISE EXCEPTION
            'Outcome without outcome_recorded_at was accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;

    BEGIN
        UPDATE public.hb2_applications
           SET outcome = NULL, outcome_recorded_at = now()
         WHERE id = v_application_id;
        RAISE EXCEPTION
            'outcome_recorded_at without outcome was accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;

    UPDATE public.hb2_applications
       SET outcome = NULL, outcome_recorded_at = NULL
     WHERE id = v_application_id;

    -- Outbox block, as documented in the forward header: one
    -- row per application, so a follow-up send cannot reuse
    -- hb2_outbox. A second row is rejected even with a fresh
    -- idempotency key, and the existing claim function on this
    -- draft application returns 'not_queued' unchanged.
    INSERT INTO public.hb2_outbox (
        application_id, idempotency_key, recipient_email,
        subject, body_text
    ) VALUES (
        v_application_id, 'review005-outbox-1',
        'synthetic@example.invalid',
        'REVIEW-005 synthetic subject', 'Synthetic body.'
    );

    BEGIN
        INSERT INTO public.hb2_outbox (
            application_id, idempotency_key, recipient_email,
            subject, body_text
        ) VALUES (
            v_application_id, 'review005-outbox-2',
            'synthetic@example.invalid',
            'REVIEW-005 synthetic follow-up', 'Synthetic body.'
        );
        RAISE EXCEPTION
            'Second outbox row for one application was accepted; '
            'the REVIEW-005 outbox decision needs revisiting';
    EXCEPTION WHEN unique_violation THEN NULL;
    END;

    SELECT public.hb2_claim_send_slot(
        v_application_id, 'review005-outbox-1'
    ) INTO v_claim;

    IF v_claim <> 'not_queued' THEN
        RAISE EXCEPTION
            'Expected claim on draft application to return '
            'not_queued; found %', v_claim;
    END IF;

    -- FK cascades: deleting an applicant deletes its matches
    -- and notifications.
    INSERT INTO public.hb2_applicants (email_normalized, full_name)
    VALUES (
        'review005-applicant2@example.invalid',
        'REVIEW-005 Synthetic Applicant 2'
    )
    RETURNING id INTO v_applicant2_id;

    INSERT INTO public.hb2_matches (
        applicant_id, opportunity_id, score
    ) VALUES (v_applicant2_id, v_opp4_id, 60);

    INSERT INTO public.hb2_notifications (
        applicant_id, kind, title
    ) VALUES (
        v_applicant2_id, 'deadline_reminder', 'Synthetic'
    );

    DELETE FROM public.hb2_applicants WHERE id = v_applicant2_id;

    SELECT count(*) INTO v_count
      FROM public.hb2_matches
     WHERE applicant_id = v_applicant2_id;

    IF v_count <> 0 THEN
        RAISE EXCEPTION
            'Matches survived applicant deletion: %', v_count;
    END IF;

    SELECT count(*) INTO v_count
      FROM public.hb2_notifications
     WHERE applicant_id = v_applicant2_id;

    IF v_count <> 0 THEN
        RAISE EXCEPTION
            'Notifications survived applicant deletion: %',
            v_count;
    END IF;

    -- Deleting an opportunity deletes its matches.
    INSERT INTO public.hb2_opportunities (
        source_id, title, organization, category, source_url
    ) VALUES (
        v_source_id, 'REVIEW-005 synthetic opportunity X',
        'Synthetic Organisation', 'job',
        'https://example.invalid/review005/opp-x'
    )
    RETURNING id INTO v_opp_x_id;

    INSERT INTO public.hb2_matches (
        applicant_id, opportunity_id, score
    ) VALUES (v_applicant_id, v_opp_x_id, 70);

    DELETE FROM public.hb2_opportunities WHERE id = v_opp_x_id;

    SELECT count(*) INTO v_count
      FROM public.hb2_matches
     WHERE opportunity_id = v_opp_x_id;

    IF v_count <> 0 THEN
        RAISE EXCEPTION
            'Matches survived opportunity deletion: %', v_count;
    END IF;

    -- Deleting an application deletes its follow-ups and
    -- nulls notification context links (notification kept);
    -- deleting the linked opportunity then nulls that link.
    INSERT INTO public.hb2_applications (
        applicant_id, opportunity_id, mode
    ) VALUES (v_applicant_id, v_opp2_id, 'review_first')
    RETURNING id INTO v_application2_id;

    INSERT INTO public.hb2_follow_ups (
        application_id, due_at, kind
    ) VALUES (
        v_application2_id, now() + interval '3 days',
        'outcome_ask'
    );

    INSERT INTO public.hb2_notifications (
        applicant_id, kind, title, application_id, opportunity_id
    ) VALUES (
        v_applicant_id, 'follow_up_due', 'Synthetic follow-up',
        v_application2_id, v_opp3_id
    )
    RETURNING id INTO v_notification_id;

    DELETE FROM public.hb2_applications
     WHERE id = v_application2_id;

    SELECT count(*) INTO v_count
      FROM public.hb2_follow_ups
     WHERE application_id = v_application2_id;

    IF v_count <> 0 THEN
        RAISE EXCEPTION
            'Follow-ups survived application deletion: %',
            v_count;
    END IF;

    SELECT application_id, opportunity_id INTO v_row
      FROM public.hb2_notifications
     WHERE id = v_notification_id;

    IF NOT FOUND
       OR v_row.application_id IS NOT NULL
       OR v_row.opportunity_id IS DISTINCT FROM v_opp3_id THEN
        RAISE EXCEPTION
            'Notification context link was not nulled on '
            'application deletion: %', v_row;
    END IF;

    DELETE FROM public.hb2_opportunities WHERE id = v_opp3_id;

    SELECT opportunity_id INTO v_row
      FROM public.hb2_notifications
     WHERE id = v_notification_id;

    IF NOT FOUND OR v_row.opportunity_id IS NOT NULL THEN
        RAISE EXCEPTION
            'Notification opportunity link was not nulled on '
            'opportunity deletion: %', v_row;
    END IF;

    RAISE NOTICE
        'PASS: match uniqueness and score bounds, notification '
        'and follow-up vocabulary/defaults, outcome pair, '
        'outbox one-row-per-application block, claim '
        'not_queued, FK cascade and SET NULL behavior';
END;
$$;

ROLLBACK;
