-- ============================================================
-- HONEYBADGER Phase 1 (HB2) — Forward migration
-- Version: HB2-PHASE1-REVIEW-002
-- Specification: HB2-PHASE1-SPEC-001 (incl. 2026-12-13 addendum)
-- Creates only the 16 HB2 tables and 4 functions. No seed records,
-- no Storage bucket, no legacy object altered, no Worker change.
-- Execution requires separate explicit approval naming this version.
-- ============================================================

BEGIN;

-- ============================================================
-- 1. APPLICANTS
-- ============================================================

CREATE TABLE public.hb2_applicants (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    email_normalized text NOT NULL UNIQUE,
    full_name text NOT NULL,
    phone text,
    country_code text,
    email_verified_at timestamptz,
    is_paused boolean NOT NULL DEFAULT false,
    paused_at timestamptz,
    paused_reason text,
    application_mode text NOT NULL DEFAULT 'review_first',
    daily_send_limit integer NOT NULL DEFAULT 3,
    ai_consent_at timestamptz,
    ai_consent_version text,
    full_automation_authorized_at timestamptz,
    deleted_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT hb2_applicants_email_check
        CHECK (
            email_normalized = lower(email_normalized)
            AND position('@' IN email_normalized) > 1
        ),
    CONSTRAINT hb2_applicants_name_check
        CHECK (length(trim(full_name)) > 0),
    CONSTRAINT hb2_applicants_country_check
        CHECK (country_code IS NULL OR country_code ~ '^[A-Z]{2}$'),
    CONSTRAINT hb2_applicants_mode_check
        CHECK (application_mode IN ('review_first', 'full_automation')),
    CONSTRAINT hb2_applicants_daily_limit_check
        CHECK (daily_send_limit BETWEEN 1 AND 10),
    CONSTRAINT hb2_applicants_ai_consent_pair_check
        CHECK (
            (ai_consent_at IS NULL AND ai_consent_version IS NULL)
            OR
            (ai_consent_at IS NOT NULL AND ai_consent_version IS NOT NULL)
        ),
    CONSTRAINT hb2_applicants_full_auto_auth_check
        CHECK (
            application_mode <> 'full_automation'
            OR full_automation_authorized_at IS NOT NULL
        )
);

-- ============================================================
-- 2. LOGIN TOKENS
-- ============================================================

CREATE TABLE public.hb2_login_tokens (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    applicant_id uuid NOT NULL
        REFERENCES public.hb2_applicants(id) ON DELETE CASCADE,
    token_hash text NOT NULL UNIQUE,
    purpose text NOT NULL DEFAULT 'sign_in',
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL DEFAULT now() + interval '10 minutes',
    consumed_at timestamptz,
    invalidated_at timestamptz,
    requested_ip_hash text,

    CONSTRAINT hb2_login_token_hash_check
        CHECK (token_hash ~ '^[0-9a-f]{64}$'),
    CONSTRAINT hb2_login_token_ip_hash_check
        CHECK (
            requested_ip_hash IS NULL
            OR requested_ip_hash ~ '^[0-9a-f]{64}$'
        ),
    CONSTRAINT hb2_login_token_purpose_check
        CHECK (purpose IN ('sign_in')),
    CONSTRAINT hb2_login_token_expiry_check
        CHECK (expires_at > created_at),
    CONSTRAINT hb2_login_token_lifecycle_check
        CHECK (NOT (consumed_at IS NOT NULL AND invalidated_at IS NOT NULL))
);

CREATE INDEX hb2_login_tokens_applicant_created_idx
    ON public.hb2_login_tokens (applicant_id, created_at DESC);

-- ============================================================
-- 3. APPLICANT SESSIONS
-- ============================================================

CREATE TABLE public.hb2_applicant_sessions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    applicant_id uuid NOT NULL
        REFERENCES public.hb2_applicants(id) ON DELETE CASCADE,
    session_hash text NOT NULL UNIQUE,
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL,
    last_seen_at timestamptz,
    revoked_at timestamptz,
    ip_hash text,

    CONSTRAINT hb2_applicant_session_hash_check
        CHECK (session_hash ~ '^[0-9a-f]{64}$'),
    CONSTRAINT hb2_applicant_session_ip_hash_check
        CHECK (ip_hash IS NULL OR ip_hash ~ '^[0-9a-f]{64}$'),
    CONSTRAINT hb2_applicant_session_expiry_check
        CHECK (expires_at > created_at)
);

