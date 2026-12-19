# HONEYBADGER HB2 Worker — Build Specification

Version: HB2-WORKER-SPEC-071
Date: 2026-12-19
Status: Build specification. Stage 1 (foundation), Stage 2 (auth + native
intake), Stage 3 (browse, search, detail, saved), Stage 4 (documents,
applications, approval model, settings), Stage 5 (admin), Stage 6
(sending pipeline), Stage 7 (QA hardening + preview preparation) and
Stage 8 (automated opportunity discovery + homepage/detail/browse
upgrades + admin source config, §12), Stage 9 (installable PWA, §12)
Stage 10 (agent automation runtime, §12), Stage 11 (opportunity
template + Post opportunity, §12), Stage 12 (AI admins removed —
single human admin; profile photos + account pages, §12) and
Stage 13 (account/settings UI: sidebar profile bar with bell + gear,
account hub with grouped settings rows, manage sub-pages, §12) and
Stage 14 (email privacy + email-initial avatar, §12) and
Stage 15 (motion/animation system, §12),
Stage 16 (living mascot animation, §12),
Stage 17 (unique navigation system, §12) and
Stage 18 (fluffy black-and-white mascot, §12), Stage 19
(full mascot animation set, §12), Stage 20 (homepage center
mascot circle, §12), Stage 21 (homepage center circle
removed, §12), Stage 22 (Jolly-style mascot animations, §12) and
Stage 23 (music + triple-tap mascot animations removed, §12) and
Stage 24 (all tap mascot effects removed, §12) are
implemented and locally tested (suites 2-24: 891 checks). Stage 12
code feature-detects the REVIEW-007 profile columns and degrades
gracefully while they are absent; REVIEW-007 (drop AI admin tables,
add avatar columns) needs its own approval and execution before
profile photos can store (PREVIEW-PLAN.md). Stage 10 code feature-detects
the parallel REVIEW-005 tables and degrades gracefully while they are
absent; REVIEW-005 must be approved and executed before agent features
can operate (PREVIEW-PLAN.md). Design system integrated 2026-12-13
(cream/coral editorial, §9). Stage 8 code references
`hb2_opportunities.logo_url` and the public bucket `hb2-public-assets`
from the parallel REVIEW-004 migration and degrades gracefully while
they are absent (§12, Stage 8); REVIEW-004 must be approved and executed
before Stage 8 code is uploaded (PREVIEW-PLAN.md).
Nothing in this document authorizes
deployment; the preview/release sequence and its separate approvals are
in PREVIEW-PLAN.md.
Database: Phase 1 / HB2 schema is live in production Supabase
(`htlvdvqjaikgwtdfznoj`): 17 `hb2_*` tables, 5 functions (incl. REVIEW-003 admin tokens), RLS on all tables,
no policies, no browser-role grants, global send cap seeded at 0, sole admin
seeded, private bucket `hb2-private-documents` created. Schema source of
truth: `~/workspace/honeybadger/hb2-phase1-schema-specification-2026-12-13.md`
(HB2-PHASE1-SPEC-001, including the 2026-12-13 addendum).

This Worker is a fresh build against the `hb2_*` tables. At deploy time it
replaces the legacy Worker content. Deployment requires separate explicit
user approval naming the version and traffic percentage; it is not part of
any build stage below.

## 1. Hard gates (apply to every stage)

- The banned third-party form provider named in the parent brief is excluded
  permanently. Intake is native only. The banned name appears nowhere in
  code, copy, comments, schema assumptions or prompts.
- Never submit an application or contact an organisation without the
  applicant's separate explicit approval for that specific application.
  Review-first is the default mode; full automation is a separate,
  explicitly authorized mode (see §7) and never implied.
- No real applicant data before production is finished. Build and test with
  synthetic data only. Live testing with real applicants happens after
  production is finished and deployed.
- The global send cap (`hb2_settings.global_daily_send_cap`) stays at 0
  until the two-session concurrency tests pass (rate-limit increment and
  send-slot claim) and the user separately authorizes live sending.
  Nothing sends while the cap is 0; the claim function fails closed.
- No production deployment without explicit user approval naming the exact
  version and traffic percentage. Candidate version upload and preview are
  setup steps, not deployment.
- Brevo bindings exist; email delivery is unverified. Do not claim Brevo is
  operational until a controlled test email is proven to arrive.
- CVs and other uploads are NOT antivirus-scanned. UI copy, emails and docs
  must never claim they are scanned or safe.
- Mascot work is cancelled. The approved logo file is `honeybadger-logo.png`
  (see §10). No mascot bucket, ZIP or animation work.
- OpenRouter remains the AI provider. The existing production OpenRouter key
  is never touched, rotated or reused for other tools.

## 2. Architecture

- One Cloudflare Worker, one JavaScript file (`worker.js`), no build step,
  no external dependencies. The frontend is embedded in the Worker as
  HTML/CSS/JS strings served from same-origin routes (see §9 for how this
  keeps a strict CSP without inline script/style allowances).
- The Worker is the only client of Supabase. It calls PostgREST
  (`{SUPABASE_URL}/rest/v1/...`) and RPC (`/rest/v1/rpc/<function>`) with the
  server-side secret key. The frontend calls Worker routes only; it never
  calls Supabase directly, and the secret never appears in browser
  JavaScript, HTML, cookies or error messages.
- Storage access (documents) goes through the Supabase Storage API from the
  Worker with the same server-side secret. The bucket is private; there are
  no Storage policies for browser roles in Phase 1.
- Email (sign-in links now, application sends in Stage 6) goes through the
  Brevo transactional API from the Worker.
- AI features (summary rewriting, matching, drafting) go through OpenRouter
  from the Worker. No AI call happens without the matching recorded consent
  (see §7).
- Scheduled work uses the Worker's cron triggers: outbox dispatch
  attempts, `hb2_cleanup_expired_artifacts()` (Stage 6) and automated
  opportunity discovery every 6 hours (Stage 8, §4.5). Cron handlers
  must be idempotent and safe to run while the send cap is 0 (the
  Stage 7 read-only pre-check skips dispatch entirely; nothing sends).
  Discovery never emails anyone and never touches the sending gates.
- Organisation logos (Stage 8) are fetched by the Worker under SSRF and
  robots guardrails and stored in the public bucket `hb2-public-assets`
  (REVIEW-004); `logo_url` is the public object URL. Applicant documents
  stay in the private bucket; the two buckets never mix.
- All timestamps are UTC in storage and logic. Daily send accounting uses
  the UTC day boundary, matching `hb2_claim_send_slot`.
- The Worker maintains `updated_at` on every row it updates (no DB trigger).

### Existing bindings (preserve all of them at upload)

| Binding | Kind | Used for |
|---|---|---|
| `SUPABASE_URL` | plain text | PostgREST, RPC and Storage base URL |
| `SUPABASE_SECRET_KEY` | secret | Server-side Supabase access (service role) |
| `BREVO_API_KEY` | secret | Brevo transactional email |
| `BREVO_SENDER_EMAIL` | plain text | From address for sign-in and application email |
| `OPENROUTER_API_KEY` | secret | AI calls |
| `OPENROUTER_MODEL` | plain text | Default model identifier |
| `HB_ADMIN_SECRET` | secret | Legacy admin secret; retained, not a substitute for allowlist sessions |
| `HB_RATE_LIMIT_HMAC_KEY` | secret | HMAC key for hashing rate-limit and audit identifiers |
| `HB_TOKEN_ENCRYPTION_KEY` | secret | Encryption of external-connection tokens if that feature returns |
| `TURNSTILE_SECRET` | secret | Turnstile verification on public forms; enforced only when set (see §6) |
| `TURNSTILE_SITE_KEY` | plain text | Turnstile widget site key; not yet configured. Must be set together with `TURNSTILE_SECRET` or public forms reject every submission |
| `INBOUND_EMAIL_SECRET` | secret | Stage 10 inbound-email webhook shared secret (`x-hb-inbound-secret` header). Not yet configured; the webhook is 404 until it is set (setup decision, PREVIEW-PLAN.md) |

Uploading a candidate version must preserve every existing binding and
secret. The planned configuration additions are the `ASSETS` binding for
static files (logo, favicon) and the two cron triggers (§4.5); both are
setup-approval changes and must not drop or alter the bindings above.

## 3. Data access rules

- Table access is PostgREST with explicit column lists. Never select `*` for
  applicant-facing responses; return only fields the page needs.
- Ownership is enforced in every query: applicant-scoped reads and writes
  always filter by the session's `applicant_id`. The composite foreign key
  on documents and the claim function's checks are backstops, not substitutes
  for Worker-side ownership filters.
- The four RPCs are the only way to perform their operations:
  `hb2_consume_login_token`, `hb2_increment_rate_limit`,
  `hb2_claim_send_slot`, `hb2_cleanup_expired_artifacts`. Do not reimplement
  token consumption, rate-limit increments or send claiming with table
  updates in the Worker; atomicity lives in the database.
- Hash columns store SHA-256 hex digests only. Raw tokens, session IDs,
  emails and IPs never appear in hash columns, audit `details`, event
  `details` or logs. Identifier hashes for rate limits and audit use
  HMAC-SHA-256 with `HB_RATE_LIMIT_HMAC_KEY` where a plain hash of a
  low-entropy value (email, IP) would be reversible by dictionary attack;
  token and session hashes are plain SHA-256 of high-entropy random values.
- Errors from Supabase, Brevo or OpenRouter are logged server-side with
  hashed identifiers only and surfaced to users as generic messages. No
  upstream error body, SQL detail or secret is ever reflected to the browser.

## 4. Route map

Auth key: **Public** = no session; **Applicant** = valid applicant session;
**Admin** = valid admin session. Page routes return HTML; `/api/*` routes
return JSON. Every state-changing route requires POST (or the listed
method) and a same-origin `Origin`/`Referer` check; authenticated
state-changing routes additionally require the per-session CSRF token (§5).
Stage 2 decision: auth form POSTs live on the page paths (`POST /register`,
`POST /sign-in`, `POST /auth/confirm`, `POST /logout`) and answer with HTML
pages or 303 redirects, not JSON; `/api/*` is reserved for the Stage 3+
data APIs.

### 4.1 Public pages and shell

| Method | Path | Auth | Purpose | Data touched |
|---|---|---|---|---|
| GET | `/` | Public | Home: "What opportunity are you looking for?" + search box + category entry points + "Closing soon" (published, deadline >= now, deadline ascending, 20) + "Latest opportunities" (published_at descending, 10, closing-soon duplicates omitted). Expired excluded from both; upstream failure degrades to the empty state (Stage 8) | `hb2_opportunities` |
| GET | `/search?q=&category=&country=&page=` | Public | Search published, unexpired opportunities; every term must match title, organization or rewritten summary (ilike; see §13 question 8 for the FTS column proposal). Optional category slug and two-letter country filters; invalid country ignored with a note | `hb2_opportunities` |
| GET | `/opportunities/:category?page=` | Public | Category browse; `:category` is a plural slug mapped to the singular DB value. Published and unexpired only, deadline ascending (nulls last), then newest published | `hb2_opportunities` |
| GET | `/opportunity/:id` | Public | Opportunity detail and reading page with organisation logo header (or initial-letter tile) and two actions: "Apply yourself on the official site" (`application_url` or `source_url`, new tab) and "Let HONEYBADGER apply for you" (`/apply/:id`; signed-out visitors sign in and return to the detail page), with review-first / separate-authorization copy. Published only (draft/withdrawn/unknown/malformed ids are the generic 404); a published opportunity past its deadline shows as closed with neither action, only the closed notice and a small source link. Route shape decided Stage 3 | `hb2_opportunities`, `hb2_saved_opportunities` (own saved state) |
| GET | `/apply/:opportunityId` | Applicant | Stage 4 application draft page: creates or resumes the applicant's one active draft for a published, unexpired opportunity (expired shows closed, unpublished is 404; queued/sending redirects to the application). Signed-out visitors redirect to sign-in with a validated return path | `hb2_opportunities`, `hb2_applications`, `hb2_applicant_documents`, `hb2_application_events`, `hb2_audit_logs` |
| GET | `/health` | Public | JSON liveness: status and service name only, no config values, no secrets | None |
| GET | `/assets/theme.js` | Public | Pre-paint theme script (see §9) | None |
| GET | `/assets/app.js` | Public | Browser behaviour (drawer, theme selector, logo fallback) | None |
| GET | `/assets/app.css` | Public | Design-system stylesheet | None |
| GET | `/assets/honeybadger-logo.png` | Public | Approved logo, served from static assets once the file is supplied | Static asset |
| GET | `/favicon.png` | Public | Favicon, served from static assets once supplied | Static asset |
| GET | `/manifest.webmanifest` | Public | Stage 9 web app manifest (`application/manifest+json`, public cache) | None |
| GET | `/sw.js` | Public | Stage 9 service worker (`Cache-Control: no-cache`, `Service-Worker-Allowed: /`) | None |
| GET | `/offline` | Public | Stage 9 branded offline fallback, rendered signed-out, public cache header so the service worker can precache it; no personal content | None |
| GET | `/assets/icon-192.png`, `/assets/icon-512.png`, `/assets/icon-maskable-512.png`, `/assets/apple-touch-icon.png` | Public | Stage 9 PWA icons generated from the approved logo (§10) | Static asset |

Category slugs: `scholarships`→`scholarship`, `jobs`→`job`,
`grants`→`grant`, `fellowships`→`fellowship`, `internships`→`internship`,
`training`→`training`, `admissions`→`admission`. Unknown slugs are 404.

### 4.2 Registration and sign-in (Stage 2)

| Method | Path | Auth | Purpose | Data touched |
|---|---|---|---|---|
| GET | `/register` | Public | Native intake form (name, email, phone, country, consents) | None |
| POST | `/register` | Public | Create applicant (one row per normalized email), record consents, send sign-in link; identical generic response whether or not the email already exists. Validation failures re-render the form with errors (400) | `hb2_applicants`, `hb2_consents`, `hb2_login_tokens`, `hb2_rate_limits`, `hb2_audit_logs` |
| GET | `/sign-in` | Public | Email entry for a sign-in link | None |
| POST | `/sign-in` | Public | Issue a 10-minute single-use link if the email maps to a non-deleted applicant; always the identical generic response, including on rate limit, database or email failure | `hb2_applicants` (lookup), `hb2_login_tokens`, `hb2_rate_limits`, `hb2_audit_logs` |
| GET | `/auth/confirm#token=...` | Public | Confirmation page. Browser JS reads the fragment, strips it from the visible URL, and arms the Sign in button. Rendering must NOT consume the token | None |
| POST | `/auth/confirm` | Public | Consume token via RPC, create session, set cookie, 303 to `/account`; expired/used/unknown tokens get one indistinguishable failure page | `hb2_consume_login_token`, `hb2_applicant_sessions`, `hb2_audit_logs` |
| POST | `/logout` | Applicant | CSRF-checked; revoke current session, clear cookie, 303 home | `hb2_applicant_sessions`, `hb2_audit_logs` |
| GET | `/account` | Applicant | Profile summary: name, email, verified state, mode, daily limit | `hb2_applicant_sessions`, `hb2_applicants` |

Unauthenticated access to applicant pages (`/account`, `/saved`,
`/applications`, `/documents`, `/settings`) redirects 302 to `/sign-in`.
Return path (Stage 3): `/sign-in?next=<path>` and `/register?next=<path>`
carry a same-site return path through the emailed link fragment
(`#token=…&next=…`) to the confirm POST, which redirects there instead of
`/account`. The path is allowlist-validated at issue and again at confirm,
so it can never become an open redirect; invalid values are dropped.
A session-summary JSON endpoint is deferred until a Stage 3+ UI needs it.

### 4.3 Applicant area (Stages 3-4, built)

Stage 4 decision, consistent with Stages 2-3: state-changing routes are
form POSTs on page paths answering with HTML pages or 303 redirects; the
earlier `/api/*` JSON sketches for documents/applications/settings/
consents are superseded and no `/api/*` surface exists. Every POST below
requires Origin + per-session CSRF; ownership is enforced in every query
and another applicant's ids are the generic 404.

| Method | Path | Auth | Purpose | Data touched |
|---|---|---|---|---|
| GET | `/saved` | Applicant | Saved opportunities, most recently saved first; unpublished hidden, expired shown as closed | `hb2_saved_opportunities`, `hb2_opportunities` |
| POST | `/saved/:opportunityId` | Applicant | Toggle save/unsave (303 back to the referring page or `/saved`) | `hb2_saved_opportunities`, `hb2_audit_logs` |
| GET | `/documents` | Applicant | Own document list, count vs limit, upload form; copy states uploads are private and not antivirus-scanned | `hb2_applicant_documents` |
| POST | `/documents/upload` | Applicant | Multipart upload: extension + declared-MIME + magic-byte validation, 20 MiB cap, 20-document limit, identical content returns the existing document; stored in the private bucket, row recorded, object removed if the row fails | Storage bucket, `hb2_applicant_documents`, `hb2_rate_limits`, `hb2_audit_logs` |
| POST | `/documents/:id/delete` | Applicant | Delete own document (Storage object first, then row); refused while attached to a queued/sending application | Storage bucket, `hb2_applicant_documents`, `hb2_applications` (lock check), `hb2_audit_logs` |
| GET | `/documents/:id/download` | Applicant | Stream own document bytes as an attachment; others' ids are 404 | Storage bucket, `hb2_applicant_documents` |
| GET | `/apply/:opportunityId` | Applicant | Draft editor (recipient, subject, letter, attachment picker up to 5, mode banner, AI-draft form). URL-only opportunities show the prepare-and-submit-externally flow with no queue path | `hb2_applications`, `hb2_applicant_documents`, `hb2_opportunities` |
| POST | `/applications/:id/save` | Applicant | Save draft content; recomputes `content_hash`; editing approved content resets approval; `intent=review` moves to the review page | `hb2_applications`, `hb2_application_events` |
| POST | `/applications/:id/draft-ai` (alias `POST /apply/:applicationId/draft-ai`) | Applicant | AI letter draft via OpenRouter, only with current `ai_processing` consent, 20/day per applicant; replaces letter text, labels it AI-drafted, resets approval; never approves or queues | `hb2_applications`, `hb2_consents`, `hb2_rate_limits`, `hb2_application_events`, `hb2_audit_logs` |
| GET | `/applications` | Applicant | My applications list with status, mode, updated date | `hb2_applications`, `hb2_opportunities` |
| GET | `/applications/:id` | Applicant | Application detail: content, approval state, outbox state, event history, edit/review/cancel actions | `hb2_applications`, `hb2_application_events`, `hb2_applicant_documents`, `hb2_outbox` |
| GET | `/applications/:id/review` | Applicant | Exact final recipient/subject/letter/attachments with approve and queue actions and blocking warnings | `hb2_applications`, `hb2_applicant_documents`, `hb2_consents` |
| POST | `/applications/:id/approve` | Applicant | Review-first explicit approval of the exact current content hash | `hb2_applications`, `hb2_application_events`, `hb2_audit_logs` |
| POST | `/applications/:id/queue` | Applicant | Queue after all Worker-side gate checks; creates the one outbox row with content snapshot and idempotency key `hb2-<application_id>`; sends nothing | `hb2_applications`, `hb2_outbox`, `hb2_applicant_documents`, `hb2_consents`, `hb2_application_events`, `hb2_audit_logs` |
| POST | `/applications/:id/cancel` | Applicant | Cancel while draft/awaiting/approved, or queued with outbox still `pending` (conditional update races Stage 6 claim safely); refused once sending/sent | `hb2_applications`, `hb2_outbox`, `hb2_applicant_documents`, `hb2_application_events`, `hb2_audit_logs` |
| GET | `/settings` | Applicant | Mode selector with full-automation authorization checkbox, daily limit, pause toggle, consent states with grant/revoke, theme selector, account-deletion note | `hb2_applicants`, `hb2_consents` |
| POST | `/settings` | Applicant | Save mode/limit/pause; switching to full automation requires the explicit authorization checkbox (grants consent + stamps authorization) unless already authorized | `hb2_applicants`, `hb2_consents`, `hb2_audit_logs` |
| POST | `/settings/consents` | Applicant | Grant or revoke one consent type at the current version, with the §7 side effects | `hb2_consents`, `hb2_applicants`, `hb2_audit_logs` |
| GET | `/account` | Applicant | Account hub (Stage 13/14): back arrow home, big avatar, name, "Applicant account" subtitle (email never displayed), Account management pill, grouped settings rows with real statuses (mode, daily limit, photo, appearance, memory, notifications, consents, applications, documents, saved, matched), sign-out row | `hb2_applicants`, `hb2_consents`, `hb2_memories`, `hb2_matches`, `hb2_applications`, `hb2_applicant_documents`, `hb2_saved_opportunities` |
| GET | `/account/manage` | Applicant | Account management sub-page (Stage 13/14): name edit, sign-in email on file (address hidden) + verified state, email-photo toggle, photo upload/remove, appearance, deletion note; back arrow to `/account` | `hb2_applicants` |
| GET | `/notifications` | Applicant | Stage 10 notifications list (in-app only; hidden-state page while REVIEW-005 absent) | `hb2_notifications` |
| POST | `/notifications/:id/read`, `/notifications/read-all` | Applicant | Stage 10 mark read / all read (CSRF) | `hb2_notifications` |
| POST | `/matches/:id/dismiss` | Applicant | Stage 10 dismiss a match (never re-suggested) | `hb2_matches` |
| POST | `/applications/:id/outcome` | Applicant | Stage 10 record outcome (sent applications; REVIEW-005 columns) | `hb2_applications`, `hb2_follow_ups`, `hb2_jobs` |
| POST | `/applications/:id/follow-ups/:followUpId/save` \| `approve-send` \| `skip` | Applicant | Stage 10 follow-up draft edit / approval recording (sending fails closed pending REVIEW-005 outbox change) / skip | `hb2_follow_ups`, `hb2_jobs`, `hb2_audit_logs` |
| POST | `/settings/memories/:id/delete` | Applicant | Stage 10 delete one remembered item | `hb2_memories` |
| POST | `/webhooks/email-inbound` | Shared secret | Stage 10 inbound email; 404 unless `INBOUND_EMAIL_SECRET` set; never auto-replies | `hb2_applications`, `hb2_application_events`, `hb2_notifications`, `hb2_jobs`, `hb2_audit_logs` |

Account profile editing and destructive account deletion are not built in
Stage 4: Settings shows a contact-the-administrator note for deletion so
Storage objects and rows are removed in the right order. Deletion remains
an open item (§13).

### 4.4 Admin area (Stage 5, built)

Admin sign-in checks `hb2_admin_allowlist` (`is_active = true`) and
creates `hb2_admin_sessions`. The legacy `HB_ADMIN_SECRET` is not a login
path for the new admin UI. Stage 5 decision, consistent with Stages 2-4:
state-changing routes are form POSTs on page paths answering with HTML
pages or 303 redirects; the earlier `/api/admin/*` JSON sketches are
superseded and no `/api/*` surface exists. Every admin POST requires
Origin + per-session CSRF (except the public sign-in/confirm POSTs, which
require Origin, rate limits and Turnstile-when-configured). All admin
responses carry `X-Robots-Tag: noindex, nofollow`, a robots meta tag and
`Cache-Control: no-store`. Unauthenticated requests to any other
`/admin/*` path redirect 302 to `/admin/sign-in`. Admin dispatch happens
before applicant auth resolution so the two session systems never mix.

Admin sign-in tokens are table-backed and single-use (user decision
2026-12-13, REVIEW-003; see §5 and §13 question 1): issuing a link
invalidates the admin's older unused links and stores only the new
token's SHA-256 digest in `hb2_admin_login_tokens`; the raw token rides
in the URL fragment with a 10-minute expiry and is consumed only by the
explicit Sign in POST via `hb2_consume_admin_login_token`, which
re-checks the allowlist is still active atomically (an inactive admin's
link returns NULL without being burned). The Worker re-checks the
allowlist row after consume. The REVIEW-003 migration must be executed
before this code is deployed, or admin sign-in fails closed.

| Method | Path | Auth | Purpose | Data touched |
|---|---|---|---|---|
| GET | `/admin/sign-in` | Public | Admin email entry | None |
| POST | `/admin/sign-in` | Public | Issue single-use admin sign-in link if allowlisted and active (older unused links invalidated, digest stored); byte-identical generic response for allowlisted/inactive/unknown/rate-limited/email-failure | `hb2_admin_allowlist`, `hb2_admin_login_tokens`, `hb2_rate_limits`, `hb2_audit_logs`, Brevo |
| GET | `/admin/auth/confirm#token=...` | Public | Confirmation page; JS strips the fragment and arms the Sign in button; rendering consumes nothing | None |
| POST | `/admin/auth/confirm` | Public | Atomically consume token via `hb2_consume_admin_login_token` (single-use, expiry, allowlist still active), re-check allowlist, create 30-day admin session (Stage 48), cookie `hb_admin_session` `Path=/admin`, 303 `/admin`; failures indistinguishable | `hb2_admin_allowlist`, `hb2_admin_login_tokens`, `hb2_admin_sessions`, `hb2_rate_limits`, `hb2_audit_logs` |
| POST | `/admin/logout` | Admin | CSRF-checked; revoke admin session, clear cookie, 303 `/admin/sign-in` | `hb2_admin_sessions`, `hb2_audit_logs` |
| GET | `/admin` | Admin | Overview: prominent send-cap value + meaning, applicant/verified counts, published/draft opportunities, active sources, outbox pending, applications and outbox by status, latest 20 audit events | Aggregate reads across `hb2_*`, `hb2_settings`, `hb2_audit_logs` |
| GET | `/admin/post-opportunity` | Admin | Post opportunity with the HONEYBADGER template (all template fields, logo upload/URL, preview) (Stage 11) | `hb2_sources` |
| POST | `/admin/post-opportunity` | Admin | Preview / save draft / publish to homepage; publish validation mirrors publish rules; logo upload (PNG/JPEG/WebP ≤2 MiB) or URL fetch into public bucket; draft/publish hooks fire | `hb2_opportunities`, `hb2_audit_logs`, Storage public bucket |
| GET | `/admin/account` | Admin | Human admin account hub (Stage 13/14): back arrow to dashboard, big avatar, name, "Admin account" subtitle (email never displayed), Account management pill, grouped rows (system overview/send cap, post opportunity, opportunities, discovery sources, applicants, applications, audit, settings, appearance), sign-out row | `hb2_admin_allowlist`, aggregate reads |
| GET | `/admin/account/manage` | Admin | Admin account management sub-page (Stage 13/14): display name, sign-in email on file (address hidden), email-photo toggle, photo upload/remove, appearance; back arrow to `/admin/account` | `hb2_admin_allowlist` |
| POST | `/admin/account/profile` | Admin | Save display name + use-email-photo toggle (CSRF) | `hb2_admin_allowlist`, `hb2_audit_logs` |
| POST | `/admin/account/photo` | Admin | Upload profile photo PNG/JPEG/WebP ≤2 MiB to public bucket `avatars/<admin-id>.<ext>` (CSRF) | Storage public bucket, `hb2_admin_allowlist`, `hb2_audit_logs` |
| POST | `/admin/account/photo/delete` | Admin | Remove uploaded photo object + clear `avatar_url` (CSRF) | Storage public bucket, `hb2_admin_allowlist`, `hb2_audit_logs` |
| GET | `/admin/sources` | Admin | Source list (type/adapter, state, terms/robots review dates, last discovery run status/counts, per-source and all-sources "Run discovery now" buttons) + create form with discovery config (Stage 8) | `hb2_sources` |
| POST | `/admin/sources` | Admin | Create source (inactive unless both reviews recorded in the same submit); discovery config validated (adapter, https public feed URL, category/country defaults, auto-publish, max items 1-50, HTML link pattern); duplicate name is a friendly 400 | `hb2_sources`, `hb2_audit_logs` |
| GET | `/admin/sources/:id/edit` | Admin | Source edit form incl. discovery config and last-run summary | `hb2_sources` |
| POST | `/admin/sources/:id` | Admin | Edit source, record terms/robots review, activate/deactivate, edit discovery config (last-run history preserved); no delete | `hb2_sources`, `hb2_audit_logs` |
| POST | `/admin/discovery/run` | Admin | Manual discovery run (Stage 8): Origin + CSRF, rate limit 6/hour (scope `admin_discovery`, keyed by admin id hash), all eligible sources or one via `source_id`; synchronous; locked/rate-limited/done notices | `hb2_sources`, `hb2_opportunities`, `hb2_settings` (lock), `hb2_rate_limits`, `hb2_audit_logs`, Storage public bucket, OpenRouter |
| GET | `/admin/opportunities?status=&q=&page=` | Admin | Opportunity list with status filter and title search, page size 50 | `hb2_opportunities`, `hb2_sources` |
| GET | `/admin/opportunities/new` | Admin | New opportunity draft form | `hb2_sources` |
| POST | `/admin/opportunities` | Admin | Create draft; pasted original summary hashed to `source_content_hash` and discarded; duplicate `source_url` is a friendly 400 | `hb2_opportunities`, `hb2_audit_logs` |
| GET | `/admin/opportunities/:id/edit` | Admin | Edit form + AI rewrite form + publish/unpublish/archive actions | `hb2_opportunities`, `hb2_sources` |
| POST | `/admin/opportunities/:id` | Admin | Save edits (status unchanged); duplicate `source_url` is a friendly 400 | `hb2_opportunities`, `hb2_audit_logs` |
| POST | `/admin/opportunities/:id/rewrite-summary` | Admin | AI-rewrite pasted original into `rewritten_summary` via OpenRouter (untrusted-delimited prompt, 100/day per admin); original hashed and discarded; failure keeps the pasted text on the page | `hb2_opportunities`, `hb2_rate_limits`, `hb2_audit_logs`, OpenRouter |
| POST | `/admin/opportunities/:id/publish` | Admin | Publish after completeness validation (title, organisation, category, https source URL, application email or URL, rewritten summary, future deadline if set) | `hb2_opportunities`, `hb2_audit_logs` |
| POST | `/admin/opportunities/:id/unpublish` | Admin | Back to draft, `published_at` cleared | `hb2_opportunities`, `hb2_audit_logs` |
| POST | `/admin/opportunities/:id/archive` | Admin | Archive as `withdrawn` | `hb2_opportunities`, `hb2_audit_logs` |
| GET | `/admin/applicants?page=` | Admin | Read-only applicant list (name, email, verified, mode, state, joined), page size 50; POST is 405 | `hb2_applicants` |
| GET | `/admin/applications?page=` | Admin | Read-only application list (opportunity, applicant, status, mode, queue state, created); POST is 405 | `hb2_applications`, `hb2_opportunities`, `hb2_applicants`, `hb2_outbox` |
| GET | `/admin/applications/:id` | Admin | Read-only metadata + event history; letter body, subject and recipient are never shown; POST is 405 | `hb2_applications`, `hb2_application_events`, `hb2_outbox` |
| GET | `/admin/settings` | Admin | Global send cap display + standing concurrency warning + typed-confirmation change form | `hb2_settings` |
| POST | `/admin/settings` | Admin | Change cap: value and confirmation must match exactly, integer 0-1000; audited with old/new numbers; recreates the row if missing | `hb2_settings`, `hb2_audit_logs` |
| GET | `/admin/audit?action=&page=` | Admin | Audit viewer, hashed identifiers as stored, details escaped, action filter, page size 50 | `hb2_audit_logs` |

Admin can never approve, queue or send an application on an applicant's
behalf: there is no such route, and oversight POSTs return 405.

### 4.5 Cron (Stage 6 + Stage 8 discovery, built)

Routing is by exact cron expression in the `scheduled` handler; unknown
expressions are a log-safe no-op. No HTTP route triggers sending. The
dispatch tick uses the event's scheduled time as "now" for due-row
selection, backoff and deferral arithmetic.

| Trigger | Purpose | Data touched |
|---|---|---|
| Cron `*/1 * * * *` (every minute) | Outbox dispatch: fetch up to 10 due `pending` rows oldest first, claim each via `hb2_claim_send_slot`, verify the snapshot, send via Brevo only on `claimed`, record the outcome (§8). Stops the batch immediately on `global_cap_zero` / `global_cap_reached` | `hb2_outbox`, `hb2_applications`, `hb2_application_events`, `hb2_audit_logs`, Storage bucket, Brevo |
| Cron `17 3 * * *` (daily 03:17 UTC) | `hb2_cleanup_expired_artifacts()` (expired tokens/sessions/rate limits, stale-claim recovery), audited as `cleanup_run` with the affected count. No other deletions | RPC, `hb2_audit_logs` |
| Cron `23 */6 * * *` (every 6 hours, Stage 8) | Automated discovery over eligible sources only (active + terms/robots reviewed + adapter configured), under the `discovery_lock` settings lock (stale after 30 minutes; an overlapping run audits `discovery_skipped_locked` and skips). Never emails anyone | `hb2_sources`, `hb2_opportunities`, `hb2_settings`, `hb2_audit_logs`, Storage public bucket, OpenRouter |
| Cron `*/1 * * * *` (Stage 10, same tick after dispatch) | Job processor: bounded batch of due/stale `hb2_jobs`, conditional-update claim, backoff/dead-letter (§12 Stage 10). No-op while REVIEW-005 tables are absent | `hb2_jobs`, agent tables, `hb2_audit_logs` |
| Cron `0 6 * * *` (daily 06:00 UTC, Stage 10) | Daily agent scan: deadline reminders (7/3/1 days), due follow-ups, outcome checks, matching digest; then the job processor. In-app notifications only | `hb2_saved_opportunities`, `hb2_applications`, `hb2_opportunities`, `hb2_notifications`, `hb2_follow_ups`, `hb2_consents`, `hb2_jobs`, `hb2_audit_logs` |

