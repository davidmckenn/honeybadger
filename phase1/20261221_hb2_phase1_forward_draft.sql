-- HONEYBADGER HB2 Phase 1 forward migration
-- Draft only. Source: HB2-PHASE1-SPEC-001 (2026-12-13).
-- TARGET: staging Supabase project wnpvtawsynfviaeoxdtk ONLY.
-- DO NOT EXECUTE until exact-version founder approval.
-- Creates 16 tables and 4 functions only. No seed, bucket, trigger, policy,
-- extension, legacy-table alteration, or applicant data operation.
BEGIN;

-- 1. Applicants
CREATE TABLE public.hb2_applicants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email_normalized text NOT NULL UNIQUE
    CHECK (email_normalized = lower(email_normalized)
       AND position('@' IN email_normalized) > 1),
  full_name text NOT NULL CHECK (length(btrim(full_name)) > 0),
  phone text,
  country_code text CHECK (country_code IS NULL OR country_code ~ '^[A-Z]{2}$'),
  email_verified_at timestamptz,
  is_paused boolean NOT NULL DEFAULT false,
  paused_at timestamptz,
  paused_reason text,
  application_mode text NOT NULL DEFAULT 'review_first'
    CHECK (application_mode IN ('review_first','full_automation')),
  daily_send_limit integer NOT NULL DEFAULT 3 CHECK (daily_send_limit BETWEEN 1 AND 10),
  ai_consent_at timestamptz,
  ai_consent_version text,
  full_automation_authorized_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((ai_consent_at IS NULL) = (ai_consent_version IS NULL)),
  CHECK (application_mode <> 'full_automation' OR full_automation_authorized_at IS NOT NULL)
);

-- 2. Login tokens
CREATE TABLE public.hb2_login_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  applicant_id uuid NOT NULL REFERENCES public.hb2_applicants(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  purpose text NOT NULL DEFAULT 'sign_in' CHECK (purpose IN ('sign_in')),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT now() + interval '10 minutes',
  consumed_at timestamptz,
  invalidated_at timestamptz,
  requested_ip_hash text CHECK (requested_ip_hash IS NULL OR requested_ip_hash ~ '^[0-9a-f]{64}$'),
  CHECK (expires_at > created_at),
  CHECK (NOT (consumed_at IS NOT NULL AND invalidated_at IS NOT NULL))
);
CREATE INDEX hb2_login_tokens_applicant_created_idx
  ON public.hb2_login_tokens (applicant_id, created_at DESC);

-- 3. Applicant sessions
CREATE TABLE public.hb2_applicant_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  applicant_id uuid NOT NULL REFERENCES public.hb2_applicants(id) ON DELETE CASCADE,
  session_hash text NOT NULL UNIQUE CHECK (session_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  last_seen_at timestamptz,
  revoked_at timestamptz,
  ip_hash text CHECK (ip_hash IS NULL OR ip_hash ~ '^[0-9a-f]{64}$'),
  CHECK (expires_at > created_at)
);
CREATE INDEX hb2_applicant_sessions_applicant_idx ON public.hb2_applicant_sessions (applicant_id);