CREATE INDEX hb2_applicant_sessions_applicant_idx
    ON public.hb2_applicant_sessions (applicant_id);

-- ============================================================
-- 4. RATE LIMITS
-- ============================================================

CREATE TABLE public.hb2_rate_limits (
    scope text NOT NULL,
    key_hash text NOT NULL,
    window_start timestamptz NOT NULL,
    count integer NOT NULL DEFAULT 0,
    updated_at timestamptz NOT NULL DEFAULT now(),

    PRIMARY KEY (scope, key_hash, window_start),

    CONSTRAINT hb2_rate_limit_scope_check
        CHECK (scope ~ '^[a-z0-9_]{1,64}$'),
    CONSTRAINT hb2_rate_limit_hash_check
        CHECK (key_hash ~ '^[0-9a-f]{64}$'),
    CONSTRAINT hb2_rate_limit_count_check
        CHECK (count >= 0)
);

-- ============================================================
-- 5. SOURCES
-- ============================================================

CREATE TABLE public.hb2_sources (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text NOT NULL UNIQUE,
    source_type text NOT NULL,
    base_url text,
    is_active boolean NOT NULL DEFAULT false,
    terms_reviewed_at timestamptz,
    robots_reviewed_at timestamptz,
    config jsonb NOT NULL DEFAULT '{}'::jsonb,
    last_checked_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT hb2_sources_type_check
        CHECK (source_type IN ('website', 'rss', 'api', 'manual')),
    CONSTRAINT hb2_sources_base_url_check
        CHECK (base_url IS NULL OR base_url ~ '^https?://')
);

-- ============================================================
-- 6. OPPORTUNITIES
-- ============================================================

CREATE TABLE public.hb2_opportunities (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    source_id uuid NOT NULL
        REFERENCES public.hb2_sources(id) ON DELETE RESTRICT,
    title text NOT NULL,
    organization text NOT NULL,
    category text NOT NULL,
    country_code text,
    location_text text,
    is_remote boolean NOT NULL DEFAULT false,
    source_url text NOT NULL UNIQUE,
    application_url text,
    application_email text,
    rewritten_summary text,
    source_content_hash text,
    deadline_at timestamptz,
    status text NOT NULL DEFAULT 'draft',
    published_at timestamptz,
    discovered_at timestamptz NOT NULL DEFAULT now(),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT hb2_opportunities_category_check
        CHECK (
            category IN (
                'scholarship', 'internship', 'fellowship',
                'grant', 'training', 'admission', 'job'
            )
        ),
    CONSTRAINT hb2_opportunities_country_check
        CHECK (country_code IS NULL OR country_code ~ '^[A-Z]{2}$'),
    CONSTRAINT hb2_opportunities_source_url_check
        CHECK (source_url ~ '^https?://'),
    CONSTRAINT hb2_opportunities_application_url_check
        CHECK (
            application_url IS NULL
            OR application_url ~ '^https?://'
        ),
    CONSTRAINT hb2_opportunities_source_hash_check
        CHECK (
            source_content_hash IS NULL
            OR source_content_hash ~ '^[0-9a-f]{64}$'
        ),
    CONSTRAINT hb2_opportunities_status_check
        CHECK (status IN ('draft', 'published', 'expired', 'withdrawn'))
);

CREATE INDEX hb2_opportunities_search_idx
    ON public.hb2_opportunities
    USING gin (
        to_tsvector(
            'english',
            title || ' ' || organization || ' ' ||
            coalesce(rewritten_summary, '')
        )
    );

CREATE INDEX hb2_opportunities_status_deadline_idx
    ON public.hb2_opportunities (status, deadline_at);

CREATE INDEX hb2_opportunities_category_status_idx
    ON public.hb2_opportunities (category, status);

