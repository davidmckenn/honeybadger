-- ============================================================
-- HONEYBADGER Phase 1 (HB2) — Agent automation tables
-- Version: HB2-AGENTS-REVIEW-005
-- Context: REVIEW-002 (16 HB2 tables), REVIEW-003
-- (hb2_admin_login_tokens, 5th function) and REVIEW-004
-- (hb2_opportunities.logo_url, hb2-public-assets bucket) are
-- live: 17 HB2 tables, 5 functions, global send cap 0.
--
-- This migration does exactly three things:
--   1. Creates five agent-automation tables: hb2_jobs,
--      hb2_memories, hb2_matches, hb2_notifications and
--      hb2_follow_ups (17 -> 22 HB2 tables).
--   2. Adds nullable outcome / outcome_recorded_at to
--      public.hb2_applications (absent in REVIEW-002; the
--      status vocabulary records lifecycle, not result).
--   3. Nothing else. No function is created or modified (still
--      5), no existing row's data is changed (existing
--      applications get outcome NULL), no RLS policy is added,
--      and the global send cap is untouched at 0.
--
-- FOLLOW-UP SENDING DECISION — hb2_outbox IS NOT ALTERED.
-- Evidence from REVIEW-002/003, checked before writing this:
--   * hb2_outbox.application_id is NOT NULL UNIQUE: one outbox
--     row per application, ever; retries update the same row.
--     A second (follow-up) send for the same application is
--     impossible without changing that uniqueness.
--   * hb2_claim_send_slot(uuid, text) is application-shaped,
--     not a generic email claim: it requires the application
--     status to be 'queued', re-checks approval content hash,
--     consent, and that the opportunity is still published and
--     unexpired, then flips the APPLICATION to 'sending'. A
--     follow-up is sent after the application is 'sent',
--     often after the deadline — it would return 'not_queued'
--     or 'opportunity_expired', and re-queueing the application
--     to satisfy it would corrupt the application lifecycle.
--   * hb2_cleanup_expired_artifacts() (REVIEW-003 version)
--     recovers stale 'sending' outbox rows by flipping the
--     application back to 'queued' or 'failed'. A stale
--     follow-up row would flip an already-sent application.
--   * hb2_application_events has no follow-up event types, so
--     claim outcomes would pollute the application audit trail
--     as 'send_claimed' / 'send_blocked'.
-- The minimal-looking fix (hb2_outbox.kind plus a partial
-- unique index) is therefore not minimal: it also requires
-- modifying both safety-critical functions above, changing
-- what the cap/daily-limit counts mean, and breaking the
-- one-row-per-application assumption existing Worker code is
-- built on — while still leaving follow-up approval semantics
-- undesigned. That is a separate reviewed change, not a rider
-- on this migration.
--
-- Instead, hb2_follow_ups below records scheduling, draft text
-- and sent_at only. This migration authorizes no sending:
-- draft_text is a draft, sent_at is a record the Worker sets
-- only after a send that was separately approved, and the
-- standing gates are unchanged (no contacting an organisation
-- without the applicant's separate explicit approval for that
-- specific message; global send cap stays 0).
--
-- Future design note (REVIEW-006 or later, own approval):
-- a separate hb2_follow_up_sends table mirroring hb2_outbox —
-- follow_up_id uuid NOT NULL UNIQUE FK hb2_follow_ups ON
-- DELETE CASCADE, idempotency_key text NOT NULL UNIQUE,
-- recipient_email, subject, body_text, body_html,
-- content_snapshot jsonb, provider 'brevo', status
-- pending/sending/sent/failed/cancelled, attempts/max_attempts,
-- next_attempt_at, claimed_at, sent_at, last_error,
-- provider_message_id, created_at/updated_at — plus a new
-- hb2_claim_follow_up_send_slot function that locks the same
-- hb2_settings cap row and counts claimed sends across BOTH
-- outbox tables against the global cap, checks the follow-up's
-- own approval state (to be designed: who approves draft_text,
-- and how the approved text is hash-bound), and a cleanup
-- extension for its stale claims that never touches
-- hb2_applications.status. Notification emails
-- (hb2_notifications.emailed_at) need the same treatment or an
-- explicitly approved separate route; hb2_outbox is
-- application-only and must not be reused for them either.
--
-- Conventions follow REVIEW-002/003/004: one transaction,
-- named CHECK constraints, uuid PKs default gen_random_uuid(),
-- timestamptz throughout, RLS enabled with no policies,
-- REVOKE from PUBLIC/anon/authenticated, GRANT service_role
-- only. There is no ensure_rls trigger in the prior files and
-- none is added here; RLS is enabled explicitly per table.
-- No updated_at triggers: the Worker maintains updated_at on
-- every update, as it already does for REVIEW-002 tables.
--
-- Execution requires separate explicit approval naming this
-- version. Deploy order: this migration first, then Worker
-- code that references the new tables/columns; Worker code
-- deployed first would fail on missing relations. Run the
-- REVIEW-005 tests only after this forward migration.
-- ============================================================

