-- ============================================================
-- HONEYBADGER Phase 1 (HB2) — Profiles / AI admins rollback
-- Version: HB2-PROFILE-REVIEW-007
--
-- Undoes the REVIEW-007 forward migration: drops the
-- profile columns from hb2_applicants and
-- hb2_admin_allowlist, recreates hb2_ai_admins and
-- hb2_agent_actions EMPTY exactly as REVIEW-006 defined
-- them (columns, named checks, indexes, RLS, grants),
-- and re-extends the hb2_jobs job_type vocabulary with
-- 'agent_task'. Nothing else is touched: the other
-- 22 HB2 tables, all 5 functions, RLS settings, both
-- Storage buckets and the global send cap are exactly
-- as they were. Table count goes 22 -> 24.
--
-- Data-loss warning: this rollback restores structure,
-- not data. The AI admin roster and agent action log
-- destroyed by the forward migration are NOT restored;
-- the recreated tables are empty, and no AI admin exists
-- until the super admin assigns one again. Dropping the
-- profile columns destroys every stored avatar_url,
-- display_name and use_email_photo preference. Queued/
-- running agent_task jobs deleted by the forward
-- migration are not restored either. Audit rows in
-- hb2_audit_logs are untouched in both directions.
--
-- Roll the Worker back first (or stop it reading/writing
-- the profile columns) before running this. Recreating
-- the AI admin tables authorizes no sending and no
-- publishing by itself: autonomy defaults to review_only
-- and the global send cap stays 0.
-- ============================================================

BEGIN;

-- ============================================================
-- 1. PROFILE COLUMNS
-- Check constraints drop with their columns. Every other
-- column, constraint and index on hb2_applicants and
-- hb2_admin_allowlist is untouched. IF EXISTS keeps the
-- rollback idempotent, in the prior rollback style.
-- ============================================================

ALTER TABLE public.hb2_applicants
    DROP COLUMN IF EXISTS use_email_photo;

ALTER TABLE public.hb2_applicants
    DROP COLUMN IF EXISTS avatar_url;

ALTER TABLE public.hb2_admin_allowlist
    DROP COLUMN IF EXISTS use_email_photo;

ALTER TABLE public.hb2_admin_allowlist
    DROP COLUMN IF EXISTS avatar_url;

ALTER TABLE public.hb2_admin_allowlist
    DROP COLUMN IF EXISTS display_name;

-- ============================================================
-- 2. AI ADMINS — recreated EMPTY, exactly as REVIEW-006
-- Definition copied verbatim from
-- HB2-AIADMINS-REVIEW-006-forward.sql section 2: one row
-- per assignment of an AI admin agent to a task by the
-- super admin, at most one ACTIVE agent per task
-- (partial unique index), revoked rows kept as history,
-- autonomy bounded with default review_only. Nothing is
-- seeded, so no AI admin exists until assigned.
-- ============================================================

CREATE TABLE public.hb2_ai_admins (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    task text NOT NULL,
    display_name text NOT NULL,
    status text NOT NULL DEFAULT 'active',
    autonomy text NOT NULL DEFAULT 'review_only',
    config jsonb NOT NULL DEFAULT '{}'::jsonb,
    assigned_by text NOT NULL,
    assigned_at timestamptz NOT NULL DEFAULT now(),
    revoked_at timestamptz,
    last_run_at timestamptz,
    last_run_summary jsonb,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT hb2_ai_admins_task_check
        CHECK (
            task IN (
                'scholarship', 'jobs', 'grant',
                'fellowship', 'internship', 'training',
                'admission', 'application_issues',
                'account_issues'
            )
        ),
    CONSTRAINT hb2_ai_admins_display_name_check
        CHECK (length(trim(display_name)) > 0),
    CONSTRAINT hb2_ai_admins_status_check
        CHECK (status IN ('active', 'revoked')),
    CONSTRAINT hb2_ai_admins_autonomy_check
        CHECK (
            autonomy IN (
                'review_only', 'publish_approved',
                'auto_publish'
            )
        ),
    CONSTRAINT hb2_ai_admins_config_check
        CHECK (jsonb_typeof(config) = 'object'),
    CONSTRAINT hb2_ai_admins_assigned_by_check
        CHECK (length(trim(assigned_by)) > 0),
    CONSTRAINT hb2_ai_admins_revoked_pair_check
        CHECK (
            (status = 'active' AND revoked_at IS NULL)
            OR (status = 'revoked' AND revoked_at IS NOT NULL)
        ),
    CONSTRAINT hb2_ai_admins_last_run_summary_check
        CHECK (
            last_run_summary IS NULL
            OR jsonb_typeof(last_run_summary) = 'object'
        )
);