-- 4. Rate limits
CREATE TABLE public.hb2_rate_limits (
  scope text NOT NULL CHECK (scope ~ '^[a-z0-9_]{1,64}$'),
  key_hash text NOT NULL CHECK (key_hash ~ '^[0-9a-f]{64}$'),
  window_start timestamptz NOT NULL,
  count integer NOT NULL DEFAULT 0 CHECK (count >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (scope, key_hash, window_start)
);

-- 5. Sources
CREATE TABLE public.hb2_sources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  source_type text NOT NULL CHECK (source_type IN ('website','rss','api','manual')),
  base_url text CHECK (base_url IS NULL OR base_url ~ '^https?://'),
  is_active boolean NOT NULL DEFAULT false,
  terms_reviewed_at timestamptz,
  robots_reviewed_at timestamptz,
  config jsonb NOT NULL DEFAULT '{}'::jsonb,
  last_checked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 6. Opportunities
CREATE TABLE public.hb2_opportunities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id uuid NOT NULL REFERENCES public.hb2_sources(id) ON DELETE RESTRICT,
  title text NOT NULL,
  organization text NOT NULL,
  category text NOT NULL CHECK (category IN ('scholarship','internship','fellowship','grant','training','admission','job')),
  country_code text CHECK (country_code IS NULL OR country_code ~ '^[A-Z]{2}$'),
  location_text text,
  is_remote boolean NOT NULL DEFAULT false,
  source_url text NOT NULL UNIQUE CHECK (source_url ~ '^https?://'),
  application_url text CHECK (application_url IS NULL OR application_url ~ '^https?://'),
  application_email text,
  rewritten_summary text,
  source_content_hash text CHECK (source_content_hash IS NULL OR source_content_hash ~ '^[0-9a-f]{64}$'),
  deadline_at timestamptz,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','expired','withdrawn')),
  published_at timestamptz,
  discovered_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX hb2_opportunities_search_idx ON public.hb2_opportunities
  USING gin (to_tsvector('english', title || ' ' || organization || ' ' || coalesce(rewritten_summary, '')));
CREATE INDEX hb2_opportunities_status_deadline_idx ON public.hb2_opportunities (status, deadline_at);
CREATE INDEX hb2_opportunities_category_status_idx ON public.hb2_opportunities (category, status);
CREATE INDEX hb2_opportunities_source_idx ON public.hb2_opportunities (source_id);

-- 7. Applications (created before documents to support the composite ownership FK)
CREATE TABLE public.hb2_applications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  applicant_id uuid NOT NULL REFERENCES public.hb2_applicants(id) ON DELETE CASCADE,
  opportunity_id uuid NOT NULL REFERENCES public.hb2_opportunities(id) ON DELETE RESTRICT,
  mode text NOT NULL CHECK (mode IN ('review_first','full_automation')),
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft','awaiting_approval','approved','queued','sending','sent','failed','expired','withdrawn','rejected')),
  cover_letter_text text,
  application_content jsonb NOT NULL DEFAULT '{}'::jsonb,
  content_hash text CHECK (content_hash IS NULL OR content_hash ~ '^[0-9a-f]{64}$'),
  approval_status text NOT NULL DEFAULT 'pending'
    CHECK (approval_status IN ('pending','approved','rejected','not_required')),
  approved_at timestamptz,
  approved_content_hash text CHECK (approved_content_hash IS NULL OR approved_content_hash ~ '^[0-9a-f]{64}$'),
  queued_at timestamptz,
  sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, applicant_id),
  CHECK (approval_status <> 'approved' OR (approved_at IS NOT NULL AND approved_content_hash IS NOT NULL)),
  CHECK (mode <> 'review_first' OR status NOT IN ('queued','sending','sent') OR approval_status = 'approved')
);
CREATE UNIQUE INDEX hb2_applications_active_unique_idx
  ON public.hb2_applications (applicant_id, opportunity_id)
  WHERE status IN ('draft','awaiting_approval','approved','queued','sending');

-- 8. Applicant documents
CREATE TABLE public.hb2_applicant_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  applicant_id uuid NOT NULL REFERENCES public.hb2_applicants(id) ON DELETE CASCADE,
  application_id uuid,
  document_type text NOT NULL
    CHECK (document_type IN ('cv','cover_letter','certificate','transcript','id_document','other')),
  original_filename text NOT NULL,
  storage_bucket text NOT NULL DEFAULT 'hb2-private-documents'
    CHECK (storage_bucket = 'hb2-private-documents'),
  storage_path text NOT NULL UNIQUE,
  mime_type text NOT NULL CHECK (mime_type IN (
    'application/pdf','application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'image/jpeg','image/png'
  )),
  size_bytes bigint NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 20971520),
  content_hash text CHECK (content_hash IS NULL OR content_hash ~ '^[0-9a-f]{64}$'),
  upload_status text NOT NULL DEFAULT 'stored' CHECK (upload_status IN ('stored','rejected','deleted')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (application_id, applicant_id)
    REFERENCES public.hb2_applications (id, applicant_id) ON DELETE RESTRICT
);
CREATE INDEX hb2_applicant_documents_applicant_idx ON public.hb2_applicant_documents (applicant_id);
CREATE UNIQUE INDEX hb2_applicant_documents_hash_unique_idx
  ON public.hb2_applicant_documents (applicant_id, content_hash)
  WHERE content_hash IS NOT NULL;

