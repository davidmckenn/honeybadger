# HONEYBADGER migration-history reconciliation — 22 December 2026

## Findings

This is a read-only reconciliation record. No database changes were made.

### Repository layout on `main`

The repository root contains `.gitignore`, `README.md`, `docs/`, `phase1/`, and `worker/`. There is no tracked `supabase/migrations/` directory on `main`.

The `phase1/` directory contains review-oriented forward/rollback/test SQL files, including:
- `HB2-PHASE1-REVIEW-002-forward.sql` and matching rollback/tests;
- review 003 through review 009 forward/rollback/test scripts;
- review 008 and 009 summary documents.

These are review artifacts, not a conventional timestamped Supabase CLI migration directory. The new PR's `supabase/proposals/` path is also explicitly a proposal folder, not a migration history.

### Supabase migration history

The staging project records 20 migrations. Its HB2 baseline/storage entries are:
- `20261221063926` — `20261221_stage72j_hb2_staging_schema_baseline`
- `20261221064034` — `20261221_stage72j_hb2_staging_storage_buckets`

The production project records 8 migrations, ending at:
- `20261120014923` — `native_applicant_registration_20261120`

Production does not record the two Stage 72J HB2 baseline/storage migrations. This is a meaningful migration-history divergence even though both environments currently report 25 `hb2_%` tables.

The staging history also includes multiple staging-specific applicant auth/portal migrations and should not be copied into production as a batch.

## Consequences

1. Do not run the proposed schema SQL through `apply_migration` yet.
2. Do not create a new migration timestamp by guessing or by copying staging-only versions.
3. Reconcile the production HB2 schema provenance and repository forward scripts first.
4. Create a formal migration from the repository's actual migration-management convention, with an explicit environment strategy and rollback.
5. Validate against a disposable database or a controlled isolated staging snapshot. The existing shared staging database is not a disposable clone; its schema already has live test history and must not be casually reset.
6. Do not merge the proposal or deploy Worker changes as a substitute for this gate.

## Worker source availability

The staging Worker source is served by Cloudflare's script-content endpoint as a multipart response. The connected source retrieval currently truncates that large response, so a complete, verified source snapshot could not be obtained in this pass. The GitHub `worker/` directory currently contains specifications and staged test scripts, but no clearly tracked deployable Worker entrypoint in the inspected top-level listing.

Do not write an unverified partial Worker source file or claim that organisation routes have been implemented. Before coding against the deployed Worker, obtain the complete staging source through a supported source-export workflow, then place it under version control and run the existing regression suite locally/CI.

## Protected boundaries

- No staging or production DDL was executed.
- No Worker script was uploaded or deployed.
- No PR was merged.
- No secrets or traffic settings changed.
- Global send cap remains 0.
