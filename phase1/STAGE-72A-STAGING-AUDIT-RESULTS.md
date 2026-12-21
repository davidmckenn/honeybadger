# HONEYBADGER Stage 72A — staging read-only audit results

Audit date: 2026-12-21
Target: Supabase staging project `wnpvtawsynfviaeoxdtk`
Method: read-only catalog and metadata SELECT queries through the connected Supabase integration.
Status: completed; no DDL, DML, Storage writes, Worker changes, secret changes, or deployments were performed.

## Results

| Check | Observed result | Assessment |
|---|---|---|
| PostgreSQL | 17.12 | Compatible with the planned PostgreSQL features inspected so far. |
| `gen_random_uuid()` | Available | UUID default function prerequisite is present. |
| Existing `hb2_*` tables | None | Matches the expected pre-migration state. |
| Existing `hb2_*` functions | None | Matches the expected pre-migration state. |
| Legacy `hb_*` tables | 31 listed | Legacy namespace is present; it must remain untouched. |
| Storage bucket catalog | `name`, `public`, `file_size_limit`, and `allowed_mime_types` are present | The required bucket configuration columns are available. |
| `hb2-private-documents` bucket | Not present | Expected before the separate bucket operation. |
| Extensions | `pg_stat_statements`, `pgcrypto`, `plpgsql`, `supabase_vault`, `uuid-ossp` | No extension change is needed or authorized by this audit. |
| Required roles | `anon`, `authenticated`, `postgres`, `service_role` present | Required role names are available. |
| Grants on existing `hb2_*` tables | None returned | Consistent with no HB2 tables existing. |

## Legacy inventory baseline

The read-only inventory returned these 31 table names:

- `hb_ai_profile_processing_jobs`
- `hb_applicant_automation_permissions`
- `hb_applicant_documents`
- `hb_applicant_email_connections`
- `hb_applicant_identities`
- `hb_applicant_identity_members`
- `hb_applicant_intake`
- `hb_applicant_login_ip_limits`
- `hb_applicant_login_tokens`
- `hb_applicant_matches`
- `hb_applicant_notification_preferences`
- `hb_applicant_oauth_states`
- `hb_applicant_portal_profiles`
- `hb_applicant_profiles`
- `hb_applicant_sessions`
- `hb_application_events`
- `hb_application_packages`
- `hb_applications`
- `hb_background_jobs`
- `hb_discovery_runs`
- `hb_discovery_source_runs`
- `hb_discovery_sources`
- `hb_email_drafts`
- `hb_email_send_audit`
- `hb_email_send_jobs`
- `hb_handoff_notes`
- `hb_internal_secrets`
- `hb_job_attempts`
- `hb_notifications`
- `hb_opportunities`
- `hb_system_monitor_events`

## Gate decision

Stage 72A's compatibility checks match the expected clean HB2 staging state. This is not approval to migrate. The migration package still requires exact column/constraint/index/function/grant review, separate rollback and synthetic test scripts, and founder approval of the exact version before any SQL execution.

Production project `htlvdvqjaikgwtdfznoj` was not queried as part of this staging audit. The production send cap remains outside the scope of this work. No applicant data was inserted or accessed.