-- 9. Application events
CREATE TABLE public.hb2_application_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id uuid NOT NULL REFERENCES public.hb2_applications(id) ON DELETE CASCADE,
  event_type text NOT NULL CHECK (event_type IN (
    'created','content_updated','approval_requested','approved','rejected','queued',
    'send_claimed','send_blocked','sent','send_failed','expired','withdrawn'
  )),
  actor text NOT NULL CHECK (actor IN ('applicant','admin','system')),
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX hb2_application_events_application_created_idx
  ON public.hb2_application_events (application_id, created_at);

-- 10. Saved opportunities
CREATE TABLE public.hb2_saved_opportunities (
  applicant_id uuid NOT NULL REFERENCES public.hb2_applicants(id) ON DELETE CASCADE,
  opportunity_id uuid NOT NULL REFERENCES public.hb2_opportunities(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (applicant_id, opportunity_id)
);
CREATE INDEX hb2_saved_opportunities_opportunity_idx
  ON public.hb2_saved_opportunities (opportunity_id);

-- 11. Admin allowlist
CREATE TABLE public.hb2_admin_allowlist (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email_normalized text NOT NULL UNIQUE
    CHECK (email_normalized = lower(email_normalized) AND position('@' IN email_normalized) > 1),
  is_active boolean NOT NULL DEFAULT true,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 12. Admin sessions
CREATE TABLE public.hb2_admin_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id uuid NOT NULL REFERENCES public.hb2_admin_allowlist(id) ON DELETE CASCADE,
  session_hash text NOT NULL UNIQUE CHECK (session_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  last_seen_at timestamptz,
  revoked_at timestamptz,
  ip_hash text CHECK (ip_hash IS NULL OR ip_hash ~ '^[0-9a-f]{64}$'),
  CHECK (expires_at > created_at)
);
CREATE INDEX hb2_admin_sessions_admin_idx ON public.hb2_admin_sessions (admin_id);

-- 13. Settings
CREATE TABLE public.hb2_settings (
  key text PRIMARY KEY CHECK (key ~ '^[a-z0-9_]{1,64}$'),
  value jsonb NOT NULL,
  description text,
  updated_by text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 14. Audit logs
CREATE TABLE public.hb2_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  actor_type text NOT NULL CHECK (actor_type IN ('applicant','admin','system')),
  actor_id_hash text CHECK (actor_id_hash IS NULL OR actor_id_hash ~ '^[0-9a-f]{64}$'),
  action text NOT NULL,
  target_type text,
  target_id_hash text CHECK (target_id_hash IS NULL OR target_id_hash ~ '^[0-9a-f]{64}$'),
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  ip_hash text CHECK (ip_hash IS NULL OR ip_hash ~ '^[0-9a-f]{64}$')
);
CREATE INDEX hb2_audit_logs_created_idx ON public.hb2_audit_logs (created_at DESC);
CREATE INDEX hb2_audit_logs_action_created_idx ON public.hb2_audit_logs (action, created_at DESC);

-- 15. Consents
CREATE TABLE public.hb2_consents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  applicant_id uuid NOT NULL REFERENCES public.hb2_applicants(id) ON DELETE CASCADE,
  consent_type text NOT NULL CHECK (consent_type IN ('ai_processing','opportunity_matching','profile_analysis','full_automation')),
  consent_version text NOT NULL,
  granted_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  ip_hash text CHECK (ip_hash IS NULL OR ip_hash ~ '^[0-9a-f]{64}$')
);
CREATE UNIQUE INDEX hb2_consents_active_unique_idx
  ON public.hb2_consents (applicant_id, consent_type) WHERE revoked_at IS NULL;
CREATE INDEX hb2_consents_applicant_idx ON public.hb2_consents (applicant_id);

-- 16. Outbox
CREATE TABLE public.hb2_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id uuid NOT NULL UNIQUE REFERENCES public.hb2_applications(id) ON DELETE CASCADE,
  idempotency_key text NOT NULL UNIQUE,
  recipient_email text NOT NULL,
  subject text NOT NULL,
  body_text text NOT NULL,
  body_html text,
  content_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  provider text NOT NULL DEFAULT 'brevo' CHECK (provider IN ('brevo')),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sending','sent','failed','cancelled')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts integer NOT NULL DEFAULT 5 CHECK (max_attempts > 0),
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  claimed_at timestamptz,
  sent_at timestamptz,
  last_error text,
  provider_message_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (status <> 'sent' OR sent_at IS NOT NULL)
);
CREATE INDEX hb2_outbox_pending_idx ON public.hb2_outbox (status, next_attempt_at)
  WHERE status IN ('pending','failed');

