-- ============================================================
-- HONEYBADGER Phase 1 (HB2) — Agent automation rollback
-- Version: HB2-AGENTS-REVIEW-005
--
-- Undoes the REVIEW-005 forward migration: drops the five
-- agent-automation tables and the two outcome columns on
-- public.hb2_applications. Nothing else is touched: the other
-- 17 HB2 tables, all 5 functions, RLS settings, both Storage
-- buckets and the global send cap are exactly as they were.
-- REVIEW-005 modified no function and no index on a
-- pre-existing table (hb2_outbox and hb2_claim_send_slot were
-- deliberately left alone — see the forward header), so there
-- is no function body or prior index to restore here.
--
-- Data-loss warning: dropping the five tables destroys every
-- queued/running/finished job, every stored memory, every
-- match score, every notification and every scheduled or
-- completed follow-up (including draft_text). Dropping the
-- outcome columns destroys every recorded application outcome
-- and its timestamp. Applications and opportunities themselves
-- are untouched apart from losing those two columns; no
-- application, opportunity, applicant or outbox row is
-- deleted by this script.
--
-- Roll the Worker back first (or at least stop it reading and
-- writing the five tables and the outcome columns) before
-- running this: once the tables are gone, any query naming
-- them fails, and any insert or update naming outcome or
-- outcome_recorded_at fails with it. Queued jobs are lost, not
-- drained — stop the job runner and let running jobs finish,
-- or accept that in-flight agent work is abandoned.
-- ============================================================

BEGIN;

-- ============================================================
-- 1. AGENT TABLES
-- Dependency order: tables holding foreign keys to
-- pre-existing tables first (notifications, follow_ups,
-- matches), then the standalone tables (memories, jobs). The
-- five tables do not reference each other, so no CASCADE is
-- needed or used; a plain DROP TABLE fails loudly if some
-- later object has come to depend on one of them, which is
-- the correct behavior for a rollback. Indexes, constraints
-- and RLS settings on each table are dropped with it.
-- IF EXISTS keeps the rollback idempotent, in the
-- REVIEW-002/003/004 rollback style.
-- ============================================================

DROP TABLE IF EXISTS public.hb2_notifications;
DROP TABLE IF EXISTS public.hb2_follow_ups;
DROP TABLE IF EXISTS public.hb2_matches;
DROP TABLE IF EXISTS public.hb2_memories;
DROP TABLE IF EXISTS public.hb2_jobs;

-- ============================================================
-- 2. APPLICATION OUTCOME COLUMNS
-- The pair constraint is dropped first, explicitly, so the
-- column drops below cannot fail on it; the outcome check
-- constraint is dropped with the outcome column. IF EXISTS
-- keeps this idempotent. Every other column, constraint and
-- index on hb2_applications (including
-- hb2_applications_active_unique_idx) is untouched.
-- ============================================================

ALTER TABLE public.hb2_applications
    DROP CONSTRAINT IF EXISTS
        hb2_applications_outcome_pair_check;

ALTER TABLE public.hb2_applications
    DROP COLUMN IF EXISTS outcome_recorded_at;

ALTER TABLE public.hb2_applications
    DROP COLUMN IF EXISTS outcome;

COMMIT;
