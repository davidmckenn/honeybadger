# HONEYBADGER

Automated opportunity discovery and application-assistance platform: jobs, scholarships, internships, fellowships, grants, training and admissions — verified with evidence, matched to applicants, drafted from their own documents, and never sent without the applicant's separate explicit approval for that specific application.

**Current stage:** 49 (scraper agent + posting agent + admin inspect/delete). 2,125 automated checks.

## Architecture

- Single Cloudflare Worker (`worker/worker.js`) serving the embedded frontend, API, background agent jobs and scheduled handlers.
- Supabase Postgres (`hb2_*` tables, migrations in `phase1/` REVIEW-002..008), RLS on all tables, service-role-only access from the Worker.
- AI via OpenRouter; transactional email via Brevo. Secrets are Worker bindings, never in code.
- Design: warm editorial (cream/coral/ink), Newsreader / DM Sans / JetBrains Mono, Lucide-style icons, one codebase for phone and laptop, 19 languages (English first, Krio second), installable PWA.

## Standing gates

- Never submit an application or contact an organisation without the applicant's separate explicit approval for that specific application.
- Global send cap stays 0 until concurrency tests pass; live-send authorisation is separate.
- No production migration or deploy without explicit founder approval naming the exact version (deploy also naming traffic).
- No third-party form intake; native intake only.
- No real applicant data before production is finished.
- CVs are not antivirus-scanned; never claim they are safe.
- Auto-publish only for admin-marked trusted sources passing every strict check (official domain, confirmed evidence, authenticity, zero scam flags, not expired). Agents have no publish/send tool.

## Setup (placeholders only — no secrets in this repo)

Required Worker bindings: `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `OPENROUTER_API_KEY`, `OPENROUTER_MODEL`, `BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, `HB_ADMIN_SECRET`, `HB_RATE_LIMIT_HMAC_KEY`, `HB_TOKEN_ENCRYPTION_KEY`, `TURNSTILE_SECRET` (optional), `ASSETS`.

Run tests: `cd worker && node --check worker.js && for t in $(seq 2 49); do node test-stage$t.mjs; done`

## Copyright

Copyright © 2026 Abu David Mckenn. All rights reserved. No license has been chosen yet; no permission is granted to use, copy, modify or distribute this code.

## Contact

Founder: Abu David Mckenn. Contact via the project owner profile.
