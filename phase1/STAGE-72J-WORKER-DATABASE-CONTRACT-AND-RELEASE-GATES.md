# Stage 72J — deployed Worker database contract and build gate

Date: 2026-12-21
Target: production Worker `honeybadger-api` and production Supabase project `htlvdvqjaikgwtdfznoj`.
Method: read-only retrieval of the deployed Worker module plus static call-site inventory; read-only PostgreSQL catalog snapshot from Stage 72H.

## Executive result

- Deployed Worker source: 1,104,448 bytes; `BUILD_STAGE = 70`.
- GitHub Stage 71 candidate source: 1,107,086 bytes; blob SHA `09efb9998d3318c8d1960f6298d508f72f24b14e`.
- The deployed Worker is **not** the Stage 71 candidate. It still exposes broader opportunity categories in source, including jobs, grants, fellowships, internships, training and admissions.
- Stage 71 candidate remains on its draft PR branch and has not been deployed.
- Static inventory finds references to all 25 production HB2 tables and all five production HB2 RPC functions. No table/function name mismatch was found in the literal call-site inventory.
- The Worker uses a shared PostgREST wrapper (`sbSelect`, `sbInsert`, `sbUpdate`, `sbUpdateReturning`, `sbDelete`, `sbRpc`). A simple direct `.from()` / `.rpc()` scan is therefore not a valid contract check.
- This pass verifies table/function name parity, **not every column, request payload, response assumption, or state transition**. Those remain required before release.

## Literal table call-site inventory

| Operation | Tables |
|---|---|
| Select | `hb2_admin_allowlist`, `hb2_applicant_documents`, `hb2_applicants`, `hb2_applications`, `hb2_audit_logs`, `hb2_evidence`, `hb2_jobs`, `hb2_memories`, `hb2_notifications`, `hb2_opportunities`, `hb2_settings` |
| Insert | `hb2_admin_login_tokens`, `hb2_admin_sessions`, `hb2_applicant_documents`, `hb2_applicant_sessions`, `hb2_applicants`, `hb2_application_events`, `hb2_applications`, `hb2_audit_logs`, `hb2_consents`, `hb2_evidence`, `hb2_follow_ups`, `hb2_jobs`, `hb2_login_tokens`, `hb2_matches`, `hb2_memories`, `hb2_notifications`, `hb2_opportunities`, `hb2_outbox`, `hb2_research_runs`, `hb2_research_steps`, `hb2_saved_opportunities`, `hb2_settings`, `hb2_sources` |
| Update | `hb2_admin_login_tokens`, `hb2_admin_sessions`, `hb2_jobs`, `hb2_login_tokens`, `hb2_memories`, `hb2_opportunities`, `hb2_settings`, `hb2_sources` |
| Conditional update | `hb2_jobs`, `hb2_opportunities` |
| Delete | `hb2_applicants`, `hb2_applications`, `hb2_evidence`, `hb2_opportunities`, `hb2_settings` |

## RPC call-site inventory

- `hb2_claim_send_slot`
- `hb2_cleanup_expired_artifacts`
- `hb2_consume_admin_login_token`
- `hb2_consume_login_token`
- `hb2_increment_rate_limit`

These match the five functions present in the production catalog snapshot.

## Release blockers

1. Finish column-level request/response contract verification against all 286 production columns.
2. Run the complete inherited Stage 2–70 regression suite plus Stage 71 checks; Stage 71's previous workflow only ran syntax and its 20 new tests.
3. Verify the Stage 71 candidate on an isolated staging Worker connected only to staging resources. Staging currently has no HB2 schema; preserve its existing legacy `hb_*` objects.
4. Exercise scholarship discovery with synthetic fixtures and prove non-scholarship candidates cannot enter public listings, matches, or scheduled discovery.
5. Test send-slot idempotency and provider reconciliation. Keep global send cap at zero; no real email or external application.
6. Review the exact release commit and deployment/rollback plan before any production traffic shift.

## Safety and scope

- No production SQL, Worker upload, deployment, traffic change, secret change, or real applicant action was performed.
- Global send cap remains zero.
- Stage 71 scholarship-only candidate is not yet deployed.
- This report is evidence and planning, not deployment authorization.
