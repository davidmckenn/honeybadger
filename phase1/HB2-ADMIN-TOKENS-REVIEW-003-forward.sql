-- ============================================================
-- HONEYBADGER Phase 1 (HB2) — Admin single-use login tokens
-- Version: HB2-ADMIN-TOKENS-REVIEW-003
-- Specification: HB2-PHASE1-SPEC-001 (incl. 2026-12-13 addendum);
-- user decision 2026-12-13: admin sign-in uses a token table
-- (single-use), replacing the provisional signed links.
--
-- Creates public.hb2_admin_login_tokens and
-- public.hb2_consume_admin_login_token(text), and extends
-- public.hb2_cleanup_expired_artifacts() to prune expired admin
-- tokens on the same 7-day retention as applicant login tokens.
-- No other object is created or altered; no seed records; the
-- global send cap and all REVIEW-002 objects are untouched.
-- Execution requires separate explicit approval naming this
-- version. The Worker code switch to table-backed admin tokens
-- must not be deployed before this migration is executed:
-- admin sign-in would fail closed (generic page, no link usable)
-- until the table and function exist.
-- ============================================================

BEGIN;

-- ============================================================
-- 1. ADMIN LOGIN TOKENS
-- Mirrors public.hb2_login_tokens, keyed by email instead of an
-- applicant id. No foreign key to hb2_admin_allowlist: an
-- allowlist row may be deactivated after a link is issued, and
-- consumption re-checks that the admin is still active (inside
-- hb2_consume_admin_login_token, and again in the Worker).
-- No updated_at: rows are write-once except for the lifecycle
-- timestamps, exactly like hb2_login_tokens.
-- ============================================================

CREATE TABLE public.hb2_admin_login_tokens (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    email_normalized text NOT NULL,
    token_hash text NOT NULL UNIQUE,
    purpose text NOT NULL DEFAULT 'admin_sign_in',
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL DEFAULT now() + interval '10 minutes',
    consumed_at timestamptz,
    invalidated_at timestamptz,
    requested_ip_hash text,

    CONSTRAINT hb2_admin_login_token_email_check
        CHECK (
            email_normalized = lower(email_normalized)
            AND position('@' IN email_normalized) > 1
            AND length(email_normalized) <= 254
        ),
    CONSTRAINT hb2_admin_login_token_hash_check
        CHECK (token_hash ~ '^[0-9a-f]{64}$'),
    CONSTRAINT hb2_admin_login_token_ip_hash_check
        CHECK (
            requested_ip_hash IS NULL
            OR requested_ip_hash ~ '^[0-9a-f]{64}$'
        ),
    CONSTRAINT hb2_admin_login_token_purpose_check
        CHECK (purpose IN ('admin_sign_in')),
    CONSTRAINT hb2_admin_login_token_expiry_check
        CHECK (expires_at > created_at),
    CONSTRAINT hb2_admin_login_token_lifecycle_check
        CHECK (NOT (consumed_at IS NOT NULL AND invalidated_at IS NOT NULL))
);

-- Invalidation on reissue touches only the email's live tokens.
CREATE INDEX hb2_admin_login_tokens_email_live_idx
    ON public.hb2_admin_login_tokens (email_normalized)
    WHERE consumed_at IS NULL AND invalidated_at IS NULL;

-- Cleanup prunes by expiry.
CREATE INDEX hb2_admin_login_tokens_expires_idx
    ON public.hb2_admin_login_tokens (expires_at);

-- ============================================================
-- 2. ATOMIC ADMIN LOGIN-TOKEN CONSUMPTION
-- Mirrors hb2_consume_login_token, with one deliberate addition:
-- the allowlist-active check is inside the function, in the same
-- atomic update. A link issued to an admin who has since been
-- deactivated returns NULL and is NOT consumed, so it cannot be
-- burned by a third party and works again only if the admin is
-- reactivated inside the 10-minute window. The Worker re-checks
-- the allowlist row after a successful consume (defense in
-- depth, and it needs the row id for the session).
-- Returns the admin email_normalized on success, NULL otherwise.
-- Every failure mode is indistinguishable to the caller.
-- ============================================================

CREATE OR REPLACE FUNCTION public.hb2_consume_admin_login_token(
    p_token_hash text
)
RETURNS text
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_email text;
BEGIN
    UPDATE public.hb2_admin_login_tokens t
       SET consumed_at = now()
     WHERE t.token_hash = p_token_hash
       AND t.purpose = 'admin_sign_in'
       AND t.consumed_at IS NULL
       AND t.invalidated_at IS NULL
       AND t.expires_at > now()
       AND EXISTS (
           SELECT 1
             FROM public.hb2_admin_allowlist a
            WHERE a.email_normalized = t.email_normalized
              AND a.is_active
       )
    RETURNING t.email_normalized INTO v_email;

    IF NOT FOUND THEN
        RETURN NULL;
    END IF;

    RETURN v_email;
