# HONEYBADGER Stage 72J — staging schema baseline (DRAFT)

This is an additive, schema-only staging reconstruction generated from the verified read-only production catalog snapshot. It is intended only for the isolated staging project after review. It creates the missing `hb2_*` schema objects while leaving legacy `hb_*` objects untouched.

**Not authorized for production. Not executed.** No production applicant data is copied. Storage bucket configuration is deliberately separate. The global send cap must remain zero.

## Static generation checks

```json
{
  "tableCreateCount": 25,
  "constraintCount": 181,
  "extraIndexes": 74,
  "functions": 5,
  "rlsEnableCount": 25,
  "hasPublicGrants": true,
  "includesDataWrites": true,
  "functionDefs": [
    {
      "signature": "hb2_claim_send_slot(uuid,text)",
      "securityDefiner": false,
      "config": [
        "search_path=pg_catalog, public"
      ]
    },
    {
      "signature": "hb2_cleanup_expired_artifacts()",
      "securityDefiner": false,
      "config": [
        "search_path=pg_catalog, public"
      ]
    },
    {
      "signature": "hb2_consume_admin_login_token(text)",
      "securityDefiner": false,
      "config": [
        "search_path=pg_catalog, public"
      ]
    },
    {
      "signature": "hb2_consume_login_token(text)",
      "securityDefiner": false,
      "config": [
        "search_path=pg_catalog, public"
      ]
    },
    {
      "signature": "hb2_increment_rate_limit(text,text,timestamp with time zone)",
      "securityDefiner": false,
      "config": [
        "search_path=pg_catalog, public"
      ]
    }
  ]
}
```

## SQL draft