-- Enable RLS on every HB2 table. No policies are created.
ALTER TABLE public.hb2_applicants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hb2_login_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hb2_applicant_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hb2_rate_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hb2_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hb2_opportunities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hb2_applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hb2_applicant_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hb2_application_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hb2_saved_opportunities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hb2_admin_allowlist ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hb2_admin_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hb2_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hb2_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hb2_consents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hb2_outbox ENABLE ROW LEVEL SECURITY;

-- Explicitly remove table privileges from client/public roles; service_role only.
REVOKE ALL ON TABLE
  public.hb2_applicants, public.hb2_login_tokens, public.hb2_applicant_sessions,
  public.hb2_rate_limits, public.hb2_sources, public.hb2_opportunities,
  public.hb2_applications, public.hb2_applicant_documents, public.hb2_application_events,
  public.hb2_saved_opportunities, public.hb2_admin_allowlist, public.hb2_admin_sessions,
  public.hb2_settings, public.hb2_audit_logs, public.hb2_consents, public.hb2_outbox
FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE
  public.hb2_applicants, public.hb2_login_tokens, public.hb2_applicant_sessions,
  public.hb2_rate_limits, public.hb2_sources, public.hb2_opportunities,
  public.hb2_applications, public.hb2_applicant_documents, public.hb2_application_events,
  public.hb2_saved_opportunities, public.hb2_admin_allowlist, public.hb2_admin_sessions,
  public.hb2_settings, public.hb2_audit_logs, public.hb2_consents, public.hb2_outbox
TO service_role;

-- Function 1: atomic rate-limit increment.
CREATE OR REPLACE FUNCTION public.hb2_increment_rate_limit(
  p_scope text, p_key_hash text, p_window_start timestamptz
) RETURNS integer
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $function$
DECLARE v_count integer;
BEGIN
  INSERT INTO public.hb2_rate_limits (scope, key_hash, window_start, count, updated_at)
  VALUES (p_scope, p_key_hash, p_window_start, 1, now())
  ON CONFLICT (scope, key_hash, window_start)
  DO UPDATE SET count = public.hb2_rate_limits.count + 1, updated_at = now()
  RETURNING count INTO v_count;
  RETURN v_count;
END;
$function$;

