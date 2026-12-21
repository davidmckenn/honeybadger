# HONEYBADGER Stage 72E — Production schema contract and staging build plan

Date: 2026-12-21
Source: read-only PostgreSQL catalog inspection of production project and complete deployed Worker module retrieval.
Branch: build/stage-72-staging-alignment-plan

## Safety boundary

This is a schema-only inventory and staging build plan. It contains no applicant rows, credentials, secret values, tokens, or document contents. No SQL writes, Worker changes, Storage changes, deployments, or traffic changes were performed. Production global send cap remains zero.

## Canonical production HB2 table inventory

The live production schema contains 25 HB2 tables. The column names and PostgreSQL types below were read from information_schema; nullability and defaults are intentionally omitted from this compact contract and must be included in the machine-generated staging manifest before migration authoring.

| Table | Columns (name:type) |
|---|---|
| hb2_admin_allowlist | id:uuid, email_normalized:text, is_active:bool, created_by:text, created_at:timestamptz, updated_at:timestamptz, display_name:text, avatar_url:text, use_email_photo:bool, password_hash:text, password_salt:text, password_updated_at:timestamptz |
| hb2_admin_login_tokens | id:uuid, email_normalized:text, token_hash:text, purpose:text, created_at:timestamptz, expires_at:timestamptz, consumed_at:timestamptz, invalidated_at:timestamptz, requested_ip_hash:text |
| hb2_admin_sessions | id:uuid, admin_id:uuid, session_hash:text, created_at:timestamptz, expires_at:timestamptz, last_seen_at:timestamptz, revoked_at:timestamptz, ip_hash:text |
| hb2_applicant_documents | id:uuid, applicant_id:uuid, application_id:uuid, document_type:text, original_filename:text, storage_bucket:text, storage_path:text, mime_type:text, size_bytes:int8, content_hash:text, upload_status:text, created_at:timestamptz, updated_at:timestamptz |
| hb2_applicant_sessions | id:uuid, applicant_id:uuid, session_hash:text, created_at:timestamptz, expires_at:timestamptz, last_seen_at:timestamptz, revoked_at:timestamptz, ip_hash:text |
| hb2_applicants | id:uuid, email_normalized:text, full_name:text, phone:text, country_code:text, email_verified_at:timestamptz, is_paused:bool, paused_at:timestamptz, paused_reason:text, application_mode:text, daily_send_limit:int4, ai_consent_at:timestamptz, ai_consent_version:text, full_automation_authorized_at:timestamptz, deleted_at:timestamptz, created_at:timestamptz, updated_at:timestamptz, avatar_url:text, use_email_photo:bool, password_hash:text, password_salt:text, password_updated_at:timestamptz |
| hb2_application_events | id:uuid, application_id:uuid, event_type:text, actor:text, details:jsonb, created_at:timestamptz |
| hb2_applications | id:uuid, applicant_id:uuid, opportunity_id:uuid, mode:text, status:text, cover_letter_text:text, application_content:jsonb, content_hash:text, approval_status:text, approved_at:timestamptz, approved_content_hash:text, queued_at:timestamptz, sent_at:timestamptz, created_at:timestamptz, updated_at:timestamptz, outcome:text, outcome_recorded_at:timestamptz |
| hb2_audit_logs | id:uuid, created_at:timestamptz, actor_type:text, actor_id_hash:text, action:text, target_type:text, target_id_hash:text, details:jsonb, ip_hash:text |
| hb2_consents | id:uuid, applicant_id:uuid, consent_type:text, consent_version:text, granted_at:timestamptz, revoked_at:timestamptz, ip_hash:text |
| hb2_evidence | id:uuid, run_id:uuid, opportunity_id:uuid, fact_key:text, fact_value:text, source_url:text, source_domain:text, quote:text, quote_hash:text, retrieved_at:timestamptz, confidence:numeric, verdict:text, official_domain_match:bool, extractor_version:text, created_at:timestamptz, updated_at:timestamptz |
| hb2_follow_ups | id:uuid, application_id:uuid, due_at:timestamptz, kind:text, status:text, note:text, draft_text:text, sent_at:timestamptz, created_at:timestamptz, updated_at:timestamptz |
| hb2_jobs | id:uuid, job_type:text, status:text, payload:jsonb, priority:int4, run_after:timestamptz, attempts:int4, max_attempts:int4, locked_at:timestamptz, locked_by:text, last_error:text, dedupe_key:text, created_at:timestamptz, updated_at:timestamptz |
| hb2_login_tokens | id:uuid, applicant_id:uuid, token_hash:text, purpose:text, created_at:timestamptz, expires_at:timestamptz, consumed_at:timestamptz, invalidated_at:timestamptz, requested_ip_hash:text |
| hb2_matches | id:uuid, applicant_id:uuid, opportunity_id:uuid, score:int4, reasons:jsonb, status:text, created_at:timestamptz, updated_at:timestamptz |
| hb2_memories | id:uuid, owner_type:text, owner_id:uuid, memory_type:text, key:text, value:jsonb, confidence:numeric, source:text, created_at:timestamptz, updated_at:timestamptz |
| hb2_notifications | id:uuid, applicant_id:uuid, kind:text, title:text, body:text, application_id:uuid, opportunity_id:uuid, read_at:timestamptz, emailed_at:timestamptz, created_at:timestamptz |
| hb2_opportunities | id:uuid, source_id:uuid, title:text, organization:text, category:text, country_code:text, location_text:text, is_remote:bool, source_url:text, application_url:text, application_email:text, rewritten_summary:text, source_content_hash:text, deadline_at:timestamptz, status:text, published_at:timestamptz, discovered_at:timestamptz, created_at:timestamptz, updated_at:timestamptz, logo_url:text, eligibility:text, benefits:text, requirements:text, how_to_apply:text, funding_type:text, template_version:int4 |
| hb2_outbox | id:uuid, application_id:uuid, idempotency_key:text, recipient_email:text, subject:text, body_text:text, body_html:text, content_snapshot:jsonb, provider:text, status:text, attempts:int4, max_attempts:int4, next_attempt_at:timestamptz, claimed_at:timestamptz, sent_at:timestamptz, last_error:text, provider_message_id:text, created_at:timestamptz, updated_at:timestamptz |
| hb2_rate_limits | scope:text, key_hash:text, window_start:timestamptz, count:int4, updated_at:timestamptz |
| hb2_research_runs | id:uuid, goal:text, status:text, request_source:text, plan:jsonb, budget:jsonb, model_calls:int4, fetch_count:int4, evidence_count:int4, draft_count:int4, cost_estimate_usd:numeric, error_message:text, started_at:timestamptz, finished_at:timestamptz, created_at:timestamptz, updated_at:timestamptz |
| hb2_research_steps | id:uuid, run_id:uuid, step_type:text, status:text, payload:jsonb, result:jsonb, attempts:int4, dedupe_key:text, error_message:text, started_at:timestamptz, finished_at:timestamptz, created_at:timestamptz, updated_at:timestamptz |
| hb2_saved_opportunities | applicant_id:uuid, opportunity_id:uuid, created_at:timestamptz |
| hb2_settings | key:text, value:jsonb, description:text, updated_by:text, updated_at:timestamptz |
| hb2_sources | id:uuid, name:text, source_type:text, base_url:text, is_active:bool, terms_reviewed_at:timestamptz, robots_reviewed_at:timestamptz, config:jsonb, last_checked_at:timestamptz, created_at:timestamptz, updated_at:timestamptz |

