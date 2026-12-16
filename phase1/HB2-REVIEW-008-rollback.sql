-- ============================================================
-- HONEYBADGER Phase 1 (HB2) — Research runs + evidence
-- rollback
-- Version: HB2-REVIEW-008
--
-- Undoes the REVIEW-008 forward migration: drops
-- hb2_evidence, hb2_research_steps and
-- hb2_research_runs in dependency order (evidence and
-- steps reference runs; evidence also references
-- hb2_opportunities, which is NOT touched). Table count
-- goes 25 -> 22. Nothing else is touched: the other
-- 22 HB2 tables, all 5 functions, RLS settings, both
-- Storage buckets and the global send cap (still 0) are
-- exactly as they were.
--
-- DATA-LOSS WARNING: this rollback destroys every
-- research run, step and evidence row permanently,
-- including the proof record behind any opportunity
-- published on confirmed evidence. Published
-- opportunities themselves survive, but their evidence
-- trail does not. There is no restore: re-running the
-- forward migration recreates empty tables only.
-- Export these tables first if the record matters.
--
-- Roll the Worker back first (or stop it writing these
-- tables) before running this; a Worker still inserting
-- research/evidence rows will fail against the dropped
-- tables. IF EXISTS keeps the rollback idempotent, in
-- the prior rollback style.
-- ============================================================

BEGIN;

-- Evidence first: it references runs and opportunities.
DROP TABLE IF EXISTS public.hb2_evidence;

-- Steps next: they reference runs (cascade would also
-- remove them with the run table; explicit is clearer).
DROP TABLE IF EXISTS public.hb2_research_steps;

-- Runs last: nothing references them any more.
DROP TABLE IF EXISTS public.hb2_research_runs;

COMMIT;
