-- ============================================================
-- HONEYBADGER Phase 1 (HB2) — Research runs + evidence
-- Version: HB2-REVIEW-008
-- Context: REVIEW-002..007 are live: 22 HB2 tables,
-- 5 functions, global send cap 0, sole human admin.
-- Stage 42 agent catalog + Stage 45 agent handlers are
-- built in the Worker preview; planner/searcher/fetcher/
-- extractor/verifier/scorer currently have no durable
-- run/step/evidence record. This migration adds it.
--
-- This migration does exactly one thing: creates three
-- additive tables (22 -> 25 HB2 tables):
--   1. hb2_research_runs   — one row per research goal
--   2. hb2_research_steps  — one row per agent step
--   3. hb2_evidence        — one row per sourced fact
-- Nothing else. No legacy table is altered, no existing
-- row is changed, no function is created or modified
-- (still 5), no RLS policy is added, no bucket is
-- touched, and the global send cap is untouched at 0.
--
-- Evidence rule this schema supports (Worker-enforced):
-- a draft cannot be published if deadline, apply link or
-- apply email lacks a 'confirmed' evidence row. The
-- schema enforces the floor: a confirmed verdict requires
-- a quote, its SHA-256 hash and an https source URL, so
-- "confirmed" can never mean "the model was confident".
-- Agents still cannot publish, send, queue, contact,
-- approve or change the cap: those tools do not exist in
-- the Stage 42 catalog, and nothing here creates them.
--
-- Conventions follow REVIEW-002..007: one transaction,
-- named CHECK constraints, uuid PKs default
-- gen_random_uuid(), timestamptz throughout, RLS enabled
-- with no policies, REVOKE from PUBLIC/anon/
-- authenticated, GRANT service_role only. No updated_at
-- triggers: the Worker maintains updated_at on update.
--
-- Execution requires separate explicit approval naming
-- this version. Deploy order: this migration first, then
-- Worker code that writes these tables; Worker code
-- deployed first would fail on missing relations (the
-- current preview degrades gracefully and writes none).
-- Run the REVIEW-008 tests only after this forward
-- migration.
-- ============================================================

BEGIN;

-- ============================================================
-- 1. RESEARCH RUNS — one row per research goal
-- goal is the admin/applicant's plain-words objective
-- (admin-entered research text, not applicant personal
-- data; capped at 500 chars). plan is the planner's
-- bounded JSON plan (sub-queries, filters, caps); budget
-- is the run's hard limits (max sub-queries, pages,
-- model calls, wall-clock, cost ceiling) snapshotted at
-- start so later settings changes cannot widen a live
-- run. Counters are Worker-maintained totals for the
-- admin run view and demand metrics; cost_estimate_usd
-- is an estimate for budget enforcement, never billing.
-- status: planning -> running -> verifying -> drafted,
-- or failed / blocked (budget or kill switch) /
-- cancelled. started_at/finished_at pair with status by
-- Worker logic; the check below only forbids finishing
-- before starting. request_source records who asked;
-- applicant-requested runs still produce drafts only.
-- ============================================================

CREATE TABLE public.hb2_research_runs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    goal text NOT NULL,
    status text NOT NULL DEFAULT 'planning',
    request_source text NOT NULL DEFAULT 'admin',
    plan jsonb NOT NULL DEFAULT '{}'::jsonb,
    budget jsonb NOT NULL DEFAULT '{}'::jsonb,
    model_calls integer NOT NULL DEFAULT 0,
    fetch_count integer NOT NULL DEFAULT 0,
    evidence_count integer NOT NULL DEFAULT 0,
    draft_count integer NOT NULL DEFAULT 0,
    cost_estimate_usd numeric NOT NULL DEFAULT 0,
    error_message text,
    started_at timestamptz,
    finished_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT hb2_research_runs_goal_check
        CHECK (
            length(trim(goal)) > 0 AND length(goal) <= 500
        ),
    CONSTRAINT hb2_research_runs_status_check
        CHECK (
            status IN (
                'planning', 'running', 'verifying',
                'drafted', 'failed', 'blocked', 'cancelled'
            )
        ),
    CONSTRAINT hb2_research_runs_request_source_check
        CHECK (
            request_source IN ('admin', 'applicant', 'system')
        ),
    CONSTRAINT hb2_research_runs_plan_check
        CHECK (jsonb_typeof(plan) = 'object'),
    CONSTRAINT hb2_research_runs_budget_check
        CHECK (jsonb_typeof(budget) = 'object'),
    CONSTRAINT hb2_research_runs_counters_check
        CHECK (
            model_calls >= 0 AND fetch_count >= 0
            AND evidence_count >= 0 AND draft_count >= 0
        ),
    CONSTRAINT hb2_research_runs_cost_check
        CHECK (cost_estimate_usd >= 0),
    CONSTRAINT hb2_research_runs_time_order_check
        CHECK (
            finished_at IS NULL OR started_at IS NULL
            OR finished_at >= started_at
        )
);

CREATE INDEX hb2_research_runs_status_created_idx
    ON public.hb2_research_runs (status, created_at DESC);

-- ============================================================
-- 2. RESEARCH STEPS — one row per agent step in a run
-- step_type is the Stage 42 catalog research agents only;
-- matcher/drafter/follow-up/memory keep their existing
-- hb2_jobs types and do not write steps. payload/result
-- carry routing values, counts, codes and domains only:
-- no email addresses, no page bodies, no secrets, no
-- personal data (the goal itself lives on the run row).
-- dedupe_key is a Worker-chosen stable key per run, e.g.
-- 'search:<query hash>' or 'fetch:<url hash>'; the
-- partial unique index makes re-planning idempotent —
-- the same step cannot be recorded twice in one run.
-- Deleting a run deletes its steps.
-- ============================================================

