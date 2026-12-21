# Stage 72G — Live schema catalog verification

Date: 2026-12-21
Method: Supabase MCP read-only catalog queries and migration-history listing.
Scope: production project `htlvdvqjaikgwtdfznoj` and staging project `wnpvtawsynfviaeoxdtk`.
No SQL DDL/DML, migration, Storage, Worker, secret, or deployment changes were made.

## Executive result

Production currently has the full 25-table HB2 namespace; staging has none. The production schema is substantially beyond the 16-table Phase 1 draft. Production's actual eight migration-history entries are named differently from the eight checked-in HB2 review SQL files. Repository inspection of both the Stage 72 branch and `main` found no `supabase/migrations/` directory or SQL files matching those eight production migration names.

**Staging replay remains blocked.** Do not replay the HB2 review files as if they were the original production migration history.

## Production HB2 catalog

- Tables: 25.
- Columns: 286.
- Constraints: 181 (all constraint types combined).
- Indexes: 74.
- RLS enabled: 25 of 25 tables.
- FORCE ROW LEVEL SECURITY: 0 of 25 tables.
- RLS policies: 0.
- Triggers: 0.
- HB2 functions: 5.
- All five inspected functions are SECURITY INVOKER (not SECURITY DEFINER) and have function configuration `search_path=pg_catalog, public`.

### Table column counts

| Table | Columns | RLS |
|---|---:|---|
| hb2_admin_allowlist | 12 | enabled |
| hb2_admin_login_tokens | 9 | enabled |
| hb2_admin_sessions | 8 | enabled |
| hb2_applicant_documents | 13 | enabled |
| hb2_applicant_sessions | 8 | enabled |
| hb2_applicants | 22 | enabled |
| hb2_application_events | 6 | enabled |
| hb2_applications | 17 | enabled |
| hb2_audit_logs | 9 | enabled |
| hb2_consents | 7 | enabled |
| hb2_evidence | 16 | enabled |
| hb2_follow_ups | 10 | enabled |
| hb2_jobs | 14 | enabled |
| hb2_login_tokens | 9 | enabled |
| hb2_matches | 8 | enabled |
| hb2_memories | 10 | enabled |
| hb2_notifications | 10 | enabled |
| hb2_opportunities | 26 | enabled |
| hb2_outbox | 19 | enabled |
| hb2_rate_limits | 5 | enabled |
| hb2_research_runs | 16 | enabled |
| hb2_research_steps | 13 | enabled |
| hb2_saved_opportunities | 3 | enabled |
| hb2_settings | 5 | enabled |
| hb2_sources | 11 | enabled |
| **Total** | **286** | **25/25** |

### Production function signatures

| Function | Arguments | Return |
|---|---|---|
| hb2_claim_send_slot | p_application_id uuid, p_idempotency_key text | text |
| hb2_cleanup_expired_artifacts | none | integer |
| hb2_consume_admin_login_token | p_token_hash text | text |
| hb2_consume_login_token | p_token_hash text | uuid |
| hb2_increment_rate_limit | p_scope text, p_key_hash text, p_window_start timestamptz | integer |

No function bodies or applicant data are reproduced in this report.

### Production HB2 Storage buckets

| Bucket | Public | Max size | Allowed MIME types |
|---|---|---:|---|
| hb2-private-documents | no | 20 MiB | PDF, DOC, DOCX, JPEG, PNG |
| hb2-public-assets | yes | 2 MiB | PNG, JPEG, WebP |

These are existing production settings, not instructions to create or copy buckets in staging.

## Actual production migration history

The live migration-history API returned these eight entries:

| Version | Name |
|---|---|
| 20261111174551 | honeybadger_applicant_ai_processing_fields |
| 20261112013434 | honeybadger_global_opportunity_platform_core |
| 20261112013606 | honeybadger_approval_scope_integrity |
| 20261112013730 | honeybadger_opportunity_category_catalog |
| 20261112014547 | honeybadger_no_default_opportunity_categories |
| 20261113062354 | honeybadger_foreign_key_performance_indexes |
| 20261113233142 | honeybadger_applicant_email_login |
| 20261120014923 | native_applicant_registration_20261120 |