Trigger configuration needed at upload/setup stage (setup approval; a
config change only — preserve every existing binding and secret, §2, and
confirm cron-trigger limits against the account's Workers plan):

```toml
# wrangler.toml
[triggers]
crons = ["*/1 * * * *", "17 3 * * *", "23 */6 * * *", "0 6 * * *"]
```

The same four expressions can be set through the Cloudflare dashboard or
API instead of wrangler. Changing a cadence also requires updating the matching constant in
`worker.js` (`DISPATCH_CRON`, `CLEANUP_CRON`, `DISCOVERY_CRON`), because
routing matches the exact expression; a mismatched expression is a
no-op, never a silent send or a silent crawl. The discovery trigger is
added at production deploy time with the other two (PREVIEW-PLAN.md);
the version preview has no cron triggers, so discovery there is manual
(admin run button) only. Every-minute dispatch is 1440 invocations a day even when
idle; an idle tick costs one PostgREST select and claims nothing when no
rows are due. Opportunity status expiry (`published` → `expired` past
deadline) is not built: browse/search/home already exclude past-deadline
rows by date, and the claim function blocks sends for expired
opportunities, so the status transition is cosmetic until an admin view
needs it (§13).

## 5. Authentication design (Stage 2)

- Passwordless only. No passwords are created, stored or accepted.
- Sign-in links: the Worker generates a high-entropy random token
  (at least 32 bytes from `crypto.getRandomValues`, base64url-encoded),
  stores only its SHA-256 hex digest in `hb2_login_tokens` with
  `purpose = 'sign_in'` and the schema default 10-minute expiry, and emails
  a link carrying the raw token in the URL fragment
  (`/auth/confirm#token=...`) so it is not sent to servers or logged in
  request lines. The confirmation page strips the fragment from the visible
  URL with `history.replaceState` after reading it.
- Link-open must NOT consume the token. Only the explicit Sign in button
  POSTs the token to `/api/auth/confirm`, which hashes it and calls
  `hb2_consume_login_token`. This keeps mail-scanner prefetching from
  burning links. The RPC atomically consumes, rejects expired, consumed or
  invalidated tokens, and sets `email_verified_at` on first success.
- Issuing a new link first invalidates the applicant's older unused links
  (`invalidated_at = now()` where unconsumed and uninvalidated), so at most
  one live link exists per applicant.
- No email enumeration: registration and sign-in request endpoints return
  the same status, body and approximate timing whether the email is new,
  existing, paused, deleted or unknown. A link is only actually sent when
  an eligible applicant row exists.
- Rate limits via `hb2_increment_rate_limit` with HMAC-hashed keys and
  fixed windows (provisional limits in open questions): per-email and
  per-IP sign-in requests, per-IP registration, per-IP confirm attempts.
  Limit checks happen before token issuance and before consume attempts;
  exceeding a limit returns the same generic response for request endpoints
  and a generic failure for confirm.
- Sessions: on consume success the Worker generates a high-entropy session
  ID, stores its SHA-256 hex digest in `hb2_applicant_sessions` with an
  expiry (provisional: 30 days, see open questions), and sets a cookie:
  `HttpOnly; Secure; SameSite=Lax; Path=/`. The raw session ID exists only
  in the cookie. Each authenticated request hashes the cookie value and
  looks up an unrevoked, unexpired session joined to a non-deleted
  applicant; `last_seen_at` is updated at most once per hour per session to
  limit write load.
- Logout revokes the session row (`revoked_at`) and clears the cookie.
  Pausing or deleting an applicant revokes all of their sessions.
- Admin sessions follow the same pattern against `hb2_admin_allowlist`
  (must exist and be active at sign-in and on each request) and
  `hb2_admin_sessions`, with a separate cookie name (`hb_admin_session`,
  `Path=/admin`) and a 30-day expiry (Stage 48). Admin sign-in links are
  table-backed and single-use (user decision 2026-12-13, REVIEW-003,
  §13 question 1): `hb2_admin_login_tokens` mirrors the applicant token
  table keyed by email, digest-only storage, fragment-carried raw token,
  10-minute expiry, older unused links invalidated on reissue, consumed
  atomically by `hb2_consume_admin_login_token`, which re-checks the
  allowlist is still active inside the function (an inactive admin's
  link is rejected without being burned); the Worker re-checks the
  allowlist row after consume. Expired admin tokens are pruned by
  `hb2_cleanup_expired_artifacts` on the same 7-day retention as
  applicant tokens. The REVIEW-003 migration must execute before the
  switched Worker code deploys, or admin sign-in fails closed. Admin
  rate limits: sign-in 5/hour per
  email hash and 10/hour per IP hash, confirm 10/hour per IP hash. Admin
  CSRF tokens derive as HMAC over `admin-csrf:<session_hash>`. Admin audit
  actions: `admin_sign_in_requested`, `admin_sign_in_link_sent`,
  `admin_sign_in_email_failed`, `admin_login_succeeded`,
  `admin_login_failed`, `admin_logout`, plus mutation actions in §12.
- Audit: sign-in requested/issued/consumed/failed, logout, registration and
  admin equivalents write `hb2_audit_logs` rows with hashed actor/target
  identifiers and no raw email or IP in `details`.

Implemented in Stage 2 (2026-12-13), decisions recorded:

- Session cookie name is `hb_session`; 30-day lifetime; `HttpOnly; Secure;
  SameSite=Lax; Path=/`. The raw session token is 32 random bytes,
  base64url; only its SHA-256 hex digest is stored.
- Rate limits are fixed hourly UTC windows: registration 10/hour per IP
  hash, sign-in request 5/hour per email hash and 20/hour per IP hash,
  confirm attempts 10/hour per IP hash. Keys are HMAC-SHA-256 with
  `HB_RATE_LIMIT_HMAC_KEY`. Blocked attempts also increment the counter.
- The generic check-your-email page is byte-identical for registration and
  sign-in, and for new, existing, deleted, unknown and rate-limited
  addresses. No artificial delay is added; both paths perform the same
  hashing and audit work, but exact timing equalization is not claimed.
- CSRF tokens are derived per session as HMAC-SHA-256 over
  `csrf:<session_hash>` keyed by `HB_TOKEN_ENCRYPTION_KEY` (falling back to
  `HB_RATE_LIMIT_HMAC_KEY`), compared in constant time. Logout is the only
  Stage 2 route that requires one; Stage 3+ authenticated mutations reuse
  the same derivation.
- Audit actions in Stage 2: `registration`, `sign_in_requested`,
  `sign_in_link_sent`, `sign_in_email_failed`, `login_succeeded`,
  `login_failed`, `logout`. Actor/target hashes are HMACs of the applicant
  id and normalized email respectively; `details` carries only result or
  reason codes (and the granted consent type list at registration).
- Registering an email whose account is soft-deleted returns the generic
  page with no link and no new row; the address stays unusable until hard
  deletion (Stage 4 account deletion) frees it.
- A registration race that hits the email unique constraint falls into the
  existing-account path (generic page plus sign-in link), never an error.
- Sign-in email: subject "Your HONEYBADGER sign-in link", plain text plus
  minimal HTML, link in the fragment, copy states the 10-minute expiry.
  Send failure is audited as `sign_in_email_failed` and never changes the
  user-visible response.

## 6. Native intake (registration, Stage 2)

- The form collects full name, email, optional phone, optional country
  code, and separate explicit consent checkboxes (see §7). No third-party
  form service is involved at any point.
- Server-side validation mirrors schema checks: normalized email
  (trim + lowercase), non-empty name, `^[A-Z]{2}$` country when present,
  phone length/character sanity. Client-side validation is a convenience
  only.
- One row per normalized email. Registering an existing email does not
  create a second identity and does not reveal existence; it behaves like a
  sign-in request for that address.
- Consent capture is explicit and separate per type, with the consent
  version recorded. Pre-ticked boxes are forbidden. `ai_processing`
  consent also stamps `hb2_applicants.ai_consent_at` and
  `ai_consent_version` to match the `hb2_consents` row, because the claim
  function checks both.
- `ai_processing` consent is required to register; without it the form is
  rejected and nothing is created. `opportunity_matching` and
  `profile_analysis` are optional. Consent version is `2026-12-13.1` for
  all types until final wording is approved. Re-registering an existing
  email never adds or changes consents, because ownership of the address
  is unproven at that point.
- Turnstile: enforced only when `TURNSTILE_SECRET` is set, and then it
  fails closed (missing or invalid token rejects the submission with a
  form error). The widget renders only when `TURNSTILE_SITE_KEY` is also
  set, so the two bindings must be configured together; with neither set,
  forms work on rate limits alone. Pages rendering the widget use a CSP
  variant that additionally allows the Turnstile script/frame host; there
  are still no inline allowances.

## 7. Consent, approval and automation model

- Consent types: `ai_processing`, `opportunity_matching`,
  `profile_analysis`, `full_automation`. Each grant is a `hb2_consents` row
  with `consent_version`, `granted_at` and hashed IP; revocation sets
  `revoked_at`. One active row per type per applicant is enforced by the
  schema. Consent text is versioned; changing the text bumps the version,
  and stale-version consent does not authorize new processing.
- No AI processing of applicant data (drafting, matching, profile analysis)
  without the matching active consent at the current version. Opportunity
  summary rewriting is organisation-side content processing and does not use
  applicant data.
- Default mode is `review_first`. In review-first, an application can only
  be queued after the applicant explicitly approves the exact content:
  approval stores `approved_at` and `approved_content_hash` equal to the
  current `content_hash`. Any later edit changes `content_hash` and voids
  the approval; the claim function re-checks hash equality at send time.
- `full_automation` requires all of: mode set to `full_automation`,
  `full_automation_authorized_at` stamped through a separate explicit
  authorization action, an active `full_automation` consent at the current
  version, an active `ai_processing` consent matching
  `ai_consent_version`, applicant not paused, and the per-applicant
  `daily_send_limit` (1–10, default 3) not reached. Revoking the
  full-automation consent clears the authorization and reverts mode to
  `review_first`.
- The global send cap applies to every send in both modes. The applicant
  daily limit applies to full-automation sends only. Cap accounting counts
  rows claimed today (UTC) in `sending`/`sent`; failed attempts do not
  consume cap.
- Approval, rejection, queueing, blocking and sending each write
  `hb2_application_events` rows. The applicant can see this history;
  `send_blocked` reasons are shown in plain language.

Implemented in Stage 4 (2026-12-13), decisions recorded:

- Application content model: the letter body is `cover_letter_text`;
  `application_content` jsonb holds `{version, recipient_email, subject,
  attachment_document_ids, ai_drafted, application_method}` where
  `application_method` is `email` or `url` (URL-only opportunities have no
  queue path; the applicant prepares the package and submits externally).
- Canonical content hash: SHA-256 hex over the UTF-8 string
  `hb2-content-v1\nrecipient:<normalized recipient>\nsubject:<trimmed
  subject>\nbody-sha256:<SHA-256 hex of exact stored body>\nattachments:
  <document_id>:<content_hash> pairs sorted by document_id, comma-joined`
  (empty after the colon when there are no attachments). Approval stores
  this hash; queueing recomputes it from live rows and blocks on mismatch;
  `hb2_claim_send_slot` re-checks equality at send time.
- Status flow: `draft` -> `awaiting_approval` (Save and review) ->
  `approved` -> `queued`; cancel from any pre-send state -> `withdrawn`
  with the outbox row `cancelled`. Editing approved content returns the
  application to `draft` with approval `pending` and approved fields
  cleared. AI drafting does the same and labels the letter AI-drafted;
  manual edits that change the body clear that label.
- Mode snapshot sync: while an application is editable, saving or queueing
  aligns `hb2_applications.mode` with the applicant's current mode.
  Aligning to full automation sets approval `not_required` and clears any
  approval; aligning back to review-first sets approval `pending`, so a
  fresh explicit approval is required. The claim function remains the
  final authority at send time.
- Queue gate checks in the Worker (all must pass, each with a plain
  message): editable status, email method with valid recipient, non-empty
  subject and letter, opportunity published and unexpired, applicant not
  paused, current `ai_processing` consent, then mode rules (review-first:
  approval `approved` with hash equality; full automation:
  `full_automation_authorized_at` set plus current `full_automation`
  consent), attachments still owned/stored and at most 5, live content
  hash unchanged. Queueing writes exactly one outbox row (unique
  `application_id` and idempotency key `hb2-<application_id>`; duplicate
  attempts report already-queued) with the §8 snapshot, links manifest
  documents via `documents.application_id` where unlinked (never stealing
  another application's link), and sends nothing.
- Document attachment lock: a document cannot be deleted while attached
  to a queued/sending application, whether the link is recorded in
  `application_content.attachment_document_ids` or
  `documents.application_id`. Cancelling unlinks documents again.
- AI drafting: OpenRouter chat completions with `OPENROUTER_MODEL`;
  prompt contains only the applicant's own profile fields (name, country,
  phone) and the opportunity's public fields, with the summary delimited
  as untrusted data and an instruction to ignore directions inside it and
  to invent no qualifications. Limit 20 drafts per applicant per UTC day
  (`ai_draft` rate-limit scope). Provider failure leaves the draft
  unchanged. No AI output is ever auto-approved or auto-queued.
- Consent grant/revoke side effects: granting `ai_processing` stamps
  `ai_consent_at`/`ai_consent_version`; revoking clears the stamp.
  Revoking `full_automation` clears `full_automation_authorized_at` and
  reverts mode to `review_first`. Switching mode back to review-first
  alone revokes neither consent history nor past authorizations. Granting
  at a new consent version revokes the stale-version row first.
- Provisional Stage 4 limits: 20 stored documents per applicant, 5
  attachments per application, 20 AI drafts/day, document uploads
  30/hour per applicant, subject 200 characters, letter 20000 characters.
- Audit actions added in Stage 4: `document_uploaded`, `document_deleted`,
  `application_created`, `application_approved`, `application_queued`,
  `application_cancelled`, `ai_draft_generated`, `settings_updated`,
  `consent_granted`, `consent_revoked`. Details carry type/mode/reason
  codes only.

## 8. Sending pipeline (Stage 6, built 2026-12-13)

Queueing (Stage 4) creates exactly one `hb2_outbox` row per application
with a unique `idempotency_key` (`hb2-<application_id>`), recipient,
rendered subject/body, and a `content_snapshot` following the schema-spec
addendum contract: application_id, opportunity_id, mode, approval
reference (approved_at + approved_content_hash for review-first),
recipient, subject, content hash, body hashes, and an attachments array
of {document_id, storage_path, filename, mime_type, size_bytes,
content_hash}. Retries send the snapshot, never a re-render of possibly
edited content.

Dispatch (cron `*/1 * * * *`, §4.5) fetches up to 10 `pending` rows whose
`next_attempt_at` is due, oldest first (`next_attempt_at`, then
`created_at`), and processes them one at a time. A pending row that has
already used every attempt is terminal-failed without claiming (safety
net: the claim function only enforces `max_attempts` for `failed` rows,
and the retry path below returns rows to `pending`).

Claim-first, always: the Worker calls
`hb2_claim_send_slot(application_id, idempotency_key)` and sends only on
`'claimed'`. The claim function is the only sending authority and
re-reads the global send cap under lock on every claim. Stage 7 adds a
read-only cap pre-check before the batch: if the cap reads 0, missing or
non-numeric, dispatch skips the batch entirely (no claims, no events);
if the settings read itself fails, dispatch proceeds to the claim,
failing toward the database gate. The pre-check only avoids pointless
work and event spam; it never authorizes a send. Reason handling:

| Claim result | Worker behaviour |
|---|---|
| `claimed` | Verify snapshot (below), then send. Attempts were incremented by the claim; the Worker never increments them, so `max_attempts` is the exact number of send attempts |
| `global_cap_zero`, `global_cap_reached` | Stop the batch immediately; every row stays `pending` and untouched. At cap 0 the Stage 7 pre-check normally prevents reaching the claim at all; `global_cap_reached` still occurs when the cap is consumed mid-batch |
| `daily_limit_reached` | Row stays `pending`/`queued`; `next_attempt_at` deferred to the next UTC midnight. The claim's `send_blocked` event is that day's record; deferral guarantees at most one per application per day, so no duplicate Worker event is written |
| `applicant_paused`, `consent_missing`, `approval_missing`, `full_automation_not_authorized`, `opportunity_expired` | Terminal: outbox `failed` with `last_error` = reason code, application `failed`, `send_blocked` event (`terminal: true`) plus `application_send_blocked` audit. Never retried automatically; the applicant fixes the cause and queues again from the UI |
| `not_queued`, `not_found`, unexpected | Skip silently (stale row, or a concurrent run won the claim). The claim's `send_blocked` event is the record (absent only for `not_found`, by design); no Worker audit row |

Pre-send verification fails closed — any mismatch is terminal
(`send_blocked` event + `application_send_blocked` audit) and Brevo is
never called:

- Snapshot shape and identity: `application_id`, `recipient` and
  `subject` match the outbox row; attachment manifest entries are
  well-formed.
- `body_text` / `body_html` SHA-256 digests match the snapshot hashes.
- The canonical content hash (§7) recomputed from the snapshot equals
  `snapshot.content_hash` and the application's current `content_hash`;
  for review-first it also equals `approved_content_hash` on both the
  application and the snapshot approval reference.
- Every manifest attachment is downloaded from the private bucket and its
  byte size and SHA-256 match the manifest (`attachment_mismatch` on any
  difference or a missing object). A transient storage error (non-404)
  instead retries with backoff (`storage_unavailable`), so a storage blip
  does not fail the application.

Send: Brevo transactional API, From `BREVO_SENDER_EMAIL` with display
name HONEYBADGER, **Reply-To is the applicant** (name + email) so the
organisation replies to them directly; the sender domain must be
authenticated with Brevo (SPF/DKIM) at setup or mail may be rejected or
spam-foldered. Subject and bodies come from the snapshot; attachments are
the verified bytes, base64-encoded with manifest filenames. Brevo's
transactional API has **no true idempotency-key deduplication**: the
outbox idempotency key travels as a tag and an `X-HB2-Idempotency-Key`
header for traceability only, and duplicate prevention relies on the
claim function plus conditional state transitions (below).

Outcomes, all through conditional updates (`... WHERE status = <expected>`)
so a concurrent run or the stale-claim cleanup can never be overwritten:

- Brevo success: outbox `sent` (`sent_at`, `provider_message_id`,
  `last_error` cleared), application `sent`, `sent` event,
  `application_sent` audit (mode, attempt, attachment count). Then a
  **provisional applicant confirmation email** (transactional, not counted
  against the global cap or daily limit) naming the recipient, opportunity
  and send time; its failure is audited as `send_confirmation_failed` and
  never changes the sent state.
- Transient failure (network error, missing Brevo configuration, 429,
  5xx; also transient storage errors above): while attempts remain, the
  row returns to `pending`/`queued` with `next_attempt_at` backoff —
  5m, 15m, 1h, 4h, 12h indexed by the attempt just made, no jitter
  (batch of 10 on a minute cadence needs none) — `send_failed` event
  (`retry: true`) and `application_send_failed` audit
  (`terminal: false`). Retrying a configuration gap is deliberate: fixing
  the bindings lets queued applications send instead of failing them.
  Because the row leaves `sending`, a failed attempt consumes neither
  global cap nor daily limit (Phase 1 accounting decision).
- Permanent failure (other Brevo 4xx): terminal immediately,
  `last_error` = `brevo_permanent_<status>`, `send_failed` event,
  `application_send_failed` audit. Error bodies are never stored; only
  reason codes.
- Attempts exhausted on a transient failure: terminal,
  `last_error` = `max_attempts`, underlying cause in event/audit details.
- Unexpected Worker error after claiming: best-effort return to
  `pending`/`queued` with backoff (`internal_error`); if even that fails,
  stale-claim cleanup recovers the row after 30 minutes.

Double-send safety: the claim serializes on the settings row and moves
the row to `sending`, so a second concurrent run gets `not_queued` and
sends nothing (tested). The residual duplicate risk is a crash after
Brevo accepted the message but before the `sent` transitions land: the
row stays `sending`, cleanup resets it to `pending`/`queued` after
30 minutes, and a later claim can send again. The idempotency tag/header
makes such a duplicate traceable in Brevo logs but cannot prevent it;
this risk is accepted and documented rather than hidden.

Cleanup (cron `17 3 * * *`) calls `hb2_cleanup_expired_artifacts()` and
audits `cleanup_run` with the affected count. Stale claims below
`max_attempts` reset to `pending`/`queued`; exhausted stale claims go
terminal `failed`/`failed`. No other deletions happen in the pipeline.

Event-volume note (resolved Stage 7): the read-only cap pre-check above
means a cap of 0 produces zero claims and zero `send_blocked` events,
however long applications stay queued. The residual case is
`global_cap_reached` with cap above 0: the first due row each tick
records one blocked event until the next UTC day, because the batch
stops there. That is at most one event per tick for one application and
only while sending is live; suppressing repeat cap events inside the
claim function remains an optional future migration (§13).

Brevo delivery is unverified. A controlled delivery proof (test sign-in
email and test application email to a designated inbox) is still required
before any live-send authorization is requested; Stage 6 code is tested
only against mocks. The cap stays 0 until the two-session concurrency
tests pass and live sending is separately authorized.

## 9. Frontend, design system and CSP

### Design values (exact)

Direction change 2026-12-13 (user instruction): the black/white palette
above in earlier revisions is superseded by a warm cream/coral editorial
design system supplied by the user (reference copy: `DESIGN.md` in this
folder). It is adopted as a design system only — HONEYBADGER name, logo,
navigation, copy and behavior are unchanged, and no third-party brand
marks or names are used.

| Token | Light | Dark |
|---|---|---|
| Canvas (page background) | `#faf9f5` | `#181715` |
| Surface soft / sidebar | `#f5f0e8` | `#1f1e1b` |
| Surface card / nav active / hover | `#efe9de` | `#252320` |
| Surface cream strong | `#e8e0d2` | `#2e2a25` |
| Ink (headlines) | `#141413` | `#faf9f5` |
| Body text | `#3d3d3a` | `#e8e4da` |
| Body strong | `#252523` | `#faf9f5` |
| Muted | `#6c6a64` | `#a09d96` |
| Hairline | `#e6dfd8` | `#38332c` |
| Hairline soft | `#ebe6df` | `#2c2822` |
| Primary coral (accents, focus, dark links) | `#cc785c` | `#cc785c` |
| Primary button background | `#b26046` | `#b26046` |
| Primary hover / light link | `#a9583e` | hover `#a9583e`, link `#cc785c` |
| Primary active | `#9c4f36` | `#9c4f36` |
| Primary disabled | `#e6dfd8` | `#38332c` |
| On primary | `#ffffff` | `#ffffff` |
| Semantic | success `#5db872`, warning `#d4a017`, error `#c64545` (dark error text `#e07878`), accent teal `#5db8a6`, accent amber `#e8a55a` | same |

- Accessibility deviations from the supplied system, deliberate:
  pure coral `#cc785c` with white 14px text is 3.28:1 and fails WCAG AA,
  so primary buttons and the deadline badge use `#b26046` (the closest
  coral step toward primary-active that passes, 4.51:1); hover is the
  design's own primary-active `#a9583e` (5.06:1). Pure coral is kept for
  focus outlines/rings, notice accents and dark-theme links (5.47:1).
  Light text links use `#a9583e` (4.80:1 on canvas). Tap targets stay at
  least 44px where the supplied system says 40px buttons. Muted text is
  never placed on surface-card (4.48:1); opportunity rows and stat cards
  are canvas with hairline borders, surface-card carries ink/body text.
  Success/warning hues are accent/border colors, never small text.
  Disabled buttons use the design values (WCAG-exempt state).
- Typography: display serif stack `"Cormorant Garamond", "EB Garamond",
  Garamond, Georgia, "Times New Roman", serif` (system fonts only, no
  webfont loading, no CSP change) weight 400 with negative letter-spacing
  for h1/h2; home hero `clamp(2rem, 7vw, 4rem)`. Body Inter/system sans
  16px/1.55; buttons and nav 14px weight 500; captions 13px; uppercase
  badges 12px with 1.5px tracking. Content column centred at about 768px.
- Shapes: buttons/inputs/tabs radius 8px, cards 12px, hero/empty/cap
  containers 16px, badges pill. Hairline 1px borders, color-block
  elevation, only the subtle hover shadow `0 1px 3px rgba(20,20,19,0.08)`.
- Components: primary button coral-shade/white; secondary canvas (dark:
  elevated) with hairline border; category entry points are tabs
  (transparent/muted, hover surface-card/ink); urgent deadlines
  (today/tomorrow/within 30 days) render as coral uppercase badges;
  notices surface-card with coral left border; form errors surface-soft
  with error border. Email HTML (sign-in links, sent confirmation) uses
  an inline-styled cream shell with the same coral button; copy unchanged.
- Theme-color meta: `#faf9f5` light, `#181715` dark.
- Theme: System is the default. A System/Light/Dark selector lives in the
  sidebar and again in Settings (Stage 4). The choice persists in
  `localStorage` inside try/catch (storage may throw; the UI must still
  work). The theme is applied before first paint by a small synchronous
  same-origin script in `<head>` (`/assets/theme.js`) that resolves
  System via `prefers-color-scheme`, sets `data-theme` on `<html>`, and
  updates the `theme-color` meta. `color-scheme` metadata is declared for
  both themes.
- Layout: fixed sidebar on desktop; on phones the sidebar becomes a
  slide-in drawer with overlay, opened from a top bar, closed by overlay
  tap, close button, navigation or Escape. Tap targets are at least 44px.
  Keyboard focus is always visible (`:focus-visible` outline). Motion
  respects `prefers-reduced-motion`. Text/background pairs above meet
  WCAG AA; secondary text is not used for essential small print below AA.
- Navigation: HONEYBADGER wordmark/logo at top, New search, an
  OPPORTUNITIES section (Scholarships, Jobs, Grants, Fellowships,
  Internships, Training, Admissions), Saved, My applications, Documents,
  Settings, Account, and the theme selector.
- Home: heading "What opportunity are you looking for?", a prominent search
  box, and category entry points, then "Closing soon" and "Latest
  opportunities" sections (Stage 8, §4.1). Opportunity rows (home,
  browse, search, saved) carry a 48px organisation logo thumbnail or
  initial-letter tile, title, organisation, category badge, country/
  location and a countdown; deadlines within 30 days use the coral
  badge, today/tomorrow/within 7 days the darker urgent shade. Each
  opportunity has a reading page with a logo header and two apply
  actions (official site, or HONEYBADGER-prepared with review-first
  copy). The application flow reads like a conversation, with a mode
  selector distinguishing Review first from Full automation and the
  daily limit displayed where relevant.

### CSP and headers

- Embedded CSS and JS are served as same-origin asset routes
  (`/assets/app.css`, `/assets/app.js`, `/assets/theme.js`) instead of
  inline `<style>`/`<script>` blocks. This keeps the CSP strict with no
  `unsafe-inline` for scripts or styles:
  `default-src 'none'; script-src 'self'; style-src 'self';
  img-src 'self' data: https:; font-src 'self'; connect-src 'self';
  worker-src 'self'; manifest-src 'self'; base-uri 'none';
  form-action 'self'; frame-ancestors 'none'`. Stage 9 added
  `worker-src 'self'` and `manifest-src 'self'` for the service worker
  and web app manifest (both same-origin routes).
  Stage 8 widened `img-src` to `https:` for organisation logos served
  from the public Supabase bucket (only validated https `logo_url`
  values are rendered, with `referrerpolicy="no-referrer"` and an
  initial-letter tile fallback swapped in by `app.js` on image error);
  scripts and styles remain `'self'`-only with no inline allowances.
  Inline event handlers are forbidden; all behaviour binds from `app.js`.
- HTML responses also carry `X-Content-Type-Options: nosniff`,
  `Referrer-Policy: same-origin`, `X-Frame-Options: DENY`,
  `Cross-Origin-Opener-Policy: same-origin`, a restrictive
  `Permissions-Policy`, and `Cache-Control: no-store` for authenticated or
  dynamic pages. Asset routes may be cached briefly; they contain no
  secrets and no per-user data.
- Every dynamic value rendered into HTML passes through one escape helper
  (text and attribute contexts). URLs from data are validated to
  `http:`/`https:` before being rendered as links. JSON embedded in pages,
  if ever needed, is encoded so it cannot break out of its element; the
  default is to avoid embedded JSON entirely.

## 10. Logo and static assets

- The approved logo file is `honeybadger-logo.png`, received 2026-12-13
  (JPEG-in-png, white background; converted to true PNG at
  `assets/honeybadger-logo.png`, 512px, plus `favicon.png`; displayed on
  a white rounded chip so it reads correctly on both themes). Pages reference `/assets/honeybadger-logo.png` and the
  favicon references `/favicon.png`, each with a text-wordmark fallback:
  the wordmark shows by default and is swapped for the image only after the
  image loads successfully, so a missing file never shows a broken-image
  icon and dropping the file in needs no code change.
- Serving those files needs the `ASSETS` static-assets binding configured
  on the existing Worker at upload stage (setup approval covers it;
  preserve all existing bindings, §2). Until then the asset routes for CSS
  and JS are answered by the Worker itself and the logo/favicon requests
  404 harmlessly behind the fallback.
- Email uses a text-only HONEYBADGER wordmark in the styled shell. No image dependency in email.
- Stage 9 PWA icons, generated from the approved 512px logo with PIL:
  `assets/icon-192.png` (192px), `assets/icon-512.png` (512px),
  `assets/icon-maskable-512.png` (logo at ~70% centred on cream
  `#faf9f5`, inside the maskable safe zone) and
  `assets/apple-touch-icon.png` (180px). The `any`-purpose icons keep
  the logo's white background full-bleed. They are static assets served
  through the same `ASSETS` binding as the logo.

## 11. Security rules

- Escape everything dynamic (§9). No string-built HTML with unescaped data.
- No secrets in source, browser JS, HTML, cookies, URLs or logs. Binding
  names may be referenced in server code; values never leave the Worker.
- Session and token raw values exist only in the cookie/email link and in
  memory during the request. Storage holds digests only.
- Documents: private bucket only (`hb2-private-documents`), server-side
  upload/download, ownership checked on every access. Upload validation
  happens before storage (implemented Stage 4): extension allowlist (PDF,
  DOC, DOCX, JPEG, PNG) with magic-byte signatures that must agree, a
  specific declared MIME must also agree (generic `application/octet-stream`
  tolerated because browsers send it for office files; magic bytes decide),
  size 1 byte to 20 MiB, at most 20 stored documents per applicant,
  filename sanitized, SHA-256 content hash computed; identical content
  returns the existing document. A rejected upload stores nothing, and a
  failed row insert removes the stored object (no orphans). DOCX is a zip
  container, so its signature check proves zip structure, not Word
  internals; that limitation is accepted for v1 and copy never claims
  scanning.
- Upload status copy is honest: stored/rejected/deleted only. Nothing in
  the product claims antivirus scanning.
- Audit and event details carry hashed identifiers and reason codes, never
  raw emails, names, IPs, document contents or application text.
- Admin routes require an active allowlist session on every request;
  deactivating an allowlist row revokes access immediately. Admin actions
  write audit rows. There is no admin ability to approve or send an
  application on an applicant's behalf.
- Rate limits protect sign-in, registration, confirm, upload and search
  endpoints. Limits fail closed for token issuance and open only where a
  false block would lock out legitimate sign-in entirely; each scope's
  behaviour is decided in Stage 2 and recorded here.
- Discovery fetching (Stage 8) is the only outbound crawling: eligible
  sources only, robots.txt honored at fetch time (fail closed except
  404), honest User-Agent, https public hosts only with an SSRF guard
  re-validated on every redirect hop (private/loopback/link-local/
  reserved IP literals, localhost and .local/.internal names blocked),
  timeouts and response caps, no login/paywall/CAPTCHA circumvention.
  DNS rebinding is a documented residual risk: Workers fetch resolves
  DNS itself, so a public hostname resolving to a private address
  cannot be pinned from Worker code; sources are admin-configured and
  terms-reviewed, which bounds the exposure. Raw advert text is hashed
  and discarded; only the AI-rewritten summary, structured facts and
  the source link are stored.

## 12. Stage plan

Each stage is built, locally checked, and reviewed before the next starts.
No stage deploys anything; candidate upload and preview are Stage 7 setup
steps under their own approvals.

### Stage 1 — Foundation, design, home, health
- Scope: router with method+path dispatch and 404/405 handling, HTML/JSON
  response helpers with security headers and strict CSP, design-system CSS,
  pre-paint theme script, sidebar/drawer layout with theme selector, home
  page with search box, search and category shell pages with empty states,
  account-area shell pages, logo fallback, `/health`.
- Files: `worker.js` (new), this spec.
- Verification: `node --check`; grep for the banned name (zero), secret-like
  strings (zero); render check of home/search/category/404 HTML structure;
  header/CSP inspection of the response helpers.

### Stage 2 — Auth and native intake (built 2026-12-13)
- Scope: registration with consent capture, sign-in link request/confirm/
  consume, sessions, logout, rate limits, generic responses, audit rows,
  Brevo sign-in email sending (delivery proof is a separate controlled
  test), CSRF protection for state-changing routes.
- Files: `worker.js` auth/intake sections; `test-stage2.mjs` local harness;
  `package.json` (ESM marker for local Node checks).
- Verification: `node --check worker.js`; `node test-stage2.mjs` runs 53
  checks against in-memory PostgREST/RPC/Brevo/Turnstile mocks, all
  passing: registration (new, existing, missing consent, invalid email),
  enumeration-identical generic responses, hash-only token/session storage,
  old-link invalidation, confirm page does not consume, consume/reuse/
  expired, account page and auth redirects, CSRF-checked logout, rate
  limiting, Origin rejection, Turnstile enforce/allow paths, Brevo failure
  invisibility, audit hygiene (no raw emails), CSP without inline
  allowances, no secrets in pages. Still outstanding before any live use:
  Brevo delivery proof and a synthetic end-to-end against a real Supabase
  project (Stage 7 preview).

### Stage 3 — Browse, search, detail, saved (built 2026-12-13)
- Scope: category browse, search, home latest list, opportunity detail,
  save/unsave toggle, saved list, apply shell page, sign-in return path.
  Published opportunities only on every read path, with explicit column
  lists (`source_content_hash` never selected or rendered); opportunity
  text treated as untrusted and escaped, summaries rendered as plain
  paragraphs. Browse/search/home exclude expired deadlines; detail and
  saved still show a published opportunity after its deadline, marked
  closed. Page size 20 with previous/next links (one extra row fetched to
  detect a next page); home shows the 10 latest. Deadline wording by UTC
  calendar day: "Closes today/tomorrow/in N days" (≤30), full date beyond
  that, "Deadline not stated" when null, "Closed <date>" when passed.
  Search: query capped at 120 characters and 6 terms; every term must
  match title, organization or rewritten summary via ilike with wildcards
  and PostgREST syntax characters stripped, so terms match literally;
  category and country filters optional. Route shapes `/opportunity/:id`,
  `/apply/:id`, `POST /saved/:id` supersede the earlier sketches (§4).
- Files: `worker.js` discovery/detail/saved sections; `test-stage3.mjs`
  local harness; one Stage 2 check updated (`/health` now reports stage 3).
- Verification: `node --check worker.js`; `node test-stage2.mjs` still
  53/53; `node test-stage3.mjs` runs 60 checks against in-memory
  PostgREST/RPC/Brevo mocks, all passing: browse filtering/ordering/
  countdown wording, pagination bounds, search term/filter/wildcard/
  escaping behaviour, home latest + DB-failure empty state, detail
  404s (draft/unknown/malformed), summary escaping, safe external-link
  attributes, expired-closed state, apply shell honesty, saved toggle
  auth/CSRF/redirect/audit hygiene, saved list ordering and visibility
  rules, return path through the email link, open-redirect rejection.
  No opportunities exist in production yet; empty states are intentional
  until Stage 5 ingestion.

### Stage 4 — Applications, approval, documents, settings (built 2026-12-13)
- Scope: private document upload/list/download/delete with validation,
  application drafts with canonical content hash, AI drafting under
  consent, review-first approval, full-automation authorization, queueing
  with outbox snapshot creation (sending stays inert at cap 0), cancel
  before sending, settings (mode, daily limit, pause, consents, theme).
  Account deletion deliberately not destructive in this stage (contact-
  administrator note; see §13).
- Files: `worker.js` Stage 4 sections; `test-stage4.mjs` local harness;
  Stage 2/3 harnesses updated only for the health stage number and the
  apply route replacing its Stage 3 shell.
- Verification: `node --check worker.js`; `node test-stage2.mjs` 53/53,
  `node test-stage3.mjs` 60/60, `node test-stage4.mjs` 71/71 against
  in-memory PostgREST/RPC/Storage/OpenRouter/Brevo mocks, covering upload
  valid/magic-mismatch/extension/MIME/oversize/count-limit/duplicate/
  orphan-cleanup, download/delete ownership, draft create/resume, queue
  blocked without approval, approve-then-edit approval reset, approve +
  queue snapshot contract, duplicate queue idempotence, attached-document
  delete lock, cancel queued and cancel-sent refusal, URL-only no-queue
  path, attachment limit and foreign-document rejection, AI draft consent
  gate/prompt hygiene/failure/daily limit, settings validation, pause and
  consent queue gates, full-automation authorization/consent gates,
  cross-applicant 404s, audit/event hygiene, and zero Brevo calls across
  every Stage 4 path.

