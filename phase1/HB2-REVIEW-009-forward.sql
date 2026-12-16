-- ============================================================
-- HONEYBADGER Phase 1 (HB2) — Password login (Stage 53)
-- Version: HB2-REVIEW-009
-- Context: REVIEW-002..008 are live: 25 HB2 tables,
-- 5 functions, global send cap 0, sole human admin.
-- Founder decision 2026-12-16: passwordless sign-in is
-- stressful and is removed. Sign-in becomes email +
-- password for applicant and admin. A one-time email
-- link exists ONLY to set a first password (existing
-- accounts) or reset a forgotten one.
--
-- This migration does exactly these things:
--   1. Adds password_hash / password_salt /
--      password_updated_at to hb2_applicants and
--      hb2_admin_allowlist (all nullable: existing
--      accounts have no password until they set one).
--   2. Retires the sign-in token purposes:
--      hb2_login_tokens purpose 'sign_in' ->
--      'set_password'; hb2_admin_login_tokens purpose
--      'admin_sign_in' -> 'admin_set_password'
--      (CHECK constraints + column defaults).
--   3. Invalidates every still-live old-purpose token,
--      so no pre-migration sign-in link can be used
--      after this migration.
--   4. Replaces hb2_consume_login_token(text) and
--      hb2_consume_admin_login_token(text) with
--      purpose-filtered versions (same signatures and
--      privileges): only set-password tokens consume.
-- No table is created or dropped (still 25), no
-- function is created or dropped (still 5), no RLS
-- policy is added, no bucket is touched, and the
-- global send cap is untouched at 0.
--
-- Password storage (Worker-enforced, schema-floored):
-- PBKDF2-HMAC-SHA-256 via WebCrypto, 210000
-- iterations, per-account 16-byte random salt.
-- password_hash is self-describing
-- 'pbkdf2-sha256$<iterations>$<64-hex>'; password_salt
-- is the salt hex. The CHECKs below enforce that
-- shape and that hash/salt/updated_at are either all
-- present or all absent, so a plaintext or partial
-- credential can never be stored. Plaintext passwords
-- never reach the database.
--
-- Execution requires separate explicit approval naming
-- this version and its SHA-256. Deploy order: this
-- migration FIRST, then the Stage 53 Worker. Stage 53
-- code deployed first fails closed (password columns
-- absent: generic sign-in failure, set-password links
-- cannot issue). The pre-Stage-53 Worker deployed
-- after this migration also fails closed (its
-- 'sign_in' purpose inserts violate the new CHECK),
-- so migration and Worker switch are one release.
-- Run the REVIEW-009 tests only after this forward
-- migration.
-- ============================================================

BEGIN;

-- ============================================================
-- 1. APPLICANT PASSWORD COLUMNS
-- ============================================================

ALTER TABLE public.hb2_applicants
    ADD COLUMN password_hash text,
    ADD COLUMN password_salt text,
    ADD COLUMN password_updated_at timestamptz;

ALTER TABLE public.hb2_applicants
    ADD CONSTRAINT hb2_applicant_password_hash_check
        CHECK (
            password_hash IS NULL
            OR password_hash ~ '^pbkdf2-sha256\$[0-9]{4,7}\$[0-9a-f]{64}$'
        ),
    ADD CONSTRAINT hb2_applicant_password_salt_check
        CHECK (
            password_salt IS NULL
            OR password_salt ~ '^[0-9a-f]{32,128}$'
        ),
    ADD CONSTRAINT hb2_applicant_password_complete_check
        CHECK (
            (password_hash IS NULL
             AND password_salt IS NULL
             AND password_updated_at IS NULL)
            OR (password_hash IS NOT NULL
             AND password_salt IS NOT NULL
             AND password_updated_at IS NOT NULL)
        );

-- ============================================================
-- 2. ADMIN PASSWORD COLUMNS
-- ============================================================

