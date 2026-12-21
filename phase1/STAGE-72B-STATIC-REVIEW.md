# HONEYBADGER Stage 72B — migration package static review

Date: 2026-12-21
Status: draft package created; NOT approved for execution.
Source specification: `HB2-PHASE1-SPEC-001`.

## Draft artifacts

1. `phase1/20261221_hb2_phase1_forward_draft.sql`
2. `phase1/20261221_hb2_phase1_rollback_draft.sql`
3. `phase1/20261221_hb2_phase1_synthetic_tests_draft.sql`

## Static inventory checks performed

- Forward draft contains exactly 16 `CREATE TABLE public.hb2_...` statements.
- Forward draft contains exactly four HB2 `CREATE FUNCTION` statements.
- No `CREATE TRIGGER`, `CREATE POLICY`, Jotform reference, seed email, or Storage bucket creation is present.
- All 16 tables have explicit RLS enablement.
- Table privileges are revoked from `PUBLIC`, `anon`, and `authenticated`; `service_role` receives table privileges.
- Each function is declared `SECURITY INVOKER` with `search_path = pg_catalog, public`; function execution is revoked from client/public roles and granted to `service_role`.
- Functions use create-only DDL rather than replacing an existing function.
- The rollback drops the four functions first, then tables in dependency-safe order, inside a transaction. It is destructive and does not remove Storage objects.
- Synthetic test script is wrapped in `BEGIN` and ends in `ROLLBACK`; it uses synthetic `.invalid` email addresses and `example.invalid` URLs only.
- Synthetic checks cover catalog counts, RLS, no policies, invoker security, table grants, all four function EXECUTE grants, valid/expired/invalidated/one-time login-token consumption, rate-limit increments, cap-zero blocking, approved review-first claim, duplicate claim blocking, paused applicant, missing AI consent, approval hash mismatch, expired opportunity, full-automation authorization, and full-automation daily limit.
- The daily automation limit query is restricted to full-automation applications, consistent with the specification that the per-applicant daily limit applies only to full-automation sends.

## Blocking review finding — cleanup/retry state mismatch

The specification says cleanup resets a stale outbox row from `sending` to `pending`, but the claim function only accepts an application whose status is `queued`. A successful claim changes the application status to `sending`. The drafted cleanup function currently resets the outbox row but leaves the application in `sending`. After cleanup, the outbox is pending but the application is not queued, so the claim function returns `not_queued` and the item cannot be retried.

This is a specification-level behavior gap. The draft intentionally does not silently add an application status reset because that would change the approved function behavior. The owner of the schema specification must decide whether cleanup should also restore the related application from `sending` to `queued` when resetting a stale outbox claim, or define another recovery transition. Resolve this before approving the migration.


## Documented specification risk — daily-cap accounting

The written specification explicitly counts claims only while outbox status is `sending` or `sent`. A claim that later becomes `failed` no longer contributes to the daily count, even though an attempt occurred. The current SQL follows that exact written rule; this is not a draft deviation and must not be silently changed during implementation. The specification's professional review calls for an explicit product decision before any positive global cap is enabled. The cap remains zero, and this accounting behavior must be resolved before any future sending authorization.

## Additional forward-SQL inspection

A second pass inspected the complete forward migration against HB2-PHASE1-SPEC-001:

- All 16 specified tables are present, with the documents table created after applications so its composite ownership foreign key can resolve.
- All four specified function signatures are present and use `SECURITY INVOKER` with the fixed `pg_catalog, public` search path.
- The draft enables RLS on all 16 tables, creates no policies, revokes client/public table and function privileges, and grants access only to `service_role`.
- The forward migration uses create-only DDL inside a transaction; it does not use `CREATE OR REPLACE`, seed records, create the Storage bucket, add triggers, or alter legacy objects.
- The two identified behavioral blockers remain unchanged: stale-claim cleanup leaves the application in `sending`; and failed outbox attempts are excluded from the specification's daily claimed-row count. The latter is a specification-level decision, not an unapproved SQL deviation.
- The SQL parser/linter check is still outstanding. No PostgreSQL parser executable or Python PostgreSQL parser package is available in the current review environment, and no SQL was submitted to a database as a substitute.

This pass is a manual static inspection, not a successful syntax-validation or execution result.

## Remaining verification required

- Run a PostgreSQL parser/linter or equivalent offline syntax validation on the exact SQL files. No DDL has been executed against any database.
- Complete a line-by-line column, constraint, index, FK, function and grant comparison against the full specification.
- Expand synthetic tests for cleanup behavior and remaining edge cases. Expired/invalidated token checks and all four function EXECUTE-grant checks have now been added to the draft test file.
- Capture a staging baseline of legacy table definitions and row counts before any migration is approved, then compare after migration.
- Run two-session concurrency tests for rate-limit increments and send-slot claims after migration, using synthetic data only.
- Prepare separate seed and bucket statements and staging-only Worker isolation plan; these are not part of the migration package and are not authorized.
- Keep global send cap at zero throughout all setup and testing.

## Safety status

No SQL has been executed. No database, Storage, Worker, secret, deployment, or traffic changes were made. Production remains out of scope. This package is for review only and requires separate founder approval of the exact file versions before any execution.