END;
$$;

-- ============================================================
-- 3. CLEANUP EXTENSION
-- hb2_cleanup_expired_artifacts gains one delete: admin login
-- tokens expired more than 7 days ago, the same retention as
-- applicant login tokens, counted in the returned total. Every
-- existing statement is preserved exactly as REVIEW-002 defined
-- it. Without this, expired admin token rows (hashes only)
-- would accumulate forever; volume would be tiny (admin links
-- are rate-limited), but there is no reason to keep them.
-- CREATE OR REPLACE with the same signature preserves the
-- function's existing privileges; they are re-asserted below.
-- ============================================================

CREATE OR REPLACE FUNCTION public.hb2_cleanup_expired_artifacts()
RETURNS integer
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_total integer := 0;
    v_rows integer := 0;
BEGIN
    DELETE FROM public.hb2_login_tokens
     WHERE expires_at < now() - interval '7 days';
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    v_total := v_total + v_rows;

    DELETE FROM public.hb2_admin_login_tokens
     WHERE expires_at < now() - interval '7 days';
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    v_total := v_total + v_rows;

    DELETE FROM public.hb2_applicant_sessions
     WHERE expires_at < now() - interval '7 days'
        OR revoked_at < now() - interval '7 days';
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    v_total := v_total + v_rows;

    DELETE FROM public.hb2_admin_sessions
     WHERE expires_at < now() - interval '7 days'
        OR revoked_at < now() - interval '7 days';
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    v_total := v_total + v_rows;

    DELETE FROM public.hb2_rate_limits
     WHERE window_start < now() - interval '2 days';
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    v_total := v_total + v_rows;

    -- Recover stale claims that still have attempts left: outbox back to
    -- pending, application back to queued so it can be claimed again.
    -- Both updates are counted in the returned total.
    WITH stale AS (
        UPDATE public.hb2_outbox
           SET status = 'pending',
               next_attempt_at = now(),
               updated_at = now()
         WHERE status = 'sending'
           AND claimed_at < now() - interval '30 minutes'
           AND attempts < max_attempts
        RETURNING application_id
    ),
    reset_apps AS (
        UPDATE public.hb2_applications a
           SET status = 'queued',
               updated_at = now()
          FROM stale
         WHERE a.id = stale.application_id
           AND a.status = 'sending'
        RETURNING a.id
    )
    SELECT (SELECT count(*) FROM stale)
         + (SELECT count(*) FROM reset_apps)
      INTO v_rows;
    v_total := v_total + v_rows;

    -- Stale claims that exhausted their attempts go terminal instead of
    -- looping: outbox failed, application failed. Both updates counted.
    WITH exhausted AS (
        UPDATE public.hb2_outbox
           SET status = 'failed',
               last_error = coalesce(
                   last_error, 'stale claim exhausted attempts'
               ),
               updated_at = now()
         WHERE status = 'sending'
           AND claimed_at < now() - interval '30 minutes'
           AND attempts >= max_attempts
        RETURNING application_id
    ),
    failed_apps AS (
        UPDATE public.hb2_applications a
           SET status = 'failed',
               updated_at = now()
          FROM exhausted
         WHERE a.id = exhausted.application_id
           AND a.status = 'sending'
        RETURNING a.id
    )
    SELECT (SELECT count(*) FROM exhausted)
         + (SELECT count(*) FROM failed_apps)
      INTO v_rows;
    v_total := v_total + v_rows;

    RETURN v_total;
END;
$$;

-- ============================================================
-- RLS AND PRIVILEGES
-- Same matrix as REVIEW-002: RLS on, no policies, browser roles
-- get nothing, service_role only.
-- ============================================================

ALTER TABLE public.hb2_admin_login_tokens ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE
    public.hb2_admin_login_tokens
FROM PUBLIC, anon, authenticated;

GRANT ALL ON TABLE
    public.hb2_admin_login_tokens
TO service_role;

REVOKE ALL ON FUNCTION
    public.hb2_consume_admin_login_token(text),
    public.hb2_cleanup_expired_artifacts()
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
    public.hb2_consume_admin_login_token(text),
    public.hb2_cleanup_expired_artifacts()
TO service_role;

COMMIT;
