-- ============================================================
-- HONEYBADGER Phase 1 (HB2) — Seed and private bucket
-- Version: HB2-PHASE1-REVIEW-002
-- Separate operations, run only after the forward migration has
-- been executed and verified, in this order, each separately
-- approved. Insert-only; nothing here overwrites existing state.
-- ============================================================

-- ============================================================
-- SECTION 1: Global send-cap seed (0 = sending disabled)
-- Insert-only. Does not overwrite an existing setting. Before any
-- future live-send authorization, independently check the setting
-- equals numeric JSONB zero.
-- ============================================================

INSERT INTO public.hb2_settings (
    key,
    value,
    description
)
VALUES (
    'global_daily_send_cap',
    '0'::jsonb,
    'Maximum application emails sent per UTC day across all applicants. 0 disables sending.'
)
ON CONFLICT (key) DO NOTHING;

-- ============================================================
-- SECTION 2: Sole administrator seed
-- Adds only the approved administrator. ON CONFLICT DO NOTHING:
-- an existing inactive row is not reactivated by this statement.
-- ============================================================

INSERT INTO public.hb2_admin_allowlist (
    email_normalized,
    is_active,
    created_by
)
VALUES (
    'abudavidmckenn5@gmail.com',
    true,
    'seed'
)
ON CONFLICT (email_normalized) DO NOTHING;

-- ============================================================
-- SECTION 3: Private documents bucket
-- Private, 20 MiB limit, five specified MIME types. Column names
-- (id, name, public, file_size_limit, allowed_mime_types) verified
-- against the live storage.buckets catalog read-only on 2026-12-13.
-- ON CONFLICT DO NOTHING avoids silently changing an existing
-- bucket's settings; if the bucket exists with different settings,
-- inspect and reconcile separately. No Storage policies are created
-- here; object authorization is designed and reviewed separately
-- before uploads are enabled.
-- ============================================================

INSERT INTO storage.buckets (
    id,
    name,
    public,
    file_size_limit,
    allowed_mime_types
)
VALUES (
    'hb2-private-documents',
    'hb2-private-documents',
    false,
    20971520,
    ARRAY[
        'application/pdf',
        'application/msword',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'image/jpeg',
        'image/png'
    ]::text[]
)
ON CONFLICT (id) DO NOTHING;