CREATE INDEX hb2_opportunities_source_idx
    ON public.hb2_opportunities (source_id);

-- ============================================================
-- 7. APPLICATIONS
-- ============================================================

CREATE TABLE public.hb2_applications (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    applicant_id uuid NOT NULL
        REFERENCES public.hb2_applicants(id) ON DELETE CASCADE,
    opportunity_id uuid NOT NULL
        REFERENCES public.hb2_opportunities(id) ON DELETE RESTRICT,
    mode text NOT NULL,
    status text NOT NULL DEFAULT 'draft',
    cover_letter_text text,
    application_content jsonb NOT NULL DEFAULT '{}'::jsonb,
    content_hash text,
    approval_status text NOT NULL DEFAULT 'pending',
    approved_at timestamptz,
    approved_content_hash text,
    queued_at timestamptz,
    sent_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT hb2_applications_mode_check
        CHECK (mode IN ('review_first', 'full_automation')),
    CONSTRAINT hb2_applications_status_check
        CHECK (
            status IN (
                'draft', 'awaiting_approval', 'approved', 'queued',
                'sending', 'sent', 'failed', 'expired',
                'withdrawn', 'rejected'
            )
        ),
    CONSTRAINT hb2_applications_approval_status_check
        CHECK (
            approval_status IN (
                'pending', 'approved', 'rejected', 'not_required'
            )
        ),
    CONSTRAINT hb2_applications_content_hash_check
        CHECK (content_hash IS NULL OR content_hash ~ '^[0-9a-f]{64}$'),
    CONSTRAINT hb2_applications_approved_hash_check
        CHECK (
            approved_content_hash IS NULL
            OR approved_content_hash ~ '^[0-9a-f]{64}$'
        ),
    CONSTRAINT hb2_applications_approval_pair_check
        CHECK (
            approval_status <> 'approved'
            OR (
                approved_at IS NOT NULL
                AND approved_content_hash IS NOT NULL
            )
        ),
    CONSTRAINT hb2_applications_review_approval_check
        CHECK (
            mode <> 'review_first'
            OR status NOT IN ('queued', 'sending', 'sent')
            OR approval_status = 'approved'
        ),
    CONSTRAINT hb2_applications_id_applicant_unique
        UNIQUE (id, applicant_id)
);

CREATE UNIQUE INDEX hb2_applications_active_unique_idx
    ON public.hb2_applications (applicant_id, opportunity_id)
    WHERE status IN (
        'draft', 'awaiting_approval', 'approved', 'queued', 'sending'
    );

-- ============================================================
-- 8. APPLICANT DOCUMENTS
-- ============================================================

CREATE TABLE public.hb2_applicant_documents (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    applicant_id uuid NOT NULL
        REFERENCES public.hb2_applicants(id) ON DELETE CASCADE,
    application_id uuid,
    document_type text NOT NULL,
    original_filename text NOT NULL,
    storage_bucket text NOT NULL DEFAULT 'hb2-private-documents',
    storage_path text NOT NULL UNIQUE,
    mime_type text NOT NULL,
    size_bytes bigint NOT NULL,
    content_hash text,
    upload_status text NOT NULL DEFAULT 'stored',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT hb2_documents_application_owner_fk
        FOREIGN KEY (application_id, applicant_id)
        REFERENCES public.hb2_applications (id, applicant_id)
        ON DELETE RESTRICT,
    CONSTRAINT hb2_documents_type_check
        CHECK (
            document_type IN (
                'cv', 'cover_letter', 'certificate',
                'transcript', 'id_document', 'other'
            )
        ),
    CONSTRAINT hb2_documents_bucket_check
        CHECK (storage_bucket = 'hb2-private-documents'),
    CONSTRAINT hb2_documents_mime_check
        CHECK (
            mime_type IN (
                'application/pdf',
                'application/msword',
                'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                'image/jpeg',
                'image/png'
            )
        ),
    CONSTRAINT hb2_documents_size_check
        CHECK (size_bytes > 0 AND size_bytes <= 20971520),
    CONSTRAINT hb2_documents_hash_check
        CHECK (content_hash IS NULL OR content_hash ~ '^[0-9a-f]{64}$'),
    CONSTRAINT hb2_documents_status_check
        CHECK (upload_status IN ('stored', 'rejected', 'deleted'))
);