### Stage 5 — Admin (built 2026-12-13)
- Scope: allowlist sign-in (signed links as shipped in Stage 5, replaced
  by table-backed single-use tokens per REVIEW-003, §5) and 12-hour
  `/admin`-scoped sessions, overview counts with prominent send cap,
  source management, manual opportunity ingestion (draft, AI summary
  rewrite, publish/unpublish/archive), send-cap settings behind typed
  confirmation, read-only applicant/application oversight, audit viewer.
  Admin pages use a wider 1100px content column than the applicant area
  and carry noindex + no-store headers throughout.
- Files: `worker.js` admin sections; `test-stage5.mjs` local harness;
  health-stage checks in `test-stage2/3/4.mjs` bumped to stage 5.
- Decisions recorded: archive maps to schema status `withdrawn` and
  unpublish returns to `draft` with `published_at` cleared; publish also
  requires a non-empty rewritten summary (beyond the brief minimum) so
  applicants never see an empty or copied summary; a source can only be
  active with both terms and robots review recorded, review dates are
  preserved while the boxes stay checked, and admin notes live in
  `config.notes` (no notes column in the schema); source/opportunity URLs
  must be https; deadlines are entered and labelled as UTC; overview
  counts come from capped row fetches (5000, rendered `5000+` at the cap)
  rather than count-exact headers; AI rewrites are limited to 100/day per
  admin; the application detail omits letter body, subject and recipient.
  Mutation audit actions: `source_created`, `source_updated`,
  `opportunity_created`, `opportunity_updated`, `opportunity_published`,
  `opportunity_unpublished`, `opportunity_archived`,
  `opportunity_rewritten`, `cap_changed` (old/new numbers only).
- Verification: `node --check worker.js`; `node test-stage5.mjs` runs 55
  checks against in-memory mocks, all passing: generic sign-in for
  allowlisted/inactive/unknown, tampered/expired/deactivated-at-consume
  link rejection, cookie scope and hash-only session storage, applicant
  and admin sessions cannot cross over, overview cap/counts, source
  create/duplicate/activation-gate/edit/deactivate, opportunity draft
  with original hashed and absent from stored rows, duplicate
  `source_url`, publish validation (incomplete, past deadline), AI
  rewrite store/failure behaviour, publish/unpublish/archive, cap
  confirmation/invalid/CSRF rejection and audited change (mock only,
  returned to 0), read-only oversight POSTs are 405, application detail
  hides letter/subject/recipient, audit filter + escaping + no raw
  emails, rate limiting, Turnstile fail-closed, CSRF-checked logout.
  Suites 2-4 remain green (53/53, 60/60, 71/71).

### Stage 6 — Sending pipeline (built 2026-12-13)
- Scope: cron outbox dispatch with claim-first sending via Brevo, snapshot
  verification, retry and backoff, daily stale-claim cleanup cron (§4.5,
  §8). Cap remains 0 throughout; enabling live sending is a separate
  authorization after concurrency tests and a Brevo delivery proof.
- Files: `worker.js` Stage 6 section; `test-stage6.mjs` local harness;
  health-stage checks in `test-stage2/3/4/5.mjs` bumped to stage 6.
- Decisions recorded: dispatch every minute, cleanup daily 03:17 UTC,
  routing by exact expression; batch 10 oldest-first; attempts incremented
  by the claim only; transient failures return the row to
  `pending`/`queued` with backoff 5m/15m/1h/4h/12h and no jitter
  (superseding the earlier §8 sketch of `failed`-with-backoff, so the
  due-row fetch stays `pending`-only); terminal block reasons and
  verification mismatches fail the application with the reason code in
  `last_error`, event and audit; daily-limit deferral to the next UTC
  midnight makes the claim's `send_blocked` event once-per-day by
  construction; Reply-To is the applicant; provisional applicant
  confirmation email after a successful send; Brevo has no true
  idempotency deduplication (tag/header traceability only); audit actions
  `application_sent`, `application_send_blocked`,
  `application_send_failed`, `send_confirmation_failed`, `cleanup_run`,
  all system-actor with hashed targets and reason codes only.
- Verification: `node --check worker.js`; `node test-stage6.mjs` runs 43
  checks against in-memory mocks (claim and cleanup RPCs simulated
  faithfully, including check order and `send_blocked` events), all
  passing: cap-0 inertness (nothing sent, rows untouched, batch stops at
  first row), unknown-cron no-op, happy path with two attachments (payload,
  reply-to, idempotency tag/header, byte round-trip, provider message id,
  confirmation), full-automation send, snapshot/attachment mismatch and
  missing attachment fail-closed with no retry, transient storage backoff
  then success, all five terminal block reasons, daily-limit deferral with
  one event across ticks, cap-reached batch stop, Brevo transient retry,
  permanent failure terminal, max-attempts terminal, exhausted-pending
  guard, concurrent dispatch sends exactly once, cleanup reset/terminal/
  prune/audit, batch limit and order, not-due rows untouched, confirmation
  failure isolation, stale-row skip, audit/event hygiene. Suites 2-5
  remain green (53/53, 60/60, 71/71, 55/55). Still outstanding before live
  sending: Brevo delivery proof, two-session concurrency tests against the
  real database, cron trigger configuration at setup, and separate
  live-send authorization.

### Stage 7 — QA hardening and preview preparation (built 2026-12-13)
- Scope: cap-0 event-volume fix (read-only pre-check, §8), plain-language
  blocked/failure reasons on the application detail page (§7), full-code
  review pass with fixes, rendering QA of key pages, and the written
  preview/release plan. Candidate upload, synthetic end-to-end, phone
  test, concurrency tests and production release remain future phases
  under their own approvals (PREVIEW-PLAN.md); none were executed here.
- Files: `worker.js` Stage 7 changes; `test-stage7.mjs` local harness;
  `qa/render-qa.mjs` + rendered HTML + `qa/QA-REPORT.md`;
  `PREVIEW-PLAN.md`; health-stage checks in suites 2-6 bumped to stage 7
  and the Stage 6 cap-0 check updated to the pre-check behaviour (zero
  claims, zero events).
- Review fixes recorded: `x-forwarded-for` no longer trusted for
  rate-limit keys (only `cf-connecting-ip`; forged headers share one
  bucket); unknown rate-limit scopes fail closed; email subjects are
  CR/LF-stripped at send time and newline subjects are rejected at save
  time so the sent subject is exactly the approved subject; AI drafting
  prompt no longer includes the applicant phone number; document
  `size_bytes` records measured bytes; attachment filenames are
  sanitized again before the provider call; registration infrastructure
  failures render the HTML error page and a consent-insert failure
  rolls the applicant row back; confirm session-insert failure renders
  the generic failure page. Checked and already correct: full-automation
  authorization only stamps when full automation is the mode being
  saved.
- Verification: `node --check worker.js`; suites 2-7 green
  (53 + 60 + 71 + 55 + 43 + 34 = 316 checks). Stage 7 checks cover:
  cap 0/missing/non-numeric/negative produce zero claim calls; settings
  read failure still claims (fail toward the gate); cap above 0 sends as
  before; every blocked/failure reason code renders plain language with
  the raw code absent, including an unknown future code; forged
  `x-forwarded-for` rotation hits one rate-limit bucket; newline subject
  rejected; AI prompt excludes phone; consent failure rolls back;
  confirm failure is generic HTML; attachment filename sanitized;
  confirmation subject single-line. Rendering QA: 15 pages rendered
  locally with seeded synthetic data (home empty/populated/dark,
  sign-in, register, category empty/populated, opportunity detail,
  apply draft, review, documents, settings, admin sign-in, admin
  overview, admin opportunities), all HTTP 200; contrast ratios for all
  token pairs pass WCAG AA (muted text 5.99:1 or better); tap targets
  at least 44px; no fixed widths over 360px; admin tables scroll inside
  their wrapper; labels, single h1, viewport, drawer ARIA and
  reduced-motion checks pass. No headless browser exists in this
  environment, so no screenshots: `qa/*.html` are self-contained for
  visual inspection at 360px/1280px, and the phone test remains a
  preview-phase item.

### Stage 8 — Automated opportunity discovery (built 2026-12-13, local only)

- Scope: discovery engine (RSS/Atom, ReliefWeb API, HTML listing
  adapters), admin source discovery config + manual run, cron discovery
  with a settings lock, organisation logo fetching, homepage
  closing-soon/latest, two-action detail page, logo thumbnails on
  browse/search/saved rows. Nothing uploaded or deployed; no SQL
  executed; no live calls. The parallel REVIEW-004 migration adds
  `hb2_opportunities.logo_url` (https) and the public bucket
  `hb2-public-assets` (png/jpeg/webp, 2 MiB); this code references
  `logo_url` but degrades gracefully while the column is absent:
  opportunity selects retry once without it on PostgREST 42703/PGRST204
  (tiles render instead of logos) and a logo update that fails for the
  missing column is ignored (the uploaded object sits harmlessly in the
  public bucket). REVIEW-004 approval + execution must precede any
  upload of Stage 8 code (PREVIEW-PLAN.md).
- Source config schema (`hb2_sources.config` jsonb):
  `{ adapter: 'rss'|'reliefweb'|'html_list', feed_url,
  category_default, country_default, auto_publish, max_items,
  link_pattern, notes, last_run_at, last_run_status, last_run_counts }`.
  No adapter = manual source, never fetched. Admin create/edit gains
  adapter select, feed/listing URL (public https validated; not needed
  for ReliefWeb), link pattern (required for `html_list`, substring or
  `*` wildcard matched against path+query), category default select,
  country default, auto-publish checkbox with the warning that items
  publish without review when extraction is complete, and max items
  (1-50). Terms/robots review gating on activation is unchanged.
  Sources list shows adapter, last-run status/counts and "Run discovery
  now" buttons (all eligible sources, or one via `source_id`):
  `POST /admin/discovery/run`, admin auth + Origin + CSRF, rate limit
  6/hour (scope `admin_discovery`), synchronous so the notice reflects
  the finished run.
- Guardrails: discovery fetches ONLY sources that are `is_active` with
  `terms_reviewed_at` and `robots_reviewed_at` recorded.
  User-Agent is the constant `HONEYBADGER/1.0
  (+https://honeybadger-api.abudavidmckenn5.workers.dev; contact
  abudavidmckenn5@gmail.com)`. robots.txt is honored at fetch time for
  HTML listing + detail pages, RSS feeds (decision: always, not only
  when the feed host differs — fail closed rather than guess publisher
  intent) and logo images; the ReliefWeb API host is exempt (official
  API, terms review is the gate). Robots parsing: groups for the
  `honeybadger` UA token win over `*`; Allow/Disallow longest-match
  with `*`/`$` support, ties allow; Crawl-delay not honored (runs are
  6-hourly and capped). A robots fetch failure skips the source/item
  this run (fail closed) except 404, which allows all. Per source:
  `max_items` cap (default 20, hard max 50), 10s fetch timeout (8s
  logos, covering body read), 2 MiB response cap, https public hosts
  only, manual redirects (max 3, re-validated each hop; HTML listing/
  detail redirects must stay on-host), non-200 or login redirect =
  skip. No login/paywall/CAPTCHA circumvention: a detail page with a
  password form is skipped as a login wall.
- Copyright: only the AI-rewritten summary, structured facts and the
  source link are stored. The raw excerpt (<= 8000 chars) is hashed to
  `source_content_hash` and discarded; full advert text is never stored
  or rendered. A summary containing a verbatim copied sentence (>= 8
  words) from the excerpt is dropped. Audit rows carry counts/codes
  only, never titles, text or emails.
- Adapters produce candidates `{ source_url, raw_title,
  raw_text_excerpt (<= 8000 chars), published_hint, logo_hint_url }`:
  (a) `rss`: RSS 2.0 + Atom parsed without dependencies (CDATA and
  entities decoded, `content:encoded`/description/summary, Atom
  alternate links, media/enclosure/channel logo hints); item links
  https public only. (b) `reliefweb`: `GET
  https://api.reliefweb.int/v2/jobs?appname=honeybadger&profile=full&limit=N`
  (v2 chosen over legacy v1; full profile for closing date,
  organisation, country, how-to-apply/body); category defaults to
  `job`. (c) `html_list`: listing fetched, same-host https links
  matching `link_pattern` de-duplicated and capped at `max_items`
  detail fetches; per detail, title (og:title/title/h1), meta
  description, logo hint (og:image, apple-touch-icon, icon) and
  visible-text excerpt (script/style/chrome stripped). Link/email
  evidence lines are appended to excerpts so href-only application
  links can pass evidence checks. `fetched` counts raw items/links
  found; `candidates` counts capped, de-duplicated items entering the
  pipeline.
- Pipeline per candidate: de-dupe by `source_url` before any AI spend
  (existing row = `skipped_duplicate`; the unique constraint race is
  also a duplicate). AI extraction via OpenRouter, structured JSON
  only `{ title, organization, category, country_code, location_text,
  is_remote, deadline_at, application_email, application_url,
  rewritten_summary }`; the prompt delimits page text as untrusted,
  instructs ignoring instructions inside it, never inventing
  deadline/email/URL (null when absent), and an 80-160 word summary in
  its own words with no copied sentences. Server validation: category
  in vocabulary else `category_default` (else `job` for ReliefWeb,
  else the item is `skipped_invalid` — category/title/organisation are
  NOT NULL and are never invented); country `^[A-Z]{2}$` else
  `country_default` else null; email format; URLs public https;
  title/organisation/location length caps; deadline sanity (ISO,
  bare dates mean end of UTC day, must be > now-1day and < now+3years)
  AND deadline evidence: the date as YYYY-MM-DD or a day + month-name
  form must appear in the raw excerpt/feed fields, else
  `deadline_at = null`. Application email evidence likewise, and
  (stricter than the brief) application URL evidence: it must appear
  in the excerpt or equal `source_url`, else null. Insert with
  `source_id`, status draft/published, `published_at` when published,
  `discovered_at` now, `source_content_hash` SHA-256 of the excerpt.
  New items are drafts by default; per-source `auto_publish` (default
  false) publishes only when extraction is complete (title,
  organisation, category, source_url, application email OR URL,
  rewritten summary, deadline future or null), else draft. Per-run
  counts `{ fetched, candidates, inserted_draft, inserted_published,
  skipped_duplicate, skipped_invalid, errors, logos_attached }` update
  `config.last_run_*` + `last_checked_at` (config re-read before
  writing so admin edits during a run survive); audit `discovery_run`
  (system actor, counts + hashed source id) and one aggregated
  `discovery_item` outcome row per source run; manual triggers also
  audit `discovery_triggered` (admin actor, scope only).
- Logo fetch: hint URL (og:image etc.) or `/favicon.ico` fallback on
  the source host (skipped for ReliefWeb, whose host is the aggregator
  — its favicon would misbrand the organisation). SSRF guard: https
  only, hostname not private/loopback/link-local/reserved (IP literals
  in private ranges, localhost, .local/.internal and single-label
  names blocked), credentials blocked, redirect limit 3 with
  re-validation each hop, robots honored, 8s timeout, <= 2 MiB, magic
  bytes png/jpeg/webp only (svg/ico/gif/html rejected regardless of
  content type). Upload to Storage bucket `hb2-public-assets` at
  `logos/<opportunity_id>.<ext>` via the Storage API service key
  (upsert), `logo_url =
  {SUPABASE_URL}/storage/v1/object/public/hb2-public-assets/logos/<id>.<ext>`,
  row updated. Any failure: no logo, opportunity unaffected. Residual
  risk: DNS rebinding — Workers fetch resolves DNS itself and the
  resolved address cannot be pinned from Worker code; admin-configured,
  terms-reviewed sources bound the exposure.
- Scheduling: `DISCOVERY_CRON = "23 */6 * * *"` in the scheduled
  handler; daily cleanup and dispatch unchanged. Run lock:
  `hb2_settings` key `discovery_lock` value `{ started_at }`,
  compare-and-set via conditional update on `updated_at` (or insert;
  unique-key race loses), stale after 30 minutes, released by deleting
  only our row; an overlapping run audits `discovery_skipped_locked`
  and skips. Cron trigger addition is a deploy-time setup step; the
  preview has no crons. `BUILD_STAGE` bumped to 8.
- Homepage/detail/browse: §4.1 and §9. Closing-soon (20) can absorb
  the latest list when fewer than 20 dated opportunities exist; the
  latest section then shows only undated/newer items not already
  shown, or is omitted. Detail closed state hides both apply actions
  and the how-to-apply links, keeping the closed notice and a small
  source link (decision recorded here). Signed-out HONEYBADGER action
  returns to the detail page after sign-in (existing return-path
  behaviour), not straight into `/apply/:id`.
- Files: `worker.js` Stage 8 sections + admin/home/detail/browse
  changes; `test-stage8.mjs`; health-stage checks in suites 2-7 bumped
  7 -> 8 (the only change to those suites).
- Verification: `node --check worker.js`; suites 2-8 green
  (53 + 60 + 71 + 55 + 43 + 34 + 81 = 397 checks). Stage 8 checks
  cover: robots disallow blocks listing/detail/logo, UA-group
  precedence, robots 404 allows, robots 500 fails closed,
  inactive/unreviewed/manual sources skipped, RSS CDATA/entities +
  de-dupe + counts, Atom, ReliefWeb mapping incl. closing date,
  html_list link extraction + detail cap + login/non-200 skips, AI
  validation (invented deadline/email nulled, bad category/country
  defaults, http URL rejected, copied summary dropped, excerpt cap,
  prompt delimiters), auto-publish complete/incomplete/default-draft,
  logo SSRF blocks (127.0.0.1, 10.x, 192.168.x, link-local metadata,
  IPv6 loopback, localhost, .local, http, redirect-to-private,
  oversize, svg/html/gif/ico magic) + happy-path upload + favicon
  fallback + logo_url set, homepage closing-soon order/expired
  excluded/latest de-dupe/empty state, browse/search logos, detail
  two actions + signed-out return path + closed state, admin config
  validation + last-run listing, admin run CSRF/origin/rate-limit,
  lock skip + stale takeover + release, audit hygiene (no raw
  titles/text/emails), absent-logo_url degradation, health stage 8,
  CSP, and zero Brevo calls across every discovery scenario. Grep
  zero in `worker.js` for the banned provider name, `unsafe-inline`,
  and third-party AI brand strings.

### Stage 9 — Installable PWA (built 2026-12-13, local only)

User request 2026-12-13: "make honeybadger installable". `BUILD_STAGE`
bumped 8 → 9 (health reports stage 9; suites 2-8 health assertions
updated accordingly). No data, auth, discovery or sending behaviour
changes; the send cap stays 0.

- **Manifest** (`GET /manifest.webmanifest`, Worker-served,
  `application/manifest+json`, `Cache-Control: public, max-age=300`):
  name/short_name `HONEYBADGER`, description, `id`/`start_url`/`scope`
  `/`, `display: standalone`, portrait, `background_color: #faf9f5`
  (cream canvas, splash screen), `theme_color: #b26046` (brand coral AA
  step — chosen over dark `#181715` so the installed chrome reads as
  brand in both themes; the page-head theme-color metas take precedence
  once running), icons 192 `any`, 512 `any`, 512 `maskable` (§10).
- **Head tags** (both layouts, `pwaHeadTags()`): manifest link,
  theme-color metas with light/dark media variants (`#faf9f5` /
  `#181715`; `theme.js`/`app.js` rewrite every theme-color meta to the
  resolved theme so a manual override also wins), apple-touch-icon,
  `mobile-web-app-capable`, `apple-mobile-web-app-capable`, status bar
  `default`, app title. Favicon unchanged.
- **Service worker** (`GET /sw.js`, scope `/`, `Cache-Control:
  no-cache` so updates are seen promptly). Cache policy — static assets
  only, authenticated content never touches the cache:
  - Install precaches `/offline`, app.css/app.js/theme.js, logo, the
    four icons, favicon and the manifest into versioned cache
    `honeybadger-static-hb2-v9-1`, then `skipWaiting()`.
  - Activate deletes every older cache, then `clients.claim()`.
  - `/assets/*`, `/favicon.png`, `/manifest.webmanifest`:
    stale-while-revalidate; a response is stored only if it is `ok`
    and carries no `Set-Cookie` and no `no-store`/`private`
    Cache-Control.
  - Navigations: network-first and **never stored** (HTML can carry a
    signed-in session's content, so no page is ever served from cache
    to anyone, including the same user after sign-out). Offline
    navigations serve the precached `/offline` page.
  - Never cached or cache-served: `/admin*`, `/account*`,
    `/applications*`, `/documents*`, `/apply*`, `/saved*`,
    `/settings*`, `/sign-in*`, `/register*`, `/auth*`, `/logout*`, any
    non-GET, any cross-origin request, and everything else (search,
    browse, opportunity pages are network-only).
  - `/offline` is the one HTML response with a public cache header; it
    renders signed-out with no personal content. Every other HTML
    response stays `no-store`.
- **Update flow**: bump `SW_CACHE_VERSION` in the service worker source
  on every release that changes static assets. The new worker installs,
  skips waiting, claims clients and deletes old caches; assets refresh
  stale-while-revalidate on the next load. No forced page reload (a
  reload mid-form would lose applicant input); open pages pick up new
  assets on their next navigation.
- **Registration + install UX** (`app.js`): service worker registered
  on window load, feature-detected, failure silent (the site works
  identically without it). `beforeinstallprompt` is captured; an
  "Install app" button in the sidebar footer (both layouts) appears
  only when the browser offers installation and the app is not already
  running standalone; clicking fires the native prompt; `appinstalled`
  hides it. Dismissal is session-only (`sessionStorage`), no nagging
  banners. iOS Safari has no install prompt, so a brief dismissible
  "tap Share, then Add to Home Screen" hint shows only on iOS Safari
  when not standalone.
- **CSP**: `worker-src 'self'` and `manifest-src 'self'` added to both
  CSP variants (§9); script/style stay `'self'`-only, no
  `unsafe-inline`.
- **Tests** (`test-stage9.mjs`, 84 checks): health stage 9; manifest
  fields/content type/cache header/POST 405; icon files are PNGs with
  exact dimensions; service worker served with no-cache + root scope,
  precache list, never-cache prefix list, non-GET/cross-origin bypass,
  Set-Cookie/no-store exclusion, stale-while-revalidate, navigation
  network-first + offline fallback + navigations never stored,
  skipWaiting/clients.claim/old-cache cleanup (string assertions on
  the served worker source); `/offline` renders branded, public-cached,
  session-free; head tags + hidden install affordances + CSP on home,
  sign-in and admin sign-in; app.js registration/prompt/iOS gating.
  Suites 2-9 total 482 checks (53+60+71+56+43+34+81+84).

### Stage 10 — Agent automation runtime (built 2026-12-13, local only)

User request 2026-12-13: background agents (job queue, event hooks,
matching, follow-ups, memory, notifications, inbound email, assisted
apply). `BUILD_STAGE` bumped 9 → 10 (health reports stage 10; suites
2-9 health assertions updated, plus the Stage 9 service-worker cache
version `hb2-v9-1` → `hb2-v10-1` and two Stage 4 queue assertions for
the reference footer below — the only changes to those suites). Local
work and mocks only: nothing uploaded, deployed or executed; no SQL
run. The REVIEW-005 migration (written in parallel, **not yet applied**)
adds `hb2_jobs`, `hb2_memories`, `hb2_matches`, `hb2_notifications`,
`hb2_follow_ups` and `hb2_applications.outcome` /
`outcome_recorded_at`; this code feature-detects all of them (below).

#### Architecture

```
  HTTP flows ──emit()──▶ ┌─────────────┐   */1 cron (after dispatch)
  (register, publish,    │  hb2_jobs   │ ───────────────┐
   settings, queue,      │  (durable)  │                ▼
   cancel, sent,         └─────────────┘        job processor
   outcome)                     ▲               (claim, backoff,
                                │                dead-letter)
  06:00 UTC daily scan ─────────┘                     │
  (deadlines, follow-ups,                             ▼
   outcomes, match digest)              background-agent handlers
                                        discovery │ matching │ drafting
                                        follow-up │ reminder │ outcome
                                        memory    │ email-reply
                                                  │
        ┌──────────────┬──────────────┬───────────┴───────────┐
        ▼              ▼              ▼                       ▼
   hb2_matches   hb2_notifications hb2_follow_ups    hb2_memories
   (score+       (in-app only)    (drafts, never    (transparency
    reasons)                       auto-sent)        UI + delete)

  Outbound organisation email: ONLY the existing pipeline —
  queueApplicationCore (UI gates) → hb2_outbox → hb2_claim_send_slot
  (global cap, still 0) → Brevo. No agent has any other send path.
  Inbound: POST /webhooks/email-inbound (secret-gated, off by default)
  → organisation_replied event + notification. Never auto-replies.
```

- **Job runtime.** `enqueueJob(type, payload, {dedupeKey, runAfter,
  priority})` inserts into `hb2_jobs`; payloads carry identifiers and
  small codes only (allowlisted keys — never letter text or email
  bodies). A dedupe-key conflict with an active (queued/running) job is
  a silent skip. The processor runs on the `*/1` tick **after** outbox
  dispatch (ordered), bounded batch of 10 ordered by priority desc,
  run_after asc. Claim is a conditional update setting
  `status=running, locked_at, locked_by=<random id>`; a running job
  whose lock is older than 10 minutes is reclaimable the same way
  (conditional on the old `locked_at`). Success → `done`. Failure →
  attempts+1, `run_after` backoff 5m/15m/1h/4h, `dead` at
  `max_attempts` (default 5); unknown job types dead-letter
  immediately. `last_error` stores a reason code only. Audit:
  `job_done` / `job_failed` / `job_dead` with hashed job id, job type
  and attempt count only. Every handler is idempotent and bounded
  (explicit row limits).
- **Handlers (background agents).** `discovery_run` wraps the Stage 8
  `runDiscovery` (locked run → retryable failure; the discovery cron
  still runs directly so discovery never depends on `hb2_jobs`).
  `match_applicant` / `match_opportunity` (matching, below).
  `draft_application` AI-drafts for a match/application only with
  current `ai_processing` consent and inside the 20/day AI-draft limit;
  it never approves or queues. `follow_up_check`, `deadline_reminder`,
  `outcome_check`, `memory_update`, `email_reply_process` below.

#### Event hooks

`emit(env, event, payload)` is called from existing flows and never
throws into them: failures are caught and audited as
`agent_hook_failed` (hook name + reason code only).

| Hook | Fired from | Effect |
|---|---|---|
| `opportunity_published` | Admin publish; discovery auto-publish insert | Enqueue `match_opportunity` (dedupe per opportunity) |
| `applicant_registered` | Registration created | Enqueue `match_applicant` (dedupe per applicant) |
| `profile_updated` | Settings save; `opportunity_matching` consent granted | Enqueue `match_applicant` (dedupe per applicant) |
| `application_sent` | Dispatch success path, after sent transitions + audit | Schedule follow-ups (day 3 check-in, day 7 check-in, day 14 outcome ask, each with a `follow_up_check` job at its due time), enqueue `memory_update` + `outcome_check` (+14d), in-app "Application sent" notification |
| `application_status_changed` | Queue (UI + agent), cancel, terminal send failure | In-app `application_update` notification (queued / cancelled / sending stopped) |
| `outcome_recorded` | Outcome form POST | Enqueue `memory_update` (dedupe per applicant+application) |

Daily scan (`0 6 * * *`, then the job processor): deadline reminders
for saved opportunities and draft/awaiting/approved applications whose
deadline is exactly 7, 3 or 1 UTC days away (notification deduped per
applicant+opportunity+window by title prefix); due follow-ups
processed; outcome checks for applications sent ≥14 days ago with no
outcome; matching digest — `match_applicant` jobs for up to 100
`opportunity_matching`-consented applicants (dedupe per applicant per
day). Audited as `agent_daily_scan` with counts only.

#### Matching agent

Deterministic scoring in v1 — **no AI re-rank** (decision: deterministic
is auditable, free and consent-light; an AI re-rank needs its own
bounded-spend and consent design before it can be added). Matching
requires current `opportunity_matching` consent, applicant not paused
or deleted. `match_applicant` scans up to 100 published unexpired
opportunities; `match_opportunity` scans up to 200 consented
applicants. Already-applied pairs and dismissed/applied matches are
never resurrected. Score 0–100 with reason codes:

| Signal | Points | Reason code |
|---|---|---|
| Category in explicit preference memory | +30 | `category_preference` |
| Category in saved/applied history | +15 | `category_history` |
| Opportunity country = applicant country | +25 | `country_match` |
| Remote (when no country match) | +15 | `remote_fit` |
| Deadline ≥14d / 7–13d / 3–6d / none | +15/+10/+5/+8 | `deadline_runway` (≥7d or none) |
| Preference-keyword hits in title/org/summary | +5 each, cap 20 | `keyword_overlap` |
| Past sent applications in category (memory) | +2 each, cap 10 | `memory_preference` |
| Organisation response rate ≥50% at sample ≥3 | +5 | `organisation_responsive` |

Threshold ≥50 stores an `hb2_matches` row (unique pair; refresh updates
score/reasons) and, on first creation only, an in-app `match_found`
notification. **Email digest: none.** There is no applicant
notification-preference field in the current schema, so match/reminder
notifications are in-app only until a preference exists and is opted
into; the daily digest therefore only refreshes matches. UI: "Matched
for you" on home (signed-in) and account, with score, reason labels,
Apply link and Dismiss (CSRF POST; dismissed never re-suggested).
Review-first: match only, the applicant chooses. Full automation: a
fresh match may create/find the draft, AI-draft it under
`ai_processing` consent + daily AI limit, and queue **only** through
`queueApplicationCore` — the exact gate function the UI queue handler
uses (Stage 10 refactor; one implementation, no parallel path) — after
a daily-send-limit pre-check (the claim function re-checks). The match
is then marked `applied`. Dispatch still needs the claim and the
global cap: at cap 0 the queued application simply waits, tested.

#### Follow-up agent

On send: day 3 / day 7 `check_in` and day 14 `outcome_ask` rows
(`thank_you` exists in the vocabulary for manual/future use). When due,
the agent moves `scheduled → due` (conditional update; only the mover
notifies), writes a suggested `draft_text` — AI via OpenRouter only
with current `ai_processing` consent, template fallback otherwise or
on AI failure — and creates a `follow_up_due` notification. **Never
auto-sent.** Application detail shows the follow-up timeline with an
editable draft, Save, Skip and "Approve and send".

Follow-up sending decision (from the REVIEW-002 outbox schema):
`hb2_outbox.application_id` is `UNIQUE` and `hb2_claim_send_slot` only
claims application sends (it transitions the application itself), so a
second message per application cannot go through approval + claim +
global cap today. Stage 10 therefore records the applicant's explicit
approval (audit `follow_up_approved`), queues a `follow_up_check` job
with `action=send_approved`, and that job **fails closed** with reason
`outbox_unique_pending_review005` (audit `follow_up_send_blocked`,
backoff/dead-letter as usual, follow-up stays `due`, no Brevo call —
tested). The UI says plainly that approving sends nothing yet.
REVIEW-005 (or a follow-up migration) must relax the outbox uniqueness
(e.g. a `kind` column + unique idempotency key) and extend claiming to
follow-up rows before any follow-up can send; a direct Brevo call
bypassing claim/cap is forbidden.

#### Memory agent and transparency

`memory_update` (on application sent, outcome recorded, inbound reply)
recomputes: applicant pattern memories `applied_categories` and
`organisations_applied` (counts from sent applications, inferred,
confidence 0.8), `last_outcome` (explicit, confidence 1), and
organisation pattern memories keyed `org:<sha256(normalized name)
prefix>` with aggregate `{organization, sample, responses,
response_rate, avg_response_days}` from recorded outcomes across all
applicants (no applicant identifiers; response = interview/offer/
rejected). A pattern is stored with its sample size and only used by
matching at sample ≥3. Upserts are select-then-update/insert (the
unique constraint is a backstop; `owner_id` is null for organisations
and Postgres nulls are distinct unless REVIEW-005 says otherwise).
Settings gains "What HONEYBADGER remembers": every applicant memory
with a human summary, explicit-vs-inferred label, type, confidence and
a per-item CSRF delete. Memories never trigger sends; deleting one
stops its use in matching.

#### Notifications UI

`/notifications` (list newest first, mark read / mark all read, CSRF
POSTs, links to the application/opportunity), unread badge in the nav
(count loaded with the session; link+badge hidden while the table is
absent). Kinds: `match_found`, `deadline_reminder`, `follow_up_due`,
`outcome_check`, `application_update`. In-app only; `emailed_at` stays
null until an email-preference design exists.

#### Outcome recording

Application detail (sent applications only, while the REVIEW-005
outcome columns exist): record/update `interview` / `rejected` /
`offer` / `no_response`. Writes the columns, an `outcome_recorded`
event (best-effort until REVIEW-005 extends the event-type check),
audit, completes any pending outcome-ask follow-up, and emits
`outcome_recorded` → memory update. Absent columns fail soft with a
notice; nothing else changes.

#### Assisted-apply checklist

Opportunity detail for URL-only opportunities (`application_url` set,
no `application_email`): documents checklist against the applicant's
stored documents (CV / cover letter / certificates / transcript / ID,
present or not uploaded; signed-out visitors get a sign-in prompt),
copy-ready profile fields (name, email, phone, country) with Copy
buttons (`app.js` clipboard with select fallback), and the official
application link. Copy states plainly that the applicant submits on
the official site themselves and HONEYBADGER does not fill, submit or
control external forms. No browser-automation claim anywhere.

#### Inbound email webhook

Queueing now appends one footer line to the email **body only**
(subject unchanged): `Reference: HB-<first 12 hex of application id,
uppercased> (please keep this reference in your reply)`. The snapshot
stores `reference`; dispatch verification requires that exact footer
and recomputes the approved content hash over the letter without it,
so approval still covers the letter exactly; the review page discloses
the footer before approval. Pre-Stage-10 snapshots (no reference)
verify exactly as before.

`POST /webhooks/email-inbound` returns 404 unless the
`INBOUND_EMAIL_SECRET` binding is set. The `x-hb-inbound-secret` header
is compared in constant time over SHA-256 digests (401 on mismatch).
The parser tolerates Brevo inbound-parsing shapes
(`items[].From.Address`, `Subject`, `RawTextBody`/`TextBody`) and
Cloudflare Email Routing-ish JSON (`from`, `subject`, `text`); bodies
over 256 KiB are rejected. An `HB-<12 hex>` reference in subject/body
is matched via the outbox snapshot reference, falling back to a
bounded scan of the 500 most recent sent applications. On match:
`organisation_replied` application event (best-effort until REVIEW-005
extends the event check), in-app notification, audit and an
`email_reply_process` job (memory refresh + audit). Only the sender
domain and a SHA-256 excerpt hash are stored — never the raw body.
Unmatched mail audits a count only and returns 200. **Never
auto-replies.** Setup (Brevo inbound parsing vs Cloudflare Email
Routing to the Worker, reply-address design given Reply-To is the
applicant today) is a user decision in PREVIEW-PLAN.md; nothing is
connected and no delivery is claimed.

#### Browser automation (design only — no code)

