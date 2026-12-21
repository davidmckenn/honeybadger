# HONEYBADGER Stage 72D — Worker/database compatibility audit

Audit date: 2026-12-21
Repository: davidmckenn/honeybadger
Branch: build/stage-72-staging-alignment-plan
Scope: read-only inspection of the complete Cloudflare Worker module and database catalogs. No Worker, database, Storage, secret, traffic, or deployment changes were made.

## Worker source retrieval

The Cloudflare Worker content endpoint returned the complete multipart module payload (approximately 1,104,699 bytes). The module identifies itself with `BUILD_STAGE = 70`.

Confirmed:
- The deployed source is Stage 70, not Stage 71.
- The retrieved source contains no Stage 71 release marker or scholarship-only guard implementation.
- The source includes substantial product functionality: applicant registration/sign-in, opportunity browse/search/detail, saved opportunities, private-document workflows, application drafts, review-first approval, full-automation authorization, admin source management, discovery, PWA support, matching, follow-ups, reminders, memory and in-app notifications.
- The Stage 10 agent runtime is described as feature-detecting optional tables and no-oping when they are absent. This behavior must be validated against the actual production schema before attempting to use the Worker against staging.
- The source is a large single-file Worker module. A reproducible source snapshot and automated source-to-schema contract test should be added to the repository before release.

## Production database inventory

A read-only catalog query returned 25 HB2 tables and five HB2 functions.

Tables:
- hb2_admin_allowlist
- hb2_admin_login_tokens
- hb2_admin_sessions
- hb2_applicant_documents
- hb2_applicant_sessions
- hb2_applicants
- hb2_application_events
- hb2_applications
- hb2_audit_logs
- hb2_consents
- hb2_evidence
- hb2_follow_ups
- hb2_jobs
- hb2_login_tokens
- hb2_matches
- hb2_memories
- hb2_notifications
- hb2_opportunities
- hb2_outbox
- hb2_rate_limits
- hb2_research_runs
- hb2_research_steps
- hb2_saved_opportunities
- hb2_settings
- hb2_sources

Functions:
- hb2_claim_send_slot(uuid, text)
- hb2_cleanup_expired_artifacts()
- hb2_consume_admin_login_token(text)
- hb2_consume_login_token(text)
- hb2_increment_rate_limit(text, text, timestamptz)

The production catalog previously confirmed RLS enabled on all 25 HB2 tables and zero HB2 policies. The global daily send cap is numeric zero.

Staging currently has zero HB2 tables and zero HB2 functions. It is not yet a compatible target for this Worker.

## Function behavior confirmed from production definitions

### Send-slot claim
`hb2_claim_send_slot` is SECURITY INVOKER with a fixed `pg_catalog, public` search path. It serializes claims through the global settings row, fails closed when the cap is missing/non-positive, checks application/outbox state, applicant pause/deletion, AI consent, review-first approval hash, full-automation authorization/consent, applicant daily limit, and opportunity publication/deadline. It marks the outbox and application as sending only after the gates pass.

### Cleanup and stale claims
The production cleanup function is more complete than the original Phase 1 draft: after 30 minutes it resets stale outbox claims with attempts remaining to pending AND resets the linked application from sending to queued. Exhausted claims are moved to failed, including the linked application. It also cleans expired login tokens, sessions and rate-limit windows.

This closes the previously identified application-state mismatch in the live production function. It does NOT by itself prove exactly-once external delivery. If the email provider accepted a message but the Worker failed before recording the provider result, re-claiming a stale item could cause duplicate delivery unless the provider supports and receives a stable idempotency key or a reconciliation process can establish delivery outcome. This must be tested and designed before enabling sends.

### Other functions
The applicant login-token function consumes a valid, unconsumed, non-invalidated, unexpired token and verifies the applicant email. The admin token function checks active allowlist membership. Rate-limit increments use an atomic upsert.

## Contract and release implications

1. The 16-table/four-function Phase 1 draft is not an install plan for production. Production already has a larger schema and additional features/functions.
2. The deployed Worker is Stage 70. Stage 71 scholarship-only restrictions are not proven deployed. The scholarship-only PR must be evaluated as a separate release candidate.
3. Staging has no HB2 objects. A staging migration must be derived from the actual Worker contract and reviewed schema, not blindly copied from the original Phase 1 draft.
4. The production schema contains features beyond the 16-table specification (research, evidence, jobs, matching, memory, follow-ups and notifications). Their dependencies and data must be preserved.
5. All table and function definitions, constraints, indexes, grants, storage bucket configuration, and Worker binding names still need a complete machine-generated comparison before staging setup.
6. Sending remains disabled: global cap is zero. Do not increase it during staging or release validation.
7. Before any send is enabled, test the ambiguous provider-accepted/Worker-crashed case and confirm stable provider idempotency or safe reconciliation.

## Next engineering actions

- Export a complete production schema-only snapshot (no row data or secrets) and compare it with the approved specification.
- Build a staging-only schema migration from the reconciled production contract, preserving all existing production objects and data.
- Create a Worker-to-schema contract test covering every referenced table, column, RPC signature, Storage bucket and binding.
- Bring up a staging-only Worker with isolated secrets and endpoints; never point it at production while testing.
- Run the full inherited regression suite, scholarship-scope tests, synthetic auth/application/discovery tests, and concurrency/recovery tests.
- Keep all external sending disabled and the global cap at zero until separately approved.

## Explicitly not performed

- No production or staging DDL/DML.
- No schema migration, seed, Storage bucket change, or applicant data access.
- No Worker deployment, route, schedule, binding, secret, or traffic change.
- No emails, applicant submissions, external applications, PR merge, or production promotion.