## Production function inventory

| Function | Identity arguments | Return |
|---|---|---|
| hb2_claim_send_slot | uuid, text | text |
| hb2_cleanup_expired_artifacts | none | integer |
| hb2_consume_admin_login_token | text | uuid |
| hb2_consume_login_token | text | uuid |
| hb2_increment_rate_limit | text, text, timestamptz | integer |

The production database catalog confirms RLS enabled on all 25 HB2 tables and zero HB2 RLS policies. Do not infer that RLS alone makes direct client access safe: grants and Worker-only service-role access must be validated explicitly.

## Worker environment binding names

The complete deployed Worker source references these environment names (names only; secret values were not retrieved):
- BREVO_API_KEY
- BREVO_SENDER_EMAIL
- HB_RATE_LIMIT_HMAC_KEY
- HB_TOKEN_ENCRYPTION_KEY
- INBOUND_EMAIL_SECRET
- OPENROUTER_API_KEY
- OPENROUTER_MODEL
- SUPABASE_SECRET_KEY
- SUPABASE_URL
- TURNSTILE_SECRET
- TURNSTILE_SITE_KEY

The source includes applicant/admin auth, opportunity discovery, private documents, application drafts and approvals, sending pipeline, PWA, matching, follow-ups, reminders, memories, notifications, and durable job processing. Its build marker is Stage 70. The scholarship-only Stage 71 code is not deployed.

## Migration-history finding

Production has eight Supabase migration history entries (versions observed: 20261111174551, 20261112013434, 20261112013606, 20261112013730, 20261112014547, 20261113062354, 20261113233142, 20261120014923). Staging has a different migration history. This reinforces that a schema dump / migration history reconciliation is required; object names alone are not sufficient.

## Staging implementation sequence (not executed)

1. Obtain a schema-only dump of production: tables, columns, defaults, constraints, indexes, RLS, grants, functions, extensions, Storage bucket metadata and migration history. Exclude all row data, secrets and Storage objects.
2. Compare the dump with the repository's historical migration scripts and identify drift, missing migrations and manual changes.
3. Produce a clean, ordered, idempotency-reviewed staging migration bundle that creates the complete 25-table/five-function contract plus any required extensions. Preserve the staging project's existing legacy objects.
4. Prepare a separate staging-only seed with synthetic admin identity and global send cap zero. Do not copy production admin identities or any production rows.
5. Create the private document bucket only after confirming exact allowed MIME types, file size limit, policies and service-role-only access.
6. Deploy a separate staging Worker with isolated staging SUPABASE_URL and SUPABASE_SECRET_KEY, isolated provider credentials, and external sending disabled. Never reuse production secrets.
7. Run all Worker tests Stage 2–71, syntax validation, source-scope tests, schema contract tests, synthetic auth/document/application/discovery/agent tests, queue recovery tests, and concurrency tests.
8. Validate public discovery is scholarship-only end-to-end: search, browse, detail, admin source catalog, scheduled discovery, manual import, and post-extraction rejection.
9. Only after staging sign-off, produce a production release plan tied to an immutable commit and Worker version. Production remains unchanged pending explicit approval.

## Release blockers retained

- The actual Worker source and repository Worker source need an immutable hash comparison; the live deployed source and Git branch file may differ.
- Full schema dump with nullability/defaults/constraints/indexes/grants/definitions not yet exported as a durable artifact.
- Provider-accepted/Worker-crashed duplicate delivery behavior is not proven safe. A stable provider idempotency mechanism or reconciliation protocol is required.
- Staging migration bundle, seed, bucket and isolated Worker are not yet built or deployed.
- Stage 71 and Stage 72 PRs remain draft; no production promotion.
- Global send cap stays 0.

## Explicitly not performed

No database writes or migration execution, no seed, no Storage change, no Worker deployment, no secret or binding change, no traffic shift, no applicant communications, no real applications, no PR merge.