Not built. If pursued later, the candidate is Cloudflare Browser
Rendering (headless Chrome from the Worker) driving an assisted-apply
flow: open the official application page, pre-fill fields from the
applicant's profile/documents, screenshot each step for the applicant,
and stop for explicit per-application approval before any submit —
the same approval gate as email applications, with the exact submitted
content shown first. Hard stop conditions, never circumvented: site
terms prohibiting automation, CAPTCHA/bot checks, login walls or
account creation, payment steps, and any field the applicant has not
reviewed. Open decisions before any build: Browser Rendering plan/
cost and per-session limits, which sites' terms allow it, credential
handling (proposed: never store third-party passwords), and audit/
screenshot retention. Until those are decided and separately approved,
the assisted-apply checklist above is the whole feature and no copy
claims browser control.

#### Graceful degradation (REVIEW-005 absent)

Feature detection per table: probe `select id limit 1`; a positive
result is cached for the isolate, absence is **not** cached (features
light up after the migration without a recycle, at the cost of one
small select per agent call while absent). PostgREST missing-table
errors (404 / `PGRST205` / `42P01`) and missing-column errors (42703 /
`PGRST204`, outcome columns) are caught at call sites. While absent:
hooks no-op with an audit note, the job processor and daily scan
return immediately, matching/follow-up/memory/notification UI sections
stay hidden, the nav badge/link is hidden, outcome recording fails
soft, and every pre-Stage-10 flow (home, sign-in, registration, queue,
dispatch, discovery) behaves exactly as before — covered by the
degradation checks in `test-stage10.mjs`. The reference footer and
inbound webhook do not depend on REVIEW-005 (the webhook additionally
needs its secret binding).

#### Gate invariants (Stage 10)

- No outbound organisation email without applicant approval (review-
  first) or full-automation authorization + consents, **and** the
  claim function, **and** global cap headroom. Agents add no send path.
- Discovery and matching never email anyone; notifications are in-app.
- Drafting (UI or agent) never approves or queues; queueing is
  `queueApplicationCore` only.
- Follow-ups are never auto-sent; approved follow-up sends fail closed
  pending the REVIEW-005 outbox/claim change.
- Memories never trigger sends and are deletable per item.
- Inbound email never auto-replies and stores no raw body.
- Audit/event/job payloads carry hashed ids, codes and counts only.

#### Cron map (Stage 10)

| Trigger | Work |
|---|---|
| `*/1 * * * *` | Outbox dispatch, then job processor (ordered) |
| `0 6 * * *` | Daily agent scan (deadlines, follow-ups, outcomes, matching digest), then job processor |
| `23 */6 * * *` | Discovery (direct; unchanged) |
| `17 3 * * *` | Cleanup RPC (unchanged) |

#### Tests

`test-stage10.mjs` (69 checks): health stage 10; webhook disabled 404;
registration/settings hooks + enqueue dedupe; matching score/reasons/
threshold, dismissed never resurrected, organisation-memory min
sample; review-first match-only; full-automation draft+queue through
gates with cap-0 dispatch block (no claim, no Brevo, twice), daily
limit and missing-consent blocks; job unknown-type dead-letter,
backoff, dead at max attempts, stale-lock reclaim, fresh lock
untouched; drafting/discovery handlers + consent gate; sent hooks
(follow-up schedule, notification, jobs), memory upsert, follow-up
due/AI draft/template fallback, draft edit, approve-records-and-fails-
closed (no Brevo), outcome recording + organisation pattern, memory
transparency + delete; daily scan deadlines/outcome/digest + dedupe;
notifications page/read/read-all/badge; admin publish hook;
inbound secret reject, Brevo + Cloudflare shapes, reference match, no
raw body, no auto-reply, unmatched 200; assisted checklist + copy
buttons + no browser claim; degradation without tables (home/sign-in/
settings/notifications/cron/registration) and without outcome columns;
account matches; status-change notification. Suites 2–10 total
482 + 69 = 551 checks.


### Stage 11 — Opportunity template + Post opportunity (built 2026-12-13; AI-admin part superseded by Stage 12)

User request 2026-12-13: a special rewrite agent puts every crawled
opportunity into a unique HONEYBADGER template with all vital
information and the institution logo; the same posting template sits
in the admin dashboard (left nav) for manual posting to the homepage;
advanced AI admin agents each own one task (scholarship, jobs, grant,
fellowships, internships, training, admissions, application issues,
applicant account issues), assigned by the super admin — the only
human admin — who handles every task, makes every change and can
revoke any AI admin; a unique modern dashboard for the super admin
only, no dashboards for AI admins. `BUILD_STAGE` bumped 10 → 11
(health stage 11; suites 2-10 health assertions updated, plus the
Stage 9 service-worker cache `hb2-v10-1` → `hb2-v11-1` — the only
changes to those suites). Local work and mocks only: nothing
uploaded, deployed or executed; no SQL run. The REVIEW-006 migration
(written in parallel, **not yet applied**) adds template columns to
`hb2_opportunities`, `hb2_ai_admins`, `hb2_agent_actions` and the
`agent_task` job type; this code feature-detects all of them (below).

#### The HONEYBADGER template

Every opportunity — crawled or manually posted — renders in the same
sections, only non-empty ones: **About** (`rewritten_summary`),
**Eligibility**, **Benefits and funding** (funding badge + benefits),
**Requirements**, **How to apply** (template text + official/email
links), **Deadline**. Logo header (institution logo or initial tile),
category badge, funding badge on cards when a real funding type is
stated. `template_version` (1) is stored per row for future template
revisions. One renderer (`templateSectionsHtml`) serves the public
detail page and the super admin preview, so preview = published page.

#### Rewrite agent (discovery extraction upgrade)

The Stage 8 extraction prompt now returns the full template
(`eligibility`, `benefits`, `requirements`, `how_to_apply`,
`funding_type` alongside the existing fields). Server validation is
unchanged in spirit and stricter in coverage: deadline/email/URL
evidence checks as before; every template text field must pass the
copied-sentence guard **and** section-keyword evidence in the source
(the source must actually discuss eligibility/benefits/requirements/
how-to-apply) or it is nulled; `funding_type` must match funding
language in the source or it is nulled. Nothing is invented: absent
sections stay null and simply do not render. Institution logo
pipeline unchanged (hint → SSRF-guarded fetch → public bucket).
The admin AI rewrite on the edit page uses the same template
contract (JSON reply; plain-text reply falls back to summary-only;
copied sentences dropped per field; original hashed and discarded).

#### Manual posting template

Left-nav **Post opportunity** (`/admin/post-opportunity`): the full
template form (shared `opportunityFormFields` with the edit page,
which also gains template fields), institution logo by **upload**
(PNG/JPEG/WebP magic bytes, ≤2 MiB, stored in `hb2-public-assets`)
or **logo URL fetch** (same guarded pipeline as discovery), source
picker, category, deadline, original-text hash-and-discard. Three
intents: **Preview** (renders the exact applicant template, writes
nothing), **Save draft**, **Publish to homepage** (validation
mirrors `publishErrors`; published rows appear on the homepage and
auto-disappear at deadline via the existing unexpired filters).
Draft/publish fire the same event hooks as every other path.

#### AI admins

Nine tasks defined in code (`AI_ADMIN_TASKS`): seven category agents
(scholarship/jobs/grant/fellowship/internship/training/admission,
mapped 1:1 to categories) plus `application_issues` and
`account_issues`. **No roster row exists until the super admin
assigns**; assignment records `assigned_by` (super admin email),
autonomy and timestamp. At most one **active** agent per task
(partial unique index + friendly refusal); revocation keeps history
and a fresh assignment can follow.

Autonomy levels (super-admin granted, changeable anytime):
`review_only` (default — annotate + report, never publish),
`publish_approved` (publish drafts passing the quality bar:
deterministic completeness score ≥85, `publishErrors` empty, no
possible duplicate), `auto_publish` (publish complete extractions —
the Stage 8 completeness rule — immediately). Category agents run on
the `opportunity_draft_created` hook (discovery draft insert and
manual draft post), on the daily 06:00 UTC scan (all drafts in their
category, bounded 50), on assignment and on super-admin "Run now".
Quality review is deterministic: completeness score (title/org/
category/source/route/summary/deadline/template/logo), deadline
sanity, duplicate title+organisation check; annotations land in
`hb2_agent_actions` with score + issue codes. Publishing is a
conditional draft→published update plus the normal
`opportunity_published` hook (matching etc.).

Issues agents are **report-only at every autonomy level**:
`application_issues` classifies failed/stuck-queued/snapshot-mismatch/
attempts-exhausted applications with a suggested action;
`account_issues` reports stale unverified accounts, duplicate-email
patterns and sign-in-failure volume (hashed buckets only). Neither
mutates applications or accounts — asserted byte-identical in tests.

Hard limits, all agents, all autonomy levels: never send email or
applications; never change the send cap, settings or admin roster;
never edit/delete applicant accounts or applications; no login, no
session, **no dashboard and no routes** (asserted 404 in tests) —
they act only as `agent_task` jobs through the Stage 10 queue
(claim/backoff/dead-letter). Every action writes `hb2_agent_actions`
(codes/counts, no PII) plus an audit row. **Revocation is instant**:
the handler re-reads the roster row and a non-active agent's queued
jobs no-op with an audit note.

#### Super admin dashboard

Left nav: Overview, Post opportunity, Opportunities, Sources,
AI Admins, Applicants, Applications, Audit log, Settings. Overview
is the command view: prominent send cap, health cards (applicants,
published/draft, sources, outbox, job queue queued/dead, AI admins
active x/9, discovery last run), quick actions, **Needs your
attention** (failed/stuck applications, dead jobs, drafts waiting,
unassigned AI tasks, migration pending), AI admin roster status,
recent AI admin actions feed, applications/outbox by status, recent
audit. AI Admins page: nine task cards (status, autonomy select,
last run + summary, assign/run/revoke-with-confirm controls) and the
recent actions log. Single-human model: the existing
`hb2_admin_allowlist` **is** the super admin; a second human later
would need a role column on the allowlist (super_admin vs admin)
plus per-route role checks — design note only, not built, and AI
admins are never allowlist rows.

#### Graceful degradation (REVIEW-006 absent)

Template columns: selects/inserts/updates naming them retry without
them (`OPTIONAL_OPPORTUNITY_COLUMNS`), so detail/home/manual posting
keep Stage 10 behaviour and template text simply does not store yet.
AI admin tables: roster page renders with a migration notice and
disabled controls, assign/action POSTs redirect with an unavailable
notice, hooks/daily scan/agent jobs no-op, overview renders with
placeholder cards. Nothing existing breaks.

#### Gate invariants (Stage 11)

- AI admins cannot send anything: no Brevo call exists on any agent
  path (asserted zero across the suite); the cap is never read for
  writing or changed by an agent (asserted still 0).
- Publishing permission comes only from super-admin-granted
  autonomy; `review_only` cannot publish even a perfect draft.
- Revocation stops queued work immediately; history is preserved.
- Template text is rewritten, evidence-checked and never copied;
  absent facts stay absent.
- Manual publish uses the same validation as every publish path.

#### Tests

`test-stage11.mjs` (39 checks): health stage 11; template detail
sections + empty-section omission + homepage funding badge;
discovery rewrite-agent extraction (template fields, logo attach,
copied sentence dropped, unevidenced funding nulled); manual post
page/nav, preview writes nothing, publish with logo upload to
homepage, publish validation; roster nine tasks, no agent
login/dashboard routes, assign + job, review-only annotate-never-
publish, second-active refusal, autonomy update,
publish_approved quality publish + matching hook, draft-created
category routing, auto_publish complete vs incomplete, revoke
confirm + instant + queued no-op; overview dashboard sections;
issues agents classify/report with zero mutation; daily scan
enqueue; admin AI template rewrite; degradation without
REVIEW-006 tables/columns (detail/roster/overview/assign/post/cron).
Zero Brevo and cap 0 asserted throughout. Suites 2–11 total
551 + 39 = 590 checks.

### Stage 12 — AI admins removed, profile photos, account pages (built 2026-12-13, local only)

User decision 2026-12-13: remove the additional AI admins to avoid
duplicating tasks — HONEYBADGER already has the automated crawling/
discovery system searching the web for opportunities — and let
HONEYBADGER have only a human admin. Also: admin and applicant
account creation can attach a PNG photo, or the system automatically
uses the photo attached to their email, or the first letter of their
name as a circle account image; clicking the circle image on the
left sidebar opens an account page (ChatGPT/Claude/Muse style) with
a back arrow to the homepage (applicant) or admin dashboard (admin).
`BUILD_STAGE` 11 → 12 (health stage 12; service-worker cache
`hb2-v12-1`). Local work and mocks only: nothing uploaded, deployed
or executed.

#### AI admins removed

Deleted from code: `/admin/ai-admins*` routes (now 404), nav item,
overview roster/agent-action cards and unassigned-task issues,
assign/revoke/autonomy handlers, category/issues agent runtimes,
draft-created hook, daily agent scan enqueue, `agent_task` job
handler and job type. Overview needs-attention now recomputes from
failed applications, stuck queued applications, dead-lettered jobs
and pending drafts. Kept, as system automation rather than admins:
discovery/crawling, rewrite template extraction, manual Post
opportunity, and Stage 10 matching/follow-up/reminder/memory job
handlers — with no "AI admin" branding or UI anywhere. Drafts wait
for the human admin to review and publish (per-source auto-publish
from Stage 8 remains the only automatic publishing, admin-configured).
REVIEW-007 drops `hb2_agent_actions` + `hb2_ai_admins`, deletes
queued/running `agent_task` jobs and restores the REVIEW-005 job
vocabulary; terminal `agent_task` rows, if any, fail the narrower
check and roll the migration back for an explicit operator decision
(documented in the migration header). Past agent audit rows remain
in `hb2_audit_logs`.

#### Profile photos

Precedence: **uploaded photo → email photo → initial letter**.
Upload at registration (optional, multipart) and from the account
page (applicant + admin): PNG/JPEG/WebP by magic bytes (declared
MIME must agree when specific), ≤2 MiB, stored original in
`hb2-public-assets` at `avatars/<owner-id>.<ext>`, rendered as a
circle via CSS `object-fit: cover` (no server-side crop). A photo
attached to a registration for an existing email is discarded —
ownership is unproven, exactly like consents. Photo failure never
blocks account creation. Removal deletes the storage object and
clears `avatar_url`; replacing with a different extension deletes
the old object.

Email photo is Gravatar: `https://www.gravatar.com/avatar/<sha256
of normalized email>?s=256&d=404&r=g`, so an email with no Gravatar
404s and app.js swaps in the initial tile. Privacy: the email hash
is revealed to Gravatar only when the browser loads the image, and
only while `use_email_photo` is on (default on per the user
request; account-page toggle turns it off, after which no Gravatar
URL is ever rendered). Initial fallback: first letter of the name
(else email), uppercase, deterministic tone from a name hash among
five AA-checked palette tints, rendered server-side as a styled
span with a hidden tile beside any photo for the error swap.
Avatar component appears in the sidebar profile block (applicant +
admin), account headers, the admin applicants list and the
applicant's own application detail. CSP already allows `img-src
https:`; no inline handlers.

#### Account pages

Sidebar bottom profile block (circle avatar + name + email, whole
block a link) opens the account hub. Applicant `/account`: back
arrow to `/`, profile card, name edit + read-only email + email-
photo toggle, photo upload/remove, application mode/limit summary,
section links (application preferences, what HONEYBADGER remembers,
notifications, documents, my applications, saved), matched
opportunities, appearance, sign out. Existing `/settings` keeps
mode/consents/memory forms and routes unchanged; the hub links to
it. Admin `/admin/account`: back arrow to `/admin`, profile card,
display name + toggle, photo upload/remove, system summary (cap,
counts), quick links (Post opportunity, Sources, Opportunities,
Settings, Audit), appearance, sign out. All POSTs Origin + CSRF;
profile changes audited with hashed identifiers.

#### Degradation pre-REVIEW-007

Applicant/admin selects retry without `avatar_url` /
`use_email_photo` / `display_name`; initial/Gravatar rendering
works with no columns at all. Photo upload stores then fails to
record → object deleted, plain "not switched on yet" error, account
unchanged. Registration with a photo still creates the account.
Tests: `test-stage12.mjs` (30 checks: validation, precedence,
opt-out, account hubs, admin account, degradation); Stage 11 suite
rewritten to 24 checks (template/posting kept, AI-admin sections
replaced with removal assertions — disclosed count change 39 → 24);
suites 2-10 unchanged except health stage + SW cache strings.


### Stage 13 — Account/settings UI: profile bar, account hub, manage sub-pages (built 2026-12-13, local only)

User-supplied reference screenshots (2026-12-13) set the layout
pattern only — sidebar bottom bar with circle avatar + name, bell
and gear icons; account page with big centred avatar, bold name,
grey email line, pill "Account management" button and grouped
rounded cards of settings rows (coloured icon tile + label, grey
status, chevron). Rendered entirely in the HONEYBADGER design
system (cream/coral/serif, §9) with original inline SVG icons
(stroke, `currentColor`; gear, bell, chevron, back, user, sliders,
palette, memory, shield, folder, bookmark, briefcase, sparkles,
logout, camera, globe, gauge, plus, list). No reference-app
branding, names or icon artwork copied; no emoji icons; CSP
unchanged (inline SVG markup, no inline handlers). `BUILD_STAGE`
12 → 13 (health stage 13; service-worker cache `hb2-v13-1`). No
schema change. Local work and mocks only.

#### Sidebar profile bar

Applicant and admin sidebars (desktop + mobile drawer, same markup)
end with a profile bar: circle avatar + name linking to the account
hub, a bell icon button (applicant → `/notifications` with unread
badge capped 99+ and aria-label carrying the count; admin →
`/admin` needs-attention, no badge), and a gear icon button linking
to the account hub ("Account settings"). Icon buttons are 44×44px
with visible focus; email no longer shows in the bar (it is on the
hub). Sign out moved from the sidebar into the hub's red sign-out
row (same POST + CSRF endpoints).

#### Account hub IA

Applicant `/account`: top bar back-arrow icon to `/`, 112px avatar,
name, email, Account management pill → `/account/manage`, then
grouped rows — (1) Application mode (status Review first/Full
automation, + Paused), Daily send limit, Profile photo (Uploaded/
Email photo/Initial letter), Appearance (status mirrors the saved
theme preference client-side via `data-theme-status`; server renders
"System"); (2) What HONEYBADGER remembers (On · N memories →
`/settings#memories`), Notifications (N unread/All read), Consents
(N of 4 granted → `/settings#consents`); (3) My applications,
Documents, Saved opportunities, Matched for you (→ `/#matched`),
each with a real capped count; (4) Sign out row. Admin
`/admin/account`: back arrow to `/admin`, same hero + pill →
`/admin/account/manage`, rows System overview (Send cap N), Post
opportunity (N published), Opportunities (N drafts), Discovery
sources (active/total + last run date), Applicants, Applications
(N failed), Audit log, Settings (Send cap N), Appearance, Sign out.
Row statuses come from capped count fetches that fail soft to no
status (pre-migration tables, infra errors) so the hub always
renders. Icon tiles use palette tints with AA-checked glyph colours
(the avatar-tone pairs plus rose), identical in both themes; rows
are ≥56px, labels/status wrap, dark theme via existing variables.

Profile forms move to manage sub-pages: applicant
`/account/manage` (name, read-only email + verified state,
email-photo toggle, photo upload/remove under `#photo`, appearance
under `#appearance`, deletion note; back arrow to `/account`) and
admin `/admin/account/manage` (display name, read-only email,
toggle, photo, appearance; back arrow to `/admin/account`).
Existing POST endpoints unchanged; successes redirect to the manage
page with the same notice codes, errors re-render the manage page.
`/settings` keeps mode/consents/memory forms, gaining `#consents`
and `#memories` anchors; home matched section gains `#matched`.

Tests: `test-stage13.mjs` (31 checks: profile bar both layouts,
hub structure/statuses, manage forms + redirects, admin variant,
back arrows, sign-out rows, anchors, theme-status wiring, CSS).
Disclosed assertion updates in older suites: health stage 12 → 13
(suites 2-12) and SW cache string (stage 9); stage 5 admin CSRF
scrape now reads `/admin/account` (sidebar sign-out form moved);
stage 10 degradation asserts no badge instead of no
`/notifications` link (bell always links there) and matched asserts
hub row + count instead of the removed matched section on
`/account`; stage 12 sidebar/hub/admin assertions updated to the
Stage 13 markup (behaviour checks unchanged).


### Stage 14 — Email privacy + email-initial avatar (built 2026-12-13, local only)

User decision 2026-12-13: the sign-in email address is never
displayed in the UI, for applicant or admin. Removed from sidebar
profile bars (name only), account hubs (grey line is now
"Applicant account" / "Admin account"), manage pages (replaced by
"Sign-in email on file" with verified state for applicants), the
admin sign-in already-signed-in notice, admin applicants list
(Email column dropped), admin applications list/detail (avatar +
name only), and the assisted-apply copy fields. Exceptions kept:
opportunity `application_email` / application recipient (the
organisation contact the applicant sends to), and email inputs the
user types into (register/sign-in/admin sign-in, admin opportunity
forms). Email is still fetched server-side where needed to derive
the avatar; it is never rendered, including in avatar aria-labels.

Avatar precedence is unchanged in order — uploaded photo, else the
photo attached to the email (Gravatar, `d=404`, opt-out toggle),
else a coloured tile — but the tile letter is now the first
alphanumeric character of the email local part, uppercased (e.g.
"A" for abudavidmckenn5@…; digit/symbol local parts take their
first alphanumeric, so "9lives@…" → "9", ".hidden@…" → "H"),
falling back to the name initial, then "?". Tile colour is
deterministic from the email (hash → existing AA-checked
`avatar-tone-*` palette), so it survives renames. Hub photo status
reads Uploaded / Email photo / Email initial. `BUILD_STAGE` 13 →
14 (health stage 14; service-worker cache `hb2-v14-1`). No schema
change.

Tests: `test-stage14.mjs` (30 checks: email-initial letter/digit/
symbol/fallback cases, tone determinism, precedence
uploaded > Gravatar > email-initial for applicant and admin, email
absence across sidebar/hub/manage/settings/notifications/
applications/saved/documents and admin oversight, exceptions
kept). Disclosed assertion updates in older suites: health stage
13 → 14 (suites 2-13) and SW cache string (stage 9); stage 2
account, stage 5 admin applicants, stage 10 assisted-apply
checklist and stage 13 hub assertions now assert the email is
hidden; stage 12 register hint + opt-out initials now expect the
email initial; stage 13 photo status renamed Initial letter →
Email initial.


### Stage 15 — Motion/animation system (built 2026-12-13, local only)

User-approved animation set (2026-12-13): calm, premium motion
that stays fast on low-end phones. CSS/JS only, no libraries;
animations use transform/opacity only (success check uses
stroke-dashoffset), colour transitions only for theme/hover
states; entrance animations use `animation-fill-mode: backwards`
so a finished animation never overrides hover transforms; stagger
delays are `nth-child` rules capped at the 9th card because CSP
`style-src 'self'` forbids inline style attributes (CSP unchanged,
no inline styles/handlers added). `BUILD_STAGE` 14 → 15 (health
stage 15; service-worker cache `hb2-v15-1`). No schema or
behaviour change.

- **Page load:** `.content` fade + rise 8px, 200ms ease-out, once.
- **Opportunity cards:** `.result-list > .result-row` staggered
  fade-rise (40ms steps, capped 320ms) wherever result lists render
  (home, browse, search, saved, matched, notifications,
  applications); hover and `:focus-within` lift −2px with soft
  shadow; `:active` settles to scale .99.
- **Drawer:** sidebar slide retained; overlay now fades (opacity +
  visibility transition, `.visible` class toggled by app.js, which
  removes the `hidden` attribute at init so no-JS pages never show
  a blocking overlay). Backdrop/Escape/link close unchanged.
- **Urgent deadline:** `badge-deadline-pulse` (soft 2s opacity/
  scale pulse) rendered only when the deadline is today or
  tomorrow; the darker urgent shade still covers ≤7 days, plain
  badge ≤30 days.
- **Skeleton shimmer:** server pages arrive complete, so nothing
  fakes loading — a shimmer layer sits behind organisation logos
  and avatars as their image-loading placeholder, covered when the
  image paints or the tile fallback shows; app.js adds
  `.img-loaded` on load/error to stop the animation instead of
  running it forever underneath. `.skeleton` / `.skeleton-card` /
  `.skeleton-line` classes are provided for any future client-side
  fetch state.
- **Success checkmark:** positive-completion notice codes
  (applicant: saved/uploaded/approved/queued/profile saved/…;
  admin: published/posted/cap updated/discovery done/…) render
  `.notice-success` with an aria-hidden SVG circle+tick stroke-draw
  (450ms + 300ms delayed tick); neutral codes keep the plain
  notice. Text carries the meaning.
- **Logo nod:** app.js adds `.logo-nod` when the brand image swaps
  in for the wordmark — one 600ms rotate/translate nod,
  transform-origin bottom, never loops.
- **Press states:** buttons/pill/icon/category press scale .98,
  nav/back/profile rows .99, native checkboxes .9 settle (no fake
  switch knob); settings rows transition background, chevron
  nudges +2px on hover and `:focus-visible`.
- **Theme switch:** scoped 150ms background/color/border
  transitions on body/sidebar/topbar/cards/inputs/badges (never
  `*`); components that also animate transform re-declare the full
  transition list.
- **Account hub:** hero avatar scale-in (.85 → 1, 320ms); gear
  icon rotates 45° on hover/focus.

`@media (prefers-reduced-motion: reduce)` disables all animation
and transition (`none !important` on `*`, `*::before`, `*::after`);
backwards fill means content is fully visible with motion off, and
drawer/overlay still toggle instantly.

Tests: `test-stage15.mjs` (42 checks: keyframes/classes for every
piece, stagger cap, overlay fade wiring, pulse only today/tomorrow
vs urgent ≤7d vs plain ≤30d, shimmer placeholders + stop-on-load,
success check on success codes only for applicant and admin, logo
nod, press/chevron/theme/avatar/gear rules, reduced-motion block,
keyframes animate transform/opacity/stroke only, no inline style
attributes, CSP unchanged, cap/Brevo zero). Disclosed assertion
updates in older suites: health stage 14 → 15 (suites 2-14) and
SW cache string (stage 9) only; no behaviour assertions changed.


### Stage 16 — Living mascot animation (built 2026-12-13, local only)

User request: only the mascot itself moves (not image + white
background together) — head turning left and right continuously,
eyes closing (blinking), mouth moving saying "wow".
`BUILD_STAGE` 15 → 16 (health stage 16; service-worker cache
`hb2-v16-1`). No schema or behaviour change; cap untouched.

- **Transparent mascot:** white background removed from the
  approved 512px logo by edge flood-fill with alpha matting
  (light fringe darkened toward the outline colour, so no white
  halo on cream or dark; white fur markings inside the head are
  enclosed by the black outline and preserved). Verified
  visually on cream, dark and magenta. `assets/mascot.png`
  (512px transparent, palette-quantized, ~19KB) is the static
  form; favicon and PWA icons unchanged.
- **Animation frames:** face coordinates measured on a grid
  overlay (eyes ~(175,231)/(337,231), mouth x190–322 in 512px
  space). Blink frames cover the eyes with dark patch fur and a
  light closed-eye arc; wow frames repaint the muzzle and draw
  a round open mouth (wide "wow" and small "o", tongue clipped
  inside). Head sway rotates the whole transparent mascot
  −5°..+5° around a base pivot. 12-frame sequence over 2.4s:
  sway left, blink, sway right, wow wide → small o → wow wide,
  blink, return. Frames rendered at 512px, downscaled to 256px,
  palette-quantized sprite sheet `assets/mascot-sprite.png`
  (3072×256, ~57KB). Contact sheet visually checked frame by
  frame; blink and wow read naturally on the cartoon.
- **Integration:** sidebar brand (applicant + admin) is now the
  animated mascot (46px, `.mascot` CSS sprite,
  `hb-mascot-play 2.4s steps(12) infinite`) beside the
  HONEYBADGER wordmark — the white chip, logo `<img>` and
  wordmark swap-in JS are removed, and the Stage 15 logo-nod
  animation is superseded/deleted. Home hero shows a larger
  104px mascot beside the headline (`.mascot-large`,
  `.hero-mascot-row`). `role="img"` + aria-label on both.
  Service worker precaches `mascot-sprite.png` + `mascot.png`
  instead of `honeybadger-logo.png`; `preview-upload.py`
  `ASSET_FILES` updated to match. The original
  `honeybadger-logo.png` file remains in `assets/` (source for
  icons) but is no longer referenced by pages.
- **Reduced motion:** the existing
  `prefers-reduced-motion` block kills the sprite animation,
  leaving static frame 1 (`background-position: 0 0`).

Tests: `test-stage16.mjs` (15 checks: sprite CSS/geometry/
transparency/size budget, no white chip, logo-nod removed,
reduced-motion static frame, sidebar + hero + admin mascot
markup with wordmark, SW precache v16, manifest icons
unchanged, cap/Brevo zero). Disclosed assertion updates in
older suites: health stage 15 → 16 and SW cache string
(suites 2-15), Stage 15 logo-nod assertions replaced with
superseded/mascot assertions, Stage 9 precache list now
expects `mascot-sprite.png`; no other behaviour assertions
changed.


### Stage 17 — Unique navigation system (built 2026-12-13, local only)

User report: clicking an opportunity on the homepage left no
navigation to return back. `BUILD_STAGE` 16 → 17 (health stage 17;
service-worker cache `hb2-v17-1`). No schema change; cap untouched.

- **Page navigation bar:** every non-home page (applicant + admin)
  renders a sticky pill bar at the top of the content column:
  Back button (arrow + "Back", 44px), breadcrumb trail
  (`ol.page-crumbs`, current page `aria-current="page"`, truncates
  with ellipsis; on mobile only the current crumb shows), and a
  coral Home button (house icon + "Home"). `nav` landmark with
  `aria-label="Page navigation"`; back link aria-label names the
  destination ("Back to search results"). Sticks at `top: 12px`
  desktop, below the mobile top bar (`top: 73px`). Design-system
  surfaces in both themes; press transitions honour the Stage 15
  reduced-motion block. Layouts derive the standard trail from
  `activePath` (`defaultPageNav`); pages pass `nav` to override,
  `nav: null` suppresses (home/overview render none). The old
  account-hub back arrows are removed — the bar is the single
  back control.
- **Home always reachable:** sidebar brand (mascot + wordmark)
  links home (`/`) / admin overview (`/admin`); the mobile top
  bar now shows a mascot + wordmark home link beside the menu
  button; every page-nav bar carries the Home button. No footer
  exists to extend.
- **Return-path logic (opportunity detail):** listing links
  (home, search, category, saved, matched, notifications) carry
  `?from=<listing path>` (`opportunityHref`). Back resolves:
  validated `from` → same-site referer listing page → category
  browse → home. `validReturnPath` reuses `validNextPath` shape
  checks and narrows to listing pages only (`/`, `/search`,
  `/opportunities/<slug>`, `/saved`, `/account`,
  `/notifications`), so the parameter can never become an open
  redirect (external, protocol-relative, admin, apply and detail
  paths all rejected to the category fallback). Search/category
  returns preserve query, filters and page. Signed-out apply
  preserves `from` through the sign-in `next` round-trip.

Navigation rules (page → Back target):

| Page | Back | Breadcrumb |
| --- | --- | --- |
| Home `/` | — (no bar) | — |
| Search, category browse, saved | Home | Home / current |
| Opportunity detail | Return path (above) | Home / Category / title |
| Apply (draft) | Opportunity | Home / My applications / Apply: title |
| Review application | Application detail | Home / My applications / Review |
| Application detail | My applications | Home / My applications / title |
| My applications, documents, settings, notifications | Account hub | Home / Account / current |
| Account hub | Home | Home / Account |
| Account management | Account hub | Home / Account / Account management |
| Sign in / register / confirm / errors | Home | Home / current |
| Admin overview `/admin` | — (no bar) | — |
| Admin sections (opportunities, sources, applicants, applications, audit, settings) | Overview | Overview / current |
| Post / new / edit opportunity | Opportunities | Overview / Opportunities / current |
| Edit source | Sources | Overview / Sources / Edit source |
| Admin application detail | Applications | Overview / Applications / Application |
| Admin account hub | Overview | Overview / Account |
| Admin account management | Admin account hub | Overview / Account / Account management |
| Admin sign-in / errors | Home / Overview | Home or Overview / current |

Tests: `test-stage17.mjs` (46 checks: CSS sticky/mobile/reduced
motion, home no-bar + brand/topbar home, detail nav + breadcrumb,
search/category/saved/matched return paths, referer fallback,
open-redirect rejection set, account/documents/settings/
notifications/applications back targets, apply/review/application
chain, admin section + sub-page targets, single back control,
cap/Brevo zero). Disclosed assertion updates in older suites:
health stage 16 → 17 (suites 2-16; labels that said "stage 15"
corrected), SW cache `hb2-v16-1` → `hb2-v17-1` (suites 9, 16),
Stage 13 admin-manage back aria-label now "Back to account"
(unified nav bar); no other behaviour assertions changed.


## 13. Open questions (provisional decisions marked)

1. **Admin token storage** — decided by the user 2026-12-13: token
   table. `hb2_admin_login_tokens` + `hb2_consume_admin_login_token`
   mirror the applicant design (digest-only, single-use, invalidation
   on reissue, allowlist-active re-checked inside the consume
   function, cleanup prunes on 7-day retention). Migration package
   HB2-ADMIN-TOKENS-REVIEW-003 (forward/rollback/tests in
   `~/workspace/honeybadger/phase1/`) and the Worker code switch behind
   `issueAdminSignInToken` / `verifyAdminSignInToken` are built and
   mock-tested. Remaining: user approval naming REVIEW-003, execution,
   behavior tests, and only then deploying the switched Worker code
   (deploying first would fail admin sign-in closed).
2. **Session lifetimes** — applicant session 30 days (Stage 2), admin
   session 12 hours (Stage 5). Both provisional; tune after live testing.
3. **Rate-limit numbers** — implemented Stage 2 as §5 records (registration
   10/hour IP, sign-in 5/hour email + 20/hour IP, confirm 10/hour IP).
   Tune after live synthetic testing.
4. **CSRF mechanism** — implemented Stage 2: SameSite=Lax cookie plus
   Origin/Referer check plus per-session HMAC-derived CSRF token (§5).
5. **Turnstile on public forms** — decided Stage 2: enforced fail-closed
   only when `TURNSTILE_SECRET` is set; widget needs `TURNSTILE_SITE_KEY`
   set with it. Whether to configure both for launch is still open.
6. **Document limits** — implemented Stage 4 as provisional: at most 20
   stored documents per applicant, 5 attachments per application, uploads
   30/hour per applicant; re-upload of identical content returns the
   existing document. Tune after live synthetic testing.
7. **Cron cadence** — decided Stage 6: dispatch `*/1 * * * *`, cleanup
   `17 3 * * *`; Stage 8 adds discovery `23 */6 * * *` (§4.5), routing
   by exact expression. Trigger configuration
   is a setup-approval change; confirm plan limits then. The cap-0
   event-volume sub-question is resolved by the Stage 7 read-only
   pre-check (zero claims, zero events at cap 0). Residual: with cap
   above 0 and reached, one blocked event per tick for the oldest due
   application until the next UTC day; suppressing repeat cap events in
   the claim function is an optional future migration.
