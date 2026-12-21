# Stage 72J — deployed Worker/database contract and production release blockers

**Captured:** 2026-12-21  
**Production Worker:** `honeybadger-api`  
**Deployed build marker:** `BUILD_STAGE = 70`  
**Deployment:** `1903692d-556c-41c5-914c-7206a3432100`  
**Deployed version:** `eff6f86e-4cf6-4597-8c5c-16941c7d72cc`  
**Production Supabase project:** `htlvdvqjaikgwtdfznoj`

## Scope and method

Read-only inspection of the deployed Worker module and Cloudflare Worker settings, compared with the production PostgreSQL catalog snapshot captured in Stage 72H and the storage snapshot captured in Stage 72I. The inspection extracted object names and configuration binding names/types only. It did not retrieve or disclose secret values, applicant rows, uploaded documents, or business records.

This is an audit artifact, not executable SQL or a deployment instruction.

## Worker-to-database object contract

The deployed Worker uses the custom PostgREST helper layer (`supabaseRequest`, `sbSelect`, `sbInsert`, `sbUpdate`, `sbDelete`, `sbRpc`), not `.from()` or Supabase JS. A literal `.from()` scan would therefore have produced a false negative.

- 24 of the 25 production HB2 tables are referenced directly by Worker helper calls.
- `hb2_rate_limits` is not directly addressed by Worker code; it is accessed through `hb2_increment_rate_limit`.
- All five deployed `hb2_*` RPC functions are referenced by the Worker:
  - `hb2_increment_rate_limit`
  - `hb2_consume_login_token`
  - `hb2_consume_admin_login_token`
  - `hb2_claim_send_slot`
  - `hb2_cleanup_expired_artifacts`
- Both production storage bucket identifiers are present in the Worker source:
  - `hb2-private-documents`
  - `hb2-public-assets`

**Object-name compatibility result:** no missing production HB2 table or RPC name was found by the static call-site inventory. This is not yet a complete column-level contract proof: the Worker builds many PostgREST queries dynamically, and every selected/filtered/inserted/updated column still needs a generated per-operation comparison against the catalog.

## Production configuration binding inventory

Cloudflare settings inspection returned binding names and types only. The deployed Worker source references the following names:

`ADMIN_EMAIL`, `BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, `HB_RATE_LIMIT_HMAC_KEY`, `HB_TOKEN_ENCRYPTION_KEY`, `INBOUND_EMAIL_SECRET`, `OPENROUTER_API_KEY`, `OPENROUTER_MODEL`, `SUPABASE_SECRET_KEY`, `SUPABASE_URL`, `TURNSTILE_SECRET`, `TURNSTILE_SITE_KEY`.

The deployed settings include the Supabase, email, AI, rate-limit, token, Turnstile-secret and admin-email bindings. The settings do **not** include `INBOUND_EMAIL_SECRET` or `TURNSTILE_SITE_KEY`. The inbound-email handler is explicitly disabled (404) when its secret is absent, which is fail-closed and expected until deliberately configured.

### Confirmed production security blocker: Turnstile is not enforced

The deployed code's `turnstileOk` helper returns `true` whenever either `TURNSTILE_SECRET` or `TURNSTILE_SITE_KEY` is absent. The production settings contain the secret binding but no site-key binding. Therefore the current deployed Worker bypasses Turnstile verification rather than requiring a challenge. Rate limiting remains, but this is not equivalent protection.

Before production release, either configure the correct public site key and verify challenge behaviour end-to-end, or change the application gate to fail closed when the intended protection is enabled. Do not expose or rotate the secret as part of this work.

### Stale binding

Cloudflare settings still contain `JOTFORM_WEBHOOK_SECRET`, but the deployed Worker source contains no reference to it. The Worker source describes native intake. Treat this as a stale configuration binding; do not remove it until a reviewed release/configuration change is approved.

Other deployed bindings such as `HB_ADMIN_SECRET` are not referenced by the scanned Worker source and require a deliberate cleanup review, not automatic deletion.

## Release version and scope mismatch

- The live Worker is **Stage 70**, not Stage 71.
- The Stage 71 scholarship-only implementation remains in draft PR #1 at commit `c602890e1a1afb26c8328877b4a093b9a4c524f7`.
- PR #1 Actions run #8 completed successfully, but its workflow checks Worker syntax and the 20 Stage 71 regression checks only. The test file itself states that inherited Stage 2–70 suites must also pass; the workflow does not run those inherited suites.
- Stage 71 contains no database migration. Its scope changes are Worker code changes and can be prepared as a code-only candidate, subject to complete regression and staging checks.

**Production consequence:** until a Stage 71 or later release is approved and deployed, the live Worker remains on the older Stage 70 behaviour. The scholarship-only first-release boundary is not yet proven active in production.

## Required build work before release

1. Complete a column-level Worker contract diff for all PostgREST operations, including dynamic query construction and JSON payload keys.
2. Obtain and run the inherited Stage 2–70 regression suites alongside Stage 71's 20 tests; expand tests for Turnstile missing/partial configuration, native intake, source-scope bypass attempts, and private document authorization.
3. Reconcile staging without resetting or overwriting its existing legacy `hb_*` tables and 18 migrations. Staging currently has no `hb2_*` schema, so the existing staging Worker cannot serve as a valid HB2 integration environment yet.
4. Prepare a versioned code-only production candidate from the reviewed Stage 71 commit, with the Turnstile blocker addressed and stale binding cleanup explicitly scoped.
5. Perform a pre-release review of the exact Worker version, environment binding changes, smoke-test plan, rollback target and traffic strategy.

## Safety state

- No production or staging database changes were made.
- No Worker source, deployment, traffic percentage, cron schedule, route, secret, or binding was changed.
- No applicant emails, external contacts, or applications were sent.
- Global send cap remains **0**.
- No applicant data or secret values were retrieved for this report.

## Decision

The deployed Worker and production database are substantially aligned at the object-name/RPC layer. The production release is **not ready** because the live Worker is behind the scholarship-only Stage 71 branch, the complete inherited regression suite has not been demonstrated, the column-level contract remains incomplete, and Turnstile is currently fail-open due to the missing site-key binding.