These names do not match the eight HB2 review-artifact filenames. GitHub code searches for all eight exact production migration names returned no matching files, and recursive tree inspection of `main` and the Stage 72 branch found no tracked `supabase/migrations/` directory.

The live migration-history list is metadata only; it does not contain the applied SQL bodies.

## Actual staging baseline

- Staging project is healthy at time of inspection.
- HB2 tables: 0.
- HB2 columns: 0.
- HB2 constraints/indexes/policies/triggers/functions: 0.
- Staging migration-history entries: 18, all separately named staging migrations.
- Existing legacy `hb_*` objects remain present and are out of scope for any HB2 reconstruction.

The 18 staging migration names, in recorded order:

1. `fix_staging_owner_gmail_plus_allowlist`
2. `normalize_staging_owner_gmail_plus_address`
3. `staging_passwordless_applicant_auth_v1`
4. `staging_passwordless_auth_public_rpc_v2`
5. `staging_applicant_portal_v1`
6. `staging_application_package_integrity_v1`
7. `staging_email_automation_workflows_v1`
8. `staging_auth_rpc_secret_guard_v1`
9. `staging_discovery_matching_reliability_v1`
10. `staging_magic_link_invalidate_previous_v1`
11. `staging_auth_rpc_secret_name_fix_v1`
12. `staging_auth_preserve_previous_link_until_delivery_v1`
13. `staging_portal_prefill_profile_from_intake_v1`
14. `staging_portal_profile_latest_intake_fallback_v2`
15. `staging_portal_profile_label_based_intake_mapping_v3`
16. `staging_native_portal_intake_v1`
17. `staging_native_portal_intake_submit_v2`
18. `create_hb_handoff_notes`

## Implications

1. The earlier Phase 1 16-table / four-function draft is not the production schema.
2. The eight HB2 review SQL files are useful design/change records, but their filenames and declared sequence are not the same as production's recorded migration history.
3. Production's 25 tables, 286 columns, 181 constraints and 74 indexes need to be compared to the exact Worker code and exact current schema before a staging build is generated.
4. The lack of HB2 policies is a confirmed catalog fact, not an approval to add browser access. Keep all HB2 tables server-only until the authorization model has been reviewed.
5. The private and public Storage buckets have distinct security purposes; do not copy the public bucket's settings to private documents.
6. Staging has legacy migration history and data. Do not reset staging, drop legacy objects, or overwrite its schema to make a replay convenient.

## Remaining blockers and next actions

- Recover exact applied SQL for the eight production migration versions from the original source/control plane or a trusted schema/migration archive. GitHub repository search and both branch trees did not contain these files.
- Recover exact SQL bodies for staging's 18 migrations before deciding whether any can be consolidated or replaced.
- Capture full schema-only definitions (including policies, grants, sequences, function bodies and Storage configuration) and compare them to the Worker source contract.
- Build a new forward-only staging reconciliation migration from the verified target state; do not replay production historical scripts blindly.
- Test the bundle in a disposable isolated PostgreSQL environment with synthetic records, then run staging-only tests after separate approval.
- Keep production read-only and global send cap at zero.

## Gate

**NO-GO for staging migration execution until the missing migration bodies and full schema contract are recovered and reconciled.**

This audit is read-only. No database, bucket, Worker, secret, or deployment changes were performed.


## HB2 privilege catalog

A separate read-only ACL inspection found:

- All 25 HB2 tables grant the full table privilege set to `service_role` and the database owner role `postgres`.
- No HB2 table ACL entries were found for `PUBLIC`, `anon`, or `authenticated`.
- All five HB2 functions grant EXECUTE to `service_role` and `postgres` only; no EXECUTE ACL entries were found for `PUBLIC`, `anon`, or `authenticated`.
- No Storage policies were returned from the inspected `storage` policy catalog.
- The 25 tables have RLS enabled but not FORCE RLS. The Worker/service-role boundary and privileged-role behavior therefore remain important parts of the security model.

These are catalog ACL observations, not a substitute for testing effective privileges under each role. A staging reconstruction must reproduce and test the intended server-only access model; do not create browser policies as part of this task.
