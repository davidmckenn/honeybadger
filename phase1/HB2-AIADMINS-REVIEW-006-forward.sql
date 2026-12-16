-- ============================================================
-- HONEYBADGER Phase 1 (HB2) — Opportunity template + AI admins
-- Version: HB2-AIADMINS-REVIEW-006
-- Context: REVIEW-002 (16 HB2 tables), REVIEW-003
-- (hb2_admin_login_tokens), REVIEW-004 (logo_url, public
-- bucket) and REVIEW-005 (jobs/memories/matches/
-- notifications/follow_ups + outcome columns) are live:
-- 22 HB2 tables, 5 functions, global send cap 0.
--
-- This migration does exactly four things:
--   1. Adds the HONEYBADGER opportunity-template columns to
--      public.hb2_opportunities: eligibility, benefits,
--      requirements, how_to_apply (all nullable text),
--      funding_type (nullable, bounded vocabulary) and
--      template_version (integer, default 1). Existing rows
--      read NULL template text and template_version 1.
--   2. Creates public.hb2_ai_admins: one row per assignment
--      of an AI admin agent to a task by the super admin
--      (the only human admin, via hb2_admin_allowlist).
--      At most one ACTIVE agent per task (partial unique
--      index); revoked rows are kept as history. Autonomy
--      is bounded: review_only / publish_approved /
--      auto_publish, default review_only.
--   3. Creates public.hb2_agent_actions: append-only log of
--      every AI admin action (codes/counts in details, no
--      personal data), so the super admin can audit and
--      revoke. Deleting an AI admin row deletes its log;
--      revocation is a status change, never a delete.
--   4. Extends the hb2_jobs job_type vocabulary with
--      'agent_task' so AI admins run through the existing
--      durable queue (claim, backoff, dead-letter).
--
-- Gates: this migration authorizes no sending and no
-- publishing. AI admins have no login, no session and no
-- dashboard; they act only as agent_task jobs. Publishing
-- permission comes solely from the autonomy value the
-- super admin sets here; the global send cap, applicant
-- approval and claim function are untouched (cap stays 0).
-- No function is created or modified (still 5), no RLS
-- policy is added, no existing row's data is changed.
--
-- Conventions follow REVIEW-002..005: one transaction,
-- named CHECK constraints, uuid PKs default
-- gen_random_uuid(), timestamptz throughout, RLS enabled
-- with no policies, REVOKE from PUBLIC/anon/authenticated,
-- GRANT service_role only. No updated_at triggers: the
-- Worker maintains updated_at on every update.
--
-- Execution requires separate explicit approval naming
-- this version. Worker code feature-detects these tables
-- and columns and degrades gracefully while absent, so
-- code-first or migration-first both work; AI admin
-- features light up only after this migration. Run the
-- REVIEW-006 tests only after this forward migration.
-- ============================================================

BEGIN;

-- ============================================================
-- 1. OPPORTUNITY TEMPLATE COLUMNS
-- The unique HONEYBADGER template: every crawled or
-- manually posted opportunity is rewritten into the same
-- sections (About = rewritten_summary, Eligibility,
-- Benefits/Funding, Requirements, How to apply, Deadline).
-- All template text is nullable: absence means the source
-- did not state it (never invented). funding_type is
-- nullable rather than defaulting to 'not_stated' so
-- "unknown" and "explicitly not stated" stay distinct;
-- the Worker renders a funding badge only when a real
-- value is present. template_version lets a future
-- template revision re-render or re-extract selectively.
-- Plain ADD COLUMN without IF NOT EXISTS, as in
-- REVIEW-004/005: a pre-existing column fails the
-- migration rather than being silently accepted.
-- ============================================================

ALTER TABLE public.hb2_opportunities
    ADD COLUMN eligibility text NULL,
    ADD COLUMN benefits text NULL,
    ADD COLUMN requirements text NULL,
    ADD COLUMN how_to_apply text NULL,
    ADD COLUMN funding_type text NULL
        CONSTRAINT hb2_opportunities_funding_type_check
            CHECK (
                funding_type IS NULL
                OR funding_type IN (
                    'fully_funded', 'partially_funded',
                    'self_funded', 'paid', 'unpaid',
                    'not_stated'
                )
            ),
    ADD COLUMN template_version integer NOT NULL DEFAULT 1
        CONSTRAINT hb2_opportunities_template_version_check
            CHECK (template_version >= 1);

-- ============================================================
-- 2. AI ADMINS — super-admin-assigned agent roster
-- task vocabulary: the seven opportunity categories plus
-- application_issues and account_issues. Rows are created
-- only when the super admin assigns an agent; nothing is
-- seeded here, so no AI admin exists until assigned.
-- assigned_by stores the super admin's normalized email
-- (the allowlist identity that made the assignment);
-- revoked_at is tied to status by check so an active
-- agent can never look revoked or vice versa. config is
-- Worker-owned jsonb (quality thresholds etc.); keep
-- personal data and secrets out of it. last_run_summary
-- holds counts/codes from the most recent run only.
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
-- 3. AGENT ACTIONS — append-only AI admin audit log
-- One row per action an AI admin takes (reviewed,
-- published, issue_reported, run_completed, ...).
-- target_type/target_id name the affected row when there
-- is one (opportunity/application/applicant); target_id
-- is deliberately not a foreign key because the target
-- table varies. details carries codes and counts only:
-- no email addresses, no letter text, no personal data.
-- No updated_at: rows are never modified after insert.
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
-- 4. JOB TYPE EXTENSION — 'agent_task'
-- AI admins run through the REVIEW-005 queue. The check
-- constraint is replaced with the same vocabulary plus
-- 'agent_task'; existing rows all satisfy the wider list.
-- Payload for agent_task carries {ai_admin_id, trigger,
-- opportunity_id?} identifiers/codes only.
-- ============================================================

ALTER TABLE public.hb2_jobs
    DROP CONSTRAINT hb2_jobs_job_type_check;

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
-- Same matrix as REVIEW-002..005: RLS on, no policies,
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
