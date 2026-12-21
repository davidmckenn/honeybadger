# Stage 72L — staging schema parity and synthetic test execution

**Captured:** 2026-12-21  
**Production project:** `htlvdvqjaikgwtdfznoj` (PostgreSQL 17.11)  
**Staging project:** `wnpvtawsynfviaeoxdtk` (PostgreSQL 17.12)  
**Staging migrations:** `20261221063926` and `20261221064034` (two HB2 baseline entries)

> This report supersedes the earlier Stage 72K statement that staging had no HB2 schema. A fresh live catalog inspection found the HB2 staging baseline had already been applied. No schema was rebuilt or reset during this stage.

## Production-to-staging schema parity

Read-only catalog comparison confirms:

| Object | Production | Staging | Result |
|---|---:|---:|---|
| HB2 tables | 25 | 25 | Exact table and column definitions |
| HB2 columns | 286 | 286 | Exact type/default/nullability/identity/generated attributes |
| Constraints | 181 | 181 | Exact definitions and validation state |
| Indexes | 74 | 74 | Exact index-definition set |
| HB2 functions | 5 | 5 | Exact function definitions and security/configuration |
| Table grants | 50 | 50 | Exact after normalizing privilege order |
| Function grants | 10 | 10 | Exact |
| HB2 RLS policies | 0 | 0 | Exact |
| HB2 triggers | 0 | 0 | Exact |
| HB2 sequences | 0 | 0 | Exact |
| HB2 Storage buckets | 2 | 2 | Exact bucket configuration |

All 25 tables have RLS enabled and FORCE RLS disabled. All HB2 table privileges are restricted to `service_role` and `postgres`; no HB2 table privileges are granted to `PUBLIC`, `anon`, or `authenticated`. All five HB2 functions are SECURITY INVOKER with `search_path=pg_catalog, public`; EXECUTE is restricted to `service_role` and `postgres`.

The two HB2 buckets match production exactly:
- `hb2-private-documents`: private, 20 MiB, PDF/DOC/DOCX/JPEG/PNG.
- `hb2-public-assets`: public, 2 MiB, PNG/JPEG/WebP.

Staging has four pre-existing Storage policies, all scoped only to the legacy `hb-staging-private-documents` bucket. None targets either HB2 bucket. These legacy policies were preserved.

Staging retains the original 18 legacy migration entries plus the two new HB2 baseline/storage entries (20 total). The extension sets match. PostgreSQL minor versions differ (17.11 production, 17.12 staging); no HB2 definition drift was found.

## Synthetic staging behavior tests executed

Executed `phase1/STAGE-72K-STAGING-SYNTHETIC-TESTS.sql` against staging only.

Pre-execution safety checks confirmed:
- First SQL statement is `BEGIN;`.
- Final SQL statement is `ROLLBACK;`.
- No `COMMIT`, `DROP TABLE`, or `TRUNCATE TABLE`.
- Any URLs in the script use only `example.invalid`.
- All applicant/admin/opportunity values are synthetic.

The SQL completed without a database exception. It exercises catalog/RLS/ACL checks, token consumption and invalidation, send-cap fail-closed cases, approval/content-hash requirements, applicant pause and consent gates, expired/unpublished opportunities, and full-automation daily limits. It does not send email or contact external services. It does not cover two-session concurrency.

Post-rollback verification confirmed:
- Staging global daily send cap: **0**.
- Persisted synthetic applicant rows: **0**.
- Persisted synthetic admin rows: **0**.
- Persisted synthetic opportunity rows: **0**.

## Supabase advisor findings

The HB2 schema has no HB2-specific SECURITY DEFINER/anon-executable or authenticated-executable warning. The HB2 functions remain SECURITY INVOKER with restricted grants.

Inherited staging findings remain outside the HB2 schema:
- Legacy `hb_*` functions trigger SECURITY DEFINER callable-by-anon/authenticated warnings.
- Supabase Auth leaked-password protection is disabled in staging.
- Staging reports unused HB2 indexes because the new schema has little/no workload history; these are not grounds for dropping indexes.
- Two HB2 foreign keys are reported as unindexed in both production and staging; this is a performance follow-up, not a schema-parity failure.

No legacy function, policy, index, or Auth setting was changed.

## Remaining build blocker: staging Worker

Cloudflare's existing `honeybadger-staging` Worker is a legacy implementation, not the HB2 Worker:
- Its deployed source is approximately 74 KB and has no `hb2_*` references.
- It uses a Supabase publishable key rather than the HB2 server-side secret-key binding.
- It has no Brevo or Turnstile bindings and still has a legacy Jotform secret binding.
- It is connected to the staging Supabase project but cannot exercise the HB2 schema.

Preserve this Worker. Create a separate `honeybadger-api-staging` Worker from the tested Stage 71 candidate and wire it only to staging. This requires a staging Supabase `service_role` key stored as the Worker secret `SUPABASE_SECRET_KEY`. The available Supabase connector exposes publishable keys but not the service-role secret, so that secret must be added through the Cloudflare secret-binding UI or another authorized secure secret-transfer path. Do not paste the key into chat.

## Current candidate and production state

- Stage 71 candidate source passed Worker syntax, 20/20 Stage 71 checks, and 25/25 Stage 72 current-build safety checks. The static asset/PWA check also completed successfully in GitHub Actions run #36.
- The candidate includes a Turnstile fix: partial configuration fails closed. The production Worker still lacks the public `TURNSTILE_SITE_KEY` binding; the matching Cloudflare widget exists for the production hostname. Add that public key only during the reviewed release.
- Production Worker remains Stage 70. No production Worker, traffic, binding, secret, database, Storage, or migration change was made.
- Production and staging global send cap remain **0**.
- No real email, external application, or applicant contact was performed.

## Next stage

1. Build a separate HB2 staging Worker and add its staging Supabase service-role secret securely.
2. Run read-only health checks and synthetic API smoke tests against staging.
3. Complete two-session concurrency tests for send-slot claiming and idempotency.
4. Review the exact production candidate and its required Turnstile site-key binding.
5. Obtain explicit founder approval for the exact commit and release plan before any production promotion.
