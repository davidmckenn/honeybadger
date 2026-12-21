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


## Third-pass review — rollback and synthetic tests

The rollback draft's drop order matches the specification's dependency-safe order: functions first, then outbox, events, documents, applications, saved opportunities, consents, admin sessions, opportunities, sources, audit logs, settings, admin allowlist, rate limits, applicant sessions, login tokens and applicants. It uses `RESTRICT`, is transaction-wrapped, and correctly warns that Storage objects are not removed. No rollback defect was found in this static pass.

The synthetic test draft covers the principal behavior cases listed in the specification, and its final statement is `ROLLBACK`. However, it is not yet a complete acceptance suite. The following gaps were found:

1. **PUBLIC privilege assertions are missing.** The test checks `anon` and `authenticated` table/function access and checks selected `service_role` table privileges, but it does not independently inspect effective ACL entries for the PostgreSQL `PUBLIC` pseudo-role. The migration does revoke from PUBLIC; the test should verify that explicitly through catalog ACL inspection.
2. **Function privilege verification is not fully exact.** It checks EXECUTE for the three named roles on all four functions, but does not assert the PUBLIC ACL state directly or inspect unexpected grantees. The acceptance test should compare effective ACLs against the intended allowlist.
3. **Fail-closed missing-setting case is not exercised.** The function draft appears to treat a missing cap row as zero, but the synthetic tests only insert a zero-valued setting. Add a test that removes the setting row inside the rollback transaction, verifies `global_cap_zero`, then restores a test setting for later cases.
4. **Non-numeric cap case is not exercised.** Add a test setting a non-numeric JSON value and verify it blocks as `global_cap_zero`.
5. **Unpublished opportunity case is not separately exercised.** The test covers an expired published opportunity, but not an unpublished opportunity with no expired deadline.
6. **Blocked-event behavior is not asserted.** The function specification says blocked claims write a `send_blocked` event with the reason. Tests should assert the event for representative block reasons and ensure details contain no raw personal data.
7. **Function-level not-found path needs a specification decision/clarification.** The current claim function returns `not_found` immediately when the application or matching outbox row is absent, before inserting `send_blocked`. The specification says every blocked claim writes a `send_blocked` event, but an absent application provides no valid event foreign key. For a present application with a missing/mismatched outbox row, an event can be recorded; for a missing application, the specification should clarify whether an audit-only record or no event is intended. Do not silently alter this behavior.

These are review/test-package gaps, not evidence that SQL has executed or that a database has changed. The stale-claim recovery mismatch and daily-cap accounting decision recorded above remain open. The full column/constraint/index/function/retention comparison and PostgreSQL parser validation are still outstanding.


## Fourth-pass review — column inventory and acceptance-test correction

A manual inventory comparison was completed across all 16 table definitions and their specified columns, defaults, nullability, primary/unique keys, foreign keys, CHECK constraints and indexes. No omitted table column or clear table-definition mismatch was identified in this pass. The four function signatures, security mode and search path also match the specification. This is a manual comparison only; it does not establish PostgreSQL parser validity.

A concrete synthetic-test defect was found and corrected in the test draft:

- The full-automation daily-limit test originally created two active applications for the same applicant and the same opportunity. That conflicts with the specification's partial unique index on (applicant_id, opportunity_id) for active statuses. The second test application now uses a second synthetic opportunity, preserving the first claimed application so the daily-limit assertion remains meaningful.

The synthetic test draft was also expanded to:
- verify missing and non-numeric global cap settings fail closed;
- test an unpublished opportunity separately from an expired published opportunity;
- assert a representative send_blocked event and its reason;
- inspect direct ACL entries to reject PUBLIC and unexpected direct grantees for HB2 tables and functions;
- check all table privilege types for anon and authenticated, and all table privilege types expected for service_role.

The synthetic test still has not been executed. The ACL checks themselves therefore remain unvalidated against a live PostgreSQL catalog.

## Remaining specification-level and validation items

- Stale-claim recovery remains blocked: cleanup resets outbox to pending but leaves application status as sending, while claim requires queued. No behavior change has been made.
- Daily-cap accounting still follows the specification's sending/sent-only count; failed attempts cease to count. This requires an explicit product decision before any positive cap.
- not_found still returns without a send_blocked event. The spec's broad 'on any block' wording needs clarification for a missing application, which cannot support an application-event foreign key.
- PostgreSQL parser/linter validation remains outstanding; no SQL execution has been used as a substitute.
- Two-session concurrency tests, staging legacy-object baseline/after comparison, and separate seed/bucket/Worker isolation artifacts remain outstanding.