CREATE INDEX hb2_documents_applicant_idx
    ON public.hb2_applicant_documents (applicant_id);

CREATE UNIQUE INDEX hb2_documents_applicant_hash_unique_idx
    ON public.hb2_applicant_documents (applicant_id, content_hash)
    WHERE content_hash IS NOT NULL;

-- ============================================================
-- 9. APPLICATION EVENTS
-- ============================================================

CREATE TABLE public.hb2_application_events (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    application_id uuid NOT NULL
        REFERENCES public.hb2_applications(id) ON DELETE CASCADE,
    event_type text NOT NULL,
    actor text NOT NULL,
    details jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT hb2_application_events_type_check
        CHECK (
            event_type IN (
                'created', 'content_updated', 'approval_requested',
                'approved', 'rejected', 'queued', 'send_claimed',
                'send_blocked', 'sent', 'send_failed',
                'expired', 'withdrawn'
            )
        ),
    CONSTRAINT hb2_application_events_actor_check
        CHECK (actor IN ('applicant', 'admin', 'system'))
);

CREATE INDEX hb2_application_events_application_created_idx
    ON public.hb2_application_events (application_id, created_at);

-- ============================================================
-- 10. SAVED OPPORTUNITIES
-- ============================================================

CREATE TABLE public.hb2_saved_opportunities (
    applicant_id uuid NOT NULL
        REFERENCES public.hb2_applicants(id) ON DELETE CASCADE,
    opportunity_id uuid NOT NULL
        REFERENCES public.hb2_opportunities(id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),

    PRIMARY KEY (applicant_id, opportunity_id)
);

CREATE INDEX hb2_saved_opportunities_opportunity_idx
    ON public.hb2_saved_opportunities (opportunity_id);

-- ============================================================
-- 11. ADMIN ALLOWLIST
-- ============================================================

CREATE TABLE public.hb2_admin_allowlist (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    email_normalized text NOT NULL UNIQUE,
    is_active boolean NOT NULL DEFAULT true,
    created_by text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT hb2_admin_email_check
        CHECK (
            email_normalized = lower(email_normalized)
            AND position('@' IN email_normalized) > 1
        )
);

-- ============================================================
-- 12. ADMIN SESSIONS
-- ============================================================

CREATE TABLE public.hb2_admin_sessions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    admin_id uuid NOT NULL
        REFERENCES public.hb2_admin_allowlist(id) ON DELETE CASCADE,
    session_hash text NOT NULL UNIQUE,
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL,
    last_seen_at timestamptz,
    revoked_at timestamptz,
    ip_hash text,

    CONSTRAINT hb2_admin_session_hash_check
        CHECK (session_hash ~ '^[0-9a-f]{64}$'),
    CONSTRAINT hb2_admin_session_ip_hash_check
        CHECK (ip_hash IS NULL OR ip_hash ~ '^[0-9a-f]{64}$'),
    CONSTRAINT hb2_admin_session_expiry_check
        CHECK (expires_at > created_at)
);

CREATE INDEX hb2_admin_sessions_admin_idx
    ON public.hb2_admin_sessions (admin_id);

-- ============================================================
-- 13. SETTINGS
-- ============================================================

CREATE TABLE public.hb2_settings (
    key text PRIMARY KEY,
    value jsonb NOT NULL,
    description text,
    updated_by text,
    updated_at timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT hb2_settings_key_check
        CHECK (key ~ '^[a-z0-9_]{1,64}$')
);

-- ============================================================
-- 14. AUDIT LOGS
-- ============================================================

