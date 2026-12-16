# Seed admin email note (Stage 50)

The REVIEW-002 seed SQL (`HB2-PHASE1-REVIEW-002-seed-bucket.sql`)
contains the admin allowlist email as seed data. That file was
executed in production as-is and is not changed by Stage 50 (no
migration).

For any fresh install or public copy: do not commit a real admin
address. Seed the `hb2_admin_allowlist` row with the same value
configured in the Worker's `ADMIN_EMAIL` binding (Stage 50 moved
the contact/notify address out of `worker.js` into that binding;
there is no hardcoded fallback). Keep the allowlist row and the
binding in sync — sign-in uses the allowlist, legal-page contact
and trusted-removal notifications use the binding.