BEGIN;

-- ============================================================
-- 1. JOBS — durable agent work queue
-- payload carries ids only (applicant/opportunity/application/
-- follow-up/notification uuids and small routing values): no
-- email addresses, no message bodies, no secrets, no personal
-- data. The Worker re-reads current state by id when the job
-- runs, so a stale payload can never resurrect stale content.
-- dedupe_key is a Worker-chosen stable key for work that must
-- not be queued twice while active, e.g.
-- 'match_applicant:<applicant uuid>'; it must not contain
-- personal data either. The partial unique index enforces at
-- most one queued/running job per dedupe_key; once that job
-- reaches done/failed/dead, the same key may be queued again.
-- Jobs with dedupe_key NULL are never deduplicated.
-- Claim order is the index order: status, then run_after
-- (earliest due first), then priority ascending (lower runs
-- sooner; default 100). The Worker claims with
-- SELECT ... WHERE status = 'queued' AND run_after <= now()
-- ORDER BY run_after, priority FOR UPDATE SKIP LOCKED, then
-- sets status 'running', locked_at and locked_by together
-- (the pair check enforces both-or-neither). Stale 'running'
-- jobs are reclaimed by locked_at age via the partial index;
-- attempts/max_attempts bound retries, 'dead' is terminal.
-- ============================================================

CREATE TABLE public.hb2_jobs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    job_type text NOT NULL,
    status text NOT NULL DEFAULT 'queued',
    payload jsonb NOT NULL DEFAULT '{}'::jsonb,
    priority integer NOT NULL DEFAULT 100,
    run_after timestamptz NOT NULL DEFAULT now(),
    attempts integer NOT NULL DEFAULT 0,
    max_attempts integer NOT NULL DEFAULT 5,
    locked_at timestamptz,
    locked_by text,
    last_error text,
    dedupe_key text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT hb2_jobs_job_type_check
        CHECK (
            job_type IN (
                'discovery_run', 'match_applicant',
                'match_opportunity', 'draft_application',
                'follow_up_check', 'deadline_reminder',
                'outcome_check', 'memory_update',
                'email_reply_process'
            )
        ),
    CONSTRAINT hb2_jobs_status_check
        CHECK (
            status IN ('queued', 'running', 'done', 'failed', 'dead')
        ),
    CONSTRAINT hb2_jobs_payload_check
        CHECK (jsonb_typeof(payload) = 'object'),
    CONSTRAINT hb2_jobs_attempts_check
        CHECK (attempts >= 0),
    CONSTRAINT hb2_jobs_max_attempts_check
        CHECK (max_attempts > 0),
    CONSTRAINT hb2_jobs_lock_pair_check
        CHECK (
            (locked_at IS NULL AND locked_by IS NULL)
            OR (locked_at IS NOT NULL AND locked_by IS NOT NULL)
        ),
    CONSTRAINT hb2_jobs_dedupe_key_check
        CHECK (
            dedupe_key IS NULL OR length(trim(dedupe_key)) > 0
        )
);

CREATE UNIQUE INDEX hb2_jobs_dedupe_active_unique_idx
    ON public.hb2_jobs (dedupe_key)
    WHERE status IN ('queued', 'running')
      AND dedupe_key IS NOT NULL;

CREATE INDEX hb2_jobs_claim_idx
    ON public.hb2_jobs (status, run_after, priority);

-- Stale-lock reclaim scans only running jobs, by lock age.
CREATE INDEX hb2_jobs_running_locked_idx
    ON public.hb2_jobs (locked_at)
    WHERE status = 'running';

-- ============================================================
-- 2. MEMORIES — durable agent memory, one row per fact
-- owner_id is deliberately not a foreign key: ownership is
-- polymorphic (applicant / organization / source / system)
-- and there is no organizations table to reference. The
-- Worker validates that a non-system owner exists before
-- writing, and owns orphan cleanup (e.g. deleting an
-- applicant's memories when the applicant is deleted — there
-- is no cascade here, by design, and a memory_update job is
-- the place to do it). owner_type 'system' is the only
-- ownerless kind; every other kind must name an owner, so a
-- memory can never silently become global. value is free-form
-- jsonb (object, array or scalar); keep personal data to the
-- minimum the fact needs. confidence is 0..1, source records
-- provenance: 'explicit' (the owner stated it), 'inferred'
-- (the agent derived it), 'system' (platform-derived).
--
-- Uniqueness uses NULLS NOT DISTINCT (PostgreSQL 15+; this
-- project is PG 17) so system memories (owner_id NULL) are
-- deduplicated on (owner_type, memory_type, key) exactly like
-- owned ones. With a plain UNIQUE, NULL owner_ids would never
-- conflict and duplicate system facts would accumulate. The
-- Worker upserts ON CONFLICT (owner_type, owner_id,
-- memory_type, key) — note the conflict target must repeat
-- the constraint columns; NULL owner_id conflicts work
-- because the index treats NULLs as equal.
-- ============================================================