CREATE TABLE public.hb2_audit_logs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    created_at timestamptz NOT NULL DEFAULT now(),
    actor_type text NOT NULL,
    actor_id_hash text,
    action text NOT NULL,
    target_type text,
    target_id_hash text,
    details jsonb NOT NULL DEFAULT '{}'::jsonb,
    ip_hash text,

    CONSTRAINT hb2_audit_actor_type_check
        CHECK (actor_type IN ('applicant', 'admin', 'system')),
    CONSTRAINT hb2_audit_actor_hash_check
        CHECK (
            actor_id_hash IS NULL
            OR actor_id_hash ~ '^[0-9a-f]{64}$'
        ),
    CONSTRAINT hb2_audit_target_hash_check
        CHECK (
            target_id_hash IS NULL
            OR target_id_hash ~ '^[0-9a-f]{64}$'
        ),
    CONSTRAINT hb2_audit_ip_hash_check
        CHECK (ip_hash IS NULL OR ip_hash ~ '^[0-9a-f]{64}$')
);

CREATE INDEX hb2_audit_logs_created_idx
    ON public.hb2_audit_logs (created_at DESC);

CREATE INDEX hb2_audit_logs_action_created_idx
    ON public.hb2_audit_logs (action, created_at DESC);

-- ============================================================
-- 15. CONSENTS
-- ============================================================

CREATE TABLE public.hb2_consents (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    applicant_id uuid NOT NULL
        REFERENCES public.hb2_applicants(id) ON DELETE CASCADE,
    consent_type text NOT NULL,
    consent_version text NOT NULL,
    granted_at timestamptz NOT NULL DEFAULT now(),
    revoked_at timestamptz,
    ip_hash text,

    CONSTRAINT hb2_consents_type_check
        CHECK (
            consent_type IN (
                'ai_processing', 'opportunity_matching',
                'profile_analysis', 'full_automation'
            )
        ),
    CONSTRAINT hb2_consents_ip_hash_check
        CHECK (ip_hash IS NULL OR ip_hash ~ '^[0-9a-f]{64}$')
);

CREATE UNIQUE INDEX hb2_consents_active_unique_idx
    ON public.hb2_consents (applicant_id, consent_type)
    WHERE revoked_at IS NULL;

CREATE INDEX hb2_consents_applicant_idx
    ON public.hb2_consents (applicant_id);

-- ============================================================
-- 16. OUTBOX
-- ============================================================

CREATE TABLE public.hb2_outbox (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    application_id uuid NOT NULL UNIQUE
        REFERENCES public.hb2_applications(id) ON DELETE CASCADE,
    idempotency_key text NOT NULL UNIQUE,
    recipient_email text NOT NULL,
    subject text NOT NULL,
    body_text text NOT NULL,
    body_html text,
    content_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
    provider text NOT NULL DEFAULT 'brevo',
    status text NOT NULL DEFAULT 'pending',
    attempts integer NOT NULL DEFAULT 0,
    max_attempts integer NOT NULL DEFAULT 5,
    next_attempt_at timestamptz NOT NULL DEFAULT now(),
    claimed_at timestamptz,
    sent_at timestamptz,
    last_error text,
    provider_message_id text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT hb2_outbox_provider_check
        CHECK (provider IN ('brevo')),
    CONSTRAINT hb2_outbox_status_check
        CHECK (
            status IN ('pending', 'sending', 'sent', 'failed', 'cancelled')
        ),
    CONSTRAINT hb2_outbox_attempts_check
        CHECK (attempts >= 0),
    CONSTRAINT hb2_outbox_max_attempts_check
        CHECK (max_attempts > 0),
    CONSTRAINT hb2_outbox_sent_check
        CHECK (status <> 'sent' OR sent_at IS NOT NULL)
);

CREATE INDEX hb2_outbox_retry_idx
    ON public.hb2_outbox (status, next_attempt_at)
    WHERE status IN ('pending', 'failed');

-- ============================================================
-- FUNCTIONS
-- ============================================================

-- 1. Atomic rate-limit increment

CREATE OR REPLACE FUNCTION public.hb2_increment_rate_limit(
    p_scope text,
    p_key_hash text,
    p_window_start timestamptz
)
RETURNS integer
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_count integer;
BEGIN
    INSERT INTO public.hb2_rate_limits (
        scope, key_hash, window_start, count, updated_at
    )
    VALUES (
        p_scope, p_key_hash, p_window_start, 1, now()
    )
    ON CONFLICT (scope, key_hash, window_start)
    DO UPDATE SET
        count = public.hb2_rate_limits.count + 1,
        updated_at = now()
    RETURNING count INTO v_count;

    RETURN v_count;
