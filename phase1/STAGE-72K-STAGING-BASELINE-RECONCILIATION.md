# Stage 72K — staging baseline reconciliation and runtime readiness

Date: 2026-12-21
Target: Supabase staging project `wnpvtawsynfviaeoxdtk` (`honeybadger-staging`).
Comparison source: production catalog snapshot from Stage 72H and production storage snapshot from Stage 72I.

## Staging baseline migrations found in history

- `20261221063926` — `20261221_stage72j_hb2_staging_schema_baseline`
- `20261221064034` — `20261221_stage72j_hb2_staging_storage_buckets`

The staging project now has the HB2 baseline alongside its existing legacy `hb_*` objects and 18 earlier staging migrations. No reset or destructive legacy migration was performed.

## Exact production-to-staging catalog comparison

| Object | Production | Staging | Result |
|---|---:|---:|---|
| HB2 tables | 25 | 25 | Match |
| HB2 columns | 286 | 286 | Match |
| Constraints | 181 | 181 | Match |
| Indexes | 74 | 74 | Match (set comparison) |
| Functions | 5 | 5 | Match |
| RLS-enabled tables | 25 | 25 | Match |
| FORCE RLS tables | 0 | 0 | Match |
| HB2 policies | 0 | 0 | Match |
| HB2 triggers | 0 | 0 | Match |
| HB2 sequences | 0 | 0 | Match |
| Function privilege entries | 10 | 10 | Match |
| Table privilege entries | 50 | 50 | Match after normalizing privilege order |

All 25 table definitions, including ordered column definitions, nullability, defaults, identity/generated attributes, and RLS flags, compare equal. All five function definitions and security settings compare equal. Index definitions compare equal as sets. Table and function ACLs compare equal: service_role/postgres only; no PUBLIC, anon, or authenticated HB2 grants.

## Storage reconciliation

- `hb2-private-documents`: private, 20 MiB, matching MIME allowlist.
- `hb2-public-assets`: public, 2 MiB, matching MIME allowlist.
- Storage object RLS is enabled.
- Existing staging policies `hb_staging_docs_insert_own`, `hb_staging_docs_select_own`, `hb_staging_docs_update_own`, and `hb_staging_docs_delete_own` remain present. They belong to the legacy staging document workflow and were not altered.
- No new HB2 storage policies were created; the HB2 Worker uses server-side service-role access for private documents.

## Staging data safety

- All 25 HB2 tables are empty except `hb2_settings`.
- The only HB2 settings row is `global_daily_send_cap`, numeric value `0`.
- No applicant, application, document, opportunity, outbox, token, or audit data was copied from production.
- The existing legacy staging schema and its records were not reset.

## Runtime deployment blocker discovered

A separate Cloudflare Worker named `honeybadger-staging` already existed as an older deployment. During follow-up hardening:
- Added a newly generated, staging-only `HB_RATE_LIMIT_HMAC_KEY` secret binding; its value was not returned or exposed.
- Removed the legacy `JOTFORM_WEBHOOK_SECRET` binding. The legacy Jotform webhook path is now unconfigured and fails closed.
- The Worker is now version 50, with 100% staging traffic on that version. Its deployed module is still the older Worker code, not the Stage 71 HB2 candidate.
- `SUPABASE_URL` points to the staging project. `SUPABASE_SECRET_KEY` is still missing; the current candidate cannot connect to staging without a staging-only server-side Supabase key.
- `HB_TOKEN_ENCRYPTION_KEY` and `BREVO_SENDER_EMAIL` exist. Brevo/OpenRouter credentials are not configured in this staging Worker; real email sending remains disabled.

Do not overwrite the staging Worker with the current candidate until the staging Supabase server-side key is configured. Do not copy production secrets into staging. Native intake remains the only intended intake path.

## Next gates

1. Configure a dedicated staging Supabase server-side secret key and the minimum required staging-only Worker bindings.
2. Deploy the Stage 71 candidate to the isolated staging Worker, not the production Worker.
3. Run synthetic end-to-end tests against staging: registration/login, scholarship discovery, saved scholarships, application drafts/review/approval, private document access, admin source controls, and cap-zero scheduled dispatch.
4. Resolve Brevo's lack of true provider-side idempotency with a reconciliation design before any live email sending.
5. Keep global send cap at zero and all real external submissions disabled.

No production database, production Worker, secrets, or traffic were changed during this stage.
