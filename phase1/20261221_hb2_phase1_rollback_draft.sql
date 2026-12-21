-- HONEYBADGER HB2 Phase 1 rollback
-- DRAFT ONLY. DESTRUCTIVE: after real use this deletes all HB2 table data.
-- Does not delete Storage objects. Execute only against staging and only after
-- separate founder approval of this exact file/version.
BEGIN;

DROP FUNCTION IF EXISTS public.hb2_increment_rate_limit(text,text,timestamptz);
DROP FUNCTION IF EXISTS public.hb2_consume_login_token(text);
DROP FUNCTION IF EXISTS public.hb2_claim_send_slot(uuid,text);
DROP FUNCTION IF EXISTS public.hb2_cleanup_expired_artifacts();

DROP TABLE IF EXISTS public.hb2_outbox RESTRICT;
DROP TABLE IF EXISTS public.hb2_application_events RESTRICT;
DROP TABLE IF EXISTS public.hb2_applicant_documents RESTRICT;
DROP TABLE IF EXISTS public.hb2_applications RESTRICT;
DROP TABLE IF EXISTS public.hb2_saved_opportunities RESTRICT;
DROP TABLE IF EXISTS public.hb2_consents RESTRICT;
DROP TABLE IF EXISTS public.hb2_admin_sessions RESTRICT;
DROP TABLE IF EXISTS public.hb2_opportunities RESTRICT;
DROP TABLE IF EXISTS public.hb2_sources RESTRICT;
DROP TABLE IF EXISTS public.hb2_audit_logs RESTRICT;
DROP TABLE IF EXISTS public.hb2_settings RESTRICT;
DROP TABLE IF EXISTS public.hb2_admin_allowlist RESTRICT;
DROP TABLE IF EXISTS public.hb2_rate_limits RESTRICT;
DROP TABLE IF EXISTS public.hb2_applicant_sessions RESTRICT;
DROP TABLE IF EXISTS public.hb2_login_tokens RESTRICT;
DROP TABLE IF EXISTS public.hb2_applicants RESTRICT;

COMMIT;
