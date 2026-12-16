-- ============================================================
-- HONEYBADGER Phase 1 (HB2) — Admin login tokens rollback
-- Version: HB2-ADMIN-TOKENS-REVIEW-003
--
-- Restores hb2_cleanup_expired_artifacts() to its exact
-- REVIEW-002 definition (without the admin-token delete, which
-- would otherwise fail once the table is gone), then drops the
-- consume function and the token table.
--
-- Data-loss warning: this destroys outstanding admin sign-in
-- links only. Admins request a fresh link; existing admin
-- sessions, the allowlist, and every REVIEW-002 object are
-- untouched. Rolling back also requires rolling the Worker back
-- to signed admin links (or admin sign-in fails closed).
-- ============================================================

BEGIN;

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

REVOKE ALL ON FUNCTION
    public.hb2_cleanup_expired_artifacts()
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
    public.hb2_cleanup_expired_artifacts()
TO service_role;

DROP FUNCTION IF EXISTS public.hb2_consume_admin_login_token(text);

DROP TABLE IF EXISTS public.hb2_admin_login_tokens;

COMMIT;