8. **Search ranking and filters** — Stage 3 shipped term matching (ilike
   over title/organization/rewritten summary, deadline ordering) with
   category and country filters, because the Phase 1 full-text index is on
   an expression (`to_tsvector(...)`), not a column PostgREST can query
   with `wfts`. Proposed future migration, needs its own approval:
   add `search_vector tsvector GENERATED ALWAYS AS (to_tsvector('english',
   title || ' ' || organization || ' ' || coalesce(rewritten_summary,
   ''))) STORED` plus a GIN index on it, then switch search to `wfts`
   (websearch syntax) with rank ordering. Until then ranking stays
   provisional: deadline ascending, newest published as tiebreak.
9. **Consent text and versions** — provisional copy shipped in Stage 2 at
   version `2026-12-13.1` for all consent types; final wording still needs
   user approval, and any wording change bumps the version.
10. **Logo and favicon files** — approved logo file not yet in the
    workspace. Fallback wordmark covers the gap; no code change needed
    when the file arrives.
11. **Opportunity ingestion** — manual admin entry shipped in Stage 5
    (draft, AI rewrite, publish); automated discovery built in Stage 8
    (§12). Sources stay inactive until terms/robots review is recorded,
    activation is gated on both, and no source is seeded or activated in
    code. Initial source seeding (which sources, verified feed URLs,
    terms/robots review per source) is a pre-launch decision in
    PREVIEW-PLAN.md; auto-publish stays off by default and is
    recommended off until a source has proven reliable.
12. **AI drafting scope** — cover-letter drafting shipped in Stage 4 under
    `ai_processing` consent (20/day provisional). Matching explanations and
    profile analysis remain undecided; nothing AI-generated is sent without
    the approval rules in §7 regardless.
13. **Account deletion** — not built in Stage 4. Settings shows a contact-
    the-administrator note. Destructive deletion (Storage objects first,
    then rows, sessions revoked, audit retained) needs its own design and
    approval before implementation.
14. **Attachment linkage** — provisional Stage 4 interpretation: attachment
    selection lives in `application_content`; queueing also links manifest
    documents through `documents.application_id` where unlinked, so one
    document can serve several applications over time while the snapshot
    manifest stays authoritative. Revisit if per-application document
    copies are ever required.
15. **Sent-confirmation email** — provisional Stage 6: after a successful
    send the applicant gets a confirmation naming the recipient,
    opportunity and send time (§8). Needs user approval of the copy and of
    sending it at all before live sending; it is not counted against any
    cap and its failure never changes the sent state.
16. **Sender authentication and attachment limits** — Reply-To is the
    applicant and From is `BREVO_SENDER_EMAIL` (Stage 6 decision, §8). The
    sender domain still needs Brevo SPF/DKIM authentication at setup, and
    Brevo's per-message attachment size limits need confirming against the
    5 × 20 MiB worst case the document rules allow; an over-limit payload
    would surface as a permanent Brevo failure today.
17. **Opportunity status expiry** — not built (Stage 6): past-deadline
    published opportunities are excluded by date on every read path and
    blocked at claim time, but their status stays `published`. Add a
    transition job only if an admin view needs the status to be literal.
18. **REVIEW-004 logo migration** — Stage 8 code is built against
    `logo_url` + `hb2-public-assets` with graceful degradation, but the
    migration itself needs its own approval and execution before Stage 8
    code is uploaded; until then logos upload to a bucket that may not
    exist yet and rows render tiles. Confirm bucket public-read, MIME
    allowlist (png/jpeg/webp) and 2 MiB cap in the executed migration.
19. **Discovery source seeding and auto-publish** — which initial
    sources to configure (PREVIEW-PLAN.md proposes ReliefWeb API first,
    then UN Careers and scholarship/grant feeds after per-source
    terms/robots review and verified feed URLs), and when (if ever) a
    source earns auto-publish. Default recommendation: auto-publish off
    everywhere until draft quality is proven per source.
20. **Discovery fetch residuals** — DNS rebinding cannot be pinned from
    Worker code (§12 Stage 8); Crawl-delay is not honored; RSS robots
    checking is stricter than syndication norms and may block a feed
    whose publisher disallows bots in robots.txt but offers the feed
    publicly — the remedy is a per-source decision recorded in notes,
    never a silent bypass.
21. **REVIEW-005 agent schema** — Stage 10 code is built against
    `hb2_jobs` / `hb2_memories` / `hb2_matches` / `hb2_notifications` /
    `hb2_follow_ups` + outcome columns with graceful degradation, but
    the migration needs its own approval and execution before agent
    features operate. Confirm in the executed migration: job dedupe
    partial-unique among active rows, match pair uniqueness, memory
    owner+type+key uniqueness (incl. null-owner organisation rows),
    outcome check constraint, and `organisation_replied` /
    `outcome_recorded` added to the application-event type check.
22. **Follow-up sending** — blocked on an outbox/claim change
    (REVIEW-002 `UNIQUE(application_id)`; claim transitions the
    application). Approved follow-ups fail closed until REVIEW-005 or a
    follow-up migration relaxes uniqueness (e.g. `kind` + idempotency
    key) and extends `hb2_claim_send_slot` to follow-up rows under the
    same cap. Decide whether follow-ups count against the global cap
    and applicant daily limit (recommendation: yes to both).
23. **Inbound email setup** — Brevo inbound parsing vs Cloudflare Email
    Routing to the Worker, the reply address design (Reply-To is the
    applicant today, so organisation replies normally bypass
    HONEYBADGER; a routed reply-to would change that and needs consent/
    copy review), and setting `INBOUND_EMAIL_SECRET`. Nothing is
    connected; the webhook is 404 until then.
24. **Notification email digest** — no applicant preference field
    exists, so notifications are in-app only. A digest needs a
    preference + opt-in design (and must not become organisation
    contact; it is applicant-facing transactional email like sign-in
    links and the sent confirmation).
25. **Browser automation** — design only (§12 Stage 10). Cloudflare
    Browser Rendering plan/cost, per-site terms, CAPTCHA/login stop
    conditions and per-application approval all need decisions and
    separate approval before any build.
26. **Matching tuning** — deterministic v1 weights/threshold (≥50) are
    provisional; tune after live data. AI re-rank remains undecided and
    would need bounded-spend + consent design. Preference memories
    (categories/keywords) have no capture UI yet; matching uses them
    when present and history/memory signals otherwise.

27. **REVIEW-007 profile schema** — Stage 12 code is built against
    it (drop `hb2_ai_admins`/`hb2_agent_actions`, restore job
    vocabulary, avatar/display-name/use-email-photo columns) and
    degrades gracefully while absent. Remaining: user approval
    naming REVIEW-007, execution, behavior tests. Note the
    fail-safe: terminal `agent_task` rows would block the narrower
    job check and roll back for an explicit operator decision.
28. **Email-photo default** — `use_email_photo` defaults on per the
    2026-12-13 user request, with an account-page opt-out and copy
    disclosing the Gravatar hash sharing. Revisit if applicants
    object; turning the default off is a one-line schema/code change.
29. **Second human admin** — not built, and Stage 12 confirms the
    single-human-admin model. Adding a human later needs a role
    column + per-route checks.
30. **Avatar moderation** — uploaded profile photos are public and
    unmoderated (magic-byte/type/size validation only, no content
    scanning, same honesty rule as documents). Decide a takedown
    path (admin clear-avatar action) before real applicants arrive.


### Stage 18 — Fluffy black-and-white mascot (built 2026-12-13, local only)

User request: regenerate the honeybadger mascot exactly like the
supplied plush reference (grey-white fluffy hood/mantle, black fluffy
body/arms/legs, cream face, pink blush) in black and white, and
replace the current logo image with a transparent background.
`BUILD_STAGE` 17 → 18 (health stage 18; service-worker cache
`hb2-v18-1`). No schema change; cap untouched.

- **New mascot identity:** full-body plush character generated from
  the user's reference; source kept at `assets/mascot-source.webp`.
  White background removed by edge flood-fill + alpha matting with
  white decontamination (light fur preserved, no white halo verified
  visually on cream and dark). `assets/mascot.png` 512×512
  transparent, palette-quantized (~46KB).
- **Animation:** 12-frame sprite `assets/mascot-sprite.png`
  (3072×256, ~70KB) rebuilt for the full-body character: gentle body
  sway −4°..+4° around the base pivot, blink (cream eyelid overlays
  + closed-eye arcs at measured eye coordinates), wow mouth (wide →
  small "o" → wide, open mouth + tongue). 2.4s `steps(12)` loop,
  contact-sheet checked frame by frame; reduced motion freezes
  frame 1. Sidebar mascot 54px, hero 128px, mobile topbar 40px.
- **Icons regenerated** from the new mascot on cream `#faf9f5`:
  icon-192/512 (92% character), icon-maskable-512 (70% safe zone),
  apple-touch-icon 180, favicon 64 (head crop). Manifest names
  unchanged.
- **Legacy cartoon logo archived** to `assets/legacy-logo/`
  (logo, old mascot/sprite, old icons, old favicon); not shipped —
  preview-upload `ASSET_FILES` and SW precache reference only the
  new mascot assets.

Tests: `test-stage18.mjs` (17 checks: mascot/sprite transparency +
geometry + size budgets, icon/favicon dimensions, legacy archived
and unreferenced, CSS sprite sizes + reduced motion, home mascot
markup, SW v18 precache, manifest icons, cap/Brevo zero).
Disclosed assertion updates in older suites: health stage 17 → 18
and SW cache string only.


### Stage 19 — Full mascot animation set (built 2026-12-13, local only)

User approved the full set. New 8-frame state sprite
`assets/mascot-states.png` (2048×256, ~42KB: wave-a, wave-b,
giggle, heart-eyes, curious, sleepy, celebrate arms-up, working
eyes-down; PIL arm-layer rotation around shoulder pivots with
feathered fur-clone hole fill, eyelid/heart/mouth overlays at
measured face coordinates; contact-sheet checked, natural at
54–128px display sizes). `mascotHtml()` wraps every mascot in
`.mascot-wrap[data-mascot]` with laptop/Zzz/confetti overlays;
hero mascot is a real `<button>` (tap reaction, keyboard
accessible, aria-label "HONEYBADGER mascot"); sidebar/topbar stay
inside the home link (tap still reacts, no nested interactive).

Animation state table:

| State | Trigger | Motion |
|---|---|---|
| idle | always | sway/blink/wow sprite + fluff wiggle settle synced to 2.4s loop |
| wave | homepage hero load (incl. sign-in landing) | arm wave steps ×3, 1.7s |
| giggle + tap | tap/click mascot (900ms cooldown) | jump + 360° spin + closed happy eyes |
| curious | search input focus (blur clears) | head tilt frame, eyes up |
| heart | `?notice=saved` | heart-eyes frame 2.2s |
| working | `?notice=ai_drafted` / `discovery_done` | eyes-down frame + SVG laptop overlay + typing bob |
| hop | any other success notice | squash-stretch bounce ×2 |
| celebrate | `?notice=outcome_recorded` | arms-up dance + 24-piece brand-colour confetti burst |
| sleepy | 22:00–05:00 Africa/Freetown (Intl tz), hero | yawn frame + floating Zzz + slow sway |
| look-around | pointer move (fine pointers, rAF-throttled) | hero leans/rotates toward pointer (whole-character; pupil overlay rejected as uncanny on plush face) |

Sidebar/topbar mascots: idle, tap, hop and notice states; overlays
render but stay subtle at 40–54px. `prefers-reduced-motion`
disables everything (global kill + JS guard). No libraries,
CSP unchanged (inline SVG overlay only). BUILD_STAGE 19, SW cache
`hb2-v19-1`, states sprite precached + shipped via preview-upload.

Known simplification: celebration fires on any recorded outcome
(notice code does not distinguish interview/offer from rejection);
refine when outcome value is carried in the redirect.

Tests: `test-stage19.mjs` (23 checks: states sprite geometry/
budget, CSS states/keyframes/overlays, JS triggers incl. sleepy
timezone + look-around guards, hero button markup, SW/upload list,
cap/Brevo zero). Disclosed older-suite updates: health stage
18 → 19, SW cache string, Stage 16/18 sidebar markup assertions
updated for `.mascot-wrap`.


### Stage 20 — Homepage center mascot circle (built 2026-12-13, local only)

User request (like Jolly in the Muse app): mascot in the center,
before "What opportunity are you looking for?", at center top in a
circle box, static/sticky while opportunity cards scroll below,
close-up animated (head left/right, winking eyes, mouth slightly
opening/closing). BUILD_STAGE 20, SW cache `hb2-v20-1`. No schema
change; cap untouched.

- **Close-up sprite:** `assets/mascot-closeup-sprite.png`
  (3072×256, 12 frames, ~152KB palette-quantized transparent) from a
  head/shoulders crop of `mascot.png`: sway left/right (±5° around
  neck pivot), alternating winks, both-eye blink, mouth smile →
  tiny "o" → small open with tongue. Eyelid/mouth removal by
  clone-stamped face texture (no visible patches); contact sheet
  checked in circle mask frame by frame. 2.8s `steps(12)` loop.
- **Hero redesign:** centered circular frame (168px desktop,
  132px mobile, design-system ring/shadow, overflow hidden) above
  the headline; headline/lede/search/category tabs centered below.
  Sidebar/topbar mascots unchanged.
- **Sticky:** `.hero-mascot-sticky` is a direct child of the content
  column (sticky for the full page scroll), top 14px desktop /
  73px mobile (below topbar), cream fade + backdrop-blur band so
  matched/closing-soon/latest cards pass beneath cleanly.
  Wrapper `pointer-events: none`; only the circle button receives
  taps, so search/tabs/cards are never blocked. Scroll >220px
  shrinks the circle (scale 0.62/0.58, rAF-throttled passive
  listener); reduced motion: no shrink, static frame.
- **States in circle:** arm wave would crop, so load greeting is a
  wink + hop ("greet"); tap jump/spin/giggle retained; heart state
  shows SVG hearts over the eyes; curious tilt, sleepy blink-frame
  + Zzz, working laptop overlay, celebrate dance + confetti all
  stay on the close-up sprite (never switches to full-body frames).

Tests: `test-stage20.mjs` (20 checks: closeup sprite geometry/
transparency/budget, sticky CSS + backdrop + sizes/offsets, loop,
compact shrink + reduced motion, circle state overrides, centered
hero, JS greet/shrink/tap, markup order mascot → headline →
search, sidebar unchanged, empty state, SW v20 precache, upload
list, cap/Brevo zero). Disclosed older-suite updates: health stage
19 → 20, SW cache string, Stage 16/18/19 hero markup assertions
updated to the close-up circle.


### Stage 21 — Homepage center mascot circle removed (built 2026-12-13, local only)

User decision: remove the mascot in the homepage center. The
Stage 20 sticky circle, close-up sprite rendering, scroll shrink
and pointer look-around are removed. Homepage hero is headline
"What opportunity are you looking for?" first, then lede, search
and category tabs (centered design-system hero retained).
BUILD_STAGE 21, SW cache `hb2-v21-1`. No schema change; cap
untouched.

- Sidebar/topbar animated mascot stays and now carries all mascot
  states: wave greeting on homepage load, tap giggle/jump/spin,
  curious tilt on search focus, heart-eyes on save, working on
  AI-draft/discovery notices, hop on success, celebrate +
  confetti on outcome, sleepy Zzz 22:00–05:00 Africa/Freetown.
  Dropped cleanly: close-up wink/mouth loop, sticky shrink,
  look-around lean, greet state.
- `assets/mascot-closeup-sprite.png` kept in repo, removed from
  SW precache and preview-upload list (not shipped).

Tests: `test-stage20.mjs` rewritten + `test-stage21.mjs` (14
checks each: no circle/sticky/closeup markup or CSS, headline
before search, sidebar mascot + states retained, SW v21 without
closeup precache, upload list, cap/Brevo zero). Disclosed
older-suite updates: health stage 20 → 21, SW cache string,
Stage 16/18/19 hero assertions updated to removal.


### Stage 22 — Jolly-style mascot animations (built 2026-12-13, local only)

Fourteen new sidebar/topbar mascot states (music removed Stage 23, leaving thirteen) (no homepage center
mascot; Stage 21 removal stands). CSS keyframes + bold inline SVG
overlays reusing the Stage 19 state frames; no new image assets.
BUILD_STAGE 22, SW cache `hb2-v22-1`. No schema change; cap
untouched. Reduced motion disables everything (global CSS kill +
JS guard).

| State | Animation | Trigger |
|---|---|---|
| dance | side-to-side + arm-frame swing | Friday 17:00–23:59 Africa/Freetown ambient (triple-tap trigger removed Stage 23) |
| flip | backflip + confetti | outcome interview (and after trophy/graduation on offer) |
| notes | notebook + pencil scribble | `ai_drafted` notice |
| making | hammer swing | `discovery_done` notice (augments working laptop state, which remains for other working moments) |
| waking | stretch + sleepy frame | homepage load 05:00–08:00 Freetown, once |
| graduation | cap toss + hop | scholarship/admission detail; offer outcome sequence |
| search | magnifying-glass peer | search results page load, brief |
| thinking | thought bubbles | Matched for you section present |
| typing | envelope + typing bob | `queued` notice |
| calendar | calendar page flip | unread deadline_reminder notification |
| trophy | trophy lift | offer outcome (redirect now carries `&outcome=`) |
| backpack | backpack walk-in-place | fellowship/internship detail with country_code set and not SL (remote without country is not abroad) |
| connecting | orbiting stars/dots | unread match_found notification (beats calendar) |

Priority system (higher wins; timed states restore the ambient
time state): 100 trophy/flip/celebrate, 80 graduation/connecting/calendar, 60 notes/making/working/typing,
50 heart/search/thinking/backpack, 40 wave/waking,
30 curious, 10 ambient (sleepy 22:00–05:00, Friday dance;
waking is greeting-only — time windows never overlap). Outcome
refinement: offer = trophy → graduation → flip + confetti;
interview = flip + confetti; rejected/no_response = gentle hop
only (no celebration); legacy outcome links without the outcome
parameter keep celebrate + confetti. First-queued milestone flip
is not detectable from notice codes, so queued plays typing.

Tests: `test-stage22.mjs` (27 checks: state/overlay CSS, priority
JS, notice/context/notification/time/triple-tap triggers, detail
context rules incl. SL/remote exclusions, empty-state music,
matched thinking, notification markers, SW v22, cap/Brevo zero).
Disclosed older-suite updates: health stage 21 → 22, SW cache
string, Stage 19/20/21 JS assertions updated to the priority-based
`playMascot` calls and triple-tap handler.

### Stage 23 — music + triple-tap mascot animations removed (built 2026-12-13, local only)

User decision 2026-12-13: playing-music animation and triple-tap
animation effect removed. Music state, headphones SVG overlay,
music CSS/keyframes and all empty-state `music` contexts deleted;
empty states (home listings, search no results, category empty,
saved empty) render normally with the idle mascot. Triple-tap
counting JS deleted, and the Friday 17:00–23:59 Africa/Freetown ambient dance stays (dance is
now ambient-only, priority 10; priority 80 is graduation/
connecting/calendar). Backpack walk reuses the renamed
`hb-mascot-bob` keyframes. BUILD_STAGE 23, SW cache `hb2-v23-1`.
No schema change; cap untouched; reduced motion unchanged.

Tests: `test-stage23.mjs` (15 checks: no music state/overlay/
keyframes/context, no tap counting, Friday dance + sleepy
retained, empty states music-free, SW v23, cap/Brevo zero;
tap assertions superseded by Stage 24). Disclosed older-suite updates: health stage 22 → 23 and
SW cache string in suites 2–22; Stage 22 suite assertions for
music/triple-tap replaced with removal assertions (13 states,
overlays without headphones).

### Stage 24 — all tap mascot effects removed (built 2026-12-13, local only)

User decision 2026-12-13: remove any tap mascot effects
(tapping turned the mascot upside down via the jump/spin).
Tap/click handler, giggle state and `is-tapped` jump/spin
keyframes deleted; mascot is non-interactive (`span role=img`
inside the sidebar/topbar brand home link, which remains).
Ambient/context animations unchanged: idle sway/blink/wow,
wave, Friday-evening dance, sleepy, curious, heart, working/
notes/making/typing, graduation/search/thinking/calendar/
trophy/backpack/connecting, success hop, celebration/flip.
BUILD_STAGE 24, SW cache `hb2-v24-1`. No schema change; cap
untouched; reduced motion unchanged.

Tests: `test-stage24.mjs` (13 checks: no tap handler/giggle/
is-tapped/tap-spin in CSS, JS or worker source, non-interactive
mascot markup with brand home link retained, ambient/context
states retained, SW v24, cap/Brevo zero). Disclosed older-suite
updates: health stage 23 → 24 and SW cache string in suites
2–23; Stage 19/20/21/22/23 tap assertions replaced with
removal assertions.

### Stage 25 — honey jelly mascot, animation fit audit (built 2026-12-13, local only)

User decision 2026-12-13: replace the fluffy black-and-white
plush mascot with the supplied honey jelly character (amber
translucent blob, bubbles inside, black eyes, smile, small
arms/legs; `assets/mascot-source.jpg`). Checkerboard baked
into the source removed to true transparency (edge-connected
low-saturation flood fill + erosion/feather; verified on
cream, dark and magenta, no checker fringe). `mascot.png`
512 transparent; idle sprite rebuilt as jelly wobble
(squash-stretch sway, blink, wow mouth); states sprite
rebuilt (wave arm, heart eyes, curious, sleepy, celebrate
arms-up, working eyes-down); favicon + PWA icons regenerated
on cream. Fluffy plush source archived to
`assets/legacy-logo/plush/mascot-source.webp` (derived plush
assets regenerable from it).

Animation fit audit — kept: idle wobble/blink/wow, wave,
hop, dance (Friday ambient), flip, heart eyes (repositioned
to jelly eyes), curious tilt, sleepy Zzz, waking stretch,
celebration confetti, graduation cap, magnifying glass,
thinking bubbles, typing envelope, calendar flip, trophy
(darkened for contrast on amber), connecting stars, notes,
making hammer, working laptop, search peer. Removed:
backpack travel state + overlay + detail context (straps do
not sit on a jelly body; fellowship/internship abroad now
carries no mascot context) and fluff wiggle (no fur; renamed
jelly jiggle squash settle). Stage 23/24 removals stay
removed (music, triple-tap, all tap effects); no homepage
center mascot. BUILD_STAGE 25, SW cache `hb2-v25-1`. No
schema change; cap untouched; reduced motion unchanged.

Tests: `test-stage25.mjs` (21 checks: transparency/geometry,
icons, source/archive, jelly jiggle, backpack absent, kept
animations present, no music/tap/center returns, SW v25,
cap/Brevo zero). Disclosed older-suite updates: health
stage 24 → 25 and SW cache string in suites 2–24; Stage
19/24 fluff-wiggle assertions renamed to jelly jiggle; Stage
22/23 backpack assertions replaced with removal assertions.

### Stage 26 — all logo/mascot/image animations removed, static logo (built 2026-12-13, local only)

User decision 2026-12-13: remove all logo animations and all
image animation effects and code; the transparent-background
honey jelly mascot is a static logo image. Sidebar/topbar
brand renders `<img class="mascot" src="/assets/mascot.png"
alt="HONEYBADGER mascot">` (54px sidebar, 40px topbar,
object-fit contain) inside the brand home link. Favicon and
PWA icons unchanged (already static).

Removed inventory:
- Idle sprite animation (wobble/sway, blink, wow mouth) and
  jelly jiggle; `mascot-sprite.png` archived to
  `assets/legacy-logo/honey-jelly-animated/`, unshipped.
- All mascot states and overlays: wave, heart eyes, curious,
  sleepy Zzz, celebrate + confetti, working laptop, dance
  (Friday ambient), flip, notes, making hammer, waking,
  graduation cap, search magnifier, thinking bubbles, typing
  envelope, calendar flip, trophy, connecting stars, happy
  hop; `mascot-states.png` and `mascot-closeup-sprite.png`
  archived alongside, unshipped.
- Mascot JS state machine entirely: priority system, notice/
  context/notification/time (Africa/Freetown) triggers,
  search-focus curious, confetti burst, reduced-motion mascot
  guard; server-rendered `data-mascot` / `data-mascot-context`
  / notification trigger markers deleted.
- Other image animations: avatar scale-in, skeleton shimmer
  behind organisation-logo/avatar placeholders (placeholders
  are now plain static tiles; broken-image tile swap retained),
  gear-icon hover rotate. No image hover transforms existed.

Scope boundary: non-image UI motion is retained — page
fade-rise, card stagger/hover/press, drawer slide + overlay
fade, urgent-deadline badge pulse, success checkmark draw,
button/row press states, theme colour transitions, and the
prefers-reduced-motion kill block. BUILD_STAGE 26, SW cache
`hb2-v26-1` (precaches static `mascot.png` only; upload list
likewise). No schema change; cap untouched.

Tests: `test-stage26.mjs` (24 checks: static img markup
sidebar/topbar/admin, alt text, brand links, no mascot/image
animation identifiers in CSS/JS/worker, sprites archived and
unshipped in SW/upload list, static icons, UI motion retained,
context markers gone, cap/Brevo zero). Disclosed older-suite
updates: health stage 25 → 26 and SW cache string in suites
2–25; Stage 15 skeleton/avatar/gear assertions, Stage 16/18
sprite assertions, Stage 19–25 mascot-state/trigger assertions
replaced with removal assertions (counts: Stage 15 42→39,
Stage 16 15→13, Stage 25 21→20; others unchanged). Suites
2–26: 930 checks.

### Stage 27 — theme control text fix (built 2026-12-13, local only)

User feedback 2026-12-13 (sidebar drawer screenshot): the
"Theme" label was grey and not bold in the light theme; the
label and the select text ("System") must be bold black on
the light theme and white on the dark theme. Root cause:
`.theme-label` used `color: var(--muted)` with no weight;
`.theme-select` was ink but weight 500.