ALTER TABLE public.hb2_admin_allowlist
    ADD COLUMN password_hash text,
    ADD COLUMN password_salt text,
    ADD COLUMN password_updated_at timestamptz;

ALTER TABLE public.hb2_admin_allowlist
    ADD CONSTRAINT hb2_admin_password_hash_check
        CHECK (
            password_hash IS NULL
            OR password_hash ~ '^pbkdf2-sha256\$[0-9]{4,7}\$[0-9a-f]{64}$'
        ),
    ADD CONSTRAINT hb2_admin_password_salt_check
        CHECK (
            password_salt IS NULL
            OR password_salt ~ '^[0-9a-f]{32,128}$'
        ),
    ADD CONSTRAINT hb2_admin_password_complete_check
        CHECK (
            (password_hash IS NULL
             AND password_salt IS NULL
             AND password_updated_at IS NULL)
            OR (password_hash IS NOT NULL
             AND password_salt IS NOT NULL
             AND password_updated_at IS NOT NULL)
        );

-- ============================================================
-- 3. RETIRE SIGN-IN TOKEN PURPOSES
-- Invalidate live old-purpose tokens first, DROP the
-- old purpose CHECKs before renaming purposes (the
-- rename would violate them), then add the new CHECKs
-- and defaults. Historical
-- consumed/invalidated rows keep their old purpose
-- value only if the new CHECK allows it — it does
-- not, so historical rows are rewritten to the new
-- purpose name. They are lifecycle records (hashes
-- only); the rename preserves count and timestamps.
-- ============================================================

UPDATE public.hb2_login_tokens
   SET invalidated_at = now()
 WHERE purpose = 'sign_in'
   AND consumed_at IS NULL
   AND invalidated_at IS NULL;

ALTER TABLE public.hb2_login_tokens
    DROP CONSTRAINT hb2_login_token_purpose_check;

UPDATE public.hb2_login_tokens
   SET purpose = 'set_password'
 WHERE purpose = 'sign_in';

ALTER TABLE public.hb2_login_tokens
    ADD CONSTRAINT hb2_login_token_purpose_check
        CHECK (purpose IN ('set_password')),
    ALTER COLUMN purpose SET DEFAULT 'set_password';

UPDATE public.hb2_admin_login_tokens
   SET invalidated_at = now()
 WHERE purpose = 'admin_sign_in'
   AND consumed_at IS NULL
   AND invalidated_at IS NULL;

ALTER TABLE public.hb2_admin_login_tokens
    DROP CONSTRAINT hb2_admin_login_token_purpose_check;

UPDATE public.hb2_admin_login_tokens
   SET purpose = 'admin_set_password'
 WHERE purpose = 'admin_sign_in';

ALTER TABLE public.hb2_admin_login_tokens
    ADD CONSTRAINT hb2_admin_login_token_purpose_check
        CHECK (purpose IN ('admin_set_password')),
    ALTER COLUMN purpose SET DEFAULT 'admin_set_password';

-- ============================================================
-- 4. PURPOSE-FILTERED TOKEN CONSUMPTION
-- Same signatures/privileges (CREATE OR REPLACE).
-- Applicant version gains the purpose filter the
-- REVIEW-002 original lacked; admin version swaps
-- 'admin_sign_in' for 'admin_set_password'. Email
-- verification on applicant consume is preserved:
-- using the set-password link proves mailbox control.
-- ============================================================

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
       AND purpose = 'set_password'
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
       AND t.purpose = 'admin_set_password'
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
-- PRIVILEGES (re-asserted; CREATE OR REPLACE already
-- preserves them). RLS/policies/grants on the altered
-- tables are unchanged: RLS on, no policies,
-- service_role only.
-- ============================================================

REVOKE ALL ON FUNCTION
    public.hb2_consume_login_token(text),
    public.hb2_consume_admin_login_token(text)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
    public.hb2_consume_login_token(text),
    public.hb2_consume_admin_login_token(text)
TO service_role;

COMMIT;
