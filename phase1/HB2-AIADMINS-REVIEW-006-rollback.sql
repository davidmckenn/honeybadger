-- ============================================================
-- HONEYBADGER Phase 1 (HB2) — Template + AI admins rollback
-- Version: HB2-AIADMINS-REVIEW-006
--
-- Undoes the REVIEW-006 forward migration: drops
-- hb2_agent_actions and hb2_ai_admins, drops the six
-- opportunity-template columns, and restores the
-- REVIEW-005 hb2_jobs job_type vocabulary (without
-- 'agent_task'). Nothing else is touched: the other
-- 22 HB2 tables, all 5 functions, RLS settings, both
-- Storage buckets and the global send cap are exactly
-- as they were.
--
-- Data-loss warning: dropping the two tables destroys
-- the AI admin roster (assignments, autonomy settings,
-- revocation history) and the entire agent action log.
-- Dropping the template columns destroys every extracted
-- eligibility/benefits/requirements/how-to-apply text,
-- funding type and template version. Opportunities
-- themselves are untouched apart from losing those
-- columns; no opportunity, applicant or application row
-- is deleted by this script. Opportunities an AI admin
-- published stay published — unpublish them from the
-- admin dashboard first if that is wanted.
--
-- Order matters: any queued/running 'agent_task' jobs
-- are deleted first, because restoring the narrower
-- job_type check would fail while they exist. That
-- deletion is part of this rollback and is the only row
-- deletion it performs. Roll the Worker back first (or
-- stop it enqueueing agent_task jobs and reading the
-- template columns) before running this.
-- ============================================================

BEGIN;

-- ============================================================
-- 1. AGENT TABLES
-- Actions first (foreign key to ai_admins), then the
-- roster. Plain DROP TABLE without CASCADE fails loudly
-- if a later object depends on either table, which is
-- the correct behavior for a rollback. IF EXISTS keeps
-- the rollback idempotent, in the prior rollback style.
-- ============================================================

DROP TABLE IF EXISTS public.hb2_agent_actions;
DROP TABLE IF EXISTS public.hb2_ai_admins;

-- ============================================================
-- 2. JOB TYPE VOCABULARY RESTORE
-- Delete agent_task jobs (queued work for agents that no
-- longer exist), then restore the REVIEW-005 check.
-- ============================================================

DELETE FROM public.hb2_jobs WHERE job_type = 'agent_task';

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
                'email_reply_process'
            )
        );

-- ============================================================
-- 3. TEMPLATE COLUMNS
-- Check constraints drop with their columns. Every other
-- column, constraint and index on hb2_opportunities is
-- untouched.
-- ============================================================

ALTER TABLE public.hb2_opportunities
    DROP COLUMN IF EXISTS template_version;

ALTER TABLE public.hb2_opportunities
    DROP COLUMN IF EXISTS funding_type;

ALTER TABLE public.hb2_opportunities
    DROP COLUMN IF EXISTS how_to_apply;

ALTER TABLE public.hb2_opportunities
    DROP COLUMN IF EXISTS requirements;

ALTER TABLE public.hb2_opportunities
    DROP COLUMN IF EXISTS benefits;

ALTER TABLE public.hb2_opportunities
    DROP COLUMN IF EXISTS eligibility;

COMMIT;