-- Function 2: consume a valid sign-in token exactly once.
CREATE OR REPLACE FUNCTION public.hb2_consume_login_token(p_token_hash text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $function$
DECLARE v_applicant_id uuid;
BEGIN
  UPDATE public.hb2_login_tokens
     SET consumed_at = now()
   WHERE token_hash = p_token_hash
     AND consumed_at IS NULL
     AND invalidated_at IS NULL
     AND expires_at > now()
  RETURNING applicant_id INTO v_applicant_id;

  IF v_applicant_id IS NULL THEN
    RETURN NULL;
  END IF;

  UPDATE public.hb2_applicants
     SET email_verified_at = coalesce(email_verified_at, now()),
         updated_at = now()
   WHERE id = v_applicant_id;

  RETURN v_applicant_id;
END;
$function$;

-- Function 3: fail-closed, serialized send-slot claim.
CREATE OR REPLACE FUNCTION public.hb2_claim_send_slot(
  p_application_id uuid, p_idempotency_key text
) RETURNS text
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_cap_json jsonb;
  v_cap numeric := 0;
  v_global_claims bigint := 0;
  v_app public.hb2_applications%ROWTYPE;
  v_person public.hb2_applicants%ROWTYPE;
  v_opportunity public.hb2_opportunities%ROWTYPE;
  v_outbox public.hb2_outbox%ROWTYPE;
  v_reason text;
  v_applicant_claims bigint := 0;
  v_utc_day timestamptz := date_trunc('day', now() AT TIME ZONE 'utc') AT TIME ZONE 'utc';
BEGIN
  SELECT value INTO v_cap_json
    FROM public.hb2_settings
   WHERE key = 'global_daily_send_cap'
   FOR UPDATE;

  IF FOUND AND jsonb_typeof(v_cap_json) = 'number' THEN
    BEGIN
      v_cap := (v_cap_json #>> '{}')::numeric;
    EXCEPTION WHEN others THEN
      v_cap := 0;
    END;
  ELSE
    v_cap := 0;
  END IF;

  SELECT * INTO v_app FROM public.hb2_applications WHERE id = p_application_id;
  SELECT * INTO v_outbox FROM public.hb2_outbox
   WHERE application_id = p_application_id AND idempotency_key = p_idempotency_key;

  IF v_app.id IS NULL OR v_outbox.id IS NULL THEN
    RETURN 'not_found';
  END IF;

  SELECT * INTO v_person FROM public.hb2_applicants WHERE id = v_app.applicant_id;
  SELECT * INTO v_opportunity FROM public.hb2_opportunities WHERE id = v_app.opportunity_id;

  IF v_person.id IS NULL OR v_opportunity.id IS NULL THEN
    RETURN 'not_found';
  END IF;

  IF v_app.status <> 'queued'
     OR NOT (v_outbox.status = 'pending'
       OR (v_outbox.status = 'failed' AND v_outbox.attempts < v_outbox.max_attempts)) THEN
    v_reason := 'not_queued';
  ELSIF v_cap <= 0 THEN
    v_reason := 'global_cap_zero';
  ELSE
    SELECT count(*) INTO v_global_claims
      FROM public.hb2_outbox
     WHERE claimed_at >= v_utc_day
       AND status IN ('sending','sent');
    IF v_global_claims >= v_cap THEN
      v_reason := 'global_cap_reached';
    ELSIF v_person.is_paused OR v_person.deleted_at IS NOT NULL THEN
      v_reason := 'applicant_paused';
    ELSIF NOT EXISTS (
      SELECT 1 FROM public.hb2_consents c
       WHERE c.applicant_id = v_person.id
         AND c.consent_type = 'ai_processing'
         AND c.revoked_at IS NULL
         AND c.consent_version = v_person.ai_consent_version
         AND v_person.ai_consent_version IS NOT NULL
    ) THEN
      v_reason := 'consent_missing';
    ELSIF v_app.mode = 'review_first'
      AND NOT (v_app.approval_status = 'approved'
        AND v_app.approved_content_hash IS NOT NULL
        AND v_app.approved_content_hash = v_app.content_hash) THEN
      v_reason := 'approval_missing';
    ELSIF v_app.mode = 'full_automation'
      AND NOT (
        v_person.full_automation_authorized_at IS NOT NULL
        AND EXISTS (
          SELECT 1 FROM public.hb2_consents c
           WHERE c.applicant_id = v_person.id
             AND c.consent_type = 'full_automation'
             AND c.revoked_at IS NULL
        )
      ) THEN
      v_reason := 'full_automation_not_authorized';
    ELSIF v_app.mode = 'full_automation' THEN
      SELECT count(*) INTO v_applicant_claims
        FROM public.hb2_outbox o
        JOIN public.hb2_applications a ON a.id = o.application_id
       WHERE a.applicant_id = v_person.id
         AND o.claimed_at >= v_utc_day
         AND o.status IN ('sending','sent');
      IF v_applicant_claims >= v_person.daily_send_limit THEN
        v_reason := 'daily_limit_reached';
      END IF;
    END IF;

    IF v_reason IS NULL AND
       (v_opportunity.status <> 'published'
        OR (v_opportunity.deadline_at IS NOT NULL AND v_opportunity.deadline_at < now())) THEN
      v_reason := 'opportunity_expired';
    END IF;
  END IF;

  IF v_reason IS NOT NULL THEN
    INSERT INTO public.hb2_application_events (application_id, event_type, actor, details)
    VALUES (p_application_id, 'send_blocked', 'system', jsonb_build_object('reason', v_reason));
    RETURN v_reason;
  END IF;

  UPDATE public.hb2_outbox
     SET status = 'sending', claimed_at = now(), attempts = attempts + 1, updated_at = now()
   WHERE id = v_outbox.id;
  UPDATE public.hb2_applications
     SET status = 'sending', updated_at = now()
   WHERE id = p_application_id;
  INSERT INTO public.hb2_application_events (application_id, event_type, actor, details)
  VALUES (p_application_id, 'send_claimed', 'system', '{}'::jsonb);

  RETURN 'claimed';
END;
$function$;

-- Function 4: bounded cleanup; preserve audit, consent, application and document records.
CREATE OR REPLACE FUNCTION public.hb2_cleanup_expired_artifacts()
RETURNS integer
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $function$
DECLARE v_total integer := 0; v_rows integer := 0;
BEGIN
  DELETE FROM public.hb2_login_tokens
   WHERE expires_at < now() - interval '7 days';
  GET DIAGNOSTICS v_rows = ROW_COUNT; v_total := v_total + v_rows;

  DELETE FROM public.hb2_applicant_sessions
   WHERE expires_at < now() - interval '7 days'
      OR revoked_at < now() - interval '7 days';
  GET DIAGNOSTICS v_rows = ROW_COUNT; v_total := v_total + v_rows;

  DELETE FROM public.hb2_admin_sessions
   WHERE expires_at < now() - interval '7 days'
      OR revoked_at < now() - interval '7 days';
  GET DIAGNOSTICS v_rows = ROW_COUNT; v_total := v_total + v_rows;

  DELETE FROM public.hb2_rate_limits
   WHERE window_start < now() - interval '2 days';
  GET DIAGNOSTICS v_rows = ROW_COUNT; v_total := v_total + v_rows;

  UPDATE public.hb2_outbox
     SET status = 'pending', claimed_at = NULL, next_attempt_at = now(), updated_at = now()
   WHERE status = 'sending'
     AND claimed_at < now() - interval '30 minutes';
  GET DIAGNOSTICS v_rows = ROW_COUNT; v_total := v_total + v_rows;

  RETURN v_total;
END;
$function$;

REVOKE ALL ON FUNCTION public.hb2_increment_rate_limit(text,text,timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.hb2_consume_login_token(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.hb2_claim_send_slot(uuid,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.hb2_cleanup_expired_artifacts() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hb2_increment_rate_limit(text,text,timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION public.hb2_consume_login_token(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.hb2_claim_send_slot(uuid,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.hb2_cleanup_expired_artifacts() TO service_role;

COMMIT;