CREATE TABLE public.hb2_research_steps (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    run_id uuid NOT NULL
        REFERENCES public.hb2_research_runs(id)
        ON DELETE CASCADE,
    step_type text NOT NULL,
    status text NOT NULL DEFAULT 'pending',
    payload jsonb NOT NULL DEFAULT '{}'::jsonb,
    result jsonb NOT NULL DEFAULT '{}'::jsonb,
    attempts integer NOT NULL DEFAULT 0,
    dedupe_key text,
    error_message text,
    started_at timestamptz,
    finished_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT hb2_research_steps_step_type_check
        CHECK (
            step_type IN (
                'planner', 'searcher', 'fetcher',
                'extractor', 'verifier', 'scorer'
            )
        ),
    CONSTRAINT hb2_research_steps_status_check
        CHECK (
            status IN (
                'pending', 'running', 'done',
                'failed', 'skipped'
            )
        ),
    CONSTRAINT hb2_research_steps_payload_check
        CHECK (jsonb_typeof(payload) = 'object'),
    CONSTRAINT hb2_research_steps_result_check
        CHECK (jsonb_typeof(result) = 'object'),
    CONSTRAINT hb2_research_steps_attempts_check
        CHECK (attempts >= 0),
    CONSTRAINT hb2_research_steps_dedupe_key_check
        CHECK (
            dedupe_key IS NULL OR length(trim(dedupe_key)) > 0
        ),
    CONSTRAINT hb2_research_steps_time_order_check
        CHECK (
            finished_at IS NULL OR started_at IS NULL
            OR finished_at >= started_at
        )
);

CREATE UNIQUE INDEX hb2_research_steps_run_dedupe_unique_idx
    ON public.hb2_research_steps (run_id, dedupe_key)
    WHERE dedupe_key IS NOT NULL;

CREATE INDEX hb2_research_steps_run_status_idx
    ON public.hb2_research_steps (run_id, status);

-- ============================================================
-- 3. EVIDENCE — one row per sourced fact
-- fact_key is the publish-relevant field; fact_value is
-- the normalised value the extractor proposes (null when
-- the source does not state it — never guessed). quote
-- is a short supporting snippet (<= 500 chars, never a
-- copied passage); quote_hash is its SHA-256 so the
-- quote's existence is provable. source_url must be
-- https; source_domain is stored separately for
-- official-domain matching and source-health scoring.
-- verdict starts 'pending'; the verifier (separate
-- prompt from the extractor) sets confirmed /
-- contradicted / unverifiable. A confirmed verdict
-- REQUIRES quote + quote_hash + source_url (check
-- below). run_id and opportunity_id are both nullable:
-- evidence may be captured before a draft exists, and
-- deleting a run or opportunity nulls the link and
-- keeps the evidence record for audit/source health.
-- ============================================================

CREATE TABLE public.hb2_evidence (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    run_id uuid
        REFERENCES public.hb2_research_runs(id)
        ON DELETE SET NULL,
    opportunity_id uuid
        REFERENCES public.hb2_opportunities(id)
        ON DELETE SET NULL,
    fact_key text NOT NULL,
    fact_value text,
    source_url text,
    source_domain text,
    quote text,
    quote_hash text,
    retrieved_at timestamptz NOT NULL DEFAULT now(),
    confidence numeric,
    verdict text NOT NULL DEFAULT 'pending',
    official_domain_match boolean NOT NULL DEFAULT false,
    extractor_version text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT hb2_evidence_fact_key_check
        CHECK (
            fact_key IN (
                'deadline', 'apply_url', 'apply_email',
                'eligibility', 'funding', 'org_name',
                'logo', 'requirements'
            )
        ),
    CONSTRAINT hb2_evidence_source_url_check
        CHECK (
            source_url IS NULL
            OR source_url ~ '^https://'
        ),
    CONSTRAINT hb2_evidence_quote_check
        CHECK (quote IS NULL OR length(quote) <= 500),
    CONSTRAINT hb2_evidence_quote_hash_check
        CHECK (
            quote_hash IS NULL
            OR quote_hash ~ '^[0-9a-f]{64}$'
        ),
    CONSTRAINT hb2_evidence_confidence_check
        CHECK (
            confidence IS NULL
            OR (confidence >= 0 AND confidence <= 1)
        ),
    CONSTRAINT hb2_evidence_verdict_check
        CHECK (
            verdict IN (
                'pending', 'confirmed',
                'contradicted', 'unverifiable'
            )
        ),
    CONSTRAINT hb2_evidence_confirmed_proof_check
        CHECK (
            verdict <> 'confirmed'
            OR (
                quote IS NOT NULL
                AND length(trim(quote)) > 0
                AND quote_hash IS NOT NULL
                AND source_url IS NOT NULL
            )
        )
);

CREATE INDEX hb2_evidence_opportunity_fact_idx
    ON public.hb2_evidence (opportunity_id, fact_key, verdict);

CREATE INDEX hb2_evidence_run_idx
    ON public.hb2_evidence (run_id);

CREATE INDEX hb2_evidence_source_domain_idx
    ON public.hb2_evidence (source_domain);

-- ============================================================
-- RLS AND PRIVILEGES
-- Same matrix as REVIEW-002..007: RLS on, no policies,
-- browser roles get nothing, service_role only.
-- ============================================================

ALTER TABLE public.hb2_research_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hb2_research_steps ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hb2_evidence ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE
    public.hb2_research_runs,
    public.hb2_research_steps,
    public.hb2_evidence
FROM PUBLIC, anon, authenticated;

GRANT ALL ON TABLE
    public.hb2_research_runs,
    public.hb2_research_steps,
    public.hb2_evidence
TO service_role;

COMMIT;
