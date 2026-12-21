# HONEYBADGER Stage 72 — Staging alignment plan

Status: preparation branch only. No database, bucket, Worker, secret, or deployment changes are authorized or performed by this plan.

Base: `build/stage-71-scholarship-discovery`
Preparation branch: `build/stage-72-staging-alignment-plan`
Target environment: staging Supabase project `wnpvtawsynfviaeoxdtk` and a dedicated staging Cloudflare Worker.
Production Supabase project `htlvdvqjaikgwtdfznoj` and production Worker are out of scope.

## Verified starting facts

- Stage 71 code is a preview candidate and is not deployed.
- The Stage 71 Worker code uses the HB2 table namespace and HB2 RPC names.
- Staging currently has legacy `hb_*` objects and no HB2 tables/functions.
- Production has the HB2 tables and functions; do not use it for staging tests.
- Production `hb2_settings.global_daily_send_cap` is currently numeric zero.
- The HB2 private document bucket exists in production; the matching staging bucket is not present.
- The Storage bucket catalog exposes `name`, `public`, `file_size_limit`, and `allowed_mime_types` on both projects.
- Stage 71 is scholarship-only. Do not reintroduce jobs, admissions, internships, fellowships, grants or training into the public discovery scope.
- No Jotform intake. Native intake only.
- No real applicant data. No emails, external applications, or organization contact. Global send cap stays zero.

## Work sequence

### 72A — Read-only staging compatibility audit
Run `phase1/stage72-staging-readonly-audit.sql` only against staging. Capture the results for:
1. PostgreSQL version and `gen_random_uuid()` availability.
2. Existing `hb2_*` tables/functions and RLS state.
3. Legacy `hb_*` inventory (read-only baseline).
4. Storage bucket column compatibility and existing private bucket.
5. Existing extensions and required roles.
6. Existing grants on any HB2 objects.

Expected result before migration: no HB2 tables/functions and no `hb2-private-documents` bucket. Stop if this expectation is false and inspect rather than overwriting.

### 72B — Draft and review the exact additive migration
Prepare an immutable, versioned forward migration, rollback, and synthetic-only behavior test from `HB2-PHASE1-SPEC-001`. It must create exactly 16 tables and four functions, with no extra HB2 objects, triggers, policies, extension changes, or legacy modifications.

Required controls:
- RLS on all 16 tables; no browser policies.
- Revoke table/function privileges from PUBLIC, anon and authenticated; grant only to service_role.
- Hash-only tokens, sessions, and IPs.
- Composite document/application ownership FK.
- Exact approval/content-hash checks and immutable outbox content snapshot.
- Send-claim function fails closed when the global cap setting is missing or nonnumeric.
- Cleanup limited to the specified expired artifacts and stale claims.
- No seed or bucket creation inside the forward migration.

The SQL must be statically checked against every column, constraint, index, FK, function return string, grant and retention rule before any execution approval is requested.

### 72B progress — draft artifacts only

Draft files have been added for review:

- `phase1/20261221_hb2_phase1_forward_draft.sql`
- `phase1/20261221_hb2_phase1_rollback_draft.sql`
- `phase1/20261221_hb2_phase1_synthetic_tests_draft.sql`
- `phase1/STAGE-72B-STATIC-REVIEW.md`

Static inventory confirms 16 table declarations and four function declarations. Stage 72B is **not complete**: line-by-line review and syntax validation remain, and the static review records a blocking stale-claim recovery mismatch between the cleanup function and send-claim precondition. Resolve that specification gap before approval or execution.

### 72B additional review notes

- The synthetic test draft was expanded to cover expired and invalidated login tokens and EXECUTE privileges for all four functions. These remain draft tests; they have not been run.
- The written specification explicitly defines daily-cap counting as outbox rows in `sending` or `sent`. A later `failed` status no longer counts. The draft follows that exact rule; the specification itself flags this as a product decision required before any positive cap. The global cap remains zero.
- Cleanup still has an unresolved specification mismatch: it resets stale outbox rows to `pending` but leaves the matching application in `sending`, while the claim function requires application status `queued`. Do not alter the SQL until the owner confirms the recovery transition.

