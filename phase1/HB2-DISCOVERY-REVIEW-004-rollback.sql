-- ============================================================
-- HONEYBADGER Phase 1 (HB2) — Discovery logos rollback
-- Version: HB2-DISCOVERY-REVIEW-004
--
-- Undoes the REVIEW-004 forward migration: removes the
-- hb2-public-assets bucket row if (and only if) it is empty,
-- drops the proposed homepage index if it exists, and drops
-- public.hb2_opportunities.logo_url. Nothing else is touched:
-- all 17 HB2 tables, 5 functions, RLS settings, the private
-- bucket hb2-private-documents and the global send cap are
-- exactly as they were.
--
-- Data-loss warning: dropping logo_url destroys every stored
-- logo URL. Logo objects already uploaded to hb2-public-assets
-- are NOT deleted by this script — SQL cannot remove Storage
-- objects, and deleting the storage.buckets row while objects
-- exist would violate the foreign key from storage.objects.
-- The guarded delete below therefore only removes the bucket
-- row when the bucket is empty; a non-empty bucket survives
-- this rollback, with its objects still publicly readable,
-- until an operator removes the objects through the Storage
-- API and then deletes the bucket row (re-running the guarded
-- DELETE in section 2 is enough once the bucket is empty).
-- Plan that manual cleanup before rolling back, or orphaned
-- public logo files will be left behind.
--
-- Roll the Worker back first (or at least stop it writing
-- logo_url and uploading logos) before running this: once the
-- column is gone, any insert or update that names logo_url
-- fails, and uploads to a deleted bucket fail with it.
-- ============================================================

BEGIN;

-- ============================================================
-- 1. HOMEPAGE INDEX
-- REVIEW-004 deliberately did not create
-- hb2_opportunities_homepage_idx (see section 3 of the forward
-- migration: hb2_opportunities_status_deadline_idx already
-- serves the query), so this is a no-op in the normal case.
-- It is kept, with IF EXISTS, so that if the index was created
-- manually in the interim under this reserved name, rollback
-- still returns the schema to its pre-REVIEW-004 shape. The
-- REVIEW-002 index hb2_opportunities_status_deadline_idx is
-- not touched.
-- ============================================================

DROP INDEX IF EXISTS public.hb2_opportunities_homepage_idx;

-- ============================================================
-- 2. PUBLIC ASSETS BUCKET (GUARDED)
-- Delete the bucket row only when no objects remain. If
-- objects exist, this statement deletes nothing and the bucket
-- survives rollback; remove the objects via the Storage API
-- first, then re-run this DELETE. The guard is what makes
-- that safe to attempt: without it, the delete would fail on
-- the storage.objects foreign key and roll back the whole
-- transaction, including the column drop below.
-- ============================================================

DELETE FROM storage.buckets
 WHERE id = 'hb2-public-assets'
   AND NOT EXISTS (
       SELECT 1
         FROM storage.objects
        WHERE bucket_id = 'hb2-public-assets'
   );

-- ============================================================
-- 3. LOGO URL COLUMN
-- Dropped last, after the bucket step, so that the stored
-- URLs — the only record of which object belongs to which
-- opportunity — survive as long as possible if an operator is
-- working through this file by hand. The
-- hb2_opportunities_logo_url_check constraint is dropped with
-- the column. IF EXISTS keeps the rollback idempotent, in the
-- REVIEW-002/003 rollback style.
-- ============================================================

ALTER TABLE public.hb2_opportunities
    DROP COLUMN IF EXISTS logo_url;

COMMIT;
