-- ============================================================
-- HONEYBADGER Phase 1 (HB2) — Password login rollback
-- Version: HB2-REVIEW-009 (rollback)
--
-- DATA-LOSS WARNING: this rollback drops every stored
-- password hash/salt permanently. Every applicant and
-- the admin lose their password and return to
-- passwordless sign-in links under the pre-Stage-53
-- Worker. There is no restore: re-running the forward
-- migration recreates empty password columns and
-- everyone must set a password again.
--
-- Roll the Worker back to the pre-Stage-53 version
-- FIRST (or stop it): the Stage 53 Worker against
-- this rolled-back schema fails closed (generic
-- sign-in failure, set-password links cannot issue).
-- Live set-password tokens are invalidated and
-- historical purposes renamed back, mirroring the
-- forward migration.
-- ============================================================

BEGIN;

-- 1. Restore sign-in token purposes.
UPDATE public.hb2_login_tokens
   SET invalidated_at = now()
 WHERE purpose = 'set_password'
   AND consumed_at IS NULL
   AND invalidated_at IS NULL;

ALTER TABLE public.hb2_login_tokens
    DROP CONSTRAINT hb2_login_token_purpose_check;

UPDATE public.hb2_login_tokens
   SET purpose = 'sign_in'
 WHERE purpose = 'set_password';

ALTER TABLE public.hb2_login_tokens
    ADD CONSTRAINT hb2_login_token_purpose_check
        CHECK (purpose IN ('sign_in')),
    ALTER COLUMN purpose SET DEFAULT 'sign_in';

UPDATE public.hb2_admin_login_tokens
   SET invalidated_at = now()
 WHERE purpose = 'admin_set_password'
   AND consumed_at IS NULL
   AND invalidated_at IS NULL;

ALTER TABLE public.hb2_admin_login_tokens
    DROP CONSTRAINT hb2_admin_login_token_purpose_check;

UPDATE public.hb2_admin_login_tokens
   SET purpose = 'admin_sign_in'
 WHERE purpose = 'admin_set_password';

ALTER TABLE public.hb2_admin_login_tokens
    ADD CONSTRAINT hb2_admin_login_token_purpose_check
        CHECK (purpose IN ('admin_sign_in')),
    ALTER COLUMN purpose SET DEFAULT 'admin_sign_in';

-- 2. Restore the REVIEW-002 / REVIEW-003 consume
-- functions exactly (applicant: no purpose filter;
-- admin: 'admin_sign_in' filter).
CREATE OR REPLACE FUNCTION public.hb2_consume_login_token(
    p_token_hash text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_applicant_id uuid;
BEGIN
    UPDATE public.hb2_login_tokens
       SET consumed_at = now()
     WHERE token_hash = p_token_hash
       AND consumed_at IS NULL
       AND invalidated_at IS NULL
       AND expires_at > now()
    RETURNING applicant_id INTO v_applicant_id;

    IF NOT FOUND THEN
        RETURN NULL;
    END IF;

    UPDATE public.hb2_applicants
       SET email_verified_at = coalesce(email_verified_at, now()),
           updated_at = now()
     WHERE id = v_applicant_id;

    RETURN v_applicant_id;
END;
$$;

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

REVOKE ALL ON FUNCTION
    public.hb2_consume_login_token(text),
    public.hb2_consume_admin_login_token(text)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
    public.hb2_consume_login_token(text),
    public.hb2_consume_admin_login_token(text)
TO service_role;

-- 3. Drop password columns (DATA LOSS, see header).
ALTER TABLE public.hb2_applicants
    DROP CONSTRAINT IF EXISTS hb2_applicant_password_complete_check,
    DROP CONSTRAINT IF EXISTS hb2_applicant_password_salt_check,
    DROP CONSTRAINT IF EXISTS hb2_applicant_password_hash_check,
    DROP COLUMN IF EXISTS password_updated_at,
    DROP COLUMN IF EXISTS password_salt,
    DROP COLUMN IF EXISTS password_hash;

ALTER TABLE public.hb2_admin_allowlist
    DROP CONSTRAINT IF EXISTS hb2_admin_password_complete_check,
    DROP CONSTRAINT IF EXISTS hb2_admin_password_salt_check,
    DROP CONSTRAINT IF EXISTS hb2_admin_password_hash_check,
    DROP COLUMN IF EXISTS password_updated_at,
    DROP COLUMN IF EXISTS password_salt,
    DROP COLUMN IF EXISTS password_hash;

COMMIT;