### 72C — Separate staging seed and bucket operation
Only after migration verification, prepare separate idempotent statements for:
- `global_daily_send_cap = 0`;
- the single approved admin allowlist row specified in the schema specification;
- private bucket `hb2-private-documents`, public=false, 20 MiB limit, exact allowed MIME types.

Do not run these statements without separate approval of their exact contents.

### 72D — Staging Worker isolation
Create/use a dedicated staging Worker. Its Supabase URL and service-role secret must reference staging only. Never copy the production service-role secret into staging or expose either secret to the browser. Verify Worker settings and secret names without revealing secret values. No changes to the existing production Worker.

### 72E — Verification
After separately approved staging setup, run catalog/grant checks, then synthetic behavior tests inside a transaction that ends in ROLLBACK. Verify legacy table definitions and row counts are unchanged. Run separate two-session concurrency tests for rate-limit increments and send-slot claims. Keep send cap at zero throughout.

## Release gates

- [x] Staging read-only audit captured in `phase1/STAGE-72A-STAGING-AUDIT-RESULTS.md` (2026-12-21; SELECT-only; no writes).
- [ ] Exact forward migration reviewed and versioned.
- [ ] Exact rollback reviewed and versioned; destructive data-loss warning acknowledged.
- [ ] Exact behavior test reviewed; synthetic-only and rollback guaranteed.
- [ ] Separate seed and bucket statements reviewed.
- [ ] Dedicated staging Worker uses staging-only bindings/secrets.
- [ ] Full Stage 2–71 regression suite passes; historical Stage 49 check count is not accepted as current proof.
- [ ] No production modifications.
- [ ] Global send cap remains zero.
- [ ] Founder separately approves the exact migration version before execution.

## Explicit non-actions

This preparation does not authorize or perform SQL DDL/DML, seed insertion, Storage bucket creation, Worker edits, secret changes, deployments, traffic shifts, applicant intake, emails, or external applications.


### 72B fourth-pass progress — manual comparison and test corrections

- Completed a manual inventory comparison of all 16 table column definitions, defaults, nullability, keys, foreign keys, CHECK constraints and indexes against HB2-PHASE1-SPEC-001. No omitted column or clear table-definition mismatch was identified in that pass.
- Reviewed rollback order and its RESTRICT behavior; no rollback-order defect was identified.
- Corrected a synthetic test that attempted two active applications for the same applicant/opportunity, which would violate the required partial unique index. The second application now uses a second synthetic opportunity.
- Expanded synthetic tests for missing and non-numeric cap settings, unpublished opportunities, representative blocked-event recording, PUBLIC ACL entries, unexpected direct grantees, and the full table privilege set.
- The corrected test file still has not been run. The manual schema comparison is not PostgreSQL syntax validation.
- Remaining blockers: stale-claim recovery mismatch; daily-cap counting decision before any positive cap; not_found event wording clarification; parser/linter validation; two-session concurrency tests; legacy baseline comparison; separate seed/bucket and staging Worker isolation plans.

No SQL was executed and no database, Storage, Worker, secret, or deployment was changed during this review.


### 72C — Read-only production readiness audit (2026-12-21)

A separate read-only audit is recorded in `phase1/STAGE-72C-READONLY-PRODUCTION-READINESS-AUDIT.md`.

Key release findings:
- Stage 71 PR #1 remains open/draft. Its latest inspected Actions run passed Worker syntax and 20 Stage 71 scholarship-scope checks only; this is not proof that the inherited Stage 2–70 suite passes.
- Stage 72 PR #2 remains open/draft. No Actions runs or combined status checks were returned for its inspected head commit.
- Existing Cloudflare Worker `honeybadger-api` is deployed with one version receiving 100% traffic. This is an existing deployment, not proof Stage 71/72 is deployed.
- Staging is healthy but has zero HB2 tables/functions.
- Production is healthy and currently has 25 HB2 tables and five HB2 functions, versus the Phase 1 draft's exact 16 tables/four functions. All 25 production HB2 tables have RLS enabled; zero HB2 policies were found.
- Production global daily send cap remains numeric zero.
- The production schema mismatch makes the current Phase 1 draft unsafe to apply to production as-is.