CREATE TABLE public.hb2_memories (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_type text NOT NULL,
    owner_id uuid,
    memory_type text NOT NULL,
    key text NOT NULL,
    value jsonb NOT NULL DEFAULT '{}'::jsonb,
    confidence numeric NOT NULL DEFAULT 1,
    source text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT hb2_memories_owner_type_check
        CHECK (
            owner_type IN (
                'applicant', 'organization', 'source', 'system'
            )
        ),
    CONSTRAINT hb2_memories_owner_pair_check
        CHECK (
            (owner_type = 'system' AND owner_id IS NULL)
            OR (owner_type <> 'system' AND owner_id IS NOT NULL)
        ),
    CONSTRAINT hb2_memories_memory_type_check
        CHECK (
            memory_type IN (
                'preference', 'outcome', 'pattern', 'fact'
            )
        ),
    CONSTRAINT hb2_memories_key_check
        CHECK (length(trim(key)) > 0),
    CONSTRAINT hb2_memories_confidence_check
        CHECK (confidence >= 0 AND confidence <= 1),
    CONSTRAINT hb2_memories_source_check
        CHECK (source IN ('explicit', 'inferred', 'system')),
    CONSTRAINT hb2_memories_owner_key_unique
        UNIQUE NULLS NOT DISTINCT
        (owner_type, owner_id, memory_type, key)
);

-- ============================================================
-- 3. MATCHES — applicant/opportunity match scores
-- One row per (applicant, opportunity) pair; re-matching
-- updates score/reasons in place (Worker upsert on the unique
-- constraint) and must not reset a 'seen'/'dismissed'/
-- 'applied' status back to 'new' — that is Worker logic, the
-- schema only bounds the vocabulary. reasons is a jsonb array
-- of short reason codes/strings for display; keep personal
-- data out of it. Deleting the applicant or the opportunity
-- deletes its matches.
-- ============================================================

CREATE TABLE public.hb2_matches (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    applicant_id uuid NOT NULL
        REFERENCES public.hb2_applicants(id) ON DELETE CASCADE,
    opportunity_id uuid NOT NULL
        REFERENCES public.hb2_opportunities(id) ON DELETE CASCADE,
    score integer NOT NULL,
    reasons jsonb NOT NULL DEFAULT '[]'::jsonb,
    status text NOT NULL DEFAULT 'new',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT hb2_matches_score_check
        CHECK (score >= 0 AND score <= 100),
    CONSTRAINT hb2_matches_reasons_check
        CHECK (jsonb_typeof(reasons) = 'array'),
    CONSTRAINT hb2_matches_status_check
        CHECK (
            status IN ('new', 'seen', 'dismissed', 'applied')
        ),
    CONSTRAINT hb2_matches_applicant_opportunity_unique
        UNIQUE (applicant_id, opportunity_id)
);

CREATE INDEX hb2_matches_applicant_status_score_idx
    ON public.hb2_matches (applicant_id, status, score DESC);

-- Opportunity-side lookup and cascade-delete support.
CREATE INDEX hb2_matches_opportunity_idx
    ON public.hb2_matches (opportunity_id);

-- ============================================================
-- 4. NOTIFICATIONS — in-app applicant notifications
-- No updated_at: rows are write-once except read_at and
-- emailed_at, which the Worker stamps directly (same pattern
-- as the token tables). emailed_at records that a notification
-- email was actually sent through a separately approved route;
-- it is not set at creation and hb2_outbox must not be used
-- for notification email (see header). application_id /
-- opportunity_id are optional context links: deleting the
-- application or opportunity nulls the link and keeps the
-- notification; deleting the applicant deletes notifications.
-- ============================================================