END;
$$;

-- 2. Atomic login-token consumption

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

-- 3. Send-slot claim

CREATE OR REPLACE FUNCTION public.hb2_claim_send_slot(
    p_application_id uuid,
    p_idempotency_key text
)
RETURNS text
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_cap numeric := 0;
    v_global_count bigint := 0;
    v_daily_count bigint := 0;
    v_app record;
    v_reason text;
    v_utc_day timestamptz;
BEGIN
    -- Serialize all claims through the global settings row.
    SELECT
        CASE
            WHEN jsonb_typeof(value) = 'number'
            THEN (value #>> '{}')::numeric
            ELSE 0
        END
      INTO v_cap
      FROM public.hb2_settings
     WHERE key = 'global_daily_send_cap'
     FOR UPDATE;

    IF NOT FOUND THEN
        v_cap := 0;
    END IF;

    -- Lock the relevant records and locate the matching outbox item.
    SELECT
        a.id AS application_id,
        a.applicant_id,
        a.mode,
        a.status AS application_status,
        a.approval_status,
        a.approved_content_hash,
        a.content_hash,
        ap.is_paused,
        ap.deleted_at,
        ap.full_automation_authorized_at,
        ap.daily_send_limit,
        ap.ai_consent_version,
        o.status AS opportunity_status,
        o.deadline_at,
        ob.id AS outbox_id,
        ob.status AS outbox_status,
        ob.attempts,
        ob.max_attempts
    INTO v_app
    FROM public.hb2_applications a
    JOIN public.hb2_applicants ap ON ap.id = a.applicant_id
    JOIN public.hb2_opportunities o ON o.id = a.opportunity_id
    JOIN public.hb2_outbox ob
      ON ob.application_id = a.id
     AND ob.idempotency_key = p_idempotency_key
    WHERE a.id = p_application_id
    FOR UPDATE OF a, ap, ob;

    IF NOT FOUND THEN
        RETURN 'not_found';
    END IF;

    IF v_app.application_status <> 'queued'
       OR v_app.outbox_status NOT IN ('pending', 'failed')
       OR v_app.attempts >= v_app.max_attempts THEN
        v_reason := 'not_queued';
    END IF;

    IF v_reason IS NULL AND v_cap <= 0 THEN
        v_reason := 'global_cap_zero';
    END IF;

    v_utc_day :=
        date_trunc('day', now() AT TIME ZONE 'utc') AT TIME ZONE 'utc';

    IF v_reason IS NULL THEN
        SELECT count(*)
          INTO v_global_count
          FROM public.hb2_outbox
         WHERE claimed_at >= v_utc_day
           AND status IN ('sending', 'sent');

        IF v_global_count >= v_cap THEN
            v_reason := 'global_cap_reached';
        END IF;
    END IF;

    IF v_reason IS NULL
       AND (v_app.is_paused OR v_app.deleted_at IS NOT NULL) THEN
        v_reason := 'applicant_paused';
    END IF;

    IF v_reason IS NULL
       AND NOT EXISTS (
            SELECT 1
              FROM public.hb2_consents c
             WHERE c.applicant_id = v_app.applicant_id
               AND c.consent_type = 'ai_processing'
               AND c.revoked_at IS NULL
               AND c.consent_version = v_app.ai_consent_version
       ) THEN
        v_reason := 'consent_missing';
    END IF;

    IF v_reason IS NULL AND v_app.mode = 'review_first' THEN
        IF v_app.approval_status <> 'approved'
           OR v_app.approved_content_hash IS DISTINCT FROM v_app.content_hash THEN
            v_reason := 'approval_missing';
        END IF;
    END IF;

    IF v_reason IS NULL AND v_app.mode = 'full_automation' THEN
        IF v_app.full_automation_authorized_at IS NULL
           OR NOT EXISTS (
                SELECT 1
                  FROM public.hb2_consents c
                 WHERE c.applicant_id = v_app.applicant_id
                   AND c.consent_type = 'full_automation'
                   AND c.revoked_at IS NULL
           ) THEN
            v_reason := 'full_automation_not_authorized';
        ELSE
            SELECT count(*)
              INTO v_daily_count
              FROM public.hb2_outbox ob
              JOIN public.hb2_applications a
                ON a.id = ob.application_id
             WHERE a.applicant_id = v_app.applicant_id
               AND a.mode = 'full_automation'
               AND ob.claimed_at >= v_utc_day
               AND ob.status IN ('sending', 'sent');

            IF v_daily_count >= v_app.daily_send_limit THEN
                v_reason := 'daily_limit_reached';
            END IF;
        END IF;
    END IF;

    IF v_reason IS NULL
       AND (
           v_app.opportunity_status <> 'published'
           OR v_app.deadline_at < now()
       ) THEN
        v_reason := 'opportunity_expired';
    END IF;

    IF v_reason IS NOT NULL THEN
        INSERT INTO public.hb2_application_events (
            application_id, event_type, actor, details
        )
        VALUES (
            p_application_id,
            'send_blocked',
            'system',
            jsonb_build_object('reason', v_reason)
        );

        RETURN v_reason;
    END IF;

    UPDATE public.hb2_outbox
       SET status = 'sending',
           claimed_at = now(),
           attempts = attempts + 1,
           updated_at = now()
     WHERE id = v_app.outbox_id;

    UPDATE public.hb2_applications
       SET status = 'sending',
           updated_at = now()
     WHERE id = p_application_id;

    INSERT INTO public.hb2_application_events (
        application_id, event_type, actor, details
    )
    VALUES (
        p_application_id,
        'send_claimed',
        'system',
        jsonb_build_object('attempt', v_app.attempts + 1)
    );

    RETURN 'claimed';
END;
$$;

-- 4. Expired-artifact cleanup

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

-- ============================================================
-- RLS AND PRIVILEGES
-- ============================================================

ALTER TABLE public.hb2_applicants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hb2_login_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hb2_applicant_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hb2_rate_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hb2_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hb2_opportunities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hb2_applicant_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hb2_applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hb2_application_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hb2_saved_opportunities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hb2_admin_allowlist ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hb2_admin_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hb2_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hb2_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hb2_consents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hb2_outbox ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE
    public.hb2_applicants,
    public.hb2_login_tokens,
    public.hb2_applicant_sessions,
    public.hb2_rate_limits,
    public.hb2_sources,
    public.hb2_opportunities,
    public.hb2_applicant_documents,
    public.hb2_applications,
    public.hb2_application_events,
    public.hb2_saved_opportunities,
    public.hb2_admin_allowlist,
    public.hb2_admin_sessions,
    public.hb2_settings,
    public.hb2_audit_logs,
    public.hb2_consents,
    public.hb2_outbox
FROM PUBLIC, anon, authenticated;

GRANT ALL ON TABLE
    public.hb2_applicants,
    public.hb2_login_tokens,
    public.hb2_applicant_sessions,
    public.hb2_rate_limits,
    public.hb2_sources,
    public.hb2_opportunities,
    public.hb2_applicant_documents,
    public.hb2_applications,
    public.hb2_application_events,
    public.hb2_saved_opportunities,
    public.hb2_admin_allowlist,
    public.hb2_admin_sessions,
    public.hb2_settings,
    public.hb2_audit_logs,
    public.hb2_consents,
    public.hb2_outbox
TO service_role;

REVOKE ALL ON FUNCTION
    public.hb2_increment_rate_limit(text, text, timestamptz),
    public.hb2_consume_login_token(text),
    public.hb2_claim_send_slot(uuid, text),
    public.hb2_cleanup_expired_artifacts()
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
    public.hb2_increment_rate_limit(text, text, timestamptz),
    public.hb2_consume_login_token(text),
    public.hb2_claim_send_slot(uuid, text),
    public.hb2_cleanup_expired_artifacts()
TO service_role;

COMMIT;