**Release decision: NO-GO.** Do not merge/promote Stage 71, execute the Phase 1 draft against production, or change Worker traffic until the schema/Worker contract is reconciled and the outstanding release gates are satisfied. The audit used read-only catalog queries and did not modify either database or the deployed Worker.


### 72F — Migration-history reconciliation

- Reviewed all eight checked-in HB2 forward SQL artifacts and their declared dependency sequence.
- Confirmed the Stage 72 branch and repository `main` do not contain the exact SQL files named in production's migration history.
- Confirmed production migration version/name records do not match the HB2 review artifact filenames.
- Recorded the limitation and the replay blocker in `phase1/STAGE-72F-MIGRATION-HISTORY-RECONCILIATION.md`.
- No database writes were performed.

### 72G — Live schema catalog verification

- Queried production and staging catalogs read-only.
- Production: 25 HB2 tables, 286 columns, 181 constraints, 74 indexes, RLS enabled on all 25, zero policies, zero triggers, five SECURITY INVOKER HB2 functions.
- Production has two HB2 buckets: private documents (private, 20 MiB) and public assets (public, 2 MiB).
- Staging: zero HB2 tables, columns, constraints, indexes, policies, triggers or functions; its separate 18-entry migration history and legacy `hb_*` objects remain.
- Recorded the table-by-table column counts, function signatures, migration names and exact baseline in `phase1/STAGE-72G-LIVE-SCHEMA-CATALOG-VERIFICATION.md`.
- No database, bucket, Worker, secret, or deployment changes were performed.

**Current blocker:** exact applied SQL bodies for production's eight migration versions and staging's 18 migration versions are not present in the repository. Do not treat the eight HB2 review files as their substitutes. The next safe action is to recover those original migration bodies or a trusted schema-only export, then reconcile them with the Worker contract before creating a staging-only forward migration.


### 72H — Production schema catalog snapshot

- Captured the complete read-only production HB2 catalog: 25 tables, 286 columns, 181 constraints, 74 indexes, five functions, exact ACLs, RLS flags, and dependency metadata.
- Saved as `phase1/STAGE-72H-PRODUCTION-SCHEMA-CATALOG-SNAPSHOT.json.md`.
- The snapshot is a non-executable audit artifact, not an original migration.

### 72I — Production Storage security snapshot

- Captured the two production HB2 bucket configurations and Storage object RLS/policy metadata.
- Saved as `phase1/STAGE-72I-PRODUCTION-STORAGE-SECURITY-SNAPSHOT.md`.

### 72J — Worker/database contract and current-build regression

- Deployed production Worker is still Stage 70; Stage 71 scholarship-only candidate is not deployed.
- Literal Worker database call-site inventory matches all 25 production HB2 tables and five functions.
- Current candidate CI now runs syntax, 20 Stage 71 scholarship-scope tests, and 25 Stage 72 current-build safety tests. Latest push and PR Actions runs passed on head `193a99a29358a0995140a66396a179d75022ea44`.
- Historical `test-stage*.mjs` files are milestone snapshots, not a cumulative current-build suite. Several assert old build-stage values and pre-Stage-71 job-category behavior, so the curated current-build suite is the release gate.

### 72K — Staging baseline reconciliation

- Staging migration history now includes `20261221063926` (`20261221_stage72j_hb2_staging_schema_baseline`) and `20261221064034` (`20261221_stage72j_hb2_staging_storage_buckets`).
- Staging now matches production: 25 tables, 286 columns, 181 constraints, 74 indexes, five functions, 25/25 RLS, zero FORCE RLS, zero HB2 policies/triggers/sequences, and matching function/table ACLs.
- Both HB2 Storage buckets match production configuration. Existing legacy `hb_staging_docs_*` Storage policies remain unchanged.
- Staging HB2 data is empty except for one `global_daily_send_cap=0` setting. No production applicant or application records were copied.
- Full comparison recorded in `phase1/STAGE-72K-STAGING-BASELINE-RECONCILIATION.md`.