CREATE TABLE public.hb2_notifications (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    applicant_id uuid NOT NULL
        REFERENCES public.hb2_applicants(id) ON DELETE CASCADE,
    kind text NOT NULL,
    title text NOT NULL,
    body text NOT NULL DEFAULT '',
    application_id uuid
        REFERENCES public.hb2_applications(id) ON DELETE SET NULL,
    opportunity_id uuid
        REFERENCES public.hb2_opportunities(id) ON DELETE SET NULL,
    read_at timestamptz,
    emailed_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT hb2_notifications_kind_check
        CHECK (
            kind IN (
                'match_found', 'deadline_reminder',
                'follow_up_due', 'outcome_check',
                'application_update'
            )
        ),
    CONSTRAINT hb2_notifications_title_check
        CHECK (length(trim(title)) > 0)
);

-- Unread-first inbox listing: read_at NULL sorts first in
-- ASC order, newest first within each group.
CREATE INDEX hb2_notifications_applicant_read_created_idx
    ON public.hb2_notifications
    (applicant_id, read_at, created_at DESC);

-- Context-link lookup and SET NULL cascade support.
CREATE INDEX hb2_notifications_application_idx
    ON public.hb2_notifications (application_id);

CREATE INDEX hb2_notifications_opportunity_idx
    ON public.hb2_notifications (opportunity_id);

-- ============================================================
-- 5. FOLLOW-UPS — scheduled post-application follow-ups
-- Scheduling and drafting only (see header for why sending is
-- not wired to hb2_outbox). draft_text is an unapproved draft
-- until the applicant approves that specific message through
-- whatever approval flow a future reviewed change defines;
-- sent_at is stamped only after an approved send, and the
-- check below ties it to status 'done' so a scheduled/due/
-- skipped follow-up can never look sent. Deleting the
-- application deletes its follow-ups.
-- ============================================================

CREATE TABLE public.hb2_follow_ups (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    application_id uuid NOT NULL
        REFERENCES public.hb2_applications(id) ON DELETE CASCADE,
    due_at timestamptz NOT NULL,
    kind text NOT NULL,
    status text NOT NULL DEFAULT 'scheduled',
    note text,
    draft_text text,
    sent_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT hb2_follow_ups_kind_check
        CHECK (
            kind IN ('check_in', 'thank_you', 'outcome_ask')
        ),
    CONSTRAINT hb2_follow_ups_status_check
        CHECK (
            status IN ('scheduled', 'due', 'done', 'skipped')
        ),
    CONSTRAINT hb2_follow_ups_sent_check
        CHECK (sent_at IS NULL OR status = 'done')
);

CREATE INDEX hb2_follow_ups_status_due_idx
    ON public.hb2_follow_ups (status, due_at);

CREATE INDEX hb2_follow_ups_application_idx
    ON public.hb2_follow_ups (application_id);

-- ============================================================
-- 6. APPLICATION OUTCOME COLUMNS
-- REVIEW-002 hb2_applications has no outcome fields (checked:
-- status/approval/queued/sent lifecycle only). Additive only:
-- both columns nullable, no default, existing rows read NULL
-- (outcome unknown / not yet recorded). outcome is the result
-- reported for a sent application, distinct from status: e.g.
-- status stays 'sent' with outcome 'interview'. The pair
-- check forces outcome and outcome_recorded_at to be set (or
-- cleared) together, in one UPDATE, so an outcome can never
-- exist without knowing when it was recorded. Plain ADD
-- COLUMN without IF NOT EXISTS, as in REVIEW-004: if either
-- column already exists, this migration fails and rolls back
-- rather than accepting a column created by something else.
-- ============================================================

ALTER TABLE public.hb2_applications
    ADD COLUMN outcome text NULL
        CONSTRAINT hb2_applications_outcome_check
            CHECK (
                outcome IS NULL
                OR outcome IN (
                    'interview', 'rejected', 'offer',
                    'no_response'
                )
            ),
    ADD COLUMN outcome_recorded_at timestamptz NULL,
    ADD CONSTRAINT hb2_applications_outcome_pair_check
        CHECK (
            (outcome IS NULL AND outcome_recorded_at IS NULL)
            OR
            (outcome IS NOT NULL AND outcome_recorded_at IS NOT NULL)
        );

-- ============================================================
-- RLS AND PRIVILEGES
-- Same matrix as REVIEW-002/003: RLS on, no policies, browser
-- roles get nothing, service_role only. No browser grants.
-- ============================================================

ALTER TABLE public.hb2_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hb2_memories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hb2_matches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hb2_notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hb2_follow_ups ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE
    public.hb2_jobs,
    public.hb2_memories,
    public.hb2_matches,
    public.hb2_notifications,
    public.hb2_follow_ups
FROM PUBLIC, anon, authenticated;

GRANT ALL ON TABLE
    public.hb2_jobs,
    public.hb2_memories,
    public.hb2_matches,
    public.hb2_notifications,
    public.hb2_follow_ups
TO service_role;

COMMIT;
