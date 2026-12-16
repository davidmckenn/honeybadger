-- ============================================================
-- HONEYBADGER Phase 1 (HB2) — Remove AI admins, add profiles
-- Version: HB2-PROFILE-REVIEW-007
-- Context: REVIEW-002..006 are live: 24 HB2 tables,
-- 5 functions, global send cap 0. REVIEW-006 added the
-- opportunity-template columns plus hb2_ai_admins and
-- hb2_agent_actions, and extended the hb2_jobs job_type
-- vocabulary with 'agent_task'.
--
-- Stage 12 user decision (2026-12-13): remove AI admins
-- entirely. There is a single human admin (via
-- hb2_admin_allowlist); the crawling/discovery system
-- already covers opportunity search, so a separate AI
-- admin roster is not wanted. In its place this stage
-- adds profile photos and the columns account pages need.
--
-- This migration does exactly four things:
--   1. Drops public.hb2_agent_actions, then
--      public.hb2_ai_admins. The AI admin roster
--      (assignments, autonomy settings, revocation
--      history) and the entire agent action log are
--      destroyed. Audit log rows from past agent actions
--      remain in public.hb2_audit_logs, which is not
--      touched. Opportunities an AI admin published stay
--      published; the REVIEW-006 opportunity-template
--      columns are also untouched.
--   2. Deletes queued/running 'agent_task' rows from
--      public.hb2_jobs (work queued for agents that no
--      longer exist), then restores the REVIEW-005
--      job_type CHECK vocabulary (without 'agent_task').
--      Terminal agent_task rows (done/failed/dead) are
--      NOT deleted by this script: if any exist, adding
--      the narrower check fails validation and the whole
--      transaction rolls back, so the operator decides
--      explicitly what to do with that history rather
--      than this migration destroying it silently.
--   3. Adds profile-photo columns to public.hb2_applicants:
--      avatar_url (nullable text, https only) and
--      use_email_photo (boolean, NOT NULL, DEFAULT true).
--      Existing applicants read avatar_url NULL and
--      use_email_photo true.
--   4. Adds account-page columns to
--      public.hb2_admin_allowlist: display_name (nullable
--      text, at most 120 characters), avatar_url
--      (nullable text, https only) and use_email_photo
--      (boolean, NOT NULL, DEFAULT true). Existing admin
--      rows read NULL / NULL / true.
--
-- Profile photo rendering (Worker behaviour, recorded
-- here because the columns exist for it): an explicit
-- avatar_url wins. Otherwise, only when use_email_photo
-- is true, the Worker renders an email-photo (Gravatar)
-- URL derived from a hash of the account email. Loading
-- that image reveals the email hash to Gravatar (the
-- browser requests the URL from Gravatar's servers), and
-- anyone who can see the rendered page can see the hash;
-- setting use_email_photo false opts out of that
-- disclosure entirely. The database checks enforce only
-- the https scheme and a 2048-character length bound on
-- avatar_url, not the host: the Worker must still treat
-- avatar_url as untrusted user input when rendering.
--
-- Gates: this migration authorizes no sending and no
-- publishing. The global send cap, applicant approval
-- and claim function are untouched (cap stays 0). No
-- function is created or modified (still 5), no RLS
-- policy is added, and no existing row's data is changed
-- apart from the queued/running agent_task deletions in
-- step 2 and the new-column defaults above. Table count
-- goes 24 -> 22.
--
-- Conventions follow REVIEW-002..006: one transaction,
-- named CHECK constraints, RLS enabled with no policies
-- (unchanged on hb2_applicants / hb2_admin_allowlist /
-- hb2_jobs), REVOKE from PUBLIC/anon/authenticated and
-- GRANT service_role only (unchanged; dropping the two
-- AI admin tables removes their grants with them). No
-- updated_at triggers: the Worker maintains updated_at
-- on every update. Plain DROP TABLE / ADD COLUMN without
-- IF EXISTS / IF NOT EXISTS, as in REVIEW-004..006: an
-- unexpected pre-existing or missing object fails the
-- migration rather than being silently accepted.
--
-- Execution requires separate explicit approval naming
-- this version. Worker code feature-detects these
-- columns (and the absence of the AI admin tables) and
-- degrades gracefully on either side of the migration,
-- so code-first or migration-first both work; profile
-- photos and account pages light up only after this
-- migration. Roll the Worker off any AI admin features
-- before or with this migration so nothing enqueues
-- agent_task jobs against the restored check. Run the
-- REVIEW-007 tests only after this forward migration.
-- ============================================================

BEGIN;

-- ============================================================
-- 1. DROP AI ADMIN TABLES
-- Actions first (foreign key to ai_admins), then the
-- roster. Plain DROP TABLE without CASCADE fails loudly
-- if a later object depends on either table, which is
-- the correct behavior. Indexes, check constraints, RLS
-- settings and grants drop with their tables. Past agent
-- activity remains visible only in hb2_audit_logs.
-- ============================================================

DROP TABLE public.hb2_agent_actions;
DROP TABLE public.hb2_ai_admins;

-- ============================================================
-- 2. JOB TYPE VOCABULARY RESTORE
-- Delete queued/running agent_task jobs (queued work for
-- agents that no longer exist), then restore the
-- REVIEW-005 check, using the same drop/re-add pattern
-- REVIEW-006 used to extend it. Terminal agent_task rows
-- are deliberately left in place (see header): if any
-- exist, the ADD CONSTRAINT fails and everything rolls
-- back for an explicit operator decision.
-- ============================================================

DELETE FROM public.hb2_jobs
 WHERE job_type = 'agent_task'
   AND status IN ('queued', 'running');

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
                'email_reply_process'
            )
        );

-- ============================================================
-- 3. APPLICANT PROFILE PHOTO COLUMNS
-- avatar_url is an explicit, user-supplied photo URL
-- (https only, bounded length). use_email_photo controls
-- the Gravatar fallback described in the header and
-- defaults true so existing applicants get an email
-- photo until they opt out or set an explicit URL.
-- ============================================================

ALTER TABLE public.hb2_applicants
    ADD COLUMN avatar_url text NULL
        CONSTRAINT hb2_applicants_avatar_url_check
            CHECK (
                avatar_url IS NULL
                OR (
                    avatar_url ~ '^https://'
                    AND length(avatar_url) <= 2048
                )
            ),
    ADD COLUMN use_email_photo boolean NOT NULL DEFAULT true;

-- ============================================================
-- 4. ADMIN ACCOUNT-PAGE COLUMNS
-- The single human admin gets the same profile-photo
-- columns as applicants, plus a display_name for the
-- account page (nullable: absence means the Worker
-- falls back to the email identity; never invented).
-- ============================================================

ALTER TABLE public.hb2_admin_allowlist
    ADD COLUMN display_name text NULL
        CONSTRAINT hb2_admin_allowlist_display_name_check
            CHECK (
                display_name IS NULL
                OR length(display_name) <= 120
            ),
    ADD COLUMN avatar_url text NULL
        CONSTRAINT hb2_admin_allowlist_avatar_url_check
            CHECK (
                avatar_url IS NULL
                OR (
                    avatar_url ~ '^https://'
                    AND length(avatar_url) <= 2048
                )
            ),
    ADD COLUMN use_email_photo boolean NOT NULL DEFAULT true;

COMMIT;
