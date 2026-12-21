# Stage 72F — HB2 migration-history reconciliation

Status: read-only repository reconciliation. No Supabase writes, migration execution, bucket changes, Worker changes, or deployments were performed.

## Executive result

The Stage 72 branch contains eight reviewed HB2 forward SQL files, but the repository tree contains no `supabase/migrations/` directory and no checked-in SQL migration files corresponding to the eight migration versions recorded by the production Supabase migration-history audit. The reviewed SQL files are named stage/review artifacts under `phase1/`; they are not proven to be the exact SQL bodies that were applied to production.

Therefore this branch can establish a proposed HB2 object evolution and identify destructive operations, but it cannot yet produce a verified, ordered replay bundle for staging. Do not execute the reviewed drafts as a substitute for the missing applied migration history.

## Production migration history recorded in the read-only audit

The Stage 72C audit records these eight production migration version identifiers:

- 20261111174551
- 20261112013434
- 20261112013606
- 20261112013730
- 20261112014547
- 20261113062354
- 20261113233142
- 20261120014923

The audit did not provide the SQL bodies or a verified one-to-one mapping from these identifiers to the review files below. The staging project has a separate 18-entry history. Version identifiers alone are not sufficient to reconstruct either project's schema.

## Reviewed HB2 forward artifacts found in the repository

| Proposed sequence | Checked-in artifact | Declared purpose / effect | Replay risk |
|---|---|---|---|
| 1 | `HB2-PHASE1-REVIEW-002-forward.sql` | Initial 16 HB2 tables, four functions, RLS, grants; includes cleanup/outbox logic | Foundation; exact production equivalence unverified |
| 2 | `HB2-ADMIN-TOKENS-REVIEW-003-forward.sql` | Adds admin login-token table and consume function; replaces cleanup function | Replaces an existing function |
| 3 | `HB2-DISCOVERY-REVIEW-004-forward.sql` | Adds `hb2_opportunities.logo_url`; creates public Storage bucket `hb2-public-assets` | Storage side effect; not schema-only |
| 4 | `HB2-AGENTS-REVIEW-005-forward.sql` | Adds five agent tables and application outcome columns | Adds RLS/grants and changes existing table |
| 5 | `HB2-AIADMINS-REVIEW-006-forward.sql` | Adds opportunity template fields, AI-admin tables, agent-action table; changes job type check | Later partly reversed |
| 6 | `HB2-PROFILE-REVIEW-007-forward.sql` | Drops AI-admin and agent-action tables; removes agent-task job rows/type; adds profile/account fields | Destructive; deletes rows and drops tables |
| 7 | `HB2-REVIEW-008-forward.sql` | Adds research runs, research steps, evidence tables | Adds RLS/grants |
| 8 | `HB2-REVIEW-009-forward.sql` | Adds password credential fields; changes token-purpose constraints/defaults/data; replaces token functions | Data updates and function replacement |

The proposed sequence above is inferred from the dependencies and the files' own headers. It is **not** a verified mapping to the eight production migration IDs.

## Object-count reconciliation

The checked-in artifacts describe this count progression:

- REVIEW-002: 16 tables / 4 functions.
- REVIEW-003: 17 tables / 5 functions.
- REVIEW-004: still 17 tables / 5 functions; adds a column and a public Storage bucket.
- REVIEW-005: 22 tables / 5 functions.
- REVIEW-006: 24 tables / 5 functions.
- REVIEW-007: back to 22 tables / 5 functions after dropping two tables.
- REVIEW-008: 25 tables / 5 functions.
- REVIEW-009: remains 25 tables / 5 functions while changing columns, constraints, data and functions.

This matches the audited production totals of 25 HB2 tables and five HB2 functions at a high level. Matching counts do not prove matching columns, constraints, indexes, policies, grants, function definitions, Storage configuration, or data.

## Required source artifacts before a staging replay bundle can be certified

1. Obtain the exact SQL migration files or a schema-only migration export for all eight production migration versions listed above, with their original version filenames and checksums if available.
2. Obtain the exact SQL bodies for all 18 staging migration-history versions, or a schema-only staging export plus migration-history mapping. Do not assume the staging history is disposable; it includes legacy `hb_*` objects.
3. Obtain complete schema-only definitions for production and staging: tables, columns, types, nullability, defaults, generated expressions, constraints, indexes, RLS flags, policies, grants, sequences, functions, triggers, and Storage bucket definitions. No applicant rows or secrets are needed.
4. Compare the exact migration bodies to the current production schema and Worker contract. Resolve any drift before deriving staging SQL.
5. Build a new staging-only, forward-only migration set from the reconciled target schema. Preserve legacy `hb_*` objects. Do not replay destructive REVIEW-007 operations against staging unless the target schema diff proves they are required and the affected synthetic staging data is disposable.
6. Validate the staging-only bundle in an isolated disposable database or isolated staging clone with synthetic data, transaction rollback tests, ACL checks and Worker integration tests. Include two-session concurrency tests for claims/rate limits and provider idempotency/reconciliation tests.
7. Keep the global send cap at zero and prohibit real email, external applications and real applicant data throughout testing.

## Explicit blockers / non-actions

- No exact production migration SQL bodies are present in the checked-in repository tree.
- No exact staging migration SQL bodies are present in the checked-in repository tree.
- No verified mapping from the eight production migration IDs to the eight review artifacts is available.
- The existing Phase 1 16-table draft is superseded by later reviewed artifacts and is not the current production schema.
- The earlier Phase 1 rollback draft is not a staging reset plan and must not be run against either live project.
- No database, Storage, Worker, secret, traffic, or deployment changes were made during this reconciliation.

## Gate

**STAGING REPLAY: BLOCKED pending exact migration bodies and full schema-only exports.**

Production remains read-only. The send cap remains zero. Stage 71/72 branches remain draft preparation work; no release approval is implied.