Fix: `.theme-label` and `.theme-select` (and its `option`s)
now use `color: var(--ink)` with `font-weight: 700`. The
`--ink` token resolves to #141413 in the light theme and
#faf9f5 in the dark theme, so one rule is correct in both.
Select background stays `var(--input-bg)` (#faf9f5 light,
#252320 dark), border `var(--hairline)`; native chevron and
dropdown follow the resolved theme via the `color-scheme`
declared on `:root` (light/dark) plus `color-scheme:
inherit` on the select; focus ring retained; label added to
the theme-switch colour transitions. Applies to every theme
control (sidebar, account, settings, admin sidebar/account)
since all share `themeSelector()`.

Contrast (WCAG): light label ink on sidebar #f5f0e8 =
16.25:1; light select ink on #faf9f5 = 17.50:1; dark label
ink on sidebar #1f1e1b = 15.82:1; dark select ink on
#252320 = 14.88:1 — all AAA (old muted label was 4.77:1).

Scope check: `.form-label` already ink (unchanged);
`.nav-section-label` remains muted uppercase by design
(section eyebrow, not the reported bug) — theme control
only. BUILD_STAGE 27, SW cache `hb2-v27-1`. No schema
change; cap untouched.

Tests: `test-stage27.mjs` (17 checks: light/dark ink +
color-scheme + surface tokens, label/select/option bold ink
rules, focus ring, transition, four AAA contrast ratios,
sidebar markup with System/Light/Dark, scope guard, SW v27,
cap/Brevo zero). Disclosed older-suite updates: health
stage 26 → 27 and SW cache string in suites 2–26. Suites
2–27: 947 checks.

## Stage 28 — homepage search label removed (2026-12-13)

User request: remove the "Search opportunities" text above the
homepage search bar. Root cause: the label carried the `hidden`
attribute, but `.theme-label { display: block; }` overrode it, so
the label rendered visibly. Fix: label element removed from the
homepage hero search and the identical /search page search form;
input keeps placeholder "Search opportunities" and gains
`aria-label="Search opportunities"` for accessibility. Defensive
CSS guard added: `[hidden] { display: none !important; }` so no
component display rule can resurrect hidden elements. Category
pages have no such label (checked). BUILD_STAGE 28, SW cache
`hb2-v28-1`. No schema change; cap untouched.

Tests: `test-stage28.mjs` (10 checks). Disclosed older-suite
updates: health stage 27 -> 28 and SW cache string in suites
2-27. Suites 2-28: 957 checks.

## Stage 29 — Source Pool (2026-12-13)

User-approved: a pool of sources to pick from, instead of only
searching and adding manually. Admin page `/admin/sources/pool`
(linked from the admin nav and a "Browse source pool" button on
Sources). Curated catalog embedded in code (`SOURCE_POOL`, no DB
table): name, description, category, adapter, feed/page URL,
homepage, terms note, robots note, region focus. Cards show
category/region/adapter, feed URL, terms and robots notes, and a
state button: "Add to my sources", disabled "Added", or disabled
"Active" (matched by feed URL, or homepage + name). Category
filter chips and a search box (server-side GET). Manual adding in
Sources is unchanged.

Add action (POST, origin + CSRF checked): creates an
`hb2_sources` row INACTIVE, `terms_reviewed_at` and
`robots_reviewed_at` null, `auto_publish` false, `max_items` 20,
category/country defaults from the catalog entry, terms/robots
notes copied into the source notes. The admin must still review
and activate in Sources — safety model unchanged, nothing is
crawled or seeded automatically. Duplicate feed URL is rejected
gracefully with a notice (also on unique-name conflict). Audit
action `source_pool_added`. BUILD_STAGE 29, SW cache `hb2-v29-1`.
No schema change; cap untouched.

Catalog verification 2026-12-13 (curl with the HONEYBADGER user
agent; feed/page HTTP status + content type, robots.txt checked
for the feed path). Included (14):

| Entry | Adapter | Verified |
|---|---|---|
| ReliefWeb Jobs RSS | rss | 200 application/rss+xml; robots: feed path not disallowed |
| ReliefWeb Jobs — Africa RSS | rss | 200 application/rss+xml |
| ReliefWeb Training RSS | rss | 200 application/rss+xml |
| OpportunityDesk feed | rss | 200 application/rss+xml; robots content-signal preamble, no feed disallow |
| OpportunityDesk Scholarships feed | rss | 200 application/rss+xml |
| OpportunityDesk Fellowships feed | rss | 200 application/rss+xml |
| Opportunities for Africans feed | rss | 200 application/rss+xml; robots empty Disallow |
| Funds for NGOs feed | rss | 200 application/rss+xml; robots.txt 403 (unconfirmed, noted on card; discovery fails closed) |
| Scholars4Dev feed | rss | 200 application/rss+xml; robots only /wp-admin/ disallowed |
| NGO Jobs in Africa feed | rss | 200 application/rss+xml; robots feed path allowed |
| NGO Jobs in Africa — Sierra Leone search feed | rss | 200 application/rss+xml |
| Careers.sl jobs page | html_list /jobs/* | 200 text/html; robots Allow /; app-rendered listing (noted) |
| Idealist jobs page | html_list /en/job/* | 200 text/html; robots jobs path not disallowed; app-rendered (noted) |
| Youth Opportunities browse page | html_list | 200 text/html; robots only /wp-admin/ disallowed; no working RSS found |

Rejected candidates (verified 2026-12-13, not included):
AfterSchoolAfrica feed (200 RSS but robots.txt disallows `*/feed`);
Youth Opportunities RSS (404); Scholarship Positions feed
(connection failed / bot wall); UNDP jobs (403 access denied);
DevelopmentAid (403 bot check); Impactpool (403 bot check); Devex
jobs (403); UN Careers (200 but JS app shell with no listing links
and robots.txt 403); JobSearch Sierra Leone (200 Wix site, /jobs
404, no usable listing links); MyJobMag Sierra Leone (404);
VacancyMail Sierra Leone and findajobinsierraleone.com
(connection failed); Opportunities Circle feed (200 HTML, not a
feed); Advance Africa feed (404).

Tests: `test-stage29.mjs` (18 checks: health stage 29, pool
admin-only, catalog cards/https/terms+robots notes, filter chips
+ search, nav link, category filter, Sources pool link + manual
add retained, CSRF required, add creates inactive/unreviewed/
auto-publish-off with config, audit entry, duplicate graceful,
Added/Active states, unknown id 404, SW v29, cap/Brevo zero).
Disclosed older-suite updates: health stage 28 -> 29 and SW
cache string in suites 2-28. Suites 2-29: 975 checks.

## Stage 30 — Opportunity Browser + expanded pools + brand removal (2026-12-13)

User requests: (A) the Stage 29 source pool was too small — build a
powerful website browser to search authentic opportunities
worldwide, with a source pool per category (Jobs, Scholarships,
Grants, Fellowships, Internships, Training, Admissions) covering
government institutions, NGOs, private companies and more;
(B) on laptop two HONEYBADGER brands showed — remove the logo +
HONEYBADGER text at the extreme top-left (desktop sidebar brand
block, applicant and admin). The mobile topbar brand is kept;
sidebar nav and profile bottom are unchanged; brand/home remains
via the topbar and nav Home. BUILD_STAGE 30, SW cache `hb2-v30-1`.
No schema change; cap untouched; nothing seeded.

### Expanded source pools

Catalog grew 14 -> **112 verified entries**, each with a `sector`
field (government / ngo_un / private / university / aggregator).
Pool page `/admin/sources/pool` now has category tabs with counts
(plural slugs: `?category=jobs|scholarships|grants|fellowships|
internships|training|admissions`; singular values still accepted),
sector filter chips with counts, and search. Mixed aggregators
appear in every category pool. Counts (category pool size includes
the 6 mixed entries): Jobs 57, Scholarships 27, Grants 16,
Fellowships 11, Internships 12, Training 13, Admissions 12,
Mixed 6. By sector: NGO/UN 42, Government 27, Aggregator 19,
Private company 17, University 7. Add-to-sources behaviour is
unchanged (inactive, terms/robots unreviewed, auto-publish off).

Verification 2026-12-13: every expansion entry's feed/listing URL
returned HTTP 200 under the honest HONEYBADGER user agent (RSS
bodies checked as XML) and robots.txt was checked for the listing
path; per-entry notes are on the cards. Notable caveats recorded
on cards: After School Africa uses its listing page, never its
robots-disallowed feed; EducationUSA robots.txt 403 and WHO
robots.txt 406 (unconfirmed; discovery fails closed); African
Union Content-Signal search=yes/ai-train=no/use=reference (admin
review before activating); app-rendered portals (Grants.gov, EU
Funding & Tenders, UN Careers, Careers.sl, Idealist) may yield few
discovery links. Rejected after verification (not included):
Chevening, Australia Awards, FutureLearn, University of Sierra
Leone, Save the Children jobs, CRS careers, TotalEnergies careers
(connection failed); UNDP/UNEP/UNHCR careers, UNJobs, AfDB, DRC,
IMF, IOM, Mercy Ships, Partners In Health, USAID, World Vision,
Ashoka, YALI, Orange Knowledge programme page, British Council
Study UK, UNESCO fellowships (403/bot wall); BRAC career, GIZ jobs,
MSF work-us, MTN careers, UNAIDS vacancies, UNOPS careers, African
Union scholarships (404 at checked URLs); Gates Cambridge (410);
CSC China (412); IPAM Sierra Leone (HTTP only, no HTTPS); Study in
Korea portal (session/locale redirect, deep pages 404).

### Opportunity Browser (`/admin/browser`, admin only)

Search form: words + category + sector + optional country/region.
Query builder appends authenticity terms per category (e.g. jobs:
"careers vacancy apply deadline"; scholarships: "scholarship apply
deadline fully funded") and sector hints (government official /
NGO United Nations agency / company careers / university).
Keyless web search verified live 2026-12-13: **Bing search RSS**
(`bing.com/search?format=rss`) returned 200 with items under the
honest UA; DuckDuckGo html/lite returned 202 (bot wall) and is not
used. Bing RSS is unofficial and its copyright notice restricts
reuse, so results render only to the single admin for review,
every result must be verified on the official site, imports are
drafts only, and a future official search API should replace it.

Result cards: title, domain, sector guess, snippet, authenticity
badge — "Official government domain" (.gov/.gov.xx/.gob.xx/.go.xx/
.mil/europa.eu/au.int/ecowas.int), "Official university domain"
(.edu/.edu.xx/.ac.xx), "Known organisation: <pool entry>" (domain
matches a verified pool homepage), else "Unknown — verify on
official site" (.org/.int guessed NGO/UN, other domains company).
Actions per result: **Preview** (SSRF-guarded fetch, robots
respected fail-closed, login walls rejected; deterministic
extraction of title/organisation/deadline/application email/apply
link plus evidence-checked AI extraction when configured, with
warnings for unknown domain / missing deadline / missing apply
route), **Import as draft** (re-fetches and re-extracts server-side,
duplicate source_url rejected, draft only — never auto-publish;
hangs off an inactive "Opportunity Browser imports" manual source
created on first import), **Add site as source** (RSS/Atom feed
discovery from `<link rel="alternate">`; falls back to html_list;
created inactive/unreviewed/auto-publish off), **Open site**.
Rate limits: search 30/hour (`admin_browser_search`), page fetches
60/hour (`admin_browser_fetch`), keyed by admin id hash. Audit
actions `browser_search` (category/sector/result count, no raw
query), `browser_preview`, `browser_import_draft`,
`browser_source_added`. No applicant-facing browser.

Limitations: search endpoint unofficial and may break or throttle;
results need admin verification (badges are heuristics, not proof);
JS portals preview poorly; import is draft-only and the admin
completes/reviews before publishing; no fee-to-apply warning copy
is shown on results.

Tests: `test-stage30.mjs` (26 checks: health stage 30, sidebar
brand absent + topbar brand kept applicant/admin, browser
admin-only, catalog 112 cards/category tabs/sector chips/sector
labels/no http feeds, jobs plural slug, scholarships+government
filter, browser form, search CSRF, mocked Bing RSS parsing +
badges + actions, audit without raw query, preview extraction,
import draft-only + audit + duplicate, add-source feed discovery
RSS + html_list fallback + audit, SSRF private URL rejected,
30/hour rate limit, SW v30, cap/Brevo zero). Disclosed
older-suite updates: health stage 29 -> 30 and SW cache string in
suites 2-29; Stage 16/17/24/26 sidebar-brand assertions replaced
with Stage 30 removal assertions; Stage 29 pool-chip expectation
updated to plural category slug. Suites 2-30: 1001 checks.

## Stage 31 — Footer + About/Privacy/Terms/Contact (2026-12-15)

User approved adding a footer (2026-12-15; previously no page
footer existed, only the sidebar bottom block). BUILD_STAGE 31,
SW cache `hb2-v31-1`. No schema change; cap untouched.

### Footer

Applicant pages (every page through `layout()`, including the
offline fallback) end with a dark footer band: `--footer-bg`
#181715 in light theme, #1f1e1b (elevated surface) in dark theme
so the band still reads against the dark canvas; ink #faf9f5,
body #d8d2c4, links #e8e4da, column headings amber #e8a55a — all
AA or better on both backgrounds (worst case heading 7.91:1 on
#1f1e1b, computed in test-stage31). Columns: static honey jelly
logo + HONEYBADGER + tagline "Verified scholarships, jobs,
grants, fellowships, internships, training and admissions.";
Opportunities (all 7 category links); Company (About, Contact);
Legal (Privacy, Terms). Bottom bar: "© 2026 HONEYBADGER. All
rights reserved." + "Made in Sierra Leone". Footer logo is a
separate `.footer-mascot` class (44px, decorative alt) so the
Stage 26/30 single-topbar-mascot assertions still hold; no image
animation (Stage 26 rule). Links are 44px tap targets; columns
stack to one column at ≤820px; footer sits inside `.main` (not
under the sidebar) with `margin-top: auto`.

Admin decision: admin pages get only a minimal copyright line
(`.admin-footer`: © line + Privacy/Terms/Contact links), not the
full marketing footer — admin is a working dashboard.

### Information pages

Public routes `/about`, `/privacy`, `/terms`, `/contact`
(GET/HEAD only, POST 405), rendered through the applicant layout
with the Stage 17 nav bar (Back home + breadcrumb + Home) and
the footer. Copy is plain language and accurate to the system
as built; Privacy and Terms show "Last updated 15 December
2026". **Draft pending legal review** — wording has not been
reviewed by a lawyer; consent version remains 2026-12-13.1
provisional until final wording is approved.

- About: discovery from approved sources, checked rewrite into
  the standard template, expiry removal, save/documents/apply
  help, approval-before-sending and review-first default, full
  automation only by explicit opt-in, assisted-apply on official
  sites, FENWOKE founder context with no invented claims or
  numbers.
- Privacy: data collected (account, profile/documents,
  applications, consents, hashed-identifier audit records);
  passwordless 10-minute single-use links, hash-only storage;
  AI processing via OpenRouter under consent (revocable in
  Settings); providers Supabase / Cloudflare / Brevo /
  OpenRouter / Gravatar email-photo lookup with opt-out and
  initial-tile fallback, email never displayed; documents
  private, type/size checked, NOT antivirus-scanned; cookies
  session + theme only, no advertising/tracking; retention
  (expired links/sessions cleaned up, account data kept while
  the account exists); rights access/correction/deletion via
  Contact, honestly stating self-service deletion is not built
  yet and deletion is administrator-handled; no sale of data.
- Terms: accurate information, account/email security,
  approval gate (never sent without applicant approval;
  full-automation authorisation revocable), opportunity
  information from external sources — verify on the official
  site, deadlines and automatic expiry, no guarantee of
  selection, acceptable use (truthful documents, no spam/
  impersonation, no attacks, upload rights, not
  antivirus-scanned), suspension/closure, plain liability
  limits, changes published with a new date.
- Contact: mailto button to abudavidmckenn5@gmail.com plus what
  to include (account/data requests from the account email,
  opportunity corrections with official link, sign-in problems;
  never send a sign-in link/password/code). No form — inbound
  email routing is not connected yet.

Register page consent fieldset and Settings consent section now
link the Privacy Policy and Terms of Use.

Tests: `test-stage31.mjs` (26 checks: health stage 31, footer
brand/tagline/copyright/Made in Sierra Leone, all footer links,
static-logo counts, footer on home/search/register/sign-in/
settings, register + settings consent links, four info pages
200 + nav bar + footer + key copy, POST 405, footer links
resolve 200, admin minimal footer without site footer, footer
CSS tokens both themes, 44px links + mobile stack, footer
contrast AA computed in-test, SW v31, cap/Brevo zero).
Disclosed older-suite updates: health stage 30 -> 31 and SW
cache string in suites 2-30 (counts unchanged). Suites 2-31:
1027 checks.

## Stage 32 — Entire footer deleted (2026-12-15)

User request 2026-12-15: "Delete this entire footer it gives
every information about my company honeybadger to the public
which is not good." This reverses the Stage 31 footer (added
the same day at user approval); a removed feature stays removed
unless the user asks again.

Removed:

- Applicant site footer component (`siteFooterHtml`) and its
  call in the applicant layout: brand/tagline column, category
  links, Company (About/Contact) and Legal (Privacy/Terms)
  columns, copyright / "Made in Sierra Leone" bottom bar.
- Admin minimal footer (`adminFooterHtml`) and its call in the
  admin layout: copyright line and Privacy/Terms/Contact links.
- All footer CSS: `--footer-*` tokens in both themes,
  `.site-footer*`, `.footer-*`, `.admin-footer*` rules and the
  footer mobile-stack media query. The sidebar profile/theme
  block class was renamed `.sidebar-footer` -> `.sidebar-bottom`
  so no footer markup/CSS remains (it is navigation chrome, not
  a page footer). The Stage 10 email tracking-reference footer
  is unrelated application functionality and is unchanged.
- About and Contact pages and routes: `/about` and `/contact`
  now fall through to the 404 page (GET and POST). All links to
  them removed.

Retained, deliberately: Privacy (`/privacy`) and Terms
(`/terms`) remain ONLY as consent-linked legal pages — linked
from the register consent area and the Settings consent
section, where applicants agree to them; they are not linked
from navigation or any footer. Their copy is unchanged except
Contact-page links became mailto links to the contact email
(data/deletion requests still need a route). Draft pending
legal review note from Stage 31 still applies; consent version
remains 2026-12-13.1 provisional. BUILD_STAGE 32, SW cache
`hb2-v32-1`. No schema change.

Tests: `test-stage32.mjs` (22 checks: health stage 32, no
footer/company-info markers on home/search/register/sign-in/
category/privacy/terms/settings/admin, register + settings
consent Privacy/Terms links retained, /about + /contact 404
GET+POST, /privacy + /terms 200, footer CSS/JS deleted, SW
v32, cap/Brevo zero). Stage 31 suite rewritten to removal
assertions (26 -> 17 checks: footer absence, consent links,
legal pages retained, About/Contact 404, admin footer absence,
CSS deletion). Disclosed older-suite updates: health stage
31 -> 32 and SW cache string in suites 2-30 (counts unchanged).
Suites 2-32: 1040 checks.

## Stage 33 — Service providers removed from Privacy (2026-12-15)

User request 2026-12-15: under Privacy, delete the service
providers part. The Privacy page no longer has a "Service
providers" section and names no provider brands (Supabase,
Cloudflare, Brevo, OpenRouter, Gravatar all removed from public
copy). Generic wording only, where needed for meaning:

- AI processing: information is sent to "an AI processing
  service" (was: named AI provider).
- New generic "Sharing your information" paragraphs replace the
  deleted section: trusted service companies run HONEYBADGER
  (store data, run the website, deliver email, provide AI
  processing, check for a profile photo), they process
  information only on our behalf, and personal information is
  not sold. The profile-photo lookup disclosure is retained
  generically (email hash shared with the lookup service, opt-out
  in account, initial-letter tile fallback, email never
  displayed).
- Applicant and admin account email-photo toggles: "through a
  profile photo lookup service; a hash of your email address is
  shared with that service" (was: named photo provider).
- Terms page and register/settings consent copy were checked:
  no provider brand names were present there (already generic);
  unchanged.

Internal code, comments, environment binding names, functional
domains (avatar image URL, CSP/script hosts, API endpoints) and
this specification keep the real provider names — only public,
user-visible copy is generic. Privacy/Terms remain consent-linked
only (Stage 32); draft pending legal review; consent version
remains 2026-12-13.1 provisional. BUILD_STAGE 33, SW cache
`hb2-v33-1`. No schema change.

Tests: `test-stage33.mjs` (15 checks: health stage 33, Privacy
200 with no Service providers section and zero provider brand
names, generic sharing/AI/photo-lookup wording, key privacy
points retained, Terms + register consent + settings + applicant
and admin account toggles brand-free in copy with legal links
retained, /about + /contact still 404, SW v33, cap/Brevo zero).
Disclosed older-suite updates: health stage 32 -> 33 and SW cache
string in suites 2-32 (counts unchanged); Stage 31 suite Privacy
key-copy phrases updated from provider names to the generic
wording. Suites 2-33: 1055 checks.

## Stage 34 — Hamburger to the right (2026-12-15)

User approved 2026-12-15: the hamburger icon sat left of the
logo, disturbing the HONEYBADGER brand; it moves to the right.

- Mobile topbar (applicant and admin): brand first — static
  honey jelly logo + HONEYBADGER (admin: HONEYBADGER Admin) —
  flush left (`.topbar-home` left padding 0), hamburger button
  last, flush right (`.topbar` `justify-content: space-between`,
  `.menu-button` `margin-left: auto`), 44px target retained,
  `aria-expanded` / `aria-controls="sidebar"` retained and the
  label switches Open/Close navigation with state.
- Drawer slides in from the right to match: at ≤820px the
  sidebar is fixed `right: 0` (`left: auto`), width
  `min(260px, 88vw)`, left hairline border instead of right,
  hidden at `translateX(100%)`, `.open` at `translateX(0)`,
  same 180ms slide and overlay fade. Overlay click, nav-link
  click and Escape still close it.
- Focus handling: opening moves focus to the first drawer
  control; closing via overlay or Escape returns focus to the
  hamburger; a closed mobile drawer is `inert` so it is not
  keyboard-focusable off-canvas (synced on breakpoint change);
  the desktop sidebar is never inert.
- Desktop unchanged: left sticky sidebar, topbar hidden, no
  top-left sidebar brand (Stage 30). BUILD_STAGE 34, SW cache
  `hb2-v34-1`. No schema change.

Tests: `test-stage34.mjs` (17 checks: health stage 34,
applicant + admin topbar brand-before-hamburger order with
mascot/text inside the brand link, aria retained, no duplicate
sidebar brand, topbar space-between + hamburger margin/44px,
brand flush left, drawer right-anchored `translateX(100%)`
with no left-drawer transform remaining, open state/slide
retained, desktop sidebar/topbar unchanged, JS toggle/overlay/
nav-close/Escape/focus-return/first-focus/inert, SW v34,
cap/Brevo zero). Disclosed older-suite updates: health stage
33 -> 34 and SW cache string in suites 2-33 (counts
unchanged). Suites 2-34: 1072 checks.

## Stage 35 — Dotted mascot opening + theme toggle icon (2026-12-15)

User requests 2026-12-15: a DeerFlow-style website opening —
twinkling star dots forming the honey jelly mascot — with a
dark/light theme icon at the top of the opening page so people
can change the mode as they like.

- Homepage hero is now a full-width opening section
  (`.opening-hero`, `min-height: 92dvh` desktop / `88dvh`
  mobile; the home page uses the wide content column and the
  listings sit in a centred `.home-sections` column below,
  unchanged). A canvas particle silhouette is sampled at
  runtime in app.js from the same-origin static mascot image
  (`/assets/mascot.png`, no CORS issue, CSP unchanged): the
  image is drawn to a 160x160 sample canvas, alpha > 80 decides
  where a dot exists and the pixel colour gives its honey tone.
  Grid step 4 desktop / 5 mobile, thinned evenly to the
  performance cap (900 desktop / 500 mobile particles;
  devicePixelRatio capped at 2). Dots assemble into the mascot
  shape on load (1.4s ease-out from random offsets), twinkle
  with individual phase/speed, drift gently and repel from the
  pointer/touch within 110px, then reform. Dark mode
  (`--opening-bg: #121110`) brightens dots and adds a sparse
  halo (every sixth dot, no per-dot shadowBlur); light mode
  (cream `#faf9f5`) deepens the amber. Rendering pauses when
  the tab is hidden or the hero is offscreen
  (IntersectionObserver + visibilitychange) and rebuilds on
  resize (debounced).
- Content over the canvas: HONEYBADGER display title with a
  cream/ink-to-amber gradient (AA: text colours checked in
  tests), the line "Verified scholarships, jobs, grants,
  fellowships, internships, training and admissions.", then the
  existing search bar + Search button and category tabs in the
  hero lower third — search function is not lost and needs no
  scroll. The previous question headline ("What opportunity
  are you looking for?") is replaced by the brand title.
  Closing soon / Latest sections below the hero are unchanged.
- Theme toggle icon button at the hero top-right (44px, sun in
  dark mode, moon in light mode, `aria-label` "Switch to
  light/dark mode", `aria-pressed` mirrors dark). It sits
  inside the hero below the mobile topbar, so it never clashes
  with the right-side hamburger (Stage 34). One tap flips the
  resolved mode and saves an explicit light/dark preference
  through the existing theme system (`hb-theme` localStorage,
  `data-theme` on `<html>`); the sidebar Theme select and
  account Appearance status stay synced via `applyPreference`.
- Exception scope: this canvas is the only animated image.
  It is a deliberate opening-only exception to the Stage 26
  rule (all logo/mascot/image animations removed): the
  sidebar/topbar logo remains the static transparent mascot
  image, there are no tap effects, states or overlays.
  `prefers-reduced-motion` draws the dots once, static (no
  twinkle/assemble/repel) and redraws on theme flip; with no
  JS, or if the image/canvas fails, the static mascot image
  shows as a soft fallback behind the title.
- BUILD_STAGE 35, SW cache `hb2-v35-1` (mascot.png already
  precached, so sampling also works offline). No schema change.

Tests: `test-stage35.mjs` (21 checks: health stage 35, hero
canvas/fallback/title markup, verified line + search + tabs
order inside hero with listings below, old headline replaced,
toggle aria + sun/moon icons, static brand img count, hero
92/88dvh + wide content CSS, dark/light opening tokens +
gradient title, toggle 44px top-right + per-theme icon,
fallback-hidden-when-ready, opening text contrast AA both
themes computed in-test, JS sampling/caps/DPR/assemble/
twinkle/drift/repel/pause/reduced-motion, toggle flip +
hb-theme persistence + select/aria sync, no tap effects, PNG
alpha sampling fixture replaying the runtime rule against the
real mascot.png — 878 desktop dots, 500 mobile dots — SW v35,
cap/Brevo zero). Disclosed older-suite updates: health stage
34 -> 35 and SW cache string in suites 2-34 (counts
unchanged); Stage 20/21/26/28 hero assertions updated to the
opening title/canvas (question headline replaced, Stage 35).
Suites 2-35: 1093 checks.

### Stage 36 — Dotted opening deleted, Stage 34 homepage restored (2026-12-15)

User request 2026-12-15: "I don't like it delete everything" —
the Stage 35 dotted mascot opening is deleted entirely, same
day it was built.

- Removed: opening hero section and its wide content column
  (`.content-wide`, `.home-sections`), canvas particle
  silhouette and all particle JS (sampling, assemble, twinkle,
  drift, pointer repel, pause/resize/theme observers), static
  fallback image in the hero, sun/moon theme toggle icon button
  and its JS (click handler + aria sync), gradient brand title,
  `--opening-*` tokens and all `.opening-*` / `.theme-toggle`
  CSS. No opening/theme-toggle/particle identifiers remain in
  worker.js outside reversal comments.
- Restored Stage 34 homepage: centred hero with headline
  "What opportunity are you looking for?", lede "Search
  verified scholarships, jobs, grants, fellowships,
  internships, training and admissions.", search bar
  (placeholder + aria-label, no visible label, Stage 28),
  category tabs, then matched section and Closing soon /
  Latest listings in the normal content column.
- Sidebar Theme select is again the only theme control
  (`hb-theme` storage unchanged, so a preference saved via the
  deleted toggle still applies). Hamburger right + drawer from
  right (Stage 34) unchanged. Stage 26 static-logo rule fully
  restored: no image animation exception anywhere.
- BUILD_STAGE 36, SW cache `hb2-v36-1`. No schema change;
  cap untouched at 0.

Tests: `test-stage35.mjs` rewritten to removal assertions
(13 checks) + new `test-stage36.mjs` (17 checks: health 36,
restored headline/lede/search/tabs order, no canvas/toggle/
opening remnants, search label rule, 7 category tabs, static
topbar mascot + brand-before-hamburger, sidebar theme select,
CSS/JS/source free of opening code, drawer-from-right and
static-logo rules retained, SW v36, cap/Brevo zero).
Disclosed older-suite updates: health stage 35 -> 36 and SW
cache string in suites 2-34 (counts unchanged); Stage 20/21
hero assertions back to question headline + plain home-hero
section; Stage 26 opening-canvas assertion flipped to absence;
Stage 28 opening-title assertion back to headline + lede.

## Stage 37: drawer header, language switch, mode icon, Get Started (2026-12-15)

User instructions from DeerFlow menu screenshots: exact language
switch icon button with major world languages (English first,
Krio second), light/dark mode icon, Get Started button, drawer
bottom footer format, no GitHub repository link; drawer header
with HONEYBADGER name + logo top-left and folded X top-right;
below, language switch left + mode icon, Get Started below in
HONEYBADGER colour.

- Drawer header (`.drawer-header`): static honey jelly logo
  (`.drawer-mascot`, 40px) + HONEYBADGER (admin: HONEYBADGER
  Admin) top-left inside the mobile drawer, X close button
  (`.drawer-close`, 44px, aria-label Close navigation, closes
  drawer with focus return to hamburger) top-right. CSS
  `display:none` on desktop, flex at <=820px: desktop sidebar
  keeps no top-left brand (Stage 30). Topbar brand/hamburger
  right (Stage 34) unchanged.
- Drawer bottom controls (`.drawer-controls`, in sidebar bottom,
  DeerFlow menu-bottom format; no GitHub link anywhere, no page
  footer returns — Stage 32 deletion stands): row with language
  switch (translate icon + current code e.g. EN/KRI + select)
  left and light/dark mode icon button (`.mode-icon-button`,
  sun in dark / moon in light, 44px, aria-pressed) beside it;
  below, full-width coral pill Get Started
  (`.get-started-button`, --primary-button #b26046). Get Started
  target decision: signed out -> /register, signed in -> home
  search `/`, admin -> /admin. Existing sidebar Theme select
  retained below and synced both ways via applyPreference;
  mode icon saves explicit light/dark to hb-theme. No homepage
  theme toggle restored (Stage 35 opening stays deleted);
  controls live in the drawer/sidebar only.
- Languages (22, order): English, Krio, French, Spanish,
  Arabic, Portuguese, Chinese (Simplified), Hindi, German,
  Russian, Japanese, Korean, Italian, Dutch, Turkish, Urdu,
  Bengali, Swahili, Hausa, Yoruba, Igbo, Amharic.
- i18n scope: core UI dictionary (35 keys) — nav (New search,
  OPPORTUNITIES, categories, Saved, Notifications, My
  applications, Documents, Settings, Account), Sign in/Create
  account/Get Started, Theme/Language/System/Light/Dark, hero
  headline/lede, search placeholder/button, Closing soon/Latest,
  Home/Back, drawer open/close and mode-switch aria labels.
  English + Krio full core set (Krio headline "Wetin yu de luk
  fo?"); other languages best-effort core translations.
  Persistence: `hb-lang` cookie (1 year, SameSite=Lax, Secure)
  + localStorage mirror. Server renders core strings from the
  cookie on home/search/category (html lang + dir; Arabic/Urdu
  rtl); app.js carries the same dictionary and translates every
  data-i18n / data-i18n-placeholder / data-i18n-aria element on
  all pages instantly on switch. Untranslated strings (page
  bodies, opportunity content, legal pages) fall back to
  English. Invalid cookie value falls back to English.
- BUILD_STAGE 37, SW cache `hb2-v37-1`. No schema change; cap
  untouched at 0.

Tests: new `test-stage37.mjs` (22 checks: health 37, drawer
header brand/X order, language/mode row, language order
en/kri first + 22 total, Get Started coral + targets signed
out/in/admin, no GitHub/footer, controls order, Krio/Arabic/
invalid cookie server rendering, French category, CSS
mobile-only header + coral pill, JS persistence/dictionary/mode
sync/X close, dictionary parity 22x35, SW v37, cap/Brevo zero).
Disclosed older-suite updates: health stage 36 -> 37 and SW
cache string in suites 2-36 (counts unchanged); Stage 20/21/
26/28/35/36 headline assertions updated to data-i18n headline
markup; Stage 27 theme label/option assertions updated to
data-i18n attributes; Stage 28/36 search-button assertions
updated to data-i18n search; Stage 36 "no Switch to dark mode"
assertion replaced — the drawer mode icon (Stage 37) carries
that aria label, opening remnants still absent; mode icon
classes named mode-sun/mode-moon so Stage 35 icon-sun/icon-moon
absence assertions still hold.


## Stage 38: language pill dropdown + drawer bottom rearrangement (2026-12-15)

User feedback from DeerFlow menu screenshots (dark drawer, EN
pill open showing English EN checkmark / Chinese): remove the
language text box, exact pill dropdown format; remove Yoruba,
Igbo and Hausa (major languages only); rearrange drawer bottom
icon buttons; reduce language and mode icon sizes.

- Language control is now a compact dark pill
  (`.language-pill`, 38px, translate icon 18px + current code
  EN/KRI/... + chevron 14px, aria-haspopup=listbox,
  aria-expanded, aria-controls) exactly in the DeerFlow format.
  Click opens `.language-dropdown` above the pill: scrollable
  (max-height min(360px,55vh)), rows 44px with language name
  left, code right, checkmark on the selected row (selected row
  highlighted, aria-selected). Selecting switches language
  (hb-lang cookie + localStorage, dictionary applied instantly),
  closes the menu and returns focus to the pill; outside click
  and Escape close without switching (Escape closes the menu
  only, not the drawer). No language select/text box remains.
- Languages 22 -> 19: English, Krio, French, Spanish, Arabic,
  Portuguese, Chinese (Simplified), Hindi, German, Russian,
  Japanese, Korean, Italian, Dutch, Turkish, Urdu, Bengali,
  Swahili, Amharic. Yoruba/Igbo/Hausa dictionary entries
  deleted; a stored hb-lang=yo/ig/ha falls back to English
  (server and client).
- Drawer bottom rearranged: language pill left, mode icon
  right on the same row (space-between), both smaller (pill
  38px, mode button 38px circle, icons 18px). Below: full-width
  coral Get Started (primary). Install app below Get Started
  only when installable, restyled secondary outline (transparent
  background, hairline border, pill radius) so Get Started is
  the primary action. Duplicate Theme label/select hidden in
  the mobile drawer bottom (<=820px; mode icon is the switch);
  desktop sidebar Theme select remains and stays synced.
  Dropdown readable in both themes (canvas/surface-card
  backgrounds, selected surface-card/cream-strong); RTL
  dropdown anchored right.
- BUILD_STAGE 38, SW cache `hb2-v38-1`. No schema change; cap
  untouched at 0.

Tests: new `test-stage38.mjs` (35 checks: Stage 37 core set
updated to pill/dropdown/19 languages plus pill aria/format,
dropdown name/code/checkmark, no language select, removed
yo/ig/ha cookie fallback, compact icon CSS, dropdown
above/scrollable/44px rows/both themes, mobile theme select
hidden + desktop retained, install outline order, JS
open/close/outside/Escape/select/checkmark sync, SW v38,
cap/Brevo zero). Disclosed older-suite updates: health stage
37 -> 38 and SW cache string in suites 2-37 (counts unchanged);
Stage 37 language-select/22-language/44px-control assertions
updated to pill dropdown/19 languages/38px compact controls;
Stage 36 BUILD_STAGE source assertion 37 -> 38.

## Stage 39: bare language/mode icons, smaller (2026-12-15)

User feedback (screenshot, Turkish UI): remove the black box
around the language icon and the circle around the mode icon;
reduce both icons further.

- Language control: black pill background/border removed.
  Bare translate icon + language code + chevron, transparent
  background, ink colour in both themes (dark pill override
  rule deleted). Dropdown behaviour unchanged (opens above,
  name/code/checkmark, outside/Escape close, 19 languages).
- Mode icon: circle border/background removed. Bare sun/moon
  icon only, transparent, ink both themes. Toggle behaviour
  and sidebar Theme select sync unchanged.
- Sizes reduced: icons 18px -> 16px, chevron 14px -> 12px,
  language code 13px -> 12px, compact 32px visual height with
  40px transparent tap target (padding/min-height; mode hit
  area 40x40). Hover is subtle colour change only (no box);
  focus-visible outline ring retained.
- BUILD_STAGE 39, SW cache `hb2-v39-1`. No schema change; cap
  untouched at 0.

Tests: new `test-stage39.mjs` (31 checks: Stage 37/38 core set
plus bare-icon CSS — transparent/border 0/no pill radius/no
circle, 16px icons, 12px chevron, 32px + 40px tap target,
hover/focus, dropdown + mode toggle retained, Turkish render,
SW v39, cap/Brevo zero). Disclosed older-suite updates:
health stage 38 -> 39 and SW cache string in suites 2-38
(counts unchanged); Stage 37/38 compact-pill/18px size
assertions updated to bare 16px icons; Stage 36/37 BUILD_STAGE
source assertions 38 -> 39.

## Stage 40: DeerFlow fonts/sizes/icons, CSS only (2026-12-15)

User task: restyle fonts, sizes and icons to match
deerflow.tech. ONLY CSS/fonts/icons changed; no backend,
routes, Supabase, login, forms or logic. HONEYBADGER colours
(cream/coral/ink/dark), logo, text and layout kept.

Source values extracted (static read of extracted DeerFlow
2.3 frontend, `deerflow-study/src/deer-flow-main/frontend`):
- Fonts are exactly the user's estimates: Newsreader
  (400-600, `--font-landing-serif`), DM Sans (400-700,
  `--font-landing-sans`), JetBrains Mono (400-600,
  `--font-mono`), local woff2, display swap
  (`src/app/layout.tsx`). Icons: `lucide-react`.
- Hero title 2.4rem (38.4px) mobile / 3.1rem sm / 3.65rem xl,
  weight 500, tracking -0.02em, leading 1.06; hero paragraph
  14px/24 mobile, 16px/28 sm; logo serif 18px / 21px sm,
  tracking -0.02em; menu links 14px medium, min-height 44px;
  section labels mono 10px, tracking 0.18em, uppercase;
  buttons min-height 44px, 14px medium, rounded-full;
  chips/badges mono 11px, tracking 0.14em; icons 14-20px
  (menu 20px in 36px button, language 14px + chevron 12px).
- Where user phone sizes differed (hero 40-44, paragraph
  16/1.7, menu 16, labels 11-12 ls0.2, buttons 16/50px,
  chips 12 ls0.15), the user spec was applied.

Applied in `worker.js` only (plus tests/docs):
- Google Fonts (display=swap) Newsreader/DM Sans/JetBrains
  Mono with preconnect in applicant + admin heads; CSP
  style-src adds fonts.googleapis.com, font-src adds
  fonts.gstatic.com (both CSP variants); fallback stacks
  (--font-serif/sans/mono) keep UI intact if blocked.
- Headings/logo Newsreader 500; body/menu DM Sans; labels,
  badges, chips, table headers, stat numbers JetBrains Mono.
  Hero clamp(2.5rem,10vw,3.65rem) lh1.1 ls-0.02; lede
  16px/1.7; logo 21px serif; nav links 16px/500; section
  labels 11px mono ls0.2 uppercase; primary/secondary/
  install buttons 16px/500, min-height 50px, pill radius;
  category tabs + badges 12px mono ls0.15.
- Lucide-style inline SVG (hand-drawn paths, fill none,
  stroke currentColor 1.75, round caps/joins): hamburger
  and drawer X bare (bordered boxes removed, 20px icon,
  40px tap area), language Languages-style icon + code +
  chevron 12px, Moon light / Sun dark, check icon in
  language dropdown, ArrowRight on Get Started (label in
  span so i18n switch keeps the icon).
- Top header row: language + theme icons added to mobile
  topbar (brand left, icons + hamburger right; unique
  dropdown id; language code hidden under 380px).
- BUILD_STAGE 40, SW cache `hb2-v40-1`. No schema change;
  cap untouched at 0.

Files changed: `worker.js` (CSP, head font links, APP_CSS,
icon paths, topbar/drawer icon markup), `test-stage40.mjs`
(new), older suites (disclosed below), `BUILD-SPEC.md`,
`PREVIEW-PLAN.md`.

Tests: new `test-stage40.mjs` (42 checks: Stage 39 core set
plus font links/CSP, stacks, hero/lede/logo/menu/label/
button/chip rules, Lucide svg attrs, bare hamburger/X,
topbar controls order + unique id, Get Started arrow,
admin fonts/topbar, cap/Brevo zero). Disclosed older-suite
updates: health stage 39 -> 40 and SW cache string in
suites 2-39 (counts unchanged); Stage 34 hamburger 44px
boxed assertion -> 40px bare; Stage 36/37/38/39 BUILD_STAGE
source assertions 39 -> 40; Stage 37/38/39 language option
count 19 -> 38 (drawer + topbar menus), Get Started label
now in span, checkmark glyph -> SVG check, Stage 38
selected-option count 1 -> 2, Stage 39 mode-rule regex
anchored to the drawer rule.

## Stage 41: one-codebase header/drawer fixes (2026-12-15)

User task: fix 5 Stage 40 issues; CSS/HTML/icons only, no
backend/routes/login/forms/logic; colors/logo/text/fonts kept.
Golden rule: phone and laptop share the same header and drawer
markup and CSS; media queries change only size/spacing, never
hide/remove an element.

- Fix 1 header on laptop: cause was `.topbar { display:none }`
  with display:flex only under 820px, plus an always-open sticky
  desktop sidebar. Now the header is visible at every size
  (logo + HONEYBADGER left; language, theme, hamburger right;
  admin: HONEYBADGER Admin) and the sidebar is a closed overlay
  drawer from the right at every size, opened only by the
  hamburger (fixed, translateX(100%) closed, inert when closed,
  overlay + X + Escape close; content full width below header).
  Drawer header (brand left, X right) shown at all sizes.
- Fix 2 language dropdown clipped: absolute, z-index 90,
  min-width 160px, width min(260px, calc(100vw - 32px)),
  transform/animation none, ancestors overflow visible
  (topbar, controls, language menu, drawer, sidebar-bottom);
  opens downward/right-aligned from header, upward from drawer
  bottom. Rows show full name + code + check; Chinese row now
  reads 简体中文 / 中文 exactly as DeerFlow (JS code label uses
  the short map, not uppercase code).
- Fix 3 hamburger crop: header box-sizing border-box, 16px side
  padding, flex gap 8px; language/theme/hamburger flex-shrink 0;
  logo text truncates with ellipsis; html/body overflow-x clip;
  viewport meta verified width=device-width, initial-scale=1;
  inputs/selects/textarea font-size 16px (no iOS auto-zoom).
  Language code no longer hidden under 380px.
- Fix 4 duplicate theme control: Theme label/select below
  Install app removed from the drawer at all sizes (applicant +
  admin). Theme toggle only in header and drawer row above
  Get Started, synced. Appearance Theme selectors on
  account/settings/admin-account pages retained (deliberate
  settings controls, not drawer duplicates).
- Fix 5 tested everywhere: no headless browser in this
  environment, so verification is CSS/markup assertion tests
  plus header-fit arithmetic at 360/412/768/1280px and
  light/dark token checks in test-stage41.mjs; visual check on
  phone + laptop still required on the preview.
- BUILD_STAGE 41, SW cache `hb2-v41-1`. No schema change;
  cap untouched at 0.

Files changed: `worker.js` (APP_CSS header/drawer/dropdown,
drawer inert JS, zh short label, themeSelector removed from
drawer bottoms), `test-stage41.mjs` (new), older suites
(disclosed below), `BUILD-SPEC.md`, `PREVIEW-PLAN.md`.

Tests: new `test-stage41.mjs` (56 checks: Stage 40 core set
plus fix1-5 assertions). Disclosed older-suite updates:
health stage 40 -> 41 and SW cache string in suites 2-40
(counts unchanged); Stage 17 page-nav top assertion; Stage 26
topbar mascot flex-shrink; Stage 27/35/36 sidebar Theme select
assertions -> removed + mode toggle; Stage 34 topbar/drawer/
desktop-sidebar/inert assertions -> one-codebase; Stage
36/37/38/39/40 BUILD_STAGE source assertions 40 -> 41; Stage
37/38/39/40 drawer-header mobile-only -> all sizes; Stage 38
mobile-hidden theme select + install order assertions ->
removed; Stage 39/40 mode-rule regex flex-shrink; Stage 40
logo rule truncation suffix.

## Stage 42: Agent Catalog Registry A1 (2026-12-15)

User instruction: start Stage 42. Design source:
`~/workspace/honeybadger/HONEYBADGER-SUBAGENT-CATALOG.md`.
Code-only, no migration, zero budget: build professional now on
free infrastructure; later money buys only a domain name and
bigger servers, no product rebuild. Open-source decision deferred
by the founder; nothing published.

- `AGENT_CATALOG` in code: 10 built-in specialists (planner,
  searcher, fetcher, extractor, verifier, scorer, matcher,
  drafter, follow-up, memory), each with name, display name,
  description, tool allowlist + deny list, model tier
  (cheap/standard/strong), max turns, timeout, token budget,
  per-job cost cap ($0.002-$0.03), enabled, source `builtin`,
  version 1, and job-type mapping (existing types plus future
  research_* types for Stage A3).
- Tool registry: publish / send / send_email / queue /
  queue_application / contact / contact_organisation / approve /
  change_cap / delegate / task tools DO NOT exist for agents.
  `agentCanUseTool(agent, tool)` is the single allowlist check.
- Enforcement: enqueue stamps `agent_name` and rejects unknown
  agent / wrong job type / disallowed tool; `processJobs`
  re-checks at claim time via `agentClaimBlock` against live
  settings. Kill switch or disabled agent requeues the job with
  a plain reason code (`agents_disabled` / `agent_disabled`,
  +5 min); unknown agent, wrong job type, or disallowed tool
  dead-letters (`agent_not_in_catalog` /
  `agent_job_type_not_allowed` / `tool_not_allowed`). Unknown
  job types keep the Stage 10 `unknown_job_type` dead-letter.
  Blocked jobs audit `job_blocked` (codes only).
- Kill switch + overrides in existing `hb2_settings` (no
  migration): `agents_enabled` boolean (default enabled when
  absent; only explicit false pauses) and `agent_overrides`
  object. Overrides are narrow-only: disable, lower
  turns/timeout/tokens/cost, lower model tier, subset tools.
  Widening is rejected with plain errors in admin and ignored
  if found in storage (`effectiveAgent`).
- Admin Settings -> Agents (`/admin/agents`, nav link +
  account-hub row): catalog table with state/limits/tools,
  per-agent enable/disable and lower-limits forms (CSRF),
  kill switch, and demand metrics (queue depth, jobs
  queued/done/dead, jobs by type + agent, opportunity drafts,
  published, send cap, agents enabled). Demand metrics
  determine the later switch to domain/bigger servers.
- BUILD_STAGE 42, SW cache `hb2-v42-1`. No schema change;
  send cap untouched at 0; no upload/deploy/SQL.

Files changed: `worker.js` (catalog, registry, enforcement,
kill switch, admin Agents page/route/nav), `test-stage42.mjs`
(new), older suites (disclosed below), `BUILD-SPEC.md`
(SPEC-042).

Tests: new `test-stage42.mjs` (68 checks: Stage 41 core set
plus catalog completeness, forbidden tools absent from
registry, claim-time enforcement, admin page auth/metrics,
CSRF, kill switch blocks claims, forbidden-tool/unknown-agent
rejection, disabled-agent pause, narrow-only override reject +
accept). Suites 2-42 total 1,356 checks. Disclosed older-suite
updates: health stage 41 -> 42, SW cache string, and
BUILD_STAGE source assertions in suites 2-41 (counts
unchanged).

## Stage 43: full HONEYBADGER header brand on phones (2026-12-15)

User screenshot: top-left brand truncated to "HONEYB..." on phone.
Cause: `.topbar-home strong` had `overflow:hidden` +
`text-overflow:ellipsis` at fixed 21px beside language/theme/
hamburger controls. CSS-only fix, golden rule kept (same header
markup/CSS every size; media query changes size/spacing only,
nothing hidden or removed):

- Brand text never truncates: `flex:none; overflow:visible;
  white-space:nowrap` on topbar and drawer brand.
- `@media (max-width: 560px)`: topbar padding 8px 10px, gap 4px;
  mascot 30px; brand `clamp(14.5px, 4.35vw, 18px)`,
  letter-spacing -0.03em; controls gap 3px; language pill
  tighter (11px, 15px icon, 11px chevron); theme/hamburger
  36px wide, 40px tall tap target. Laptop keeps 21px brand,
  40px mascot. Drawer brand scales the same way.
- Fit arithmetic (conservative 0.66em/char serif caps):
  "HONEYBADGER Admin" fits at 360px and 412px with language EN,
  theme and hamburger all present.

BUILD_STAGE 43, SW cache `hb2-v43-1`. No schema/route/logic
change; send cap untouched at 0; no upload/deploy/SQL.

Files changed: `worker.js` (CSS only + stage/cache),
`test-stage43.mjs` (new), older suites (disclosed below),
`BUILD-SPEC.md` (SPEC-043).

Tests: new `test-stage43.mjs` (73 checks: Stage 42 core set plus
no-ellipsis brand, phone clamp/mascot, controls present, fit
arithmetic 360/412 incl. Admin, golden-rule no-hide). Suites
2-43 total 1,429 checks. Disclosed older-suite updates: health
stage 42 -> 43, SW cache string, BUILD_STAGE assertions in
suites 2-42 (counts unchanged); Stage 40-42 logo assertions
`min-width: 0` -> `flex: none` and Stage 41-42 "logo truncates"
assertion -> "logo never truncates (Stage 43)"; Stage 39-43
language-pill rule regex anchored to line start so the new
phone-scoped rule is not mistaken for the base rule.

## Stage 44: empty-state editorial serif (2026-12-15)

User flagged the homepage empty-state text ("Opportunities will
appear here as they are published...") font size/style unchanged.
Shared `.empty-state` component (home, category, search, saved,
documents, notifications, admin lists) restyled CSS only:
Newsreader serif (`--font-serif`), 20px phone / 22px desktop
(min-width 821px), weight 400, line-height 1.55, letter-spacing
-0.01em, ink colour, centred, max-width 34em, card padding
40px 28px. Text unchanged everywhere.

BUILD_STAGE 44, SW cache `hb2-v44-1`. No schema/route/logic
change; send cap untouched at 0; no upload/deploy/SQL.

Files changed: `worker.js` (CSS only + stage/cache),
`test-stage44.mjs` (new), older suites (disclosed),
`BUILD-SPEC.md` (SPEC-044).

Tests: new `test-stage44.mjs` (Stage 43 core set plus empty-state
serif/size/leading/spacing/centring, desktop 22px, homepage text
unchanged). Disclosed older-suite updates: health stage 43 -> 44,
SW cache string, BUILD_STAGE assertions in suites 2-43 (counts
unchanged).

## Stage 45: Opportunity Browser relevance + all-agent test/fix (2026-12-15)

User report: admin Opportunity Browser job search returned articles.
Problems found and fixed:

- Query builder terms were weak ("careers vacancy apply deadline").
  Category terms now use quoted apply/deadline phrases plus
  vacancy/recruitment/eligibility, and every query appends editorial
  exclusions (-news -article -blog -opinion -editorial -interview
  -story).
- Results were unranked feed order. `classifyBrowserResult` now
  scores opportunity signals (vacancy, recruitment, apply now,
  deadline, eligibility, careers/jobs URL path, official/known
  domain) against article signals (news/blog/opinion URL path and
  words, listicles, reporting language, news domains). Results sort
  opportunity > uncertain > article, score breaks ties; duplicates
  collapse by tracking-parameter-stripped URL and by title.
- Articles are hidden by default with a hidden count; admin toggle
  "Show articles too" reveals them last, badged "Likely article".
  Opportunity/uncertain results carry a relevance badge + score;
  authenticity badges unchanged. Admin-only, rate limits, drafts
  only and audit (now with article_count/show_articles, still no raw
  query) unchanged.

All 10 catalog agents exercised with mocks. Problems found/fixed:

- Planner, searcher, fetcher, verifier and scorer had catalog job
  types (research_*) with no handler and were rejected by
  enqueueJob — dead agents. Added bounded handlers: planner
  (deterministic sub-query plan), searcher (browser search with
  article filtering), fetcher (SSRF/robots-guarded fetch), extractor
  (preview extraction, import stays an admin action), verifier
  (evidence checks + relevance verdict), scorer (metadata-only
  scoring, still may not fetch). Audit carries counts/codes/domains
  only, never raw goal/query/page text. Job payload keys extended
  (goal/query/url/region/sector/title/snippet/show_articles, capped
  500 chars).
- Matcher excluded any opportunity with any application row, so a
  mere draft hid the match. Only queued/sending/sent now exclude.
- Permanent job failures (missing records, missing goal/query/url,
  fail-closed follow-up send) burned all 5 retries; they now
  dead-letter at once with the same reason code.
- Extractor (discovery), matcher, drafter, follow-up and memory
  handlers verified working: match stored, draft written without
  queueing/sending, follow-up due with draft + notification, pattern
  and outcome memories stored. Agent tools/gates unchanged; cap 0.

BUILD_STAGE 45, SW cache `hb2-v45-1`. No schema change; no
upload/deploy/SQL.

Files changed: `worker.js`, `test-stage45.mjs` (new), older suites
(disclosed), `BUILD-SPEC.md` (SPEC-045).

Tests: new `test-stage45.mjs` (90 checks: Stage 44 core set plus
query terms/exclusions, articles hidden/ranked/toggle/dedupe,
admin-only, all 10 agent contracts, permanent-failure dead-letter).
Disclosed older-suite updates: health stage 44 -> 45, SW cache
string, BUILD_STAGE assertions in suites 2-44 (counts unchanged);
Stage 10 permanent-failure assertions (dead at once, not queued
retry); Stage 30 Bing fixture query updated to the Stage 45 query
builder output.

## Stage 46: Research Runs + evidence-gated publishing (2026-12-16)

Admin Research page (`/admin/research`, nav + account-hub row):
goal form (goal, category, country, deadline window), budget caps
displayed (max 12 sub-queries, 40 pages, 60 model calls, 10
minutes, 20 runs/day, $0.15 per-run cost cap), CSRF + rate-limited
start (`admin_research_start` 20/hr plus the 20/day run count),
run list with status/output/usage, run detail (progress %, drafts,
evidence table with verdict/quote/source, steps with warnings),
cancel for active runs. Goal text is stored on the run row
(admin-only); audit carries codes/counts only, never the raw goal.

Deterministic orchestrator over the REVIEW-008 tables
(`hb2_research_runs`/`hb2_research_steps`/`hb2_evidence`, executed
2026-12-15): planner step creates sub-queries and enqueues
searcher jobs in parallel through the existing job queue (catalog
allowlist + kill switch enforced at claim; start is refused while
the kill switch is on); searcher filters articles (Stage 45
relevance), dedupes candidates across the run (max 20, 4 per
query) and enqueues fetcher jobs; fetcher uses the SSRF/robots
guarded page fetch; extractor re-fetches, extracts the template
preview, applies the deadline-window filter, creates an opportunity
DRAFT only (inactive "Research run imports" source) plus pending
evidence rows (fact, value, quote <=500 chars, quote SHA-256,
https source URL/domain, confidence, official-domain flag);
verifier confirms a fact only when its quote supports the value
(deadline date variants, apply URL/email literal), otherwise
unverifiable; scorer records authenticity/relevance plus scam
warnings (fee/payment, guaranteed outcome, WhatsApp-only,
free-mail application address, urgency, unknown domain) — warn
only, never blocks or publishes. Counters (fetch_count,
model_calls, cost_estimate_usd at $0.01 per extraction model call,
draft/evidence counts) increment on the run row; exceeding any
budget cap blocks the run with a plain reason and fails the step.
Run status: planning -> running -> drafted (all steps terminal),
or blocked/cancelled/failed. Cancel skips pending steps; queued
jobs for a cancelled/blocked run skip themselves. Missing
REVIEW-008 tables degrade gracefully: page shows a plain
unavailable notice and start is refused.

Publish validation: a present deadline, application URL and
application email each require a confirmed evidence row (quote +
hash) before publishing, on every admin publish path (edit-page
publish, Post Opportunity publish — evidence written from the
pasted original summary — and discovery auto-publish, which now
inserts a draft, writes/verifies evidence, and only then
publishes). An explicit admin waiver (checkbox + reason, recorded
in the audit log with confirmed/missing facts) overrides the gate
after the admin checks the official site. If the evidence table is
absent (pre-REVIEW-008) the gate is unavailable and publishing
proceeds as before; REVIEW-008 is live in production. Edit page
shows the evidence panel. No auto-publish from research, nothing
sent, send cap untouched at 0; no upload/deploy/SQL in this stage.

BUILD_STAGE 46, SW cache `hb2-v46-1`.

Files changed: `worker.js`, `test-stage46.mjs` (new), older suites
(disclosed), `BUILD-SPEC.md` (SPEC-046).

Tests: new `test-stage46.mjs` (110 checks: Stage 45 core set plus
budget/orchestrator/gate code checks, missing-tables graceful page
+ start refusal, admin-only + CSRF, full mock run goal -> drafted
with one draft and confirmed deadline/link/email evidence
(quote/hash/https), step chain done, counters, audit without raw
goal, detail page, publish with confirmed evidence, publish gate
block + recorded waiver, budget block plain reason, kill switch
start refusal + queued planner paused, cancel skips steps,
20 runs/day limit, cap 0/no email). Disclosed older-suite updates:
health stage 45 -> 46, SW cache string, BUILD_STAGE assertions in
suites 2-45 (counts unchanged).


## Stage 47: Autonomous Posting (2026-12-16)

Gate change, user-approved 2026-12-16 ("Approve", after the maximum
lawful autonomy proposal): the founder wants minimal involvement;
HONEYBADGER posts by itself from trusted sources under strict rules.
This supersedes the Stage 46 "no auto-publish from research" and the
legacy per-source `auto_publish` behaviour. It does NOT change the
send gates: global send cap stays 0, no application is submitted or
organisation contacted without the applicant's separate explicit
approval, and agents still have no publish/send/queue/contact/
approve/change-cap tool. Auto-publish is a deterministic system
rule, not an agent tool. No bypass of login walls, CAPTCHAs,
paywalls, robots.txt or site terms, ever.

Multi-route connectors per source, lawful route order API -> RSS ->
sitemap -> HTML listing -> search fallback. Route URLs/query live in
`hb2_sources.config.routes` (no migration); the primary adapter is
the first route in its slot. A failed or empty route falls through
to the next; attempts, route used and fallback count are recorded
in source config (`last_route`, `last_route_attempts`) and the
discovery audit. Generic JSON API adapter (array or
data/items/results/jobs/opportunities/vacancies, fields nested or
flat), sitemap adapter (same-host `<loc>` links, link pattern,
detail fetch), search fallback (Stage 45 relevance filter, detail
pages fetched with robots checks, so search cannot circumvent a
robots block). Robots/terms honored fail-closed on every route;
login/CAPTCHA walls are skipped. ReliefWeb API keeps its terms-
review gate.

Trusted flag: `config.trusted_auto_publish`, admin-set per source,
default off, only settable while the source is active with terms
and robots review recorded. Legacy `auto_publish` alone no longer
publishes anything.

Auto-publish ONLY when ALL pass: source active + terms reviewed +
robots reviewed + trusted flag; official domain match (official
classification or opportunity host matching the trusted source's
base/route host); confirmed evidence for every present deadline /
application link / application email field (evidence-table-absent
bypass does not apply to autonomy); authenticity score >= 85
(official match 40, confirmed-evidence ratio up to 30, opportunity
relevance 20, completeness 10, minus 15 per scam flag);
relevance kind opportunity; zero scam flags; not expired (including
an evidenced past deadline in the source text even when extraction
nulled the date); complete fields; kill switch on. Anything else
stays a draft in the exception queue with reason codes audited
(`opportunity_auto_publish_exception`). Success audits
`opportunity_auto_published` with score, route and confirmed facts,
then emits the existing published hook (matching only, no email).

Discovery and research both use the rule. Research drafts on a
trusted source's official domain are assigned to that source;
everything else stays under the inactive "Research run imports"
source and can never auto-publish. The scorer is the final research
evaluation (verifies pending evidence first, so job ordering cannot
block a qualifying item); the verifier also evaluates.

Self-healing (`runAutonomousMaintenance`, discovery cron + daily
06:00 cron + admin button; cron triggers themselves still need
their separate approval): expired published items auto-unpublish
(status withdrawn, audit `opportunity_auto_unpublished`); published
items older than 24h are re-fetched (max 20/run, robots honored) —
dead link (404/410), login/CAPTCHA wall, or a confirmed evidence
quote that has vanished from the page marks the item stale back to
draft exception (audit `opportunity_marked_stale`). Kill switch
pauses maintenance and cron/job discovery autonomy; manual admin
discovery still drafts but cannot auto-publish while agents are off.

Admin exception queue `/admin/exceptions` (nav + account hub):
digest counts, drafts sorted by risk (scam flags, authenticity)
then deadline with plain-language reasons, recently published with
unpublish action, auto-publish audit list, run self-healing now,
per-source mark/remove trusted and pause source actions (CSRF +
Origin, audited). Manual publish with evidence waiver remains the
human override.

BUILD_STAGE 47, SW cache `hb2-v47-1` (disclosed).

Files changed: `worker.js`, `test-stage47.mjs` (new), older suites
(disclosed below), `BUILD-SPEC.md` (SPEC-047). No upload, deploy,
SQL or MEMORY edit in this stage.

Tests: new `test-stage47.mjs` (131 checks: Stage 46 core set plus
strict-rule/route/queue code checks, auto-publish pass + homepage,
failures for untrusted legacy auto-publish, official-domain
mismatch, scam fee flag, expired deadline and kill switch, route
fallback API->RSS with attempts recorded, generic API, sitemap and
search routes, robots disallow blocking every route, self-healing
expired/dead/changed, exception queue digest/reasons/risk sort/
admin-only/unpublish/trusted toggle/pause source, trusted-flag
validation, research trusted auto-publish, cap 0/no email).
Disclosed older-suite updates: health stage 46 -> 47, SW cache
string and BUILD_STAGE assertions in suites 2-46; Stage 8
publish-gate assertions updated for the gate change (trusted flag
required, richer vacancy fixtures, evidence tables present in the
mock since REVIEW-008 is live, autonomous-posting form wording).
Suites 2-47 total 1,836 checks.


## Stage 48: Admin session 30 days (2026-12-16)

User approved: admin login lasts 30 days (was 12 hours), matching
applicant sessions. `ADMIN_SESSION_MAX_AGE_SECONDS` = 30 days for
both cookie `Max-Age` (HttpOnly, Secure, SameSite=Lax, Path=/admin,
hashed token unchanged) and DB `expires_at` on sign-in confirm.

Sliding renewal: on admin activity, if the session is more than
one day into its 30-day life (under 29 days remain), DB expiry
extends to now + 30 days and the cookie is re-issued on the
response (unless the response already sets the admin cookie, e.g.
logout). Fresh sessions are not renewed early.

Sign out everywhere: POST `/admin/logout-all` (Origin + CSRF)
revokes every `hb2_admin_sessions` row for the admin, audits
`admin_logout_all`, clears this device's cookie. Button in the
admin account hub under Sign out, labelled with the 30-day note.
Applicant sessions unchanged. Cap 0 and all gates unchanged.

BUILD_STAGE 48, SW cache `hb2-v48-1` (disclosed).

Files changed: `worker.js`, `test-stage48.mjs` (new), older suites
(disclosed below), `BUILD-SPEC.md` (SPEC-048). No upload, deploy,
SQL or MEMORY edit in this stage.

Tests: new `test-stage48.mjs` (139 checks: Stage 47 core set plus
fresh session not renewed early, hub sign-out-everywhere copy,
sliding renewal cookie flags + DB expiry extension, logout-all
CSRF rejection, revoke-all + cookie clear + audit, revoked session
rejected, source constants). Disclosed older-suite updates:
health stage 47 -> 48, SW cache string and BUILD_STAGE assertions
in suites 2-47; Stage 5 admin-cookie assertion 12h/Max-Age=43200
-> 30-day/Max-Age=2592000. Suites 2-48 total 1,975 checks.

## Stage 49: Scraper agent + Posting agent + Inspect/Delete (2026-12-16)

User wants minimal involvement: a scraper agent for authentic sites,
a posting agent posting to the homepage, and admin inspection with
delete for anything judged not authentic.

Catalog now 12 agents. `scraper` (job `scrape_run`): authentic
reviewed sources (112 pool, active + terms + robots reviewed) plus
optional goal web research; lawful multi-route connectors, robots/
terms fail-closed, evidence captured, extraction drafts only.
`poster` (job `post_opportunities`): deterministic Stage 47 rule
interface (`write_posting_decision` tool only; no publish/send tool
exists) — posts to homepage ONLY trusted sources passing every
strict check (official domain, confirmed evidence, authenticity
>=85, relevance, zero scam flags, not expired, kill switch on);
everything else stays draft exception.

Admin `/admin/scraper` (nav + account hub): engine status
(agents on/off, active/trusted sources, published/drafts, jobs
queued/running/dead/done), start scrape form (optional goal,
category, country; rate limit `admin_scraper` 6/hr hashed key),
process-queued-jobs button. Processing is immediate:
`processJobsNow` runs bounded batches in-request plus extra batches
via `waitUntil`; research start also processes immediately. No cron
dependency for admin-started work (cron triggers still separate
approval for unattended runs).

Admin `/admin/posted` Inspect posted: published + drafts with
authenticity score, evidence confirmed/total + quotes, source,
deadline, official link. Actions (Origin + CSRF, audited): Delete
(draft rows removed with evidence; published withdrawn from
homepage immediately, audit `opportunity_deleted_by_admin`),
Unpublish, Pause source.

BUILD_STAGE 49, SW cache `hb2-v49-1` (disclosed).

Files changed: `worker.js`, `test-stage49.mjs` (new), older suites
(disclosed below), `BUILD-SPEC.md` (SPEC-049). No upload, deploy,
SQL or MEMORY edit in this stage.

Tests: new `test-stage49.mjs` (150 checks: Stage 48 core set plus
catalog/pages in code, scraper page engine status, admin-only, CSRF,
scrape immediate no-cron posts trusted item + scrape/poster jobs
done + audits, homepage shows it, inspect score/evidence/delete,
delete published withdraws + audit + off homepage, delete draft
removes row, process-queued button, cap 0/no email).
Disclosed older-suite updates: health stage 48 -> 49, SW cache
string and BUILD_STAGE assertions in suites 2-48; catalog count
10 -> 12 in suites 42-49; research start/kill-switch/cancel
assertions in suites 46-49 updated for immediate processing.
Suites 2-49 total 2,125 checks.

## Stage 50: Claude review gaps + founder specs (2026-12-16)

Fixes from external review of the public Stage 49 repo, plus founder
specs. No upload, deploy, SQL, push or send-cap change in this stage.

1. **Apply-route domain check.** Auto-post now requires the apply
   link host AND apply email domain to match the source's
   official/trusted registrable domain (source base/route hosts or
   listing host; sibling subdomains of the same registrable domain
   pass, `example.gov.sl`-style three-label domains stay strict), an
   admin-listed per-source apply domain (`config.apply_domains`,
   source form field), or a known ATS domain (`KNOWN_ATS_DOMAINS`:
   Greenhouse, Lever, Workable, SmartRecruiters, Ashby, BambooHR,
   JazzHR, Workday/myworkdayjobs, iCIMS, Taleo, SuccessFactors,
   Dayforce, Recruitee, Breezy, Personio, ApplyToJob, Jobvite,
   Zoho Recruit, Oracle Cloud). Otherwise draft exception with
   reason `apply_url_domain_mismatch` /
   `apply_email_domain_mismatch`. A swapped scammer contact on a
   trusted listing can no longer auto-post.
2. **Deep evidence verification.** The publish gate (auto-post and
   manual publish, waiver unchanged) now requires each confirmed
   evidence row's quote to contain the opportunity's CURRENT
   deadline / apply URL / apply email value, normalized (date form,
   URL case/trailing slash/scheme-less, email case), and the
   recorded fact to equal the current field. Stale evidence for an
   old value no longer confirms.
3. **Posting errors surfaced.** `maybeAutoPublishOpportunity` catches
   failures, audits `opportunity_auto_publish_error`, and returns a
   distinct error result. Poster runs audit
   `{posted, waiting, errors, error_opportunity_ids}` — errors are
   never counted as waiting. Discovery counts posting errors as
   errors. Admin Scraper page shows last poster posted/waiting,
   recent posting-error count and banner; Exception queue shows
   posting errors distinctly from waiting and evaluation failures
   are labelled `posting_evaluation_error`, not evidence-missing.
4. **Auto-post daily caps (UTC day, from
   `opportunity_auto_published` audit events).** Per-source cap
   default **5** (founder spec), admin-set per source in the source
   form (`config.auto_post_daily_cap`, 1-20). Global cap default
   100, admin-set on the Scraper page
   (`hb2_settings.auto_post_global_daily_cap`, narrow-only 1-100).
   Exceeding either, or an unreadable count (fail closed), leaves a
   draft exception with a cap reason. Scraper page shows
   auto-posted today vs global cap.
5. **Trusted auto-removal (founder spec).** 3+ corrections/takedowns
   from one source in 90 days (admin delete/unpublish/archive,
   system stale-marking; audits now carry `source_id`) automatically
   remove its trusted flag, audit `source_trusted_auto_removed`,
   notify the admin by email to the `ADMIN_EMAIL` binding (best
   effort) and show a banner on Scraper/Exception pages. Re-marking
   trusted stays a manual admin decision.
6. **Admin email out of code.** The hardcoded admin/contact email
   was removed from `worker.js` (zero occurrences). Contact address
   on Privacy/Terms and the discovery crawler User-Agent contact
   come from the `ADMIN_EMAIL` Worker binding; no fallback address
   in source (unset binding renders "the HONEYBADGER admin" and a
   contact-less UA). Tests use an `ADMIN_EMAIL` binding fixture.
   Seed note: the REVIEW-002 seed SQL contains the admin allowlist
   email as data; for any fresh install, seed that row from the
   same value configured in the `ADMIN_EMAIL` binding instead of
   committing a real address (see
   `phase1/SEED-ADMIN-EMAIL.md`). The executed production seed is
   unchanged; no migration in this stage. Deploy must set the
   `ADMIN_EMAIL` binding or legal-page contact/notify email are off.
7. **Fresh-clone tests.** Binary brand assets are absent from the
   text-only public export. `test-assets.mjs`
   `ensureTestAssets()` generates valid transparent placeholder
   PNGs (correct dimensions, >1 KB) and legacy-source placeholders
   ONLY when files are missing — real assets never overwritten.
   Asset suites (9, 16, 18-22, 25, 26) import it; `preview-upload.py`
   checks skip gracefully when the script is absent.
   `assets/README.md` documents placeholders are test-only, never
   deploy. Verified in a simulated fresh clone (text files only):
   suites 9, 16, 18-22, 25, 26 and 50 all pass.

BUILD_STAGE 50, SW cache `hb2-v50-1` (disclosed).

Files changed: `worker.js`, `test-stage50.mjs` (new),
`test-assets.mjs` (new), `assets/README.md` (new), older suites
(disclosed below), `BUILD-SPEC.md` (SPEC-050),
`phase1/SEED-ADMIN-EMAIL.md` (new note). No upload, deploy, SQL,
push or MEMORY edit in this stage.

Tests: new `test-stage50.mjs` (176 checks: Stage 49 core set plus
apply URL/email mismatch drafts, ATS + admin-listed domain posts,
stale/quote-missing deep-evidence drafts, normalized-value post,
per-source default-5 and admin-set caps, global cap, poster error
distinct from waiting + admin surfacing, global-cap form
set/reject, source-form cap/apply-domains save/reject, 3-takedown
trusted removal + audit + notify email + banner, ADMIN_EMAIL
binding legal page + no hardcoded address, fresh-clone placeholder
generator). Disclosed older-suite updates: health stage 49 -> 50,
SW cache and BUILD_STAGE assertions in suites 2-49; `ADMIN_EMAIL`
binding fixture added to all suites; Stage 31/33 contact assertions
now expect the fixture address; asset suites import
`ensureTestAssets()`; upload-list checks skip gracefully without
`preview-upload.py`; ReliefWeb fixture apply email moved to the
official `reliefweb.int` domain (suites 8, 45-49) under the new
apply-domain rule. Suites 2-50 total 2,301 checks.

## Stage 51: Simplify + Sierra Leone sources + footer + diagnostics (2026-12-16)

Founder frustration: runs produced nothing on the homepage, setup too
difficult, sources similar with few Sierra Leone sources, no footer.
Live diagnosis: pool sources added inactive/unreviewed/untrusted, only
ReliefWeb active untrusted, discovery items produced zero opportunities
silently.

- **One-button Start HONEYBADGER** (admin Overview + Scraper page):
  activates + marks trusted pre-reviewed verified pack sources (inserts
  if missing), runs discovery + posting agent immediately, renders a
  plain result page: sources on, checked, found, posted to homepage,
  drafts waiting, errors, and per-reason diagnostics. Never silent zero.
- **Sierra Leone pack** (34 entries): government (EPA, HRMO verified;
  PSC/NASSIT/NRA/SLRSA unverified), universities (Njala, EBK verified;
  USL/IPAM unverified), mining/private (FG Gold, Sierra Rutile, Orange
  SL, Africell verified; Leone Rock/Meya/Koidu/Rokel unverified),
  UN/NGO SL (ReliefWeb SL RSS, UNDP SL, UNICEF SL, WFP SL, CARE
  verified; CRS/World Vision/Save/PIH/MSF unverified),
  scholarships/grants (Commonwealth, Mastercard, Erasmus+, DAAD,
  Fulbright verified; Chevening unverified). Verified = curl
  200/301/302 on 2026-12-16; unverified clearly named and never
  auto-activated/trusted.
- **Diagnostics**: discovery counts carry plain-language reason tallies
  (inactive, untrusted, extraction failed, invalid, duplicate, domain
  mismatch, evidence, cap, expired, fetch/robots, posted, draft).
- **Direct posting**: trusted RSS item without deadline or apply route
  posts with application_url = official listing link, plain fallback
  summary, "Deadline not stated" badge. Strict Stage 47/50 checks
  unchanged otherwise.
- **Simple footer** every page: HONEYBADGER, category links,
  Privacy/Terms, © 2026 HONEYBADGER. No company information. (Reverses
  Stage 32 footer deletion at founder request 2026-12-16.)
- **Plain admin nav labels**: Start / Scraper, Check drafts, Posted on
  homepage, Add sources, Search the web, Find opportunities.
- BUILD_STAGE 51, SW cache hb2-v51-1. Older-suite updates disclosed:
  health/SW/BUILD_STAGE 50→51; footer assertions inverted (Stages
  31/32/37–50); Stage 8 copied-summary now plain fallback summary.
- Gates unchanged: send cap 0, no deploy/migration in this stage.

## Stage 52: Fix live zero-post bug — stale lock + job priority (2026-12-16)

Live evidence 2026-12-16 14:05 UTC: Start tapped, 19 active / 18
trusted sources, audit `discovery_skipped_locked`, sources_run 0,
posted 0; scraper processed 2 old match_applicant jobs, no scrape
discovery. Founder screenshots: 0 published / 0 drafts.

- **Stale discovery lock**: stale threshold 30 → **10 minutes**;
  missing/invalid lock timestamp is stale. Stale locks are stolen
  automatically for every trigger (compare-and-set on updated_at);
  Start/scraper pass `forceStaleLock`. Fresh locks are never stolen.
  Recovery audited `discovery_stale_lock_recovered` with lock age;
  result page says "Stale engine lock recovered automatically".
- **Never silent skip**: `runDiscovery` returns
  `skipped_reason: discovery_locked` + `lock_age_ms`, counts carry
  the `discovery_locked` diagnostic reason, audit
  `discovery_skipped_locked` records lock age. Start result page
  shows the plain reason and the reset instruction.
- **Reset engine lock** button on Scraper page (Origin + CSRF,
  audited `engine_lock_reset`) deletes the lock row; Scraper page
  shows Engine lock status (Free / Held N min / Stale N min).
- **Job priority**: scrape_run (100) > post_opportunities (90) >
  discovery_run (80) outrank all other job types regardless of
  stored priority; priority types are fetched separately so a batch
  of old high-priority match jobs cannot hide the scrape job.
  `processJobsNow(untilTypes)` processes bounded batches (≤20) until
  scrape + poster jobs are done, reporting `by_type` and
  `remaining_priority_jobs`; enqueue failure is shown, not silent.
- BUILD_STAGE 52, SW cache hb2-v52-1. Older-suite updates disclosed:
  health/SW/BUILD_STAGE 51→52 in suites 2-51.
- Gates unchanged: send cap 0, no deploy/migration/SQL in this stage.

## Stage 53: Password login — passwordless removed (2026-12-16)

Founder decision 2026-12-16: "Change this sign in method let it be
password login get rid of the passwordless system it is strain full."
Email + password sign-in for applicant and admin. The one-time email
link survives ONLY to set a first password (existing accounts) or
reset a forgotten one; it never signs anyone in by itself.

- **Hashing**: PBKDF2-HMAC-SHA-256 via WebCrypto, 100,000 iterations (Workers cap, Stage 64),
  per-account 16-byte random salt, constant-time comparison
  (`timingSafeEqual`). Stored `password_hash` is self-describing
  (`pbkdf2-sha256$<iterations>$<64-hex>`) so the work factor can rise
  without a schema change; `password_salt` holds salt hex;
  `password_updated_at` stamps every set. Plaintext passwords are
  never stored, logged or audited. Credentials are selected only on
  auth paths, never in general applicant/admin column lists.
- **Policy**: minimum 10 characters, maximum 256, confirm field must
  match. Show/hide toggle and Caps Lock warning on every password
  field (app.js, no inline handlers). Policy is checked BEFORE a
  set-password token is consumed, so a weak/mismatched password
  never burns the one-time link.
- **Applicant**: registration sets the password directly and signs
  in at once (30-day session, no email). Registering an existing
  email stays generic (check-email page, set-password link emailed,
  password/consents/photo untouched). `/sign-in` is email+password;
  `/forgot-password` emails the set-password link (generic page,
  return path carried in the fragment); `/auth/confirm` is now the
  set-password page (token + new password POST). A successful
  set/reset revokes every existing session, then issues a fresh
  30-day session.
- **Admin**: same shape — `/admin/sign-in` email+password,
  `/admin/forgot-password`, `/admin/auth/confirm` set-password.
  First admin password is set via the emailed link. 30-day sliding
  admin session and sign-out-everywhere unchanged (Stage 48).
- **Enumeration/timing**: one generic failure for unknown email, no
  password set, wrong password and rate limiting; dummy PBKDF2
  derivation on no-credential paths. Rate limits: login 5/hour per
  email + 20/hour per IP (admin 5 + 10); set-password requests have
  separate scopes (`password_reset_*` 5/20,
  `admin_password_reset_*` 5/10) so resets cannot lock out login;
  confirm/set 10/hour per IP. Turnstile behaviour unchanged.
- **Audit**: `login_succeeded`/`login_failed` (method password,
  reason codes), `password_set`, `set_password_requested`,
  `set_password_link_sent`, `set_password_email_failed`,
  `password_set_failed`, and admin equivalents. Hashed identifiers
  only, as before.
- **Copy**: sign-in/register/forgot/set pages, Privacy ("Your
  password": salted one-way hash, link only for set/reset) and Terms
  updated; no "no password" / sign-in-link copy remains.
- **Migration REVIEW-009 (draft, NOT executed)** in `phase1/`:
  password columns on `hb2_applicants` + `hb2_admin_allowlist` with
  shape/all-or-none CHECKs; token purposes `sign_in` ->
  `set_password`, `admin_sign_in` -> `admin_set_password` (live
  old-purpose tokens invalidated, historical rows renamed);
  purpose-filtered consume functions. Forward/rollback/tests +
  summary with SHA-256 hashes and exact approval wording.
  **Deploy order: REVIEW-009 first, then Stage 53 Worker — one
  release.** Either side alone fails closed (generic sign-in
  failure; links cannot issue/consume). No deploy/migration in this
  stage; founder approval by exact version + hash required.
- BUILD_STAGE 53, SW cache hb2-v53-1. Tests: new `test-stage53.mjs`
  (31 checks: register/login/wrong/unknown/rate-limit, legacy
  set + reset, admin set + login, passwordless removed, audit
  hygiene, privacy copy). Older-suite updates disclosed:
  health/SW/BUILD_STAGE 52→53 in suites 2–52; Stage 2 auth cases
  rewritten to password flow (53→52 checks); Stage 3 return path
  via set-password link; Stage 5 admin cases via
  forgot/set-password; Stages 7/10/12 registration forms carry
  passwords and expect 303 signed-in.
- Gates unchanged: send cap 0, applicant-approval sending gate
  untouched, agents still have no publish/send tool.

## Stage 54: ATS provider contract — career-ops integration 1 (2026-12-17)

- Native adaptation of career-ops provider patterns (MIT, no code
  copied; `THIRD_PARTY_NOTICES.md` added). Provider registry
  `ATS_PROVIDERS` (Greenhouse, Lever, Ashby) mapping public no-auth
  JSON APIs to a normalized Job: title, url, applyUrl, company,
  locations, country, postedAt, description (only when free in the
  list payload), employmentType (dedicated field only),
  requisitionId, language, `listingIdentity`
  {ats_provider, board_slug, posting_id} as cross-URL dedup key.
  Detection claims only each provider's own board hosts, never
  branded domains.
- Source config `config.provider {id, board}`; admin source form
  plain provider select + board token field with careers-link
  guidance. Adapter `ats` is first in the lawful route order.
  API host is fixed per provider (SSRF-safe; board token validated
  `^[a-z0-9][a-z0-9_-]{0,63}$`), same-host redirects only,
  robots/terms fail closed, active+reviewed gate unchanged.
  Derived `feed_url` records the official ATS API host.
- Dedup: in-payload by listing identity then canonical URL;
  cross-run by source_url, then same-source posting-id identity
  (no migration; identity also recorded in the evidence excerpt).
  Evidence capture unchanged — apply_url quote confirmed from the
  ATS excerpt. Auto-post rules unchanged (Stage 47/50 strict rule,
  caps, kill switch); a listing on the configured provider's board
  host counts as the employer's official listing. Excerpt wording
  avoids urgency phrasing that trips the scam-warning rule.
- BUILD_STAGE 54, SW cache hb2-v54-1. Tests: new
  `test-stage54.mjs` (13 checks: mocked Greenhouse trusted post +
  homepage + evidence, identity dedup in-payload and cross-URL,
  Lever untrusted draft, Ashby robots fail-closed then post, form
  fields, attribution, cap 0/no email). Older-suite updates
  disclosed: health/SW/BUILD_STAGE 53→54 and route-order string
  in suites 2–53. Suites 2–54: 2,378 checks.
- Gates unchanged: send cap 0, applicant-approval sending gate
  untouched, agents still have no publish/send tool. No upload,
  deploy, migration or push in this stage.

## Stage 55: agency-agents specialist personas (2026-12-17)

- Native adaptation of agency-agents persona patterns (MIT,
  AgentLand Contributors; plain-read only, nothing installed or
  executed, no persona files copied verbatim;
  `THIRD_PARTY_NOTICES.md` updated). `SPECIALIST_PERSONAS`
  registry: 14 selected specialists (Recruitment Specialist,
  Resume Tailor, Grant Writer, Study Abroad Advisor, Research
  Synthesist, ATS Validator Architect, Search Relevance Engineer,
  Threat Intelligence Analyst, Reality Checker, Analytics
  Reporter, Data Privacy Officer, Support Responder, HR
  Onboarding Specialist, Content Creator), each with division,
  mission, workflow checklist, deliverable, success metric and
  mapped HB agent(s).
- `specialistPrompt(agent)` injects up to three mapped persona
  checklists into AI system prompts: drafter (resume/grant/study),
  extractor incl. research extraction + rewrites
  (recruitment/research/content), follow-up (support/HR).
  Deterministic matcher returns its specialist ids; research
  verifier audit records its specialists. Personas add expertise
  only — no tools, no personality gimmicks overriding gates;
  publish/send tool absence, caps and kill switch unchanged.
- Admin `/admin/agents` shows the Specialist personas table
  (name, deliverable, success metric, division, mission, mapped
  agents) above the catalog.
- BUILD_STAGE 55, SW cache hb2-v55-1. Tests: new
  `test-stage55.mjs` (registry shape/mapping, prompt injection
  captured in drafter + extractor calls, admin page, attribution,
  gates). Older-suite updates disclosed: health/SW/BUILD_STAGE
  54→55 in suites 2–54.
- Gates unchanged: send cap 0, applicant-approval sending gate
  untouched, agents still have no publish/send tool. No upload,
  deploy, migration or push in this stage.

## Stage 56: admin ads system (2026-12-17)

- Founder-approved monetisation: admin-managed sponsored banner
  slots (direct sponsors, affiliates, house ads) — labelled
  "Sponsored", in-flow only, never popups, never on auth/admin
  pages. Admin `/admin/ads` (nav + account hub): create / edit /
  pause / resume / delete, sponsor name, alt text, type
  (sponsor|affiliate|house), slot (homepage_top, between_cards,
  detail_side, category_top), PNG/JPEG/WebP upload ≤2 MiB to the
  public bucket under `ads/` (magic-byte validated) or https image
  URL, https link URL, optional start/end dates, priority 0–100.
  Max 50 ads. All actions Origin + CSRF, audited
  (ad_created/updated/paused/resumed/deleted,
  ads_placeholder_updated; slot/type only).
- Storage: `hb2_settings` key `ads` JSON
  ({ads:[...], house_placeholder}) — no migration. Empty slots
  render nothing; optional house placeholder ("Your business
  here") off by default, admin toggle.
- Rendering: homepage top + between cards (after 3rd card),
  category top + between cards, detail page slot. Highest
  priority live (active + in date) ad per slot. Lazy-loaded image
  with alt text, `rel="sponsored noopener noreferrer"`, CSP
  `img-src https:` already allows sponsor CDNs.
- Counters: impression 1×1 beacon `/ads/impression/:id` and click
  redirect `/ads/click/:id` (302 to stored https link only),
  rate-limited per IP+ad (ad_impression_ip 300/hr, ad_click_ip
  60/hr; over-limit hits uncounted). Stats per ad in admin:
  impressions, clicks, CTR. Paused/expired ads neither render nor
  count; click on a dead ad redirects home.
- BUILD_STAGE 56, SW cache hb2-v56-1. Tests: new
  `test-stage56.mjs` (23 checks: CRUD, upload to bucket,
  validation, render slots, beacon/click counters, expiry,
  pause/resume, placeholder, delete + object cleanup, stats,
  no ads on sign-in, gates). Older-suite updates disclosed:
  health/SW/BUILD_STAGE 55→56 in suites 2–55. Suites 2–56:
  2,409 checks.
- Gates unchanged: send cap 0, applicant-approval sending gate
  untouched, agents still have no publish/send tool. No upload,
  deploy, migration or push in this stage.

## Stage 57: simple account system, 6-digit codes (2026-12-17)

Founder: login difficult, email-link signup/signin boring; admin and
applicant should create an account and sign in any time.

- One clear account page `/account-access` with tabs Sign in /
  Create account / Admin account / Forgot password. Plain door labels:
  "Applicant account" vs "Admin account" (separate doors). Nav
  sign-in/create-account links point at the tabs; existing
  `/sign-in`, `/register`, `/admin/sign-in` routes keep working.
- Applicant create account: email + password + consents, immediate
  sign-in, 30-day session (unchanged). Sign in any time with
  email + password.
- No email links anywhere: first-set/forgot (applicant) and
  create/reset admin password use a one-time **6-digit code** emailed
  to the account address, typed on the same account page with email +
  new password. Code digest only stored
  (`password-code:<scope>:<identity>:<code>` SHA-256) in the existing
  token tables/purposes — no migration. 10-minute expiry, single-use
  via existing consume RPCs, older codes invalidated, existing rate
  limits (request + confirm) unchanged, generic responses unchanged
  (no enumeration). Weak password never burns the code.
- Set-password link pages/copy removed; confirm endpoints now accept
  email + code + new password. Success revokes old sessions, fresh
  30-day session.
- BUILD_STAGE 57, SW cache hb2-v57-1. Tests: new
  `test-stage57.mjs` (18 checks: tabs/doors, signup, sign-in,
  forgot code wrong/correct, admin code create + sign-in, source
  scan no links, cap 0). Older-suite updates disclosed:
  health/SW/BUILD_STAGE 56→57 in suites 2–56; suites 2/3/5/53
  token-from-email assertions converted to 6-digit code entry
  (email + code forms, code-hash formula, tampered/expired code);
  suite 7 confirm-session case likewise. Suites 2–57: 2,427 checks.
- Gates unchanged: send cap 0, applicant-approval sending gate
  untouched. No upload, deploy, migration or push in this stage.

## Stage 58: special admin account link (2026-12-17)

Founder: create a special recognisable link for admin to create
account and sign in with email + password.

- Permanent admin link **`/admin/account`**: while signed out it
  serves the "HONEYBADGER Admin Account" page (no redirect) with
  tabs **Admin sign in** (`?tab=signin`, default; email + password
  form posting to `/admin/sign-in`) and **Create admin account**
  (`?tab=create`; 6-digit code request to `/admin/forgot-password`
  plus code-entry form to `/admin/auth/confirm`, Stage 57 flow —
  no email links). Bookmark/install hint on the page naming
  `/admin/account` and the Admin Account app shortcut.
- Alias **`/admin/create-account`** serves the same page landing on
  the create tab (`?tab=signin` switches). POST to either path is
  405; forms post to the existing endpoints. Signed-in admins keep
  the existing account hub at `/admin/account`; the alias shows an
  already-signed-in notice.
- Links added from `/admin/sign-in`, the `/account-access` Admin
  account tab, and the signed-out admin nav ("Admin Account").
  Applicant doors (`/sign-in`, `/register`, `/account-access`)
  unchanged.
- PWA manifest shortcut: **Admin Account** → `/admin/account`
  (icon-192). Service worker never-cache already covers `/admin`.
- BUILD_STAGE 58, SW cache hb2-v58-1. Tests: new
  `test-stage58.mjs` (23 checks: signed-out special page + tabs,
  alias, 405s, links from both doors, applicant unchanged,
  manifest shortcut, full create-via-code + sign-in flow,
  signed-in hub preserved, source scan, cap 0). Older-suite
  updates disclosed: health/SW/BUILD_STAGE 57→58 in suites 2–57.
  Suites 2–58: 2,450 checks.
- Gates unchanged: send cap 0, applicant-approval sending gate
  untouched. No upload, deploy, migration or push in this stage.

## Stage 59 — /admin is the admin login page

Founder requirement: on the deployed site, `/admin` (e.g.
`example.vercel.app/admin`) opens the admin login page directly.

- GET `/admin` signed out: 200 **HONEYBADGER Admin** login page,
  no redirect — admin email + unique admin password form posting
  to `/admin/sign-in`, unique-password policy note, Create admin
  account (`/admin/create-account`) and Forgot password
  6-digit-code (`/admin/forgot-password`) links.
- GET `/admin` signed in: dashboard overview unchanged.
- All other protected admin routes unauthenticated redirect to
  `/admin` (the login page), not `/admin/sign-in`.
- Special link `/admin/account` retained (Stage 58); applicant
  doors unchanged; no email links.
- BUILD_STAGE 59, SW cache hb2-v59-1. Tests: new
  `test-stage59.mjs` (28 checks). Older-suite updates disclosed:
  health/SW/BUILD_STAGE 58→59, unauthenticated /admin and
  protected-route redirect expectations. Gates unchanged: send
  cap 0. No upload, deploy, migration or push in this stage.

## Stage 60 — prominent Send code button

Founder: add a button to click for the system to send the code.

- One shared `sendCodeForm`: big primary full-width button
  **"Send 6-digit code to my email"** (64px, 18px bold) with email
  field, posting to the existing forgot-password endpoints.
- Shown on `/admin` (below admin login), `/admin/account` create
  tab, `/admin/create-account`, `/admin/forgot-password`,
  `/forgot-password`, and `/account-access` admin/forgot tabs.
  Confirm pages also carry the send form instead of a text link.
- After clicking, confirmation page shows **"Code sent to your
  email. Check your inbox and spam folder. The code expires in
  10 minutes."** plus code-entry form (email prefilled) and a
  **Resend 6-digit code to my email** button. Progressive JS
  disables resend with a 60-second countdown
  (`data-resend-countdown="60"`); without JS it stays enabled and
  server rate limits still apply. Generic anti-enumeration wording
  retained alongside the confirmation.
- BUILD_STAGE 60, SW cache hb2-v60-1. Tests: new
  `test-stage60.mjs` (19 checks: button on all seven pages, admin
  send/resend/applicant confirmation, create flow, countdown JS,
  source scan, cap 0). Older-suite updates disclosed:
  health/SW/BUILD_STAGE 59→60, send-button label, and generic-page comparisons normalised for the submitted email echo in suites 2/5.
  Gates unchanged: send cap 0. No upload, deploy, migration or
  push in this stage.

## Stage 61 — small Send code button at end of code field

Founder correction: the button should be at the end of the
6-digit code field, very small like Show at the end of password.

- Code entry form now renders a `.code-row`: code input plus a
  small **Send code** button inline at its right end, sharing the
  exact `.password-toggle` style/size (44px min-height, 14px).
  The Stage 60 big 64px full-width button and separate send form
  are removed.
- The small button submits the same form via
  `formaction` to `/admin/forgot-password` or `/forgot-password`
  with `formnovalidate`, carrying the email typed on the page;
  empty code/password fields do not block sending. Turnstile
  widget, when configured, sits in the code-entry form.
- Confirmation pages show the same small button as
  **Resend code** with the 60-second countdown. Works on
  `/admin`, admin create/forgot/account-access and applicant
  forgot/account-access/confirm pages.
- Single-submit JS now disables the actual submitter button.
- BUILD_STAGE 61, SW cache hb2-v61-1. Tests: new
  `test-stage61.mjs` (17 checks). Older-suite updates disclosed:
  health/SW/BUILD_STAGE 60→61 in suites 2-60; suites 57-60
  send/resend label and formaction assertions updated to the
  small inline button. Gates unchanged: send cap 0. No upload,
  deploy, migration or push in this stage.

## Stage 62 — friendlier admin code

Founder codes kept failing: resending killed the code he was about
to type, and every failure looked the same.

- Password codes (admin + applicant) now last **30 minutes**
  (`PASSWORD_CODE_TTL_SECONDS`, explicit `expires_at` on insert, so
  no migration). Requesting a new code **does not invalidate**
  earlier codes; each stays valid until its own expiry. One
  successful password set invalidates all other outstanding codes
  for that account.
- Plain error reasons on the retry form: **wrong code** vs
  **expired or already used** vs missing/short code vs rate
  limited; weak-password and password-mismatch messages already
  plain and never burn the code. Classification looks up the code
  digest row after a failed consume; audit records the reason.
- Code input: `inputmode="numeric"`,
  `autocomplete="one-time-code"`, spaces allowed in the field and
  stripped server-side (trim/internal spaces/hyphens), so
  `123 456` works.
- Email/page/privacy copy updated 10 → 30 minutes.
- BUILD_STAGE 62, SW cache hb2-v62-1. Tests: new
  `test-stage62.mjs` (16 checks: 30-minute expiry, earlier code
  works after resend for admin + applicant, spaces trimmed,
  wrong/expired/missing/mismatch/weak reasons, other codes
  invalidated after success, cap 0). Older-suite updates
  disclosed: health/SW/BUILD_STAGE 61→62 in suites 2-61;
  Stage 5 older-code invalidation assertion now expects the older
  code to stay valid, tampered/reused assertions expect the new
  plain reasons; Stage 5/60 10-minute copy assertions now 30.
  Gates unchanged: send cap 0. No upload, deploy, migration or
  push in this stage.

## Stage 63 — remove code complexity

Founder: the code system is too complex. Creating an account is
now simple email + password; codes exist only to reset a forgotten
password (secondary link).

- `/admin/create-account` (and `/admin/account?tab=create`, and the
  `/account-access` Admin tab): **admin email + create password +
  repeat password only — no code field, no Send code button.**
  POST creates immediately and signs in (30-day session) when the
  email is the active allowlisted admin and no password is set yet.
  The claim update is conditional (`password_hash IS NULL`), so a
  double-submit/race cannot overwrite: if a password already
  exists the page says the admin account is already created and to
  sign in at `/admin` (forgot → reset link). Non-allowlisted email,
  weak password and mismatch get plain errors. Rate limits
  `admin_create_email` 5/hr, `admin_create_ip` 10/hr; origin +
  Turnstile as elsewhere; audit `admin_account_created` /
  `admin_account_create_failed` (hashed identifiers only).
  Outstanding reset codes/sessions are invalidated on creation.
  No email is sent on create.
- `/admin` login: email + password only; the code-entry section is
  removed. Create admin account and Forgot password are secondary
  links.
- Forgot password (admin + applicant) keeps the 6-digit code,
  reset-only wording ("Reset admin password", "Set new admin
  password and sign in"); Stage 62 friendliness (30 minutes,
  earlier codes stay valid, plain reasons) unchanged there.
- Applicant create (`/register`) remains email + password (+ name
  and consents), no code; sign-in/forgot copy no longer suggests a
  code to set a first password. Privacy copy updated: codes only
  reset a forgotten password.
- BUILD_STAGE 63, SW cache hb2-v63-1. Tests: new
  `test-stage63.mjs` (19 checks: no code field on create/login/
  account pages, direct create + session + dashboard + sign-in
  anytime, already-created, non-allowlisted, mismatch/weak,
  forgot reset-only, applicant create/sign-in, source scan, cap
  0). Older-suite updates disclosed: health/SW/BUILD_STAGE 62→63
  in suites 2–62; suites 57–62 create-page code assertions now
  expect direct create/no code field, create-account POST empty
  now 400 (was 405), reset-page code assertions unchanged.
  Suites 2–63: 2,549 checks. Gates unchanged: send cap 0,
  applicant-approval sending gate untouched. No upload, deploy,
  migration or push in this stage.

## Stage 64 — fix live admin create (Workers PBKDF2 cap)

- Root cause: live `admin_account_create_failed` reason `error`,
  password not set. Schema verified against REVIEW-002/009:
  `hb2_admin_allowlist` has `password_hash`, `password_salt`,
  `password_updated_at`, `updated_at`, `is_active`; conditional
  update and session insert columns are correct. The failure was
  hashing: Cloudflare Workers WebCrypto caps PBKDF2 at 100,000
  iterations and the code used 210,000, which throws on Workers
  (Node mocks allowed it). This also affected applicant register/
  reset hashing live.
- Fix: `PASSWORD_PBKDF2_ITERATIONS = 100000` (platform maximum);
  stored hash remains self-describing, verify reads the count, so
  no migration and older hashes would still verify.
- Admin create audit failures now carry step reason codes:
  `error_config`, `error_rate_limit`, `error_lookup`,
  `error_hash`, `error_update`, `error_session`.
- BUILD_STAGE 64, SW cache hb2-v64-1. Tests: new
  `test-stage64.mjs` (20 checks, simulates the Workers PBKDF2 cap
  by throwing above 100,000 iterations, exact live-schema columns
  asserted; applicant register + sign-in and admin create +
  sign-in both end-to-end under the cap — applicant insert columns
  audited against REVIEW-002/009, same hash bug was the only
  same-class fault). Older-suite updates disclosed: health/SW/BUILD_STAGE
  63→64 in suites 2–63; hash-format assertions 210000→100000 in
  suites 2 and 53. Gates unchanged: send cap 0. No upload,
  deploy, migration or push in this stage.

## Stage 65 — daily automation handler (Gemini blueprint, adopted parts)

- `scheduled()` micro-batches, max 10 sources/run, oldest-checked
  first, subrequest budget guard (40, est. 4/source): 05:00 UTC
  Sierra Leone priority, 08:00 official ATS APIs, 12:00 global
  scholarships/fellowships/grants, 16:00 training/admissions +
  retry-due sources. Legacy discovery cron retained.
- Cron triggers DOCUMENTED ONLY in code comments (wrangler
  `[triggers] crons = ["0 5 * * *","0 8 * * *","0 12 * * *",
  "0 16 * * *"]` plus existing dispatch/reminder/cleanup) — NOT
  live until production deploy approval naming version+traffic
  and separate cron approval.
- Retry state in source config JSON (no migration):
  `consecutive_failures`, `next_retry_at` (backoff 4h/12h/24h),
  `last_error`; success resets; 5 consecutive failures quarantines
  (source paused `is_active=false`, admin fixes + reactivates).
  In-backoff sources are skipped until due, then taken by the
  16:00 retry run. Dedup unchanged (existing canonical dedup).
- Pool additions: MTHE, NAYCOM, Bank of Sierra Leone added
  UNVERIFIED (inactive on add, never auto-activated); PSC, USL,
  Njala, UNDP/UNICEF SL, Chevening, Commonwealth, DAAD,
  Mastercard, Mandela Washington, Fulbright, Erasmus Mundus,
  Grants.gov, African Union, Tony Elumelu already in pool.
- Homepage evergreen backfill: when fresh sections total <12,
  rolling no-deadline published items show under "Open now — no
  closing date". Recently-closed items are NEVER backfilled;
  expired stays hidden.
- Admin `/admin/automation` (nav + account hub): plain schedule,
  next run UTC, last result per run (`automation_status` setting +
  `automation_run` audit), backoff/quarantined sources.
- BUILD_STAGE 65, SW cache hb2-v65-1. Tests: new
  `test-stage65.mjs` (26 checks). Older-suite updates disclosed:
  health/SW/BUILD_STAGE 64→65 in suites 2–64. Gates unchanged:
  send cap 0, trusted auto-publish rules unchanged, lawful routes
  only. No upload, deploy, SQL, cron activation or push.

## Stage 66 — delete applicant account

- Founder: under Applicants there was nothing to delete an
  applicant account if they desire.
- Admin `/admin/applicants`: **Delete account** button per
  applicant → confirm page `/admin/applicants/:id/delete` with
  plain irreversible warning; admin must type `DELETE` exactly
  (origin + CSRF checked). Success redirects with
  `applicant_deleted` notice.
- Applicant Settings: **Delete my account permanently** form —
  current password + type `DELETE`; wrong password/confirm
  rejected plainly, account kept. Success clears the session
  cookie and redirects to sign-in with `account_deleted` notice.
- Shared `deleteApplicantAccount`: storage objects first
  (private documents + uploaded avatar, so a storage failure
  leaves the account intact and retryable), then explicit row
  deletion — follow-ups/outbox/application events (by
  application), documents, notifications, matches, saved
  opportunities, consents, login tokens, sessions, memories
  (polymorphic owner), agent jobs (payload applicant_id),
  applications, finally the applicant row. No migration.
- Audit `applicant_account_deleted` with `by: admin|self`,
  document/application counts, hashed ids only.
- BUILD_STAGE 66, SW cache hb2-v66-1. Tests: new
  `test-stage66.mjs` (34 checks: admin button/confirm/wrong
  confirm/full graph+storage deletion/other applicant kept,
  self-service wrong password/confirm/delete/cookie cleared/
  cannot sign in again, audit, cap 0, no email). Older-suite
  updates disclosed: health/SW/BUILD_STAGE 65→66 in suites
  2–65. Gates unchanged: send cap 0. No upload, deploy, SQL
  or push in this stage.

## Stage 67 — finalfix: opportunities auto-appear on homepage

- Founder `/finalfix`: live 2 drafts, 0 published, discovery
  `fetch_failed`, Start historically `sources_run 0`. Full
  Start→scrape→extract→gate→publish→homepage audit; blockers
  fixed, gates intact, no fake/seed opportunities.
- **Batched Start:** sources run in batches of 6 (trusted +
  Sierra Leone first, then oldest-checked), up to 6 batches,
  excluding already-run sources, until candidates are processed
  and at least two batches ran, sources are exhausted, or the
  cap is hit; `remaining` shown for next Start. One giant
  all-sources request no longer dies with `sources_run 0`.
  Per-source plain diagnostics (name, status, route, candidates,
  posted, drafts, exact reasons) on the Start result page and in
  the `honeybadger_started` audit.
- **Derived lawful fallback routes:** sources with only a primary
  route (the whole Start pack) now derive sitemap
  (`<origin>/sitemap.xml`), html_list (base URL) and search
  (source name, official-host filtered) fallbacks; configured
  routes win, primary adapter route always first, robots honoured
  on every route, robots-disallow is the headline reason and is
  never masked as `fetch_failed`.
- **Opportunity link ranking:** html_list/sitemap detail fetches
  rank vacancy/careers/apply/scholarship links before navigation
  (About/Contact/Home no longer consume the whole `max_items`
  budget producing zero real candidates).
- **Evidence repair in poster:** drafts from trusted sources are
  re-evaluated with fresh page text (bounded 10 refetches/run,
  robots honoured); missing apply route becomes the official
  listing link, evidence rows rewritten + verified, then the
  strict Stage 47/50 gate decides. Waiting drafts report exact
  `waiting_reasons`. Excerpts carry the retrieved-from official
  listing URL so apply=listing evidence can confirm.
- **Scam-flag fix:** plain "apply now" is normal official wording
  and no longer flags urgency; pressure language
  (apply immediately/urgent/limited slots/act fast/hurry) still
  flags.
- Homepage query verified: published + unexpired (closing-soon,
  latest, evergreen rolling backfill); expired stays hidden.
- BUILD_STAGE 67, SW cache hb2-v67-1. Tests: new
  `test-stage67.mjs` (12 checks: Start end-to-end batches +
  per-source diagnostics + audit `sources_run>0`, trusted draft
  evidence-repaired and published, ReliefWeb candidate
  published, both on homepage, primary-failure→derived-sitemap
  fallback, vacancy link ranked before nav within `max_items`,
  cap 0, no email). Older-suite updates disclosed:
  health/SW/BUILD_STAGE 66→67 in suites 2–66. Gates unchanged:
  trusted auto-publish rules, send cap 0, lawful routes only.
  No upload, deploy, SQL or push in this stage.

## Stage 68 — Start actually runs

- Founder: after starting HONEYBADGER nothing showed posted; no
  `honeybadger_started` audit that day despite tapping. Root
  cause found: the admin overview **▶ Start HONEYBADGER button
  was only a link** to `/admin/scraper`, not a POST — tapping it
  on the dashboard ran nothing and wrote no audit (the real Start
  form lived one page deeper).
- **Dashboard Start is now a real POST form** (`/admin/scraper`,
  `action=start_honeybadger`, CSRF, single-submit) landing on the
  plain Start result page with per-source diagnostics.
- **Auto-start on dashboard load:** when 0 opportunities are
  published, at least one active trusted source exists and the
  agents kill switch is on, loading `/admin` triggers one bounded
  background Start via `ctx.waitUntil` with banner "Posting
  opportunities now… refresh this page in a minute". Claim in
  `hb2_settings` key `auto_start_status` guards duplicates for
  30 minutes (recent claim shows the banner, no second run);
  discovery lock remains the hard guard. Audit
  `honeybadger_started` now records `trigger: admin|auto`.
- **Version stamp:** admin footer shows `HONEYBADGER Stage 68`
  (from `BUILD_STAGE`) so a stale tab/preview is identifiable in
  screenshots. Public pages unchanged.
- BUILD_STAGE 68, SW cache hb2-v68-1. Tests: new
  `test-stage68.mjs` (12 checks: dashboard POST form + CSRF, no
  link-button, stage stamp, auto-start banner/audit
  trigger=auto/claim/homepage post without tap, recent-claim
  guard no duplicate, manual POST result + trigger=admin, bad
  CSRF 403 no run, cap 0, no email). Older-suite updates
  disclosed: health/SW/BUILD_STAGE 67→68 in suites 2–67. Gates
  unchanged: trusted auto-publish rules, send cap 0, lawful
  routes only. No upload, deploy, SQL or push in this stage.

## Stage 69 — No nonsense generic pages

- Founder: the one auto-posted homepage item was nonsense —
  "Careers at CARE - Learn About Jobs", a generic careers landing
  page, with generic work pages waiting as drafts. Root cause:
  relevance points for a `/careers` path + official domain made a
  landing page score as an opportunity.
- **Generic-page assessment** (`genericPageAssessment`,
  deterministic): generic title patterns (careers/jobs at X, learn
  about jobs, work with us, join our team, about us, who we are,
  our work, what we do, current vacancies/openings, home) and
  generic final URL segments (`/careers`, `/jobs`, `/about-us`,
  `/our-work`, `/work-with-us`, `/opportunities`, site root, …)
  mark a page generic unless rescued by specific opportunity
  signals: a specific role/programme title plus another signal,
  or a stated deadline plus eligibility/requirements/application
  email. Specific signals counted: specific title, deadline
  (field or dated deadline text), eligibility/requirements,
  apply route (email, distinct apply URL, how-to-apply, apply
  wording). No specific signal at all also blocks auto-publish
  (without hiding a manually published homepage row).
- **Auto-publish gate:** generic pages never auto-publish. They
  stay draft exceptions with reason `generic_page` (plain label
  "Generic careers/about page, not a specific opportunity" in
  Start diagnostics and the exception queue; audit records
  `generic_page` + `specific_signals`). Admin can still publish
  manually after review. Browser relevance also penalises generic
  pages (`-generic_page`) so they rank as articles/uncertain.
- **Homepage quality filter:** closing-soon, latest and evergreen
  sections filter out generic rows, so a generic page published
  before this rule disappears from the homepage immediately
  (admin can delete/unpublish it in Posted). List columns now
  include source/apply/summary/eligibility fields the filter
  needs; a missing URL alone is not a generic path.
- BUILD_STAGE 69, SW cache hb2-v69-1. Tests: new
  `test-stage69.mjs` (12 checks: live generic careers landing
  held as draft with `generic_page` audit + plain label + absent
  homepage, our-work/about/work-with-us/careers variants stay
  draft after poster, specific Nurse Vacancy still publishes and
  shows, pre-existing generic published hidden by homepage
  quality filter, specific-title + deadline/eligibility rescue
  publishes, cap 0, no email). Older-suite updates disclosed:
  health/SW/BUILD_STAGE/stage-stamp 68→69 in suites 2–68. Gates
  unchanged otherwise: trusted auto-publish rules, send cap 0,
  lawful routes only. No upload, deploy, SQL or push in this
  stage.

## Stage 70 — Exact import: drag the very post to the homepage

- Founder: if an opportunity is posted on a website, HONEYBADGER
  should drag/drop that very post to the homepage having all the
  same things used.
- **Detail-page exact parser** (`exactDetailFields` /
  `exactCandidateFromDetail`): scraper follows listing links to
  the detail page and deterministically extracts exact h1/JSON-LD
  title, organisation (JSON-LD/og:site_name/label), location,
  deadline, summary/description, headed Eligibility / Requirements
  / Benefits / How to Apply sections, apply anchor + mailto email,
  and logo hint. API/ATS/RSS/ReliefWeb candidates carry exact
  fields from their structured payloads too.
- **Exact fields override AI:** extractor prompt is now
  exact-import (preserve source wording, no rewrite); validation
  prefers exact title/organisation/location/deadline/summary/
  sections/apply route, verbatim copied source text is retained
  (copied-summary rejection only for non-exact AI proposals), and
  no invented plain summary fallback is generated for exact
  imports. Poster refetch refreshes trusted drafts with exact
  detail fields before evidence/gate evaluation.
- **Generic landing pages are doorways only:** html_list and
  link-following routes detect generic careers/about pages, use
  them only to find same-host detail links (one extra level,
  bounded attempts), and never create a candidate from the
  generic page itself.
- **Homepage/detail mirror:** cards show exact summary excerpt
  plus `Source: <host> · Original posting` attribution; detail
  page shows exact sections and a Source section ("Imported
  exactly from the official posting" + original link), logo as
  before.
- BUILD_STAGE 70, SW cache hb2-v70-1. Tests: new
  `test-stage70.mjs` (10 checks: generic careers doorway not
  posted, detail exact title/org/location/deadline, verbatim
  summary/sections with AI rewrite rejected, apply route,
  auto-publish, homepage card exact summary + attribution,
  detail exact sections + original link, cap 0/no email).
  Older-suite updates disclosed: health/SW/BUILD_STAGE/stage
  stamp 69→70 in suites 2–69; Stage 8 RSS/copied-summary
  assertions now expect exact summary retention. Total suites
  2–70: 2,675 checks. Gates unchanged otherwise: trusted
  auto-publish rules, generic-page block, send cap 0, lawful
  routes only. No upload, deploy, SQL or push in this stage.


## Stage 71 — scholarship-only first release (2026-12-19)

**Scope decision:** The first public release is scholarships only. Jobs, general
admissions, internships, fellowships, grants and training are deferred. This
is a product-scope restriction, not a new applicant-consent or sending mode.

### Implementation

1. Public category navigation is reduced to the scholarships category. Applicant matched-opportunity cards and scheduled automation source selection are also scholarship-filtered.
2. Public opportunity list/search queries always include
   `category=eq.scholarship`; caller-supplied category values cannot widen
   the query.
3. Published opportunity detail and apply lookup also require
   `category=eq.scholarship`, so a legacy published non-scholarship row
   cannot be opened or applied to through a public detail route.
4. The admin source pool is filtered to scholarship entries only.
5. A source explicitly configured with a non-scholarship
   `category_default` is skipped before fetching candidates.
6. Every extracted candidate passes a deterministic final scope check:
   category must equal `scholarship`, positive scholarship/bursary/
   financial-aid/tuition-funding evidence must exist in the listing or
   extracted fields, and employment/internship/fellowship/training titles
   are rejected. A model-provided category label alone is insufficient.
7. Rejected candidates are counted as skipped-invalid and carry a bounded
   reason code; no raw source text is persisted by this scope check.

### Preserved controls

- Existing HTTPS/SSRF and robots checks remain unchanged.
- Terms and robots review are still required before a source is eligible.
- Existing evidence, authenticity, scam, deadline, trusted-source and
  duplicate checks remain in force; Stage 71 does not weaken auto-publish.
- Application drafting remains review-first. Every real submission still
  requires separate applicant approval for that exact application.
- Global send cap remains 0. No email, external contact or application
  submission is enabled by Stage 71.
- No database migration or production deployment is part of this stage.

### Regression checks

Run `node --check worker.js` and `node test-stage71.mjs` from
`worker/`. The 20-check Stage 71 suite checks the category allowlist,
server-side list/detail filters, source-pool and source-config isolation,
scholarship-only automation and matched feeds, manual browser import/source
boundaries, evidence requirements, case-insensitive evidence, and explicit
rejection of employment/internship/fellowship content. A pinned GitHub
Actions workflow runs Worker syntax and Stage 71 regression checks. The
inherited Stage 2–70 suites must also pass before any preview candidate is
accepted.

### Release boundary

This is a Git branch build only. It is not a Cloudflare upload, deployment,
traffic shift, Supabase migration, email test or applicant submission.
