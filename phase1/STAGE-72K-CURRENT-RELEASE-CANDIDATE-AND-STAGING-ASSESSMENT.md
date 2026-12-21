# Stage 72K — current release candidate and staging environment assessment

**Captured:** 2026-12-21  
**Candidate branch:** `build/stage-71-scholarship-discovery`  
**Candidate commit:** `dd9ab46ee0ec456052d9e9082e05031f9ec4a9f4`  
**Candidate PR:** [#1 — Stage 71 scholarship-only discovery](https://github.com/davidmckenn/honeybadger/pull/1)  
**Current candidate build:** Stage 71

## Current candidate verification

GitHub Actions run #36 (`50748664970`) completed successfully on candidate commit `dd9ab46ee0ec456052d9e9082e05031f9ec4a9f4`.

- Worker syntax check: passed.
- Stage 71 scholarship scope: **20/20 passed**.
- Stage 72 current-build safety regression: **25/25 passed**.
- Static asset/PWA test command: completed successfully.
- Workflow result: **success**.

The current release test gate is limited to current product behaviour. The historical Stage 2–70 scripts are milestone snapshots with hard-coded earlier build-stage values and pre-Stage-71 job/category fixtures; they are not a cumulative regression suite. A separate diagnostic run executed all 71 historical test files and reported 69 failing suites, while Stage 71 and asset tests passed. The failure patterns include obsolete stage assertions and non-scholarship job expectations. Those failures are recorded, not represented as passing.

## Production security correction prepared in candidate code

The candidate Worker now handles Turnstile configuration safely:

- Both secret and site key absent: optional challenge remains disabled.
- Only one of the two configured: submission fails closed.
- Both configured: a missing/invalid token or verification/network failure rejects the submission.
- Valid verification is performed server-side.

The production Cloudflare account already has a HONEYBADGER applicant-registration Turnstile widget restricted to the production Worker hostname. The live Worker has the Turnstile secret binding but is missing the public site-key binding. The candidate code fix is committed; the live binding has **not** been changed. The correct site key must be added as a plain-text Worker binding during the reviewed release.

## Staging environment mismatch confirmed

The Cloudflare account contains a separate Worker named `honeybadger-staging`, but it is not an HB2 staging deployment:

- Its deployed source is approximately 74 KB and has no `hb2_*` table references.
- Its bindings use `SUPABASE_PUBLISHABLE_KEY`, not the HB2 Worker’s server-side `SUPABASE_SECRET_KEY`.
- It has no Brevo API-key binding and no Turnstile bindings.
- It still has a `JOTFORM_WEBHOOK_SECRET` binding.
- It points to the staging Supabase project, but the staging database has no HB2 tables, functions, or policies.

Therefore the existing staging Worker cannot validate the Stage 71 HB2 Worker. It must be preserved as a legacy/staging asset and must not be overwritten. A separate HB2 staging Worker is required.

## Column-level compatibility progress

Compared with the Stage 72H production catalog snapshot:

- All 14 named Worker column-list constants were checked against their mapped production tables; no missing columns were found.
- All 7 optional opportunity fields were confirmed present in production.
- 21 direct literal PostgREST select lists were mapped and matched to the target table columns.
- Dynamic select paths are built through helper parameters and constants; their resolved field sets were inspected where known. Insert/update payload keys and all dynamic paths still require a complete automated mapping before the staging baseline is treated as verified.

The object-name inventory remains 24 directly referenced HB2 tables plus `hb2_rate_limits` accessed through `hb2_increment_rate_limit`, and all five RPC functions are referenced.

## Required staging build

1. Generate a schema-only staging baseline from the verified production catalog snapshot: all 25 tables, 286 columns, 181 constraints, 74 indexes, five function definitions, RLS flags, exact service-role/postgres grants and the two HB2 bucket definitions.
2. Preserve all existing staging `hb_*` objects and the 18 existing staging migrations. Do not reset the staging project.
3. Validate the SQL inside a transaction and roll it back before any persistent staging application.
4. Apply only the new HB2 objects to staging after the complete Worker column/payload contract check.
5. Create a separate `honeybadger-api-staging` Worker wired only to the staging Supabase project. Keep outbound provider credentials absent, the send cap at zero, and use synthetic applicant/opportunity data only.
6. Run current Worker smoke tests against that isolated staging environment, then prepare the production release review.

## Safety status

- Production database unchanged.
- Production Worker remains Stage 70; no deployment or traffic change.
- Existing `honeybadger-staging` Worker preserved.
- Staging database unchanged.
- No secret values retrieved or written by this assessment.
- No real email, applicant contact, or external application submitted.
- Global send cap remains **0**.
- PR #1 remains draft; PR #2 remains draft.

## Release status

The Stage 71 code candidate now passes its current build/security checks, but it is **not yet a production release**. The missing staging HB2 environment, complete column/payload contract, and Turnstile binding addition must be addressed before the exact candidate is approved for production traffic.
