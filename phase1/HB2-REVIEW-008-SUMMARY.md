# HB2-REVIEW-008 — Research runs + evidence (DRAFT, not executed)

Status: drafted 2026-12-15 for founder approval. Nothing executed,
no database writes, no upload/deploy. Global send cap untouched at 0.

## What it adds (additive only, 22 -> 25 HB2 tables)

- `hb2_research_runs` — goal (<=500 chars), status
  planning/running/verifying/drafted/failed/blocked/cancelled,
  request_source admin/applicant/system, plan + budget jsonb
  snapshots, counters (model_calls/fetch/evidence/draft),
  cost_estimate_usd, error, started/finished timestamps.
- `hb2_research_steps` — run FK ON DELETE CASCADE, step_type
  planner/searcher/fetcher/extractor/verifier/scorer, status
  pending/running/done/failed/skipped, payload/result jsonb,
  attempts, per-run dedupe_key partial unique index, error,
  timestamps.
- `hb2_evidence` — run FK + opportunity FK (both nullable,
  ON DELETE SET NULL), fact_key deadline/apply_url/apply_email/
  eligibility/funding/org_name/logo/requirements, fact_value,
  https-only source_url, source_domain, quote <=500 chars,
  quote_hash 64-hex, retrieved_at, confidence 0-1, verdict
  pending/confirmed/contradicted/unverifiable,
  official_domain_match, extractor_version.
  Hard floor: verdict='confirmed' requires quote + quote_hash +
  source_url (CHECK constraint).

Conventions: one transaction, named CHECKs, uuid PKs, timestamptz,
RLS on with no policies, REVOKE PUBLIC/anon/authenticated,
GRANT service_role only. No legacy table altered, no function
changed (still 5), no bucket touched, cap stays 0.

Rollback drops evidence -> steps -> runs. DATA LOSS: all run/step/
evidence rows destroyed permanently, including proof behind any
published opportunity; opportunities survive, evidence trail does not.

Tests: synthetic example.invalid records in one transaction ending
ROLLBACK — catalog (25 tables, 5 functions, RLS, zero policies,
zero browser grants, service_role granted, cap 0), vocabularies,
bounds, dedupe, confirmed-requires-proof, cascade/SET NULL.

Syntax sanity: parenthesis/transaction balance checked locally;
no local PostgreSQL parser available and nothing was executed
against production. Tests run only after approved execution.

## Files and SHA-256

- `HB2-REVIEW-008-forward.sql` (11,915 bytes)
  `224e537aab18b69d6020ddc8faf87e0c2a727f6ea70215ba3f66af9a86cd553a`
- `HB2-REVIEW-008-rollback.sql` (1,717 bytes)
  `e1520ec1f5d1ed75f2497a921e142e6f8f7a8c7f5cee34ad5929f2b92deb117b`
- `HB2-REVIEW-008-tests.sql` (13,611 bytes)
  `0413fe4a41a81454fdfdaec1c97492ef1a7ea60d6bd45b7840f9b7dd8eec4b34`

## Exact approval wording

To authorise execution, the founder says exactly:

> Approve: execute HB2-REVIEW-008 forward migration
> (SHA-256 224e537aab18b69d6020ddc8faf87e0c2a727f6ea70215ba3f66af9a86cd553a),
> then run HB2-REVIEW-008 tests
> (SHA-256 0413fe4a41a81454fdfdaec1c97492ef1a7ea60d6bd45b7840f9b7dd8eec4b34).
> Global send cap stays 0. No deploy, no cron, no live sending.

Anything less than that exact approval = do not execute.
