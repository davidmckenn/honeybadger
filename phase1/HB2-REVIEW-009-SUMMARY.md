# HB2-REVIEW-009 — Password login (DRAFT, not executed)

Status: drafted 2026-12-16 for founder approval (Stage 53).
Nothing executed, no database writes, no upload/deploy.
Global send cap untouched at 0.

## What it changes

- Adds `password_hash` / `password_salt` /
  `password_updated_at` to `hb2_applicants` and
  `hb2_admin_allowlist` (nullable; existing accounts have
  no password until they set one via the one-time email
  link). CHECKs enforce the self-describing PBKDF2 shape
  (`pbkdf2-sha256$<iterations>$<64-hex>`, salt 32–128 hex)
  and all-present-or-all-absent, so plaintext or partial
  credentials cannot be stored.
- Retires sign-in token purposes: `sign_in` ->
  `set_password`, `admin_sign_in` -> `admin_set_password`
  (CHECKs + defaults). Live old-purpose tokens are
  invalidated; historical rows are renamed (hashes only).
- Replaces `hb2_consume_login_token(text)` and
  `hb2_consume_admin_login_token(text)` with
  purpose-filtered versions (same signatures/privileges).

No table created/dropped (still 25), no function
created/dropped (still 5), no RLS policy added, no bucket
touched, cap stays 0.

Deploy order: this migration FIRST, then the Stage 53
Worker — one release. Either side alone fails closed
(generic sign-in failure; links cannot issue/consume).

Rollback restores purposes/functions and drops the
password columns. DATA LOSS: every stored password is
destroyed; everyone returns to passwordless links under
the pre-Stage-53 Worker and must set passwords again if
the forward migration is re-run.

Tests: synthetic example.invalid records in one
transaction ending ROLLBACK — catalog (25 tables,
5 functions, 6 password columns, purposes retired,
cap 0), credential shape on both tables, purpose
vocabulary, single-use/expired/inactive-admin
consumption. Run only after approved execution.

Fix 2026-12-16: first execution attempt failed — purpose rename violated the old CHECK. Forward and rollback now DROP each purpose CHECK before renaming, then ADD the new CHECK. Transaction rolled back; nothing applied.

Syntax sanity: parenthesis/transaction balance checked
locally; no local PostgreSQL parser available and
nothing was executed against production.

## Files and SHA-256

- `HB2-REVIEW-009-forward.sql` (9,036 bytes)
  `873674137eb9c88ab2f4c7cc984257c2a4649f3836dcbfa23eb3a226c56b21a4`
- `HB2-REVIEW-009-rollback.sql` (4,729 bytes)
  `bb30f9ad03762c1382b0edbccb7d5eb2700e8979a24626dc1a2695219b3de16a`
- `HB2-REVIEW-009-tests.sql` (8,678 bytes)
  `80676eda4f5e9d3154e31348e80e06d3dda7ee733289dc1959ee854cedac5507`

## Exact approval wording

To authorise execution, the founder says exactly:

> Approve: execute HB2-REVIEW-009 forward migration
> (SHA-256 873674137eb9c88ab2f4c7cc984257c2a4649f3836dcbfa23eb3a226c56b21a4),
> then run HB2-REVIEW-009 tests
> (SHA-256 80676eda4f5e9d3154e31348e80e06d3dda7ee733289dc1959ee854cedac5507).
> Global send cap stays 0. No deploy, no cron, no live sending.

Anything less than that exact approval = do not execute.
