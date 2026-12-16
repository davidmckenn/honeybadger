-- ============================================================
-- HONEYBADGER Phase 1 (HB2) — Discovery: opportunity logos
-- Version: HB2-DISCOVERY-REVIEW-004
-- Context: REVIEW-002 (16 tables, 4 functions) and REVIEW-003
-- (hb2_admin_login_tokens, 5th function) are live; the global
-- send cap is 0 and the private bucket hb2-private-documents
-- exists. Stage 8 adds automated discovery, and discovered
-- opportunities need organisation logos.
--
-- This migration does exactly two things:
--   1. Adds nullable public.hb2_opportunities.logo_url.
--   2. Creates the public Storage bucket hb2-public-assets.
-- No table or function is created or dropped (17 HB2 tables and
-- 5 functions before and after), no existing row's data is
-- changed (existing opportunities get logo_url NULL), no RLS
-- policy is added or altered, and the global send cap is
-- untouched. Execution requires separate explicit approval
-- naming this version. Run the REVIEW-004 tests only after
-- this forward migration has been executed.
-- ============================================================

BEGIN;

-- ============================================================
-- 1. OPPORTUNITY LOGO URL
-- NULL means no logo has been recorded for the opportunity.
-- Plain ADD COLUMN, deliberately without IF NOT EXISTS: if the
-- column already exists, this migration fails and rolls back
-- instead of silently accepting a column created by something
-- else with possibly different constraints. No DEFAULT: NULL
-- is the only sensible value for rows that predate logos.
--
-- HTTPS only, lowercase scheme, maximum 2048 characters. Plain
-- http:// is rejected so a logo can never downgrade the page
-- to mixed content or be swapped in transit; data:, blob: and
-- javascript: values are rejected by the same check. The
-- expected value is the public URL of an object the Worker has
-- validated and stored in hb2-public-assets (section 2), but
-- the constraint deliberately allows any https URL so an
-- admin-supplied organisation logo can be recorded without a
-- schema change. URL well-formedness beyond the scheme and
-- length (host present, no whitespace) is the Worker's job to
-- validate before writing; this check is the database floor,
-- in the same style as the REVIEW-002 URL checks.
-- ============================================================

ALTER TABLE public.hb2_opportunities
    ADD COLUMN logo_url text NULL
    CONSTRAINT hb2_opportunities_logo_url_check
        CHECK (
            logo_url IS NULL
            OR (
                logo_url ~ '^https://'
                AND length(logo_url) <= 2048
            )
        );

-- ============================================================
-- 2. PUBLIC ASSETS BUCKET
-- Public, 2 MiB limit (2097152 bytes), raster images only.
-- Column names (id, name, public, file_size_limit,
-- allowed_mime_types) are the same storage.buckets columns
-- verified against the live catalog for REVIEW-002's private
-- bucket. ON CONFLICT DO NOTHING avoids silently changing an
-- existing bucket's settings; if hb2-public-assets already
-- exists with different settings, this statement keeps them
-- and the REVIEW-004 tests fail on the mismatch, which must
-- then be reconciled separately before logos are written.
--
-- SVG (image/svg+xml) is deliberately excluded. An SVG is XML
-- and can embed <script>; served from a public bucket, a
-- discovered organisation's "logo" could become stored script
-- injection when the file is viewed directly or sniffed as a
-- document. PNG, JPEG and WebP cannot carry script. The MIME
-- allowlist checks the declared content type, not the bytes,
-- so the Worker must still validate the actual image content
-- of anything it uploads; the bucket settings are a floor,
-- not proof an object is a safe image.
--
-- No Storage policies are created. Reads are public via the
-- bucket's public flag (public object URLs need no policy).
-- Writes go through the Worker with the service key, which
-- bypasses RLS; with no INSERT/UPDATE/DELETE policy for anon
-- or authenticated, browser roles cannot write, replace or
-- delete objects. Adding any Storage policy later is a
-- separate reviewed change, not part of this migration.
-- ============================================================

INSERT INTO storage.buckets (
    id,
    name,
    public,
    file_size_limit,
    allowed_mime_types
)
VALUES (
    'hb2-public-assets',
    'hb2-public-assets',
    true,
    2097152,
    ARRAY['image/png', 'image/jpeg', 'image/webp']::text[]
)
ON CONFLICT (id) DO NOTHING;

-- ============================================================
-- 3. HOMEPAGE CLOSING-SOON INDEX — DELIBERATELY NOT CREATED
-- The proposed partial index
--   CREATE INDEX hb2_opportunities_homepage_idx
--       ON public.hb2_opportunities (deadline_at)
--       WHERE status = 'published' AND deadline_at IS NOT NULL;
-- is redundant. REVIEW-002 already created
-- hb2_opportunities_status_deadline_idx on (status,
-- deadline_at), which serves the closing-soon query exactly:
-- equality on the leading status column, then deadline_at in
-- index order for the range (deadline_at > now()) and the
-- ORDER BY deadline_at, with NULL deadlines sorting last and
-- excluded by the range. The partial index would only be a
-- smaller copy of a slice of that index, bought with extra
-- write cost on every opportunity insert and every status or
-- deadline update, and a second index to keep consistent.
-- At HB2's scale that trade is not worth it. If a future
-- query plan on real data shows the existing index is not
-- enough, add the partial index then, in its own reviewed
-- migration, justified by that plan. The REVIEW-004 tests
-- assert the existing index is present and the duplicate is
-- absent, so this decision cannot drift silently.
-- ============================================================

COMMIT;
