-- ============================================================
-- HONEYBADGER Phase 1 (HB2) — Rollback
-- Version: HB2-PHASE1-REVIEW-002
-- Drops only the Phase 1 objects, in dependency order.
--
-- Data-loss warning: running this rollback after Phase 1 is in use
-- deletes all HB2 data in these tables, including applicants,
-- sessions, opportunities, documents metadata, applications, consent
-- history, audit logs, and queued email records. It does not delete
-- Storage objects or the private bucket; Storage cleanup must be
-- separately planned and verified.
-- ============================================================

BEGIN;

DROP FUNCTION IF EXISTS public.hb2_cleanup_expired_artifacts();
DROP FUNCTION IF EXISTS public.hb2_claim_send_slot(uuid, text);
DROP FUNCTION IF EXISTS public.hb2_consume_login_token(text);
DROP FUNCTION IF EXISTS public.hb2_increment_rate_limit(
    text, text, timestamptz
);

DROP TABLE IF EXISTS public.hb2_outbox;
DROP TABLE IF EXISTS public.hb2_application_events;
DROP TABLE IF EXISTS public.hb2_applicant_documents;
DROP TABLE IF EXISTS public.hb2_applications;
DROP TABLE IF EXISTS public.hb2_saved_opportunities;
DROP TABLE IF EXISTS public.hb2_consents;
DROP TABLE IF EXISTS public.hb2_admin_sessions;

DROP TABLE IF EXISTS public.hb2_opportunities;
DROP TABLE IF EXISTS public.hb2_sources;

DROP TABLE IF EXISTS public.hb2_audit_logs;
DROP TABLE IF EXISTS public.hb2_settings;
DROP TABLE IF EXISTS public.hb2_admin_allowlist;
DROP TABLE IF EXISTS public.hb2_rate_limits;
DROP TABLE IF EXISTS public.hb2_applicant_sessions;
DROP TABLE IF EXISTS public.hb2_login_tokens;
DROP TABLE IF EXISTS public.hb2_applicants;

COMMIT;