-- At most one ACTIVE agent per task; revoked history rows
-- never block a fresh assignment.
CREATE UNIQUE INDEX hb2_ai_admins_active_task_unique_idx
    ON public.hb2_ai_admins (task)
    WHERE status = 'active';

CREATE INDEX hb2_ai_admins_status_task_idx
    ON public.hb2_ai_admins (status, task);

-- ============================================================
-- 3. AGENT ACTIONS — recreated EMPTY, exactly as REVIEW-006
-- Definition copied verbatim from
-- HB2-AIADMINS-REVIEW-006-forward.sql section 3:
-- append-only log of every AI admin action, target_id
-- deliberately not a foreign key, details carries codes
-- and counts only, no updated_at.
-- ============================================================

CREATE TABLE public.hb2_agent_actions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    ai_admin_id uuid NOT NULL
        REFERENCES public.hb2_ai_admins(id) ON DELETE CASCADE,
    action text NOT NULL,
    target_type text,
    target_id uuid,
    details jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT hb2_agent_actions_action_check
        CHECK (length(trim(action)) > 0),
    CONSTRAINT hb2_agent_actions_details_check
        CHECK (jsonb_typeof(details) = 'object'),
    CONSTRAINT hb2_agent_actions_target_pair_check
        CHECK (
            (target_type IS NULL AND target_id IS NULL)
            OR (target_type IS NOT NULL AND target_id IS NOT NULL)
        )
);

CREATE INDEX hb2_agent_actions_admin_created_idx
    ON public.hb2_agent_actions (ai_admin_id, created_at DESC);

CREATE INDEX hb2_agent_actions_created_idx
    ON public.hb2_agent_actions (created_at DESC);

-- ============================================================
-- 4. JOB TYPE VOCABULARY RE-EXTENSION — 'agent_task'
-- Same drop/re-add pattern as REVIEW-006 section 4: the
-- REVIEW-005 vocabulary plus 'agent_task'. The wider
-- list accepts every existing row, so no job rows are
-- deleted or changed here.
-- ============================================================

ALTER TABLE public.hb2_jobs
    DROP CONSTRAINT IF EXISTS hb2_jobs_job_type_check;

ALTER TABLE public.hb2_jobs
    ADD CONSTRAINT hb2_jobs_job_type_check
        CHECK (
            job_type IN (
                'discovery_run', 'match_applicant',
                'match_opportunity', 'draft_application',
                'follow_up_check', 'deadline_reminder',
                'outcome_check', 'memory_update',
                'email_reply_process', 'agent_task'
            )
        );

-- ============================================================
-- RLS AND PRIVILEGES
-- Same matrix as REVIEW-002..006, exactly as REVIEW-006
-- set it for these two tables: RLS on, no policies,
-- browser roles get nothing, service_role only.
-- ============================================================

ALTER TABLE public.hb2_ai_admins ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hb2_agent_actions ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE
    public.hb2_ai_admins,
    public.hb2_agent_actions
FROM PUBLIC, anon, authenticated;

GRANT ALL ON TABLE
    public.hb2_ai_admins,
    public.hb2_agent_actions
TO service_role;

COMMIT;