```sql
-- HONEYBADGER staging baseline reconstructed from the read-only production catalog.
-- DRAFT ONLY. Do not run against production. Preserves existing legacy hb_* objects.
-- Rebuilds only the 25 hb2_* tables and five hb2_* functions absent from staging.
-- No applicant rows, secrets, or production data are copied.
-- Storage buckets are intentionally a separate staging operation.

SET search_path = public, pg_catalog;


CREATE TABLE public."hb2_admin_allowlist" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "email_normalized" text NOT NULL,
  "is_active" boolean DEFAULT true NOT NULL,
  "created_by" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "display_name" text,
  "avatar_url" text,
  "use_email_photo" boolean DEFAULT true NOT NULL,
  "password_hash" text,
  "password_salt" text,
  "password_updated_at" timestamp with time zone
);

CREATE TABLE public."hb2_admin_login_tokens" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "email_normalized" text NOT NULL,
  "token_hash" text NOT NULL,
  "purpose" text DEFAULT 'admin_set_password'::text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "expires_at" timestamp with time zone DEFAULT (now() + '00:10:00'::interval) NOT NULL,
  "consumed_at" timestamp with time zone,
  "invalidated_at" timestamp with time zone,
  "requested_ip_hash" text
);

CREATE TABLE public."hb2_admin_sessions" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "admin_id" uuid NOT NULL,
  "session_hash" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "expires_at" timestamp with time zone NOT NULL,
  "last_seen_at" timestamp with time zone,
  "revoked_at" timestamp with time zone,
  "ip_hash" text
);

CREATE TABLE public."hb2_applicant_documents" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "applicant_id" uuid NOT NULL,
  "application_id" uuid,
  "document_type" text NOT NULL,
  "original_filename" text NOT NULL,
  "storage_bucket" text DEFAULT 'hb2-private-documents'::text NOT NULL,
  "storage_path" text NOT NULL,
  "mime_type" text NOT NULL,
  "size_bytes" bigint NOT NULL,
  "content_hash" text,
  "upload_status" text DEFAULT 'stored'::text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public."hb2_applicant_sessions" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "applicant_id" uuid NOT NULL,
  "session_hash" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "expires_at" timestamp with time zone NOT NULL,
  "last_seen_at" timestamp with time zone,
  "revoked_at" timestamp with time zone,
  "ip_hash" text
);

CREATE TABLE public."hb2_applicants" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "email_normalized" text NOT NULL,
  "full_name" text NOT NULL,
  "phone" text,
  "country_code" text,
  "email_verified_at" timestamp with time zone,
  "is_paused" boolean DEFAULT false NOT NULL,
  "paused_at" timestamp with time zone,
  "paused_reason" text,
  "application_mode" text DEFAULT 'review_first'::text NOT NULL,
  "daily_send_limit" integer DEFAULT 3 NOT NULL,
  "ai_consent_at" timestamp with time zone,
  "ai_consent_version" text,
  "full_automation_authorized_at" timestamp with time zone,
  "deleted_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "avatar_url" text,
  "use_email_photo" boolean DEFAULT true NOT NULL,
  "password_hash" text,
  "password_salt" text,
  "password_updated_at" timestamp with time zone
);

CREATE TABLE public."hb2_application_events" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "application_id" uuid NOT NULL,
  "event_type" text NOT NULL,
  "actor" text NOT NULL,
  "details" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public."hb2_applications" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "applicant_id" uuid NOT NULL,
  "opportunity_id" uuid NOT NULL,
  "mode" text NOT NULL,
  "status" text DEFAULT 'draft'::text NOT NULL,
  "cover_letter_text" text,
  "application_content" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "content_hash" text,
  "approval_status" text DEFAULT 'pending'::text NOT NULL,
  "approved_at" timestamp with time zone,
  "approved_content_hash" text,
  "queued_at" timestamp with time zone,
  "sent_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "outcome" text,
  "outcome_recorded_at" timestamp with time zone
);

CREATE TABLE public."hb2_audit_logs" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "actor_type" text NOT NULL,
  "actor_id_hash" text,
  "action" text NOT NULL,
  "target_type" text,
  "target_id_hash" text,
  "details" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "ip_hash" text
);

CREATE TABLE public."hb2_consents" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "applicant_id" uuid NOT NULL,
  "consent_type" text NOT NULL,
  "consent_version" text NOT NULL,
  "granted_at" timestamp with time zone DEFAULT now() NOT NULL,
  "revoked_at" timestamp with time zone,
  "ip_hash" text
);

CREATE TABLE public."hb2_evidence" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "run_id" uuid,
  "opportunity_id" uuid,
  "fact_key" text NOT NULL,
  "fact_value" text,
  "source_url" text,
  "source_domain" text,
  "quote" text,
  "quote_hash" text,
  "retrieved_at" timestamp with time zone DEFAULT now() NOT NULL,
  "confidence" numeric,
  "verdict" text DEFAULT 'pending'::text NOT NULL,
  "official_domain_match" boolean DEFAULT false NOT NULL,
  "extractor_version" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public."hb2_follow_ups" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "application_id" uuid NOT NULL,
  "due_at" timestamp with time zone NOT NULL,
  "kind" text NOT NULL,
  "status" text DEFAULT 'scheduled'::text NOT NULL,
  "note" text,
  "draft_text" text,
  "sent_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public."hb2_jobs" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "job_type" text NOT NULL,
  "status" text DEFAULT 'queued'::text NOT NULL,
  "payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "priority" integer DEFAULT 100 NOT NULL,
  "run_after" timestamp with time zone DEFAULT now() NOT NULL,
  "attempts" integer DEFAULT 0 NOT NULL,
  "max_attempts" integer DEFAULT 5 NOT NULL,
  "locked_at" timestamp with time zone,
  "locked_by" text,
  "last_error" text,
  "dedupe_key" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public."hb2_login_tokens" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "applicant_id" uuid NOT NULL,
  "token_hash" text NOT NULL,
  "purpose" text DEFAULT 'set_password'::text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "expires_at" timestamp with time zone DEFAULT (now() + '00:10:00'::interval) NOT NULL,
  "consumed_at" timestamp with time zone,
  "invalidated_at" timestamp with time zone,
  "requested_ip_hash" text
);

CREATE TABLE public."hb2_matches" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "applicant_id" uuid NOT NULL,
  "opportunity_id" uuid NOT NULL,
  "score" integer NOT NULL,
  "reasons" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "status" text DEFAULT 'new'::text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public."hb2_memories" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "owner_type" text NOT NULL,
  "owner_id" uuid,
  "memory_type" text NOT NULL,
  "key" text NOT NULL,
  "value" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "confidence" numeric DEFAULT 1 NOT NULL,
  "source" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public."hb2_notifications" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "applicant_id" uuid NOT NULL,
  "kind" text NOT NULL,
  "title" text NOT NULL,
  "body" text DEFAULT ''::text NOT NULL,
  "application_id" uuid,
  "opportunity_id" uuid,
  "read_at" timestamp with time zone,
  "emailed_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public."hb2_opportunities" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "source_id" uuid NOT NULL,
  "title" text NOT NULL,
  "organization" text NOT NULL,
  "category" text NOT NULL,
  "country_code" text,
  "location_text" text,
  "is_remote" boolean DEFAULT false NOT NULL,
  "source_url" text NOT NULL,
  "application_url" text,
  "application_email" text,
  "rewritten_summary" text,
  "source_content_hash" text,
  "deadline_at" timestamp with time zone,
  "status" text DEFAULT 'draft'::text NOT NULL,
  "published_at" timestamp with time zone,
  "discovered_at" timestamp with time zone DEFAULT now() NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "logo_url" text,
  "eligibility" text,
  "benefits" text,
  "requirements" text,
  "how_to_apply" text,
  "funding_type" text,
  "template_version" integer DEFAULT 1 NOT NULL
);

CREATE TABLE public."hb2_outbox" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "application_id" uuid NOT NULL,
  "idempotency_key" text NOT NULL,
  "recipient_email" text NOT NULL,
  "subject" text NOT NULL,
  "body_text" text NOT NULL,
  "body_html" text,
  "content_snapshot" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "provider" text DEFAULT 'brevo'::text NOT NULL,
  "status" text DEFAULT 'pending'::text NOT NULL,
  "attempts" integer DEFAULT 0 NOT NULL,
  "max_attempts" integer DEFAULT 5 NOT NULL,
  "next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
  "claimed_at" timestamp with time zone,
  "sent_at" timestamp with time zone,
  "last_error" text,
  "provider_message_id" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public."hb2_rate_limits" (
  "scope" text NOT NULL,
  "key_hash" text NOT NULL,
  "window_start" timestamp with time zone NOT NULL,
  "count" integer DEFAULT 0 NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public."hb2_research_runs" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "goal" text NOT NULL,
  "status" text DEFAULT 'planning'::text NOT NULL,
  "request_source" text DEFAULT 'admin'::text NOT NULL,
  "plan" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "budget" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "model_calls" integer DEFAULT 0 NOT NULL,
  "fetch_count" integer DEFAULT 0 NOT NULL,
  "evidence_count" integer DEFAULT 0 NOT NULL,
  "draft_count" integer DEFAULT 0 NOT NULL,
  "cost_estimate_usd" numeric DEFAULT 0 NOT NULL,
  "error_message" text,
  "started_at" timestamp with time zone,
  "finished_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public."hb2_research_steps" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "run_id" uuid NOT NULL,
  "step_type" text NOT NULL,
  "status" text DEFAULT 'pending'::text NOT NULL,
  "payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "result" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "attempts" integer DEFAULT 0 NOT NULL,
  "dedupe_key" text,
  "error_message" text,
  "started_at" timestamp with time zone,
  "finished_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public."hb2_saved_opportunities" (
  "applicant_id" uuid NOT NULL,
  "opportunity_id" uuid NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public."hb2_settings" (
  "key" text NOT NULL,
  "value" jsonb NOT NULL,
  "description" text,
  "updated_by" text,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public."hb2_sources" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "name" text NOT NULL,
  "source_type" text NOT NULL,
  "base_url" text,
  "is_active" boolean DEFAULT false NOT NULL,
  "terms_reviewed_at" timestamp with time zone,
  "robots_reviewed_at" timestamp with time zone,
  "config" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "last_checked_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE public."hb2_admin_allowlist" ADD CONSTRAINT "hb2_admin_allowlist_avatar_url_check" CHECK (avatar_url IS NULL OR avatar_url ~ '^https://'::text AND length(avatar_url) <= 2048);

ALTER TABLE public."hb2_admin_allowlist" ADD CONSTRAINT "hb2_admin_allowlist_display_name_check" CHECK (display_name IS NULL OR length(display_name) <= 120);

ALTER TABLE public."hb2_admin_allowlist" ADD CONSTRAINT "hb2_admin_allowlist_email_normalized_key" UNIQUE (email_normalized);

ALTER TABLE public."hb2_admin_allowlist" ADD CONSTRAINT "hb2_admin_allowlist_pkey" PRIMARY KEY (id);

ALTER TABLE public."hb2_admin_allowlist" ADD CONSTRAINT "hb2_admin_email_check" CHECK (email_normalized = lower(email_normalized) AND POSITION(('@'::text) IN (email_normalized)) > 1);

ALTER TABLE public."hb2_admin_allowlist" ADD CONSTRAINT "hb2_admin_password_complete_check" CHECK (password_hash IS NULL AND password_salt IS NULL AND password_updated_at IS NULL OR password_hash IS NOT NULL AND password_salt IS NOT NULL AND password_updated_at IS NOT NULL);

ALTER TABLE public."hb2_admin_allowlist" ADD CONSTRAINT "hb2_admin_password_hash_check" CHECK (password_hash IS NULL OR password_hash ~ '^pbkdf2-sha256\$[0-9]{4,7}\$[0-9a-f]{64}$'::text);

ALTER TABLE public."hb2_admin_allowlist" ADD CONSTRAINT "hb2_admin_password_salt_check" CHECK (password_salt IS NULL OR password_salt ~ '^[0-9a-f]{32,128}$'::text);

ALTER TABLE public."hb2_admin_login_tokens" ADD CONSTRAINT "hb2_admin_login_token_email_check" CHECK (email_normalized = lower(email_normalized) AND POSITION(('@'::text) IN (email_normalized)) > 1 AND length(email_normalized) <= 254);

ALTER TABLE public."hb2_admin_login_tokens" ADD CONSTRAINT "hb2_admin_login_token_expiry_check" CHECK (expires_at > created_at);

ALTER TABLE public."hb2_admin_login_tokens" ADD CONSTRAINT "hb2_admin_login_token_hash_check" CHECK (token_hash ~ '^[0-9a-f]{64}$'::text);

ALTER TABLE public."hb2_admin_login_tokens" ADD CONSTRAINT "hb2_admin_login_token_ip_hash_check" CHECK (requested_ip_hash IS NULL OR requested_ip_hash ~ '^[0-9a-f]{64}$'::text);

ALTER TABLE public."hb2_admin_login_tokens" ADD CONSTRAINT "hb2_admin_login_token_lifecycle_check" CHECK (NOT (consumed_at IS NOT NULL AND invalidated_at IS NOT NULL));

ALTER TABLE public."hb2_admin_login_tokens" ADD CONSTRAINT "hb2_admin_login_token_purpose_check" CHECK (purpose = 'admin_set_password'::text);

ALTER TABLE public."hb2_admin_login_tokens" ADD CONSTRAINT "hb2_admin_login_tokens_pkey" PRIMARY KEY (id);

ALTER TABLE public."hb2_admin_login_tokens" ADD CONSTRAINT "hb2_admin_login_tokens_token_hash_key" UNIQUE (token_hash);

ALTER TABLE public."hb2_admin_sessions" ADD CONSTRAINT "hb2_admin_session_expiry_check" CHECK (expires_at > created_at);

ALTER TABLE public."hb2_admin_sessions" ADD CONSTRAINT "hb2_admin_session_hash_check" CHECK (session_hash ~ '^[0-9a-f]{64}$'::text);

ALTER TABLE public."hb2_admin_sessions" ADD CONSTRAINT "hb2_admin_session_ip_hash_check" CHECK (ip_hash IS NULL OR ip_hash ~ '^[0-9a-f]{64}$'::text);

ALTER TABLE public."hb2_admin_sessions" ADD CONSTRAINT "hb2_admin_sessions_admin_id_fkey" FOREIGN KEY (admin_id) REFERENCES hb2_admin_allowlist(id) ON DELETE CASCADE;

ALTER TABLE public."hb2_admin_sessions" ADD CONSTRAINT "hb2_admin_sessions_pkey" PRIMARY KEY (id);

ALTER TABLE public."hb2_admin_sessions" ADD CONSTRAINT "hb2_admin_sessions_session_hash_key" UNIQUE (session_hash);

ALTER TABLE public."hb2_applicant_documents" ADD CONSTRAINT "hb2_applicant_documents_applicant_id_fkey" FOREIGN KEY (applicant_id) REFERENCES hb2_applicants(id) ON DELETE CASCADE;

ALTER TABLE public."hb2_applicant_documents" ADD CONSTRAINT "hb2_applicant_documents_pkey" PRIMARY KEY (id);

ALTER TABLE public."hb2_applicant_documents" ADD CONSTRAINT "hb2_applicant_documents_storage_path_key" UNIQUE (storage_path);

ALTER TABLE public."hb2_applicant_documents" ADD CONSTRAINT "hb2_documents_application_owner_fk" FOREIGN KEY (application_id, applicant_id) REFERENCES hb2_applications(id, applicant_id) ON DELETE RESTRICT;

ALTER TABLE public."hb2_applicant_documents" ADD CONSTRAINT "hb2_documents_bucket_check" CHECK (storage_bucket = 'hb2-private-documents'::text);

ALTER TABLE public."hb2_applicant_documents" ADD CONSTRAINT "hb2_documents_hash_check" CHECK (content_hash IS NULL OR content_hash ~ '^[0-9a-f]{64}$'::text);

ALTER TABLE public."hb2_applicant_documents" ADD CONSTRAINT "hb2_documents_mime_check" CHECK (mime_type = ANY (ARRAY['application/pdf'::text, 'application/msword'::text, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'::text, 'image/jpeg'::text, 'image/png'::text]));

ALTER TABLE public."hb2_applicant_documents" ADD CONSTRAINT "hb2_documents_size_check" CHECK (size_bytes > 0 AND size_bytes <= 20971520);

ALTER TABLE public."hb2_applicant_documents" ADD CONSTRAINT "hb2_documents_status_check" CHECK (upload_status = ANY (ARRAY['stored'::text, 'rejected'::text, 'deleted'::text]));

ALTER TABLE public."hb2_applicant_documents" ADD CONSTRAINT "hb2_documents_type_check" CHECK (document_type = ANY (ARRAY['cv'::text, 'cover_letter'::text, 'certificate'::text, 'transcript'::text, 'id_document'::text, 'other'::text]));

ALTER TABLE public."hb2_applicant_sessions" ADD CONSTRAINT "hb2_applicant_session_expiry_check" CHECK (expires_at > created_at);

ALTER TABLE public."hb2_applicant_sessions" ADD CONSTRAINT "hb2_applicant_session_hash_check" CHECK (session_hash ~ '^[0-9a-f]{64}$'::text);

ALTER TABLE public."hb2_applicant_sessions" ADD CONSTRAINT "hb2_applicant_session_ip_hash_check" CHECK (ip_hash IS NULL OR ip_hash ~ '^[0-9a-f]{64}$'::text);

ALTER TABLE public."hb2_applicant_sessions" ADD CONSTRAINT "hb2_applicant_sessions_applicant_id_fkey" FOREIGN KEY (applicant_id) REFERENCES hb2_applicants(id) ON DELETE CASCADE;

ALTER TABLE public."hb2_applicant_sessions" ADD CONSTRAINT "hb2_applicant_sessions_pkey" PRIMARY KEY (id);

ALTER TABLE public."hb2_applicant_sessions" ADD CONSTRAINT "hb2_applicant_sessions_session_hash_key" UNIQUE (session_hash);

ALTER TABLE public."hb2_applicants" ADD CONSTRAINT "hb2_applicant_password_complete_check" CHECK (password_hash IS NULL AND password_salt IS NULL AND password_updated_at IS NULL OR password_hash IS NOT NULL AND password_salt IS NOT NULL AND password_updated_at IS NOT NULL);

ALTER TABLE public."hb2_applicants" ADD CONSTRAINT "hb2_applicant_password_hash_check" CHECK (password_hash IS NULL OR password_hash ~ '^pbkdf2-sha256\$[0-9]{4,7}\$[0-9a-f]{64}$'::text);

ALTER TABLE public."hb2_applicants" ADD CONSTRAINT "hb2_applicant_password_salt_check" CHECK (password_salt IS NULL OR password_salt ~ '^[0-9a-f]{32,128}$'::text);

ALTER TABLE public."hb2_applicants" ADD CONSTRAINT "hb2_applicants_ai_consent_pair_check" CHECK (ai_consent_at IS NULL AND ai_consent_version IS NULL OR ai_consent_at IS NOT NULL AND ai_consent_version IS NOT NULL);

ALTER TABLE public."hb2_applicants" ADD CONSTRAINT "hb2_applicants_avatar_url_check" CHECK (avatar_url IS NULL OR avatar_url ~ '^https://'::text AND length(avatar_url) <= 2048);

ALTER TABLE public."hb2_applicants" ADD CONSTRAINT "hb2_applicants_country_check" CHECK (country_code IS NULL OR country_code ~ '^[A-Z]{2}$'::text);

ALTER TABLE public."hb2_applicants" ADD CONSTRAINT "hb2_applicants_daily_limit_check" CHECK (daily_send_limit >= 1 AND daily_send_limit <= 10);

ALTER TABLE public."hb2_applicants" ADD CONSTRAINT "hb2_applicants_email_check" CHECK (email_normalized = lower(email_normalized) AND POSITION(('@'::text) IN (email_normalized)) > 1);

ALTER TABLE public."hb2_applicants" ADD CONSTRAINT "hb2_applicants_email_normalized_key" UNIQUE (email_normalized);

ALTER TABLE public."hb2_applicants" ADD CONSTRAINT "hb2_applicants_full_auto_auth_check" CHECK (application_mode <> 'full_automation'::text OR full_automation_authorized_at IS NOT NULL);

ALTER TABLE public."hb2_applicants" ADD CONSTRAINT "hb2_applicants_mode_check" CHECK (application_mode = ANY (ARRAY['review_first'::text, 'full_automation'::text]));

ALTER TABLE public."hb2_applicants" ADD CONSTRAINT "hb2_applicants_name_check" CHECK (length(TRIM(BOTH FROM full_name)) > 0);

ALTER TABLE public."hb2_applicants" ADD CONSTRAINT "hb2_applicants_pkey" PRIMARY KEY (id);

ALTER TABLE public."hb2_application_events" ADD CONSTRAINT "hb2_application_events_actor_check" CHECK (actor = ANY (ARRAY['applicant'::text, 'admin'::text, 'system'::text]));

ALTER TABLE public."hb2_application_events" ADD CONSTRAINT "hb2_application_events_application_id_fkey" FOREIGN KEY (application_id) REFERENCES hb2_applications(id) ON DELETE CASCADE;

ALTER TABLE public."hb2_application_events" ADD CONSTRAINT "hb2_application_events_pkey" PRIMARY KEY (id);

ALTER TABLE public."hb2_application_events" ADD CONSTRAINT "hb2_application_events_type_check" CHECK (event_type = ANY (ARRAY['created'::text, 'content_updated'::text, 'approval_requested'::text, 'approved'::text, 'rejected'::text, 'queued'::text, 'send_claimed'::text, 'send_blocked'::text, 'sent'::text, 'send_failed'::text, 'expired'::text, 'withdrawn'::text]));

ALTER TABLE public."hb2_applications" ADD CONSTRAINT "hb2_applications_applicant_id_fkey" FOREIGN KEY (applicant_id) REFERENCES hb2_applicants(id) ON DELETE CASCADE;

ALTER TABLE public."hb2_applications" ADD CONSTRAINT "hb2_applications_approval_pair_check" CHECK (approval_status <> 'approved'::text OR approved_at IS NOT NULL AND approved_content_hash IS NOT NULL);

ALTER TABLE public."hb2_applications" ADD CONSTRAINT "hb2_applications_approval_status_check" CHECK (approval_status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text, 'not_required'::text]));

ALTER TABLE public."hb2_applications" ADD CONSTRAINT "hb2_applications_approved_hash_check" CHECK (approved_content_hash IS NULL OR approved_content_hash ~ '^[0-9a-f]{64}$'::text);

ALTER TABLE public."hb2_applications" ADD CONSTRAINT "hb2_applications_content_hash_check" CHECK (content_hash IS NULL OR content_hash ~ '^[0-9a-f]{64}$'::text);

ALTER TABLE public."hb2_applications" ADD CONSTRAINT "hb2_applications_id_applicant_unique" UNIQUE (id, applicant_id);

ALTER TABLE public."hb2_applications" ADD CONSTRAINT "hb2_applications_mode_check" CHECK (mode = ANY (ARRAY['review_first'::text, 'full_automation'::text]));

ALTER TABLE public."hb2_applications" ADD CONSTRAINT "hb2_applications_opportunity_id_fkey" FOREIGN KEY (opportunity_id) REFERENCES hb2_opportunities(id) ON DELETE RESTRICT;

ALTER TABLE public."hb2_applications" ADD CONSTRAINT "hb2_applications_outcome_check" CHECK (outcome IS NULL OR (outcome = ANY (ARRAY['interview'::text, 'rejected'::text, 'offer'::text, 'no_response'::text])));

ALTER TABLE public."hb2_applications" ADD CONSTRAINT "hb2_applications_outcome_pair_check" CHECK (outcome IS NULL AND outcome_recorded_at IS NULL OR outcome IS NOT NULL AND outcome_recorded_at IS NOT NULL);

ALTER TABLE public."hb2_applications" ADD CONSTRAINT "hb2_applications_pkey" PRIMARY KEY (id);

ALTER TABLE public."hb2_applications" ADD CONSTRAINT "hb2_applications_review_approval_check" CHECK (mode <> 'review_first'::text OR (status <> ALL (ARRAY['queued'::text, 'sending'::text, 'sent'::text])) OR approval_status = 'approved'::text);

ALTER TABLE public."hb2_applications" ADD CONSTRAINT "hb2_applications_status_check" CHECK (status = ANY (ARRAY['draft'::text, 'awaiting_approval'::text, 'approved'::text, 'queued'::text, 'sending'::text, 'sent'::text, 'failed'::text, 'expired'::text, 'withdrawn'::text, 'rejected'::text]));

ALTER TABLE public."hb2_audit_logs" ADD CONSTRAINT "hb2_audit_actor_hash_check" CHECK (actor_id_hash IS NULL OR actor_id_hash ~ '^[0-9a-f]{64}$'::text);

ALTER TABLE public."hb2_audit_logs" ADD CONSTRAINT "hb2_audit_actor_type_check" CHECK (actor_type = ANY (ARRAY['applicant'::text, 'admin'::text, 'system'::text]));

ALTER TABLE public."hb2_audit_logs" ADD CONSTRAINT "hb2_audit_ip_hash_check" CHECK (ip_hash IS NULL OR ip_hash ~ '^[0-9a-f]{64}$'::text);

ALTER TABLE public."hb2_audit_logs" ADD CONSTRAINT "hb2_audit_logs_pkey" PRIMARY KEY (id);

ALTER TABLE public."hb2_audit_logs" ADD CONSTRAINT "hb2_audit_target_hash_check" CHECK (target_id_hash IS NULL OR target_id_hash ~ '^[0-9a-f]{64}$'::text);

ALTER TABLE public."hb2_consents" ADD CONSTRAINT "hb2_consents_applicant_id_fkey" FOREIGN KEY (applicant_id) REFERENCES hb2_applicants(id) ON DELETE CASCADE;

ALTER TABLE public."hb2_consents" ADD CONSTRAINT "hb2_consents_ip_hash_check" CHECK (ip_hash IS NULL OR ip_hash ~ '^[0-9a-f]{64}$'::text);

ALTER TABLE public."hb2_consents" ADD CONSTRAINT "hb2_consents_pkey" PRIMARY KEY (id);

ALTER TABLE public."hb2_consents" ADD CONSTRAINT "hb2_consents_type_check" CHECK (consent_type = ANY (ARRAY['ai_processing'::text, 'opportunity_matching'::text, 'profile_analysis'::text, 'full_automation'::text]));

ALTER TABLE public."hb2_evidence" ADD CONSTRAINT "hb2_evidence_confidence_check" CHECK (confidence IS NULL OR confidence >= 0::numeric AND confidence <= 1::numeric);

ALTER TABLE public."hb2_evidence" ADD CONSTRAINT "hb2_evidence_confirmed_proof_check" CHECK (verdict <> 'confirmed'::text OR quote IS NOT NULL AND length(TRIM(BOTH FROM quote)) > 0 AND quote_hash IS NOT NULL AND source_url IS NOT NULL);

ALTER TABLE public."hb2_evidence" ADD CONSTRAINT "hb2_evidence_fact_key_check" CHECK (fact_key = ANY (ARRAY['deadline'::text, 'apply_url'::text, 'apply_email'::text, 'eligibility'::text, 'funding'::text, 'org_name'::text, 'logo'::text, 'requirements'::text]));

ALTER TABLE public."hb2_evidence" ADD CONSTRAINT "hb2_evidence_opportunity_id_fkey" FOREIGN KEY (opportunity_id) REFERENCES hb2_opportunities(id) ON DELETE SET NULL;

ALTER TABLE public."hb2_evidence" ADD CONSTRAINT "hb2_evidence_pkey" PRIMARY KEY (id);

ALTER TABLE public."hb2_evidence" ADD CONSTRAINT "hb2_evidence_quote_check" CHECK (quote IS NULL OR length(quote) <= 500);

ALTER TABLE public."hb2_evidence" ADD CONSTRAINT "hb2_evidence_quote_hash_check" CHECK (quote_hash IS NULL OR quote_hash ~ '^[0-9a-f]{64}$'::text);

ALTER TABLE public."hb2_evidence" ADD CONSTRAINT "hb2_evidence_run_id_fkey" FOREIGN KEY (run_id) REFERENCES hb2_research_runs(id) ON DELETE SET NULL;

ALTER TABLE public."hb2_evidence" ADD CONSTRAINT "hb2_evidence_source_url_check" CHECK (source_url IS NULL OR source_url ~ '^https://'::text);

ALTER TABLE public."hb2_evidence" ADD CONSTRAINT "hb2_evidence_verdict_check" CHECK (verdict = ANY (ARRAY['pending'::text, 'confirmed'::text, 'contradicted'::text, 'unverifiable'::text]));

ALTER TABLE public."hb2_follow_ups" ADD CONSTRAINT "hb2_follow_ups_application_id_fkey" FOREIGN KEY (application_id) REFERENCES hb2_applications(id) ON DELETE CASCADE;

ALTER TABLE public."hb2_follow_ups" ADD CONSTRAINT "hb2_follow_ups_kind_check" CHECK (kind = ANY (ARRAY['check_in'::text, 'thank_you'::text, 'outcome_ask'::text]));

ALTER TABLE public."hb2_follow_ups" ADD CONSTRAINT "hb2_follow_ups_pkey" PRIMARY KEY (id);

ALTER TABLE public."hb2_follow_ups" ADD CONSTRAINT "hb2_follow_ups_sent_check" CHECK (sent_at IS NULL OR status = 'done'::text);

ALTER TABLE public."hb2_follow_ups" ADD CONSTRAINT "hb2_follow_ups_status_check" CHECK (status = ANY (ARRAY['scheduled'::text, 'due'::text, 'done'::text, 'skipped'::text]));

ALTER TABLE public."hb2_jobs" ADD CONSTRAINT "hb2_jobs_attempts_check" CHECK (attempts >= 0);

ALTER TABLE public."hb2_jobs" ADD CONSTRAINT "hb2_jobs_dedupe_key_check" CHECK (dedupe_key IS NULL OR length(TRIM(BOTH FROM dedupe_key)) > 0);

ALTER TABLE public."hb2_jobs" ADD CONSTRAINT "hb2_jobs_job_type_check" CHECK (job_type = ANY (ARRAY['discovery_run'::text, 'match_applicant'::text, 'match_opportunity'::text, 'draft_application'::text, 'follow_up_check'::text, 'deadline_reminder'::text, 'outcome_check'::text, 'memory_update'::text, 'email_reply_process'::text]));

ALTER TABLE public."hb2_jobs" ADD CONSTRAINT "hb2_jobs_lock_pair_check" CHECK (locked_at IS NULL AND locked_by IS NULL OR locked_at IS NOT NULL AND locked_by IS NOT NULL);

ALTER TABLE public."hb2_jobs" ADD CONSTRAINT "hb2_jobs_max_attempts_check" CHECK (max_attempts > 0);

ALTER TABLE public."hb2_jobs" ADD CONSTRAINT "hb2_jobs_payload_check" CHECK (jsonb_typeof(payload) = 'object'::text);

ALTER TABLE public."hb2_jobs" ADD CONSTRAINT "hb2_jobs_pkey" PRIMARY KEY (id);

ALTER TABLE public."hb2_jobs" ADD CONSTRAINT "hb2_jobs_status_check" CHECK (status = ANY (ARRAY['queued'::text, 'running'::text, 'done'::text, 'failed'::text, 'dead'::text]));

ALTER TABLE public."hb2_login_tokens" ADD CONSTRAINT "hb2_login_token_expiry_check" CHECK (expires_at > created_at);

ALTER TABLE public."hb2_login_tokens" ADD CONSTRAINT "hb2_login_token_hash_check" CHECK (token_hash ~ '^[0-9a-f]{64}$'::text);

ALTER TABLE public."hb2_login_tokens" ADD CONSTRAINT "hb2_login_token_ip_hash_check" CHECK (requested_ip_hash IS NULL OR requested_ip_hash ~ '^[0-9a-f]{64}$'::text);

ALTER TABLE public."hb2_login_tokens" ADD CONSTRAINT "hb2_login_token_lifecycle_check" CHECK (NOT (consumed_at IS NOT NULL AND invalidated_at IS NOT NULL));

ALTER TABLE public."hb2_login_tokens" ADD CONSTRAINT "hb2_login_token_purpose_check" CHECK (purpose = 'set_password'::text);

ALTER TABLE public."hb2_login_tokens" ADD CONSTRAINT "hb2_login_tokens_applicant_id_fkey" FOREIGN KEY (applicant_id) REFERENCES hb2_applicants(id) ON DELETE CASCADE;

ALTER TABLE public."hb2_login_tokens" ADD CONSTRAINT "hb2_login_tokens_pkey" PRIMARY KEY (id);

ALTER TABLE public."hb2_login_tokens" ADD CONSTRAINT "hb2_login_tokens_token_hash_key" UNIQUE (token_hash);

ALTER TABLE public."hb2_matches" ADD CONSTRAINT "hb2_matches_applicant_id_fkey" FOREIGN KEY (applicant_id) REFERENCES hb2_applicants(id) ON DELETE CASCADE;

ALTER TABLE public."hb2_matches" ADD CONSTRAINT "hb2_matches_applicant_opportunity_unique" UNIQUE (applicant_id, opportunity_id);

ALTER TABLE public."hb2_matches" ADD CONSTRAINT "hb2_matches_opportunity_id_fkey" FOREIGN KEY (opportunity_id) REFERENCES hb2_opportunities(id) ON DELETE CASCADE;

ALTER TABLE public."hb2_matches" ADD CONSTRAINT "hb2_matches_pkey" PRIMARY KEY (id);

ALTER TABLE public."hb2_matches" ADD CONSTRAINT "hb2_matches_reasons_check" CHECK (jsonb_typeof(reasons) = 'array'::text);

ALTER TABLE public."hb2_matches" ADD CONSTRAINT "hb2_matches_score_check" CHECK (score >= 0 AND score <= 100);

ALTER TABLE public."hb2_matches" ADD CONSTRAINT "hb2_matches_status_check" CHECK (status = ANY (ARRAY['new'::text, 'seen'::text, 'dismissed'::text, 'applied'::text]));

ALTER TABLE public."hb2_memories" ADD CONSTRAINT "hb2_memories_confidence_check" CHECK (confidence >= 0::numeric AND confidence <= 1::numeric);

ALTER TABLE public."hb2_memories" ADD CONSTRAINT "hb2_memories_key_check" CHECK (length(TRIM(BOTH FROM key)) > 0);

ALTER TABLE public."hb2_memories" ADD CONSTRAINT "hb2_memories_memory_type_check" CHECK (memory_type = ANY (ARRAY['preference'::text, 'outcome'::text, 'pattern'::text, 'fact'::text]));

ALTER TABLE public."hb2_memories" ADD CONSTRAINT "hb2_memories_owner_key_unique" UNIQUE NULLS NOT DISTINCT (owner_type, owner_id, memory_type, key);

ALTER TABLE public."hb2_memories" ADD CONSTRAINT "hb2_memories_owner_pair_check" CHECK (owner_type = 'system'::text AND owner_id IS NULL OR owner_type <> 'system'::text AND owner_id IS NOT NULL);

ALTER TABLE public."hb2_memories" ADD CONSTRAINT "hb2_memories_owner_type_check" CHECK (owner_type = ANY (ARRAY['applicant'::text, 'organization'::text, 'source'::text, 'system'::text]));

ALTER TABLE public."hb2_memories" ADD CONSTRAINT "hb2_memories_pkey" PRIMARY KEY (id);

ALTER TABLE public."hb2_memories" ADD CONSTRAINT "hb2_memories_source_check" CHECK (source = ANY (ARRAY['explicit'::text, 'inferred'::text, 'system'::text]));

ALTER TABLE public."hb2_notifications" ADD CONSTRAINT "hb2_notifications_applicant_id_fkey" FOREIGN KEY (applicant_id) REFERENCES hb2_applicants(id) ON DELETE CASCADE;

ALTER TABLE public."hb2_notifications" ADD CONSTRAINT "hb2_notifications_application_id_fkey" FOREIGN KEY (application_id) REFERENCES hb2_applications(id) ON DELETE SET NULL;

ALTER TABLE public."hb2_notifications" ADD CONSTRAINT "hb2_notifications_kind_check" CHECK (kind = ANY (ARRAY['match_found'::text, 'deadline_reminder'::text, 'follow_up_due'::text, 'outcome_check'::text, 'application_update'::text]));

ALTER TABLE public."hb2_notifications" ADD CONSTRAINT "hb2_notifications_opportunity_id_fkey" FOREIGN KEY (opportunity_id) REFERENCES hb2_opportunities(id) ON DELETE SET NULL;

ALTER TABLE public."hb2_notifications" ADD CONSTRAINT "hb2_notifications_pkey" PRIMARY KEY (id);

ALTER TABLE public."hb2_notifications" ADD CONSTRAINT "hb2_notifications_title_check" CHECK (length(TRIM(BOTH FROM title)) > 0);

ALTER TABLE public."hb2_opportunities" ADD CONSTRAINT "hb2_opportunities_application_url_check" CHECK (application_url IS NULL OR application_url ~ '^https?://'::text);

ALTER TABLE public."hb2_opportunities" ADD CONSTRAINT "hb2_opportunities_category_check" CHECK (category = ANY (ARRAY['scholarship'::text, 'internship'::text, 'fellowship'::text, 'grant'::text, 'training'::text, 'admission'::text, 'job'::text]));

ALTER TABLE public."hb2_opportunities" ADD CONSTRAINT "hb2_opportunities_country_check" CHECK (country_code IS NULL OR country_code ~ '^[A-Z]{2}$'::text);

ALTER TABLE public."hb2_opportunities" ADD CONSTRAINT "hb2_opportunities_funding_type_check" CHECK (funding_type IS NULL OR (funding_type = ANY (ARRAY['fully_funded'::text, 'partially_funded'::text, 'self_funded'::text, 'paid'::text, 'unpaid'::text, 'not_stated'::text])));

ALTER TABLE public."hb2_opportunities" ADD CONSTRAINT "hb2_opportunities_logo_url_check" CHECK (logo_url IS NULL OR logo_url ~ '^https://'::text AND length(logo_url) <= 2048);

ALTER TABLE public."hb2_opportunities" ADD CONSTRAINT "hb2_opportunities_pkey" PRIMARY KEY (id);

ALTER TABLE public."hb2_opportunities" ADD CONSTRAINT "hb2_opportunities_source_hash_check" CHECK (source_content_hash IS NULL OR source_content_hash ~ '^[0-9a-f]{64}$'::text);

ALTER TABLE public."hb2_opportunities" ADD CONSTRAINT "hb2_opportunities_source_id_fkey" FOREIGN KEY (source_id) REFERENCES hb2_sources(id) ON DELETE RESTRICT;

ALTER TABLE public."hb2_opportunities" ADD CONSTRAINT "hb2_opportunities_source_url_check" CHECK (source_url ~ '^https?://'::text);

ALTER TABLE public."hb2_opportunities" ADD CONSTRAINT "hb2_opportunities_source_url_key" UNIQUE (source_url);

ALTER TABLE public."hb2_opportunities" ADD CONSTRAINT "hb2_opportunities_status_check" CHECK (status = ANY (ARRAY['draft'::text, 'published'::text, 'expired'::text, 'withdrawn'::text]));

ALTER TABLE public."hb2_opportunities" ADD CONSTRAINT "hb2_opportunities_template_version_check" CHECK (template_version >= 1);

ALTER TABLE public."hb2_outbox" ADD CONSTRAINT "hb2_outbox_application_id_fkey" FOREIGN KEY (application_id) REFERENCES hb2_applications(id) ON DELETE CASCADE;

ALTER TABLE public."hb2_outbox" ADD CONSTRAINT "hb2_outbox_application_id_key" UNIQUE (application_id);

ALTER TABLE public."hb2_outbox" ADD CONSTRAINT "hb2_outbox_attempts_check" CHECK (attempts >= 0);

ALTER TABLE public."hb2_outbox" ADD CONSTRAINT "hb2_outbox_idempotency_key_key" UNIQUE (idempotency_key);

ALTER TABLE public."hb2_outbox" ADD CONSTRAINT "hb2_outbox_max_attempts_check" CHECK (max_attempts > 0);

ALTER TABLE public."hb2_outbox" ADD CONSTRAINT "hb2_outbox_pkey" PRIMARY KEY (id);

ALTER TABLE public."hb2_outbox" ADD CONSTRAINT "hb2_outbox_provider_check" CHECK (provider = 'brevo'::text);

ALTER TABLE public."hb2_outbox" ADD CONSTRAINT "hb2_outbox_sent_check" CHECK (status <> 'sent'::text OR sent_at IS NOT NULL);

ALTER TABLE public."hb2_outbox" ADD CONSTRAINT "hb2_outbox_status_check" CHECK (status = ANY (ARRAY['pending'::text, 'sending'::text, 'sent'::text, 'failed'::text, 'cancelled'::text]));

ALTER TABLE public."hb2_rate_limits" ADD CONSTRAINT "hb2_rate_limit_count_check" CHECK (count >= 0);

ALTER TABLE public."hb2_rate_limits" ADD CONSTRAINT "hb2_rate_limit_hash_check" CHECK (key_hash ~ '^[0-9a-f]{64}$'::text);

ALTER TABLE public."hb2_rate_limits" ADD CONSTRAINT "hb2_rate_limit_scope_check" CHECK (scope ~ '^[a-z0-9_]{1,64}$'::text);

ALTER TABLE public."hb2_rate_limits" ADD CONSTRAINT "hb2_rate_limits_pkey" PRIMARY KEY (scope, key_hash, window_start);

ALTER TABLE public."hb2_research_runs" ADD CONSTRAINT "hb2_research_runs_budget_check" CHECK (jsonb_typeof(budget) = 'object'::text);

ALTER TABLE public."hb2_research_runs" ADD CONSTRAINT "hb2_research_runs_cost_check" CHECK (cost_estimate_usd >= 0::numeric);

ALTER TABLE public."hb2_research_runs" ADD CONSTRAINT "hb2_research_runs_counters_check" CHECK (model_calls >= 0 AND fetch_count >= 0 AND evidence_count >= 0 AND draft_count >= 0);

ALTER TABLE public."hb2_research_runs" ADD CONSTRAINT "hb2_research_runs_goal_check" CHECK (length(TRIM(BOTH FROM goal)) > 0 AND length(goal) <= 500);

ALTER TABLE public."hb2_research_runs" ADD CONSTRAINT "hb2_research_runs_pkey" PRIMARY KEY (id);

ALTER TABLE public."hb2_research_runs" ADD CONSTRAINT "hb2_research_runs_plan_check" CHECK (jsonb_typeof(plan) = 'object'::text);

ALTER TABLE public."hb2_research_runs" ADD CONSTRAINT "hb2_research_runs_request_source_check" CHECK (request_source = ANY (ARRAY['admin'::text, 'applicant'::text, 'system'::text]));

ALTER TABLE public."hb2_research_runs" ADD CONSTRAINT "hb2_research_runs_status_check" CHECK (status = ANY (ARRAY['planning'::text, 'running'::text, 'verifying'::text, 'drafted'::text, 'failed'::text, 'blocked'::text, 'cancelled'::text]));

ALTER TABLE public."hb2_research_runs" ADD CONSTRAINT "hb2_research_runs_time_order_check" CHECK (finished_at IS NULL OR started_at IS NULL OR finished_at >= started_at);

ALTER TABLE public."hb2_research_steps" ADD CONSTRAINT "hb2_research_steps_attempts_check" CHECK (attempts >= 0);

ALTER TABLE public."hb2_research_steps" ADD CONSTRAINT "hb2_research_steps_dedupe_key_check" CHECK (dedupe_key IS NULL OR length(TRIM(BOTH FROM dedupe_key)) > 0);

ALTER TABLE public."hb2_research_steps" ADD CONSTRAINT "hb2_research_steps_payload_check" CHECK (jsonb_typeof(payload) = 'object'::text);

ALTER TABLE public."hb2_research_steps" ADD CONSTRAINT "hb2_research_steps_pkey" PRIMARY KEY (id);

ALTER TABLE public."hb2_research_steps" ADD CONSTRAINT "hb2_research_steps_result_check" CHECK (jsonb_typeof(result) = 'object'::text);

ALTER TABLE public."hb2_research_steps" ADD CONSTRAINT "hb2_research_steps_run_id_fkey" FOREIGN KEY (run_id) REFERENCES hb2_research_runs(id) ON DELETE CASCADE;

ALTER TABLE public."hb2_research_steps" ADD CONSTRAINT "hb2_research_steps_status_check" CHECK (status = ANY (ARRAY['pending'::text, 'running'::text, 'done'::text, 'failed'::text, 'skipped'::text]));

ALTER TABLE public."hb2_research_steps" ADD CONSTRAINT "hb2_research_steps_step_type_check" CHECK (step_type = ANY (ARRAY['planner'::text, 'searcher'::text, 'fetcher'::text, 'extractor'::text, 'verifier'::text, 'scorer'::text]));

ALTER TABLE public."hb2_research_steps" ADD CONSTRAINT "hb2_research_steps_time_order_check" CHECK (finished_at IS NULL OR started_at IS NULL OR finished_at >= started_at);

ALTER TABLE public."hb2_saved_opportunities" ADD CONSTRAINT "hb2_saved_opportunities_applicant_id_fkey" FOREIGN KEY (applicant_id) REFERENCES hb2_applicants(id) ON DELETE CASCADE;

ALTER TABLE public."hb2_saved_opportunities" ADD CONSTRAINT "hb2_saved_opportunities_opportunity_id_fkey" FOREIGN KEY (opportunity_id) REFERENCES hb2_opportunities(id) ON DELETE CASCADE;

ALTER TABLE public."hb2_saved_opportunities" ADD CONSTRAINT "hb2_saved_opportunities_pkey" PRIMARY KEY (applicant_id, opportunity_id);

ALTER TABLE public."hb2_settings" ADD CONSTRAINT "hb2_settings_key_check" CHECK (key ~ '^[a-z0-9_]{1,64}$'::text);

ALTER TABLE public."hb2_settings" ADD CONSTRAINT "hb2_settings_pkey" PRIMARY KEY (key);

ALTER TABLE public."hb2_sources" ADD CONSTRAINT "hb2_sources_base_url_check" CHECK (base_url IS NULL OR base_url ~ '^https?://'::text);

ALTER TABLE public."hb2_sources" ADD CONSTRAINT "hb2_sources_name_key" UNIQUE (name);

ALTER TABLE public."hb2_sources" ADD CONSTRAINT "hb2_sources_pkey" PRIMARY KEY (id);

ALTER TABLE public."hb2_sources" ADD CONSTRAINT "hb2_sources_type_check" CHECK (source_type = ANY (ARRAY['website'::text, 'rss'::text, 'api'::text, 'manual'::text]));

CREATE UNIQUE INDEX hb2_admin_allowlist_pkey ON public.hb2_admin_allowlist USING btree (id);

CREATE UNIQUE INDEX hb2_admin_allowlist_email_normalized_key ON public.hb2_admin_allowlist USING btree (email_normalized);

CREATE UNIQUE INDEX hb2_admin_login_tokens_pkey ON public.hb2_admin_login_tokens USING btree (id);

CREATE UNIQUE INDEX hb2_admin_login_tokens_token_hash_key ON public.hb2_admin_login_tokens USING btree (token_hash);

CREATE INDEX hb2_admin_login_tokens_email_live_idx ON public.hb2_admin_login_tokens USING btree (email_normalized) WHERE ((consumed_at IS NULL) AND (invalidated_at IS NULL));

CREATE INDEX hb2_admin_login_tokens_expires_idx ON public.hb2_admin_login_tokens USING btree (expires_at);

CREATE UNIQUE INDEX hb2_admin_sessions_pkey ON public.hb2_admin_sessions USING btree (id);

CREATE UNIQUE INDEX hb2_admin_sessions_session_hash_key ON public.hb2_admin_sessions USING btree (session_hash);

CREATE INDEX hb2_admin_sessions_admin_idx ON public.hb2_admin_sessions USING btree (admin_id);

CREATE UNIQUE INDEX hb2_applicant_documents_pkey ON public.hb2_applicant_documents USING btree (id);

CREATE UNIQUE INDEX hb2_applicant_documents_storage_path_key ON public.hb2_applicant_documents USING btree (storage_path);

CREATE INDEX hb2_documents_applicant_idx ON public.hb2_applicant_documents USING btree (applicant_id);

CREATE UNIQUE INDEX hb2_documents_applicant_hash_unique_idx ON public.hb2_applicant_documents USING btree (applicant_id, content_hash) WHERE (content_hash IS NOT NULL);

CREATE UNIQUE INDEX hb2_applicant_sessions_pkey ON public.hb2_applicant_sessions USING btree (id);

CREATE UNIQUE INDEX hb2_applicant_sessions_session_hash_key ON public.hb2_applicant_sessions USING btree (session_hash);

CREATE INDEX hb2_applicant_sessions_applicant_idx ON public.hb2_applicant_sessions USING btree (applicant_id);

CREATE UNIQUE INDEX hb2_applicants_pkey ON public.hb2_applicants USING btree (id);

CREATE UNIQUE INDEX hb2_applicants_email_normalized_key ON public.hb2_applicants USING btree (email_normalized);

CREATE UNIQUE INDEX hb2_application_events_pkey ON public.hb2_application_events USING btree (id);

CREATE INDEX hb2_application_events_application_created_idx ON public.hb2_application_events USING btree (application_id, created_at);

CREATE UNIQUE INDEX hb2_applications_pkey ON public.hb2_applications USING btree (id);

CREATE UNIQUE INDEX hb2_applications_id_applicant_unique ON public.hb2_applications USING btree (id, applicant_id);

CREATE UNIQUE INDEX hb2_applications_active_unique_idx ON public.hb2_applications USING btree (applicant_id, opportunity_id) WHERE (status = ANY (ARRAY['draft'::text, 'awaiting_approval'::text, 'approved'::text, 'queued'::text, 'sending'::text]));

CREATE UNIQUE INDEX hb2_audit_logs_pkey ON public.hb2_audit_logs USING btree (id);

CREATE INDEX hb2_audit_logs_created_idx ON public.hb2_audit_logs USING btree (created_at DESC);

CREATE INDEX hb2_audit_logs_action_created_idx ON public.hb2_audit_logs USING btree (action, created_at DESC);

CREATE UNIQUE INDEX hb2_consents_pkey ON public.hb2_consents USING btree (id);

CREATE UNIQUE INDEX hb2_consents_active_unique_idx ON public.hb2_consents USING btree (applicant_id, consent_type) WHERE (revoked_at IS NULL);

CREATE INDEX hb2_consents_applicant_idx ON public.hb2_consents USING btree (applicant_id);

CREATE UNIQUE INDEX hb2_evidence_pkey ON public.hb2_evidence USING btree (id);

CREATE INDEX hb2_evidence_opportunity_fact_idx ON public.hb2_evidence USING btree (opportunity_id, fact_key, verdict);

CREATE INDEX hb2_evidence_run_idx ON public.hb2_evidence USING btree (run_id);

CREATE INDEX hb2_evidence_source_domain_idx ON public.hb2_evidence USING btree (source_domain);

CREATE UNIQUE INDEX hb2_follow_ups_pkey ON public.hb2_follow_ups USING btree (id);

CREATE INDEX hb2_follow_ups_status_due_idx ON public.hb2_follow_ups USING btree (status, due_at);

CREATE INDEX hb2_follow_ups_application_idx ON public.hb2_follow_ups USING btree (application_id);

CREATE UNIQUE INDEX hb2_jobs_pkey ON public.hb2_jobs USING btree (id);

CREATE UNIQUE INDEX hb2_jobs_dedupe_active_unique_idx ON public.hb2_jobs USING btree (dedupe_key) WHERE ((status = ANY (ARRAY['queued'::text, 'running'::text])) AND (dedupe_key IS NOT NULL));

CREATE INDEX hb2_jobs_claim_idx ON public.hb2_jobs USING btree (status, run_after, priority);

CREATE INDEX hb2_jobs_running_locked_idx ON public.hb2_jobs USING btree (locked_at) WHERE (status = 'running'::text);

CREATE UNIQUE INDEX hb2_login_tokens_pkey ON public.hb2_login_tokens USING btree (id);

CREATE UNIQUE INDEX hb2_login_tokens_token_hash_key ON public.hb2_login_tokens USING btree (token_hash);

CREATE INDEX hb2_login_tokens_applicant_created_idx ON public.hb2_login_tokens USING btree (applicant_id, created_at DESC);

CREATE UNIQUE INDEX hb2_matches_pkey ON public.hb2_matches USING btree (id);

CREATE UNIQUE INDEX hb2_matches_applicant_opportunity_unique ON public.hb2_matches USING btree (applicant_id, opportunity_id);

CREATE INDEX hb2_matches_applicant_status_score_idx ON public.hb2_matches USING btree (applicant_id, status, score DESC);

CREATE INDEX hb2_matches_opportunity_idx ON public.hb2_matches USING btree (opportunity_id);

CREATE UNIQUE INDEX hb2_memories_pkey ON public.hb2_memories USING btree (id);

CREATE UNIQUE INDEX hb2_memories_owner_key_unique ON public.hb2_memories USING btree (owner_type, owner_id, memory_type, key) NULLS NOT DISTINCT;

CREATE UNIQUE INDEX hb2_notifications_pkey ON public.hb2_notifications USING btree (id);

CREATE INDEX hb2_notifications_applicant_read_created_idx ON public.hb2_notifications USING btree (applicant_id, read_at, created_at DESC);

CREATE INDEX hb2_notifications_application_idx ON public.hb2_notifications USING btree (application_id);

CREATE INDEX hb2_notifications_opportunity_idx ON public.hb2_notifications USING btree (opportunity_id);

CREATE UNIQUE INDEX hb2_opportunities_pkey ON public.hb2_opportunities USING btree (id);

CREATE UNIQUE INDEX hb2_opportunities_source_url_key ON public.hb2_opportunities USING btree (source_url);

CREATE INDEX hb2_opportunities_search_idx ON public.hb2_opportunities USING gin (to_tsvector('english'::regconfig, ((((title || ' '::text) || organization) || ' '::text) || COALESCE(rewritten_summary, ''::text))));

CREATE INDEX hb2_opportunities_status_deadline_idx ON public.hb2_opportunities USING btree (status, deadline_at);

CREATE INDEX hb2_opportunities_category_status_idx ON public.hb2_opportunities USING btree (category, status);

CREATE INDEX hb2_opportunities_source_idx ON public.hb2_opportunities USING btree (source_id);

CREATE UNIQUE INDEX hb2_outbox_pkey ON public.hb2_outbox USING btree (id);

CREATE UNIQUE INDEX hb2_outbox_application_id_key ON public.hb2_outbox USING btree (application_id);

CREATE UNIQUE INDEX hb2_outbox_idempotency_key_key ON public.hb2_outbox USING btree (idempotency_key);

CREATE INDEX hb2_outbox_retry_idx ON public.hb2_outbox USING btree (status, next_attempt_at) WHERE (status = ANY (ARRAY['pending'::text, 'failed'::text]));

CREATE UNIQUE INDEX hb2_rate_limits_pkey ON public.hb2_rate_limits USING btree (scope, key_hash, window_start);

CREATE UNIQUE INDEX hb2_research_runs_pkey ON public.hb2_research_runs USING btree (id);

CREATE INDEX hb2_research_runs_status_created_idx ON public.hb2_research_runs USING btree (status, created_at DESC);

CREATE UNIQUE INDEX hb2_research_steps_pkey ON public.hb2_research_steps USING btree (id);

CREATE UNIQUE INDEX hb2_research_steps_run_dedupe_unique_idx ON public.hb2_research_steps USING btree (run_id, dedupe_key) WHERE (dedupe_key IS NOT NULL);

CREATE INDEX hb2_research_steps_run_status_idx ON public.hb2_research_steps USING btree (run_id, status);

CREATE UNIQUE INDEX hb2_saved_opportunities_pkey ON public.hb2_saved_opportunities USING btree (applicant_id, opportunity_id);

CREATE INDEX hb2_saved_opportunities_opportunity_idx ON public.hb2_saved_opportunities USING btree (opportunity_id);

CREATE UNIQUE INDEX hb2_settings_pkey ON public.hb2_settings USING btree (key);

CREATE UNIQUE INDEX hb2_sources_pkey ON public.hb2_sources USING btree (id);

CREATE UNIQUE INDEX hb2_sources_name_key ON public.hb2_sources USING btree (name);

ALTER TABLE public."hb2_admin_allowlist" ENABLE ROW LEVEL SECURITY;

ALTER TABLE public."hb2_admin_login_tokens" ENABLE ROW LEVEL SECURITY;

ALTER TABLE public."hb2_admin_sessions" ENABLE ROW LEVEL SECURITY;

ALTER TABLE public."hb2_applicant_documents" ENABLE ROW LEVEL SECURITY;

ALTER TABLE public."hb2_applicant_sessions" ENABLE ROW LEVEL SECURITY;

ALTER TABLE public."hb2_applicants" ENABLE ROW LEVEL SECURITY;

ALTER TABLE public."hb2_application_events" ENABLE ROW LEVEL SECURITY;

ALTER TABLE public."hb2_applications" ENABLE ROW LEVEL SECURITY;

ALTER TABLE public."hb2_audit_logs" ENABLE ROW LEVEL SECURITY;

ALTER TABLE public."hb2_consents" ENABLE ROW LEVEL SECURITY;

ALTER TABLE public."hb2_evidence" ENABLE ROW LEVEL SECURITY;

ALTER TABLE public."hb2_follow_ups" ENABLE ROW LEVEL SECURITY;

ALTER TABLE public."hb2_jobs" ENABLE ROW LEVEL SECURITY;

ALTER TABLE public."hb2_login_tokens" ENABLE ROW LEVEL SECURITY;

ALTER TABLE public."hb2_matches" ENABLE ROW LEVEL SECURITY;

ALTER TABLE public."hb2_memories" ENABLE ROW LEVEL SECURITY;

ALTER TABLE public."hb2_notifications" ENABLE ROW LEVEL SECURITY;

ALTER TABLE public."hb2_opportunities" ENABLE ROW LEVEL SECURITY;

ALTER TABLE public."hb2_outbox" ENABLE ROW LEVEL SECURITY;

ALTER TABLE public."hb2_rate_limits" ENABLE ROW LEVEL SECURITY;

ALTER TABLE public."hb2_research_runs" ENABLE ROW LEVEL SECURITY;

ALTER TABLE public."hb2_research_steps" ENABLE ROW LEVEL SECURITY;

ALTER TABLE public."hb2_saved_opportunities" ENABLE ROW LEVEL SECURITY;

ALTER TABLE public."hb2_settings" ENABLE ROW LEVEL SECURITY;

ALTER TABLE public."hb2_sources" ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.hb2_claim_send_slot(p_application_id uuid, p_idempotency_key text)
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION public.hb2_cleanup_expired_artifacts()
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION public.hb2_consume_admin_login_token(p_token_hash text)
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION public.hb2_consume_login_token(p_token_hash text)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION public.hb2_increment_rate_limit(p_scope text, p_key_hash text, p_window_start timestamp with time zone)
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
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
$function$;

REVOKE ALL PRIVILEGES ON TABLE public."hb2_admin_allowlist" FROM PUBLIC, anon, authenticated;

GRANT ALL PRIVILEGES ON TABLE public."hb2_admin_allowlist" TO service_role, postgres;

REVOKE ALL PRIVILEGES ON TABLE public."hb2_admin_login_tokens" FROM PUBLIC, anon, authenticated;

GRANT ALL PRIVILEGES ON TABLE public."hb2_admin_login_tokens" TO service_role, postgres;

REVOKE ALL PRIVILEGES ON TABLE public."hb2_admin_sessions" FROM PUBLIC, anon, authenticated;

GRANT ALL PRIVILEGES ON TABLE public."hb2_admin_sessions" TO service_role, postgres;

REVOKE ALL PRIVILEGES ON TABLE public."hb2_applicant_documents" FROM PUBLIC, anon, authenticated;

GRANT ALL PRIVILEGES ON TABLE public."hb2_applicant_documents" TO service_role, postgres;

REVOKE ALL PRIVILEGES ON TABLE public."hb2_applicant_sessions" FROM PUBLIC, anon, authenticated;

GRANT ALL PRIVILEGES ON TABLE public."hb2_applicant_sessions" TO service_role, postgres;

REVOKE ALL PRIVILEGES ON TABLE public."hb2_applicants" FROM PUBLIC, anon, authenticated;

GRANT ALL PRIVILEGES ON TABLE public."hb2_applicants" TO service_role, postgres;

REVOKE ALL PRIVILEGES ON TABLE public."hb2_application_events" FROM PUBLIC, anon, authenticated;

GRANT ALL PRIVILEGES ON TABLE public."hb2_application_events" TO service_role, postgres;

REVOKE ALL PRIVILEGES ON TABLE public."hb2_applications" FROM PUBLIC, anon, authenticated;

GRANT ALL PRIVILEGES ON TABLE public."hb2_applications" TO service_role, postgres;

REVOKE ALL PRIVILEGES ON TABLE public."hb2_audit_logs" FROM PUBLIC, anon, authenticated;

GRANT ALL PRIVILEGES ON TABLE public."hb2_audit_logs" TO service_role, postgres;

REVOKE ALL PRIVILEGES ON TABLE public."hb2_consents" FROM PUBLIC, anon, authenticated;

GRANT ALL PRIVILEGES ON TABLE public."hb2_consents" TO service_role, postgres;

REVOKE ALL PRIVILEGES ON TABLE public."hb2_evidence" FROM PUBLIC, anon, authenticated;

GRANT ALL PRIVILEGES ON TABLE public."hb2_evidence" TO service_role, postgres;

REVOKE ALL PRIVILEGES ON TABLE public."hb2_follow_ups" FROM PUBLIC, anon, authenticated;

GRANT ALL PRIVILEGES ON TABLE public."hb2_follow_ups" TO service_role, postgres;

REVOKE ALL PRIVILEGES ON TABLE public."hb2_jobs" FROM PUBLIC, anon, authenticated;

GRANT ALL PRIVILEGES ON TABLE public."hb2_jobs" TO service_role, postgres;

REVOKE ALL PRIVILEGES ON TABLE public."hb2_login_tokens" FROM PUBLIC, anon, authenticated;

GRANT ALL PRIVILEGES ON TABLE public."hb2_login_tokens" TO service_role, postgres;

REVOKE ALL PRIVILEGES ON TABLE public."hb2_matches" FROM PUBLIC, anon, authenticated;

GRANT ALL PRIVILEGES ON TABLE public."hb2_matches" TO service_role, postgres;

REVOKE ALL PRIVILEGES ON TABLE public."hb2_memories" FROM PUBLIC, anon, authenticated;

GRANT ALL PRIVILEGES ON TABLE public."hb2_memories" TO service_role, postgres;

REVOKE ALL PRIVILEGES ON TABLE public."hb2_notifications" FROM PUBLIC, anon, authenticated;

GRANT ALL PRIVILEGES ON TABLE public."hb2_notifications" TO service_role, postgres;

REVOKE ALL PRIVILEGES ON TABLE public."hb2_opportunities" FROM PUBLIC, anon, authenticated;

GRANT ALL PRIVILEGES ON TABLE public."hb2_opportunities" TO service_role, postgres;

REVOKE ALL PRIVILEGES ON TABLE public."hb2_outbox" FROM PUBLIC, anon, authenticated;

GRANT ALL PRIVILEGES ON TABLE public."hb2_outbox" TO service_role, postgres;

REVOKE ALL PRIVILEGES ON TABLE public."hb2_rate_limits" FROM PUBLIC, anon, authenticated;

GRANT ALL PRIVILEGES ON TABLE public."hb2_rate_limits" TO service_role, postgres;

REVOKE ALL PRIVILEGES ON TABLE public."hb2_research_runs" FROM PUBLIC, anon, authenticated;

GRANT ALL PRIVILEGES ON TABLE public."hb2_research_runs" TO service_role, postgres;

REVOKE ALL PRIVILEGES ON TABLE public."hb2_research_steps" FROM PUBLIC, anon, authenticated;

GRANT ALL PRIVILEGES ON TABLE public."hb2_research_steps" TO service_role, postgres;

REVOKE ALL PRIVILEGES ON TABLE public."hb2_saved_opportunities" FROM PUBLIC, anon, authenticated;

GRANT ALL PRIVILEGES ON TABLE public."hb2_saved_opportunities" TO service_role, postgres;

REVOKE ALL PRIVILEGES ON TABLE public."hb2_settings" FROM PUBLIC, anon, authenticated;

GRANT ALL PRIVILEGES ON TABLE public."hb2_settings" TO service_role, postgres;

REVOKE ALL PRIVILEGES ON TABLE public."hb2_sources" FROM PUBLIC, anon, authenticated;

GRANT ALL PRIVILEGES ON TABLE public."hb2_sources" TO service_role, postgres;

REVOKE ALL PRIVILEGES ON FUNCTION public.hb2_claim_send_slot(uuid,text) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.hb2_claim_send_slot(uuid,text) TO service_role, postgres;

REVOKE ALL PRIVILEGES ON FUNCTION public.hb2_cleanup_expired_artifacts() FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.hb2_cleanup_expired_artifacts() TO service_role, postgres;

REVOKE ALL PRIVILEGES ON FUNCTION public.hb2_consume_admin_login_token(text) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.hb2_consume_admin_login_token(text) TO service_role, postgres;

REVOKE ALL PRIVILEGES ON FUNCTION public.hb2_consume_login_token(text) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.hb2_consume_login_token(text) TO service_role, postgres;

REVOKE ALL PRIVILEGES ON FUNCTION public.hb2_increment_rate_limit(text,text,timestamp with time zone) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.hb2_increment_rate_limit(text,text,timestamp with time zone) TO service_role, postgres;

```