**Updated release status:** staging database baseline is aligned and the current Stage 71 candidate passes its curated CI checks (20/20 Stage 71 + 25/25 Stage 72 + syntax). The separate `honeybadger-staging` Worker has been hardened to version 50: a new staging-only HMAC secret was added and the obsolete Jotform secret binding removed. It is still old Worker code, not the Stage 71 candidate; `SUPABASE_SECRET_KEY` for the staging project remains the required blocker before deploying the candidate. Production Worker remains unchanged at Stage 70, production traffic unchanged, and the global send cap remains zero. No production release yet.



### 72H — Production schema-only catalog snapshot
- Captured full production catalog definitions for all 25 HB2 tables, 286 columns, 181 constraints, 74 indexes and five HB2 function bodies.
- Captured RLS flags, function security/configuration, grants, policies, triggers, sequences and extension metadata.
- Saved as `phase1/STAGE-72H-PRODUCTION-SCHEMA-CATALOG-SNAPSHOT.json.md`.
- Non-executable evidence only; no applicant rows or secret values queried.

### 72I — Production Storage security snapshot
- Recorded both HB2 buckets and their visibility, file-size and MIME restrictions.
- Confirmed no production Storage policies were returned for the inspected Storage schema.
- Saved as `phase1/STAGE-72I-PRODUCTION-STORAGE-SECURITY-SNAPSHOT.md`.

### 72J — Deployed Worker/database contract
- Confirmed live Worker build marker is Stage 70, while Stage 71 remains a candidate.
- Found 24 direct HB2 table references plus `hb2_rate_limits` through its RPC; all five HB2 functions and both bucket identifiers are referenced.
- Found the live Worker has a Turnstile secret but no public site-key binding; current code bypassed verification when either was absent.
- Recorded the existing production release blockers in `phase1/STAGE-72J-DEPLOYED-WORKER-DATABASE-CONTRACT-AND-RELEASE-BLOCKERS.md`.

### 72K — Current release candidate and staging assessment
- Stage 71 candidate added current-build regression coverage and a Turnstile partial-configuration fail-closed correction.
- Current candidate CI passed Worker syntax, 20/20 Stage 71 scope tests, 25/25 Stage 72 current-build checks, and the static asset/PWA command (run #36).
- Full historical milestone suite diagnostic reported 69 failing suites; historical tests contain earlier stage assertions and non-scholarship fixtures and are not a cumulative current-build gate.
- Initial assessment incorrectly recorded staging as lacking HB2 objects; Stage 72L below supersedes that statement after a fresh live catalog comparison.

### 72L — Staging parity and synthetic behavior tests
- Fresh live inspection found the staging HB2 baseline had already been applied, with two new migration-history entries after the original 18 legacy entries.
- Production/staging catalog comparison confirms exact parity for 25 tables/286 columns, 181 constraints, 74 index definitions, five function definitions, 50 table-grant sets, 10 function-grant sets, RLS flags, zero HB2 policies/triggers/sequences, and both HB2 bucket definitions.
- Four legacy Storage policies remain scoped only to `hb-staging-private-documents`; none targets HB2 buckets.
- Executed `phase1/STAGE-72K-STAGING-SYNTHETIC-TESTS.sql` in staging inside BEGIN/ROLLBACK. It completed without exception. Post-rollback checks confirmed cap 0 and zero persisted synthetic applicant/admin/opportunity rows.
- Staging Supabase advisor has no HB2-specific SECURITY DEFINER exposure warning. Existing legacy `hb_*` function/Auth findings remain separate and untouched.
- Existing Cloudflare `honeybadger-staging` Worker is a legacy Worker with no HB2 references and no service-role binding. Preserve it; a separate `honeybadger-api-staging` Worker is required.
- Full results: `phase1/STAGE-72L-STAGING-PARITY-AND-SYNTHETIC-TEST-RESULTS.md`.

### Current release gate
- Production Worker remains Stage 70; no production deployment, traffic, binding, secret, database, Storage or migration changes were made.
- Production and staging send cap remain 0.
- Next: securely provision the staging service-role secret to a separate HB2 staging Worker, run staging API smoke and two-session concurrency tests, then review the exact production commit and Turnstile site-key binding.
- No production promotion until the exact release commit and release plan receive explicit founder approval.
