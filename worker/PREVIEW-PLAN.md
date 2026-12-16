# HONEYBADGER HB2 — Candidate Preview and Release Plan

Date: 2026-12-13
Status: Preparation document. Nothing in this plan has been executed.
Each numbered phase needs its own approval before it runs:

1. Fresh Cloudflare token (user creates it, pastes via secure link).
2. Candidate version upload + preview configuration (setup approval).
3. Synthetic end-to-end on the preview URL (synthetic data only).
4. Two-session concurrency tests (temporary cap change needs explicit
   approval; cap restored to 0 immediately after).
5. Production deploy (separate explicit approval naming version id and
   traffic percentage).
6. Live-send authorization (separate again; cap raised only after
   phases 3-4 pass and Brevo delivery is proven).

Standing gates throughout: no real applicant data before production is
finished; global send cap stays 0 except inside the controlled
concurrency test window; never submit an application or contact an
organisation without the applicant's separate explicit approval for that
specific application; uploads are not antivirus-scanned and copy never
claims they are.

Current code state: `worker.js` Stage 10 (agent automation runtime,
BUILD-SPEC.md §12), suites 2-10 green locally
(53 + 60 + 71 + 56 + 43 + 34 + 81 + 84 + 69 = 551 checks), QA renders
in `qa/` (Stage 7 renders; Stage 8-10 pages still need a visual pass).
The candidate version uploaded earlier is older code; Stage 10 needs a
fresh candidate upload after REVIEW-005 (Stage 10 addendum below), and
Stage 8 discovery still needs REVIEW-004 before upload.
Production Worker `honeybadger-api` still runs the legacy code at 100%
traffic; the HB2 database (16 `hb2_*` tables, cap 0, private bucket) is
live and untouched by the legacy Worker.

---

## Stage 8 addendum — discovery prerequisites (2026-12-13)

Stage 8 code is built and mock-tested locally only. Before it is
uploaded as a candidate version, in this order:

1. **REVIEW-004 approval and execution first.** The parallel migration
   adds `hb2_opportunities.logo_url` (https) and the public bucket
   `hb2-public-assets` (png/jpeg/webp, 2 MiB). Stage 8 code degrades
   gracefully while the column is absent (tiles instead of logos, logo
   updates ignored), but uploading before REVIEW-004 would ship a
   discovery engine whose logo path cannot complete. Approve REVIEW-004
   by name, execute forward + behavior tests, verify bucket public-read
   / MIME allowlist / size cap, and only then upload Stage 8 code.
   The existing Stage 7 candidate/preview is unaffected.
2. **Fresh candidate upload** of the Stage 8 `worker.js` (new version
   id + SHA-256 recorded; health must report `"stage":8`). Preview has
   no cron triggers, so discovery on preview is manual only (admin
   "Run discovery now", 6/hour). Synthetic preview checks to add:
   configure one synthetic/inactive source and confirm it is skipped;
   configure a reviewed test source only against a feed the user
   controls or a clearly synthetic endpoint — do not point preview
   discovery at real publishers without the terms/robots review in
   step 4; verify drafts land unpublished with auto-publish off,
   last-run counts render, and no email is sent by discovery.
3. **Cron triggers at production deploy (Phase 5)** become three for
   Stage 8 (`*/1 * * * *` dispatch, `17 3 * * *` cleanup,
   `23 */6 * * *` discovery) and four with Stage 10 (adding
   `0 6 * * *` daily agent scan; see the Stage 10 addendum). Adding the
   discovery trigger before any source is activated is safe: with no
   eligible sources the run is a locked no-op that only audits. Confirm
   the account's cron-trigger limit covers the triggers being added.
4. **Source seeding — proposed initial sources, none activated in
   code.** No source rows are seeded by the Worker or by this plan.
   Each source below must be created in admin, its feed/listing URL
   verified live, its terms of use and robots.txt reviewed and
   recorded, and only then activated — one at a time, watching draft
   quality before adding the next:
   - **ReliefWeb API** (`reliefweb` adapter, category default `job`):
     first candidate; official API, no feed URL needed. Review
     ReliefWeb API terms/appname expectations before activation.
   - **ReliefWeb RSS** (`rss` adapter): only if a verified jobs feed
     URL is confirmed and preferred over the API for a category slice;
     do not run both against the same listings (de-dupe is by
     `source_url`, and API/RSS URLs may differ, creating duplicates).
   - **UN Careers** (adapter TBD after inspection: `html_list` with a
     narrow link pattern if listing pages are server-rendered and
     robots/terms allow; otherwise defer). Verify listing structure,
     robots rules for the listing/detail paths, and terms before
     configuring; do not guess the link pattern.
   - **Scholarship feeds** (`rss` adapter, category default
     `scholarship`): one or two reputable scholarship aggregator /
     university feeds with verified public RSS URLs, reviewed per
     publisher.
   - **Grant feeds** (`rss` adapter, category default `grant`):
     grantmaker/foundation RSS feeds with verified public URLs,
     reviewed per publisher.
   Feed URLs are deliberately not written here: unverified URLs must
   not be configured. Record each verified URL, review dates and the
   reviewer in the source notes at creation time.
5. **Auto-publish recommendation: off everywhere at launch.** Default
   is off in code and in the admin form. Keep it off until a source's
   drafts have been reviewed over several runs and extraction quality
   (deadlines, application contacts, summaries) is proven; enable per
   source only, never globally, and re-check after any publisher site
   change. Incomplete items stay drafts regardless.
6. **Discovery never emails anyone** and does not change the send cap,
   claim, or approval gates. Live-send authorization (Phase 6) remains
   a separate decision after deploy.

## Stage 10 addendum — agent automation prerequisites (2026-12-13)

Stage 10 code (job queue/background agents, hooks, matching,
follow-ups, memory, notifications, inbound webhook, assisted-apply
checklist; BUILD-SPEC.md §12 Stage 10) is built and mock-tested locally
only (suites 2–10: 551 checks). It feature-detects the REVIEW-005
tables and no-ops while they are absent, so uploading it before
REVIEW-005 would ship inert agent features — safe, but pointless.
Order of operations:

1. **REVIEW-005 approval and execution first.** The parallel migration
   adds `hb2_jobs`, `hb2_memories`, `hb2_matches`, `hb2_notifications`,
   `hb2_follow_ups` and `hb2_applications.outcome` /
   `outcome_recorded_at`. Approve REVIEW-005 by name, execute forward +
   behavior tests, and verify in the executed schema: job dedupe
   partial-unique among active (queued/running) rows; match pair
   uniqueness; memory owner+type+key uniqueness including null-owner
   organisation rows; outcome value check; `organisation_replied` and
   `outcome_recorded` in the application-event type check; RLS on all
   new tables with no browser-role grants. Decide at the same time
   whether REVIEW-005 also carries the follow-up outbox change
   (relax `hb2_outbox` `UNIQUE(application_id)`, e.g. `kind` +
   idempotency-key uniqueness, and extend `hb2_claim_send_slot` to
   follow-up rows under the global cap + daily limit). Until that
   change exists, approved follow-ups fail closed by design and the UI
   says so; do not work around it with a direct email call.
2. **Fresh candidate upload** of the Stage 10 `worker.js` (new version
   id + SHA-256 recorded; health must report `"stage":10`). Preview has
   no cron triggers, so on preview the job processor and daily scan do
   not run: hooks enqueue jobs that sit queued, matches/follow-ups do
   not advance. Synthetic preview checks: register a synthetic
   applicant with matching consent and confirm a `match_applicant` job
   row is queued (not processed); publish a synthetic opportunity and
   confirm a `match_opportunity` job; confirm `/notifications` renders,
   Settings shows "What HONEYBADGER remembers" (empty state), a
   URL-only synthetic opportunity shows the assisted-apply checklist,
   and `POST /webhooks/email-inbound` returns 404 (secret unset).
   Agent processing itself is covered by `test-stage10.mjs` mocks and
   re-verified after deploy (step 3) with cap still 0.
3. **Cron triggers at production deploy (Phase 5)** become four:
   `*/1 * * * *` (dispatch + job processor), `17 3 * * *` (cleanup),
   `23 */6 * * *` (discovery) and `0 6 * * *` (daily agent scan).
   Confirm the account's cron-trigger limit covers four triggers.
   With cap 0 and REVIEW-005 executed, post-deploy verification:
   register/publish synthetic rows, watch the minute tick process the
   queued jobs to `done` (audit `job_done`), confirm a match +
   in-app notification appear for a consented synthetic applicant,
   confirm no organisation email is sent and the cap is still 0, and
   confirm the 06:00 scan audits `agent_daily_scan` (or trigger-check
   the next morning).
4. **Inbound email setup — user decision, not connected.** Choose one
   before setting `INBOUND_EMAIL_SECRET`: (a) Brevo inbound parsing on
   a subdomain MX, webhook to `/webhooks/email-inbound` with the shared
   secret header; or (b) Cloudflare Email Routing on a domain the user
   controls, routing to the Worker (needs an `email()` handler design
   or a routing-to-webhook bridge — the current endpoint speaks HTTP
   JSON only). Either way, decide the reply-address design first:
   Reply-To is the applicant today, so organisation replies normally
   go straight to the applicant and never reach HONEYBADGER; matching
   replies by `HB-` reference only works if replies are routed through
   the platform, which changes applicant-facing copy and needs consent
   review. Until decided, leave the secret unset (webhook 404) and do
   not claim reply tracking.
5. **Browser Rendering — user decision, design only.** No browser
   automation code exists. Before any build: confirm Cloudflare
   Browser Rendering plan/cost and limits, per-site terms review,
   CAPTCHA/login/terms stop conditions, per-application approval UX,
   and credential policy (recommendation: never store third-party
   passwords). The assisted-apply checklist is the shipped feature
   meanwhile.
6. **Agent gates reminder.** Matching/drafting/follow-up/memory agents
   never email an organisation; full-automation queueing goes through
   the same `queueApplicationCore` gates as the UI and dispatch stays
   claim-first under the global cap. Live-send authorization (Phase 6)
   remains a separate decision after deploy; agent features do not
   change it.

## Phase 1 — Fresh Cloudflare token

The previous API token expires 2026-12-13T23:59:59Z. A fresh token is
required before any candidate upload.

1. User opens Cloudflare dashboard → My Profile → API Tokens →
   Create Token → Custom token.
2. Permissions (least privilege for this plan):
   - Account → Workers Scripts → Edit
     (upload versions, set bindings, cron triggers, preview settings)
   - Account → Account Settings → Read
     (verify account id and plan limits)
   - Account → Workers Tail → Read (optional, log inspection during
     preview; drop it if not wanted)
   - No zone permissions are needed: no DNS, route or domain changes are
     in this plan.
3. Account resources: include only the account that owns
   `honeybadger-api`.
4. Set an expiry (suggested: 30 days, renewable) and create the token.
5. User pastes the token only into the secure connector page Muse
   sends (never into chat). Muse then verifies read-only:
   token verify endpoint, account list, `honeybadger-api` script
   settings (bindings present, compatibility date, workers.dev and
   preview subdomain state, current deployed version id). Record the
   deployed version id and settings snapshot in the run notes before
   changing anything; this snapshot is the rollback reference.

Abort condition: token verification fails or the script settings do not
match BUILD-SPEC.md section 2 (bindings list). Stop and report; do not
upload.

## Phase 2 — Candidate version upload (setup approval)

Goal: upload the HB2 Worker as a new **version** of `honeybadger-api`
that receives **no production traffic**, reachable only through its
version preview URL for synthetic testing.

Pre-upload checks:

- `node --check worker.js` passes; suites 2-7 green; grep zero for the
  banned provider name and for `unsafe-inline`.
- Record the SHA-256 of the exact `worker.js` being uploaded.
- Confirm the bindings snapshot from Phase 1: `SUPABASE_URL`,
  `SUPABASE_SECRET_KEY`, `BREVO_API_KEY`, `BREVO_SENDER_EMAIL`,
  `OPENROUTER_API_KEY`, `OPENROUTER_MODEL`, `HB_ADMIN_SECRET`,
  `HB_RATE_LIMIT_HMAC_KEY`, `HB_TOKEN_ENCRYPTION_KEY`,
  `TURNSTILE_SECRET` (all must be preserved; secret values are never
  read back or printed).

Upload (Cloudflare Workers Versions API, or wrangler with the same
parameters — API preferred so the exact payload is reviewable):

- `PUT /accounts/{account_id}/workers/scripts/honeybadger-api/versions`
  (multipart: module `worker.js` as the main module, metadata JSON).
- Metadata must include:
  - `compatibility_date`: keep the existing value from the snapshot
    (2026-11-09) unless a change is separately approved.
  - All existing bindings, re-declared by name and type. Secret
    bindings are referenced by name with `type: "secret_text"` and no
    value in the upload payload where the API allows inheriting;
    if the API requires values, stop — do not ask the user for secret
    values in chat; use the dashboard/wrangler path that preserves
    existing secrets, and verify afterwards that every binding still
    exists.
  - New binding: `ASSETS` (Workers Static Assets) pointing at an assets
    directory containing `assets/honeybadger-logo.png` and
    `favicon.png`. The approved logo was received 2026-12-13 and both
    files exist in the project; `preview-upload.py` uploads them via the
    assets-upload-session flow. Wordmark fallback remains as a safety net.
  - New plain-text binding `TURNSTILE_SITE_KEY` only if Turnstile is
    being configured for launch, and only together with the existing
    `TURNSTILE_SECRET`. If the site key is set without a working
    secret (or vice versa), public forms reject every submission.
  - Cron triggers are **not** part of a version upload; they are script
    settings and would affect the deployed legacy version's schedule
    surface. Do not set cron triggers in this phase. They are added at
    production deploy time (Phase 5), because the legacy code has no
    scheduled handler for these expressions and an every-minute trigger
    against it is pointless risk. Consequence: the preview cannot test
    cron dispatch against the real clock; dispatch is covered by the
    Stage 6/7 mock suites and re-verified after deploy with cap still 0
    (pre-check skips the batch; cleanup runs daily).
- Enable version preview URLs if not already enabled
  (`previews_enabled` on the script subdomain settings), so the
  candidate gets a `https://<version-id>-honeybadger-api.<subdomain>.workers.dev`
  style URL. Note: enabling previews is a script-level setting; it does
  not change production traffic.
- Do **not** create a deployment. Verify after upload: versions list
  shows the new version id; deployments list still shows the legacy
  version at 100%; production root URL still returns the legacy
  response; preview URL `/health` returns
  `{"status":"ok","service":"honeybadger","stage":7}`.

Record: candidate version id, preview URL, worker.js SHA-256, bindings
verification result. These go into the deploy approval request later.
  For a Stage 8 candidate, REVIEW-004 must already be executed (Stage 8
  addendum) and preview `/health` must report `"stage":8`; the earlier
  Stage 7 preview health check above applies to that upload only.

Rollback for this phase: none needed (no traffic moved). The candidate
version can simply be left un-deployed or deleted.

## Phase 3 — Synthetic end-to-end on the preview URL

Synthetic data only. Use plus-addressed mailboxes the user controls
(for example `abudavidmckenn5+hb2test1@gmail.com`); never a real
applicant. The send cap stays 0 for the whole phase, so nothing can be
emailed to any organisation; the only emails expected are sign-in links
and admin links to the test mailboxes.

Checklist (record pass/fail and timestamps for each):

1. Home, category browse, search render; empty states intentional
   (no published opportunities yet).
2. Admin sign-in: request link for the allowlisted admin email; link
   arrives in the inbox (**this is the Brevo delivery proof for
   sign-in email** — record arrival time and folder); confirm page
   requires the explicit button; admin overview shows cap 0. Requires
   the REVIEW-003 admin-token migration to be executed first (the
   Worker code is table-backed; without the table, admin sign-in
   fails closed). Also verify the same link cannot be used twice.
3. Admin creates a source (inactive), creates a synthetic opportunity
   draft with a synthetic application email at a mailbox the user
   controls, AI-rewrites the summary, publishes it. Verify the
   original text is not visible anywhere in admin or public pages.
4. Public browse/search/detail show the synthetic opportunity.
5. Register synthetic applicant (plus-address), consent capture,
   sign-in link arrives (**second Brevo proof**), sign in, return path
   lands back on the opportunity.
6. Upload a synthetic CV (PDF), download it back, byte-compare.
7. Apply: draft, AI draft (consent on), edit, save, review, approve
   exact content, edit again and confirm approval resets, re-approve,
   queue. Application detail shows queued + plain-language cap message
   ("Sending is currently paused platform-wide..."). Confirm no email
   arrives at the synthetic application mailbox (cap 0) and the outbox
   row stays pending.
8. Cancel the queued application; confirm withdrawn state.
9. Settings: mode switch requires authorization checkbox; pause toggle;
   consent revoke blocks queueing with a plain message.
10. Sign out; session cookie cleared; applicant pages redirect to
    sign-in. Admin oversight shows the synthetic rows read-only, no
    letter body.
11. Phone test by the user on the preview URL: drawer, theme
    System/Light/Dark, forms, tap targets, no horizontal scrolling.
    Compare against `qa/` renders.
12. PWA install test (Stage 9): on Android Chrome, confirm the
    "Install app" button appears in the sidebar footer (or Chrome's
    install prompt/menu entry), install, and confirm HONEYBADGER opens
    standalone from the home screen with the badger icon and cream
    splash; sign in inside the installed app and confirm the session
    works. On iOS Safari, confirm the "Add to Home Screen" hint shows,
    add it, and confirm the icon and standalone launch. Then, in the
    installed app, enable airplane mode and navigate: the branded
    "You are offline" page must appear (never a cached signed-in
    page); disable airplane mode and confirm normal pages return.
    Note: installability requires the icons to be served, so this
    check runs on a preview uploaded with the Stage 9 assets.

Cleanup after Phase 3 (in this order, via Supabase connector with
explicit approval for the deletes, or leave rows clearly marked
synthetic if the user prefers an audit trail):

- Delete synthetic Storage objects first, then document rows.
- Delete synthetic applications/outbox/events, saved rows, consents,
  sessions, login tokens, applicant row.
- Unpublish/archive the synthetic opportunity (or delete it and the
  synthetic source).
- Verify counts return to the Phase 1 baseline (cap still 0, sole
  admin, legacy tables unchanged).

## Phase 4 — Two-session concurrency tests

Purpose: prove the two database gates under real concurrency before the
cap may ever rise. Runs against the production database with synthetic
rows only, through the Supabase connector (two independent sessions /
parallel requests), not through the preview UI.

Test A — rate-limit increment:
- Fire 20 parallel `hb2_increment_rate_limit` calls with the same
  scope/key/window from two sessions.
- Pass: returned counts are exactly 1..20 with no duplicates or gaps;
  final stored count is 20. Clean up the synthetic rate-limit row.

Test B — claim race, same application:
- Seed one synthetic queued application + pending outbox row (recipient
  is a mailbox the user controls; no dispatch runs because cron
  triggers are not configured yet, and the test calls the claim
  function directly, never Brevo).
- Temporarily set cap to 1 (explicit user approval for this exact
  change, typed confirmation in admin or a reviewed SQL update).
- Fire two parallel `hb2_claim_send_slot` calls for the same
  application/idempotency key.
- Pass: exactly one returns `claimed`, the other returns `not_queued`;
  exactly one `send_claimed` event; attempts incremented once.
- Restore cap to 0 immediately; verify in admin overview and by query.

Test C — claim at cap 1, two applications:
- Seed two synthetic queued applications; cap temporarily 1 (same
  approval window as Test B if run together).
- Claim both in parallel.
- Pass: exactly one `claimed`, the other `global_cap_reached`; cap
  accounting counts one sending row.
- Restore cap to 0 immediately; verify.

Cleanup: delete synthetic applications/outbox/events/consents/applicant
rows and any Storage objects; verify baseline counts and cap 0.
Record full results; any failure stops the launch sequence and the cap
stays 0.

Note: claim tests move synthetic rows to `sending`. They never send
email: the claim function only gates; Brevo is called by Worker
dispatch, which is not triggered in this phase.

## Phase 5 — Production deploy (separate explicit approval)

Approval request must name: candidate version id, worker.js SHA-256,
traffic percentage (recommended 100% in one step for this platform's
scale, or a 10% canary first if the user prefers — note the legacy and
HB2 Workers share the same database but different tables, so a canary
splits applicants across two different products; 100% with a tested
rollback is cleaner), and the cron trigger addition.

Deploy steps:

1. Re-verify bindings and cap = 0 immediately before deploying.
2. Create deployment of the candidate version at the approved traffic.
3. Add cron triggers `*/1 * * * *`, `17 3 * * *`, `23 */6 * * *` and
   `0 6 * * *` (script settings; discovery every 6 hours, Stage 10
   daily agent scan 06:00 UTC, job processor rides the minute tick).
   With cap 0 the dispatch pre-check skips every batch; cleanup runs
   daily 03:17 UTC; discovery runs only over eligible sources (none
   until source seeding is reviewed and activated) and never emails
   anyone.
4. Remove nothing else. The legacy form-webhook secret binding and the legacy
   webhook route disappear with the legacy code; the binding itself can
   be deleted in a later cleanup once nothing references it (separate
   small approval; leaving it is harmless).
5. Verify: production `/health` stage 10 (for a Stage 10 deploy; stage 8
   for a Stage 8 deploy), home
   renders (closing-soon/latest sections), admin sign-in works, cap
   still 0, legacy tables untouched, no error spike in Worker logs
   (tail) for the first hour. Verify the first discovery cron tick
   audits a locked/no-eligible-sources run and sends no email.
6. DNS/routes unchanged: same Worker name, same workers.dev subdomain
   (and any custom domain already attached keeps pointing at the same
   script).

Rollback: redeploy the previous (legacy) version id recorded in
Phase 1 at 100% and remove the cron triggers. Rollback does not undo
database rows created by HB2 usage, emails already sent (none while
cap is 0), or Storage objects. Decide rollback triggers in advance:
health check failure, sign-in broken, error rate above an agreed
threshold in the first hour.

Consequence to state in the approval request: deploying replaces the
legacy applicant platform, including its form webhook endpoint. Any
external system still posting to the legacy webhook will start
receiving 404s. Confirm nothing depends on it before approving.

## Stage 11 addendum — template + AI admins prerequisites (2026-12-13)

Stage 11 (opportunity template, Post opportunity, super admin
dashboard, AI admins) is built and mock-tested locally only
(suites 2–11: 590 checks). It feature-detects REVIEW-006 and
degrades gracefully, so a Stage 11 candidate can preview safely
before the migration — template sections render from existing
fields, the roster page explains the pending migration — but AI
admins cannot be assigned and template text cannot store until
REVIEW-006 runs.

1. **REVIEW-006 approval and execution.** Approve
   HB2-AIADMINS-REVIEW-006 by name, execute forward + behavior
   tests (template columns, `hb2_ai_admins`, `hb2_agent_actions`,
   `agent_task` job type; cap asserted 0). Rollback drops the two
   tables + template columns and deletes queued `agent_task` jobs.
2. **Candidate upload + preview checks.** Upload the Stage 11
   candidate (separate approval as usual), then on preview:
   post an opportunity with the template (preview → publish →
   homepage → detail sections + logo), run discovery and check
   template extraction on a draft, assign one AI admin at
   `review_only`, run it, read its annotations, then revoke it
   and confirm queued work no-ops. Phone check of the dashboard
   and roster cards.
3. **Autonomy discipline.** Start every AI admin at `review_only`.
   Raise a category agent to `publish_approved` only after its
   annotations prove reliable on real drafts; `auto_publish` last,
   per task, never globally. Issues agents stay report-only at
   every level by design.
4. **No new cron triggers.** AI admins ride the existing `*/1`
   job processor and `0 6 * * *` daily scan.

## Stage 12 addendum — single human admin + profile photos (2026-12-13)

Stage 12 removes the AI admins (user decision: the crawling/
discovery system already covers opportunity search; only a human
admin) and adds profile photos + account pages. Built and
mock-tested locally only (suites 2–12: 605 checks). It
feature-detects REVIEW-007 columns, so a Stage 12 candidate can
preview safely before the migration — initial-letter/Gravatar
avatars and account pages work; photo uploads explain they are not
switched on yet.

1. **REVIEW-007 approval and execution.** Approve
   HB2-PROFILE-REVIEW-007 by name, execute forward + behavior tests
   (drops `hb2_agent_actions`/`hb2_ai_admins` — roster and action
   log destroyed, audit rows remain — deletes queued/running
   `agent_task` jobs, restores REVIEW-005 job vocabulary, adds
   avatar columns; 24 → 22 tables; cap asserted 0). Fail-safe:
   terminal `agent_task` rows block the narrower check and roll
   back; decide that history explicitly if it happens. Rollback
   recreates the AI admin tables empty and drops profile columns
   (roster/avatar data not restored).
2. **Candidate upload + preview checks.** Upload the Stage 12
   candidate (separate approval as usual), then on preview:
   `/admin/ai-admins` is 404 and no roster UI anywhere; register a
   synthetic applicant with a PNG photo, one without (email photo
   or initial), toggle email photo off; sidebar circle opens the
   account hub and the back arrow returns home; admin account page
   photo/name/save; discovery draft waits for human publish.
   Phone check of sidebar profile block and account pages.
3. **No new cron triggers.** Stage 10 system automation rides the
   existing triggers; the daily scan no longer enqueues agent work.

## Stage 13 addendum — account/settings UI (2026-12-13)

Stage 13 restyles account/settings in the reference layout pattern
(profile bar with bell + gear, account hub, manage sub-pages) in
the HONEYBADGER design system. Built and mock-tested locally only
(suites 2–13: 636 checks). No schema change, no new cron triggers,
no new approvals beyond the usual candidate upload.

1. **Candidate upload + preview checks.** Upload the Stage 13
   candidate (separate approval as usual), then on preview: sidebar
   bottom bar (avatar + name, bell badge, gear) on phone and
   desktop, drawer included; gear opens the account hub; back arrow
   returns home (applicant) / dashboard (admin); Account management
   pill opens the manage page and profile/photo/appearance changes
   save; row statuses match reality (mode, unread, consents,
   counts); sign-out row works; dark theme hub + tiles legible.

## Phase 6 — Live-send authorization (separate, after deploy)

Only after Phases 3-5 pass:

1. Brevo sender authentication confirmed (SPF/DKIM for the sender
   domain; see pre-launch checklist).
2. Controlled application-email proof: synthetic applicant, synthetic
   opportunity addressed to a user-controlled mailbox, cap raised to 1
   for the test window with explicit approval, one real dispatch,
   email + attachment arrival verified, confirmation email verified,
   cap restored to 0.
3. User authorizes live sending and the starting cap value (suggested
   small, for example 5/day, raised gradually). Admin sets the cap
   with typed confirmation; change is audited.
4. Live testing with real applicants begins only now, per the standing
   rule.

## Pre-launch checklist (open items, owners)

- [x] Approved logo file `honeybadger-logo.png` (+ favicon) supplied by
      user 2026-12-13 and prepared in `assets/`; ASSETS binding is
      configured at upload (Phase 2). Design system integrated
      2026-12-13 (cream/coral editorial, see BUILD-SPEC §9 and
      `DESIGN.md`); phone test should eyeball serif headlines, coral
      buttons and dark theme.
- [ ] Turnstile: decide launch configuration. If on, create the widget,
      set `TURNSTILE_SITE_KEY` with the existing `TURNSTILE_SECRET`,
      test register/sign-in/admin sign-in on preview. If off, forms run
      on rate limits alone.
- [ ] Brevo sender domain SPF/DKIM authentication; confirm per-message
      attachment size limits against the 5 x 20 MiB worst case the
      document rules allow (over-limit payloads currently surface as
      permanent send failures). Consider lowering per-application
      attachment totals if Brevo's limit is below that.
- [ ] Consent wording final approval (version `2026-12-13.1` is
      provisional; any wording change bumps the version and stale
      consent stops authorizing new processing).
- [ ] Admin single-use sign-in links: decided 2026-12-13 (token
      table). Approve and execute HB2-ADMIN-TOKENS-REVIEW-003
      (forward + behavior tests) before uploading/deploying the
      switched Worker code; without the table, admin sign-in fails
      closed.
- [ ] Search: decide on the generated `search_vector` column migration
      for true full-text ranking (term matching works today).
- [ ] Account deletion design and approval (Settings currently directs
      applicants to the administrator).
- [ ] Sent-confirmation email copy approval (provisional Stage 6).
- [ ] Opportunity ingestion: manual admin entry plus Stage 8 automated
      discovery (built, mock-tested). REVIEW-004 (logo_url + public
      bucket) approved/executed before Stage 8 upload; initial sources
      seeded per the Stage 8 addendum (ReliefWeb API first, then UN
      Careers and scholarship/grant feeds), each with verified feed URL
      and terms/robots review recorded before activation; none
      activated in code; auto-publish off by default and recommended
      off until per-source draft quality is proven.
- [ ] Session lifetimes (applicant 30 days, admin 12 hours) and
      rate-limit numbers confirmed or tuned after preview testing.
- [ ] Legacy binding cleanup (the legacy form-webhook secret,
      `HB_ADMIN_SECRET` if unused) after deploy stabilizes.
- [ ] Stage 10 agents: REVIEW-005 approved/executed (jobs, memories,
      matches, notifications, follow-ups, outcome columns; event-type
      check extended) before Stage 10 upload; follow-up outbox/claim
      change decided (approved follow-ups fail closed until it exists);
      fourth cron trigger `0 6 * * *` confirmed against plan limits;
      inbound-email route decided (Brevo inbound parsing vs Cloudflare
      Email Routing + reply-address design) before setting
      `INBOUND_EMAIL_SECRET` — webhook stays 404 and unconnected until
      then; Browser Rendering plan/cost + terms/CAPTCHA/login stop
      conditions decided before any browser-automation build (design
      only today).
- [ ] Stage 11 template: REVIEW-006 template columns live for
      Post opportunity + rewrite extraction. (AI admins from Stage
      11 were removed in Stage 12 — single human admin.)
- [ ] Stage 12 profile photos: REVIEW-007 approved/executed before
      photo uploads can store; avatar moderation/takedown path
      decided before real applicants; email-photo (Gravatar)
      default-on copy reviewed.
- [ ] Stage 13 account UI: phone check of profile bar, account hub
      and manage pages in light + dark theme on preview.
- [ ] Stage 14 email privacy: on preview, confirm no email address
      shows for applicant or admin (sidebar, hubs, manage, admin
      oversight) and the avatar tile shows the email initial when
      no uploaded/email photo exists.
- [ ] Stage 17 navigation: on preview phone, open an opportunity
      from home/search/category/saved and confirm the sticky
      Back/breadcrumb/Home bar returns to the exact listing;
      check apply/review/application chain and admin sub-pages.


## Stage 18 addendum (2026-12-13)

- New fluffy black-and-white mascot replaces the cartoon logo
  everywhere (sidebar, hero, favicon, PWA icons), transparent
  background, sway/blink/wow animation. Phone check on next
  preview: mascot readable at sidebar size, no white halo in
  light/dark, install icon shows new mascot.

## Stage 19 addendum (2026-12-13)

Full mascot animation set built locally (BUILD_STAGE 19, SW
`hb2-v19-1`, new `mascot-states.png` precached/shipped). Phone
checks on next preview: hero wave on load, tap mascot (jump/spin/
giggle), search focus curious tilt, save opportunity heart-eyes,
success notice hop, outcome celebration confetti, night sleepy
Zzz, pointer look-around (desktop), reduced-motion stillness.


## Stage 20 addendum (2026-12-13)

Homepage center mascot circle built locally (BUILD_STAGE 20, SW
`hb2-v20-1`, `mascot-closeup-sprite.png` precached/shipped).
Phone checks on next preview: circle centered above headline,
close-up sway/wink/blink/mouth loop, sticky while cards scroll
beneath (top and bottom), shrink on scroll, tap reaction, search
and tabs still tappable, dark theme ring/backdrop, reduced-motion
stillness.


## Stage 21 addendum (2026-12-13)

Homepage center mascot circle removed locally (BUILD_STAGE 21, SW
`hb2-v21-1`, close-up sprite no longer precached/shipped). Phone
checks on next preview: homepage starts with headline, no center
circle, sidebar/topbar mascot still animated (wave on load, tap
reaction), search/tabs/cards unobstructed.


## Stage 22 addendum (2026-12-13)

Jolly-style mascot animations built locally (BUILD_STAGE 22, SW
`hb2-v22-1`, no new assets). Phone checks on next preview:
dance (Friday evening), search peer, scholarship
cap toss, fellowship-abroad backpack, queued typing, AI-draft
notes, discovery hammer, matched thinking bubbles, unread
match/deadline notification states, outcome trophy/flip (offer /
interview) and gentle hop (rejected), Friday-evening dance,
morning waking stretch, night sleepy, reduced-motion stillness,
sidebar still readable at 54px with overlays.

## Stage 23 addendum (2026-12-13)

Music + triple-tap mascot animations removed locally (BUILD_STAGE
23, SW `hb2-v23-1`). Phone checks on next preview: empty pages
show idle mascot with no headphones, repeated tapping only
giggles/jumps (no dance), Friday-evening ambient dance still
plays, single-tap reaction unchanged.

## Stage 24 addendum (2026-12-13)

All tap mascot effects removed locally (BUILD_STAGE 24, SW
`hb2-v24-1`). Phone checks on next preview: tapping the sidebar/
topbar mascot does nothing (no giggle, jump or upside-down spin;
brand link still goes home), idle sway/blink/wow, wave, Friday
dance, sleepy and context animations unchanged.

## Stage 25 addendum (2026-12-13)

Honey jelly mascot replaces fluffy plush locally (BUILD_STAGE
25, SW `hb2-v25-1`); backpack animation removed, fluff wiggle
now jelly jiggle. Phone checks on next preview: sidebar/topbar
jelly mascot wobbles/blinks/wows with no checkerboard fringe
on light and dark themes, wave/heart/sleepy/celebration read
clearly at sidebar size, fellowship detail shows no backpack,
app icon/favicon show the jelly character.

## Stage 26 addendum (2026-12-13)

All logo/mascot/image animations removed locally (BUILD_STAGE
26, SW `hb2-v26-1`); static transparent honey jelly mascot
logo in sidebar/topbar, sprites archived and unshipped.
Phone checks on next preview: mascot completely still on
every page (no wobble/blink/wow/wave/dance/sleepy/confetti),
no checkerboard fringe on light/dark themes, brand link still
goes home, avatars/organisation logos show no shimmer,
app icon/favicon unchanged, UI motion (cards/drawer/badge
pulse/success check) still present.

## Stage 27 addendum (2026-12-13)

Theme control text fix locally (BUILD_STAGE 27, SW
`hb2-v27-1`): "Theme" label and select text bold ink —
black (#141413) on light theme, white (#faf9f5) on dark.
Phone checks on next preview: open the sidebar drawer in
light theme ("Theme" and "System" bold black), switch to
Dark (both bold white, chevron and dropdown readable),
switch back to System.

## Stage 28 addendum (2026-12-13)

Homepage search label removed locally (BUILD_STAGE 28, SW
`hb2-v28-1`). Phone checks on next preview: homepage shows
headline, lede, search bar with placeholder only — no
"Search opportunities" line above the bar; /search page same.

## Stage 29 addendum (2026-12-13)

Source Pool locally (BUILD_STAGE 29, SW `hb2-v29-1`): admin
Source pool page with 14 live-verified catalog entries; adding
creates an inactive, unreviewed source (auto-publish off).
Phone checks on next preview: sign in as admin, open Source
pool from the nav, filter by Scholarships, add one source,
confirm it shows "Added", then in Sources confirm it is
inactive with terms/robots "Not reviewed" before reviewing and
activating. No production sources were seeded.

## Stage 30 addendum (2026-12-13)

Opportunity Browser + expanded pools + duplicate brand removal
locally (BUILD_STAGE 30, SW `hb2-v30-1`). Phone/laptop checks on
next preview: laptop shows ONE brand (topbar only, no logo +
HONEYBADGER at extreme top-left of sidebar) on applicant and
admin; Admin -> Source pool shows 112 sources, Jobs/Scholarships/
etc. category tabs and Government/NGO-UN/Private/University/
Aggregator sector filters; Admin -> Opportunity browser: search
e.g. "nursing" + Scholarships + Government + Sierra Leone,
check authenticity badges, Preview a result, Import as draft
(lands in Opportunities as draft, not published), Add site as
source (lands inactive in Sources). No production sources were
seeded; cap stays 0.

## Stage 31 addendum (2026-12-15)

Footer + About/Privacy/Terms/Contact locally (BUILD_STAGE 31,
SW `hb2-v31-1`). Phone checks on next preview: scroll to the
bottom of the homepage — dark footer with honey jelly logo,
category/Company/Legal columns stacked, © 2026 line and "Made
in Sierra Leone"; tap About, Privacy, Terms, Contact (each opens
with Back/Home nav and the same footer); check footer in dark
theme (band slightly lighter than the page); register page
consent area links Privacy/Terms; admin shows only the small
copyright line. Privacy/Terms copy is draft pending legal
review.

## Stage 32 addendum (2026-12-15)

Entire footer deleted locally (BUILD_STAGE 32, SW `hb2-v32-1`)
at user request — footer gave company information to the
public. Phone checks on next preview: scroll to the bottom of
the homepage and other pages — no footer band, no copyright
line, no About/Contact links; /about and /contact show the
404 page; register page consent area and Settings still link
Privacy Policy / Terms of Use and both open; admin pages have
no footer line. Privacy/Terms remain consent-linked only.

## Stage 33 addendum (2026-12-15)

Service providers removed from public Privacy copy locally
(BUILD_STAGE 33, SW `hb2-v33-1`) at user request. Phone checks on
next preview: open Privacy from the register consent links — no
"Service providers" section, no provider company names, generic
"Sharing your information" wording instead; Terms likewise names
no providers; account email-photo toggle says "profile photo
lookup service". Internal systems unchanged.

## Stage 34 addendum (2026-12-15)

Hamburger to the right locally (BUILD_STAGE 34, SW
`hb2-v34-1`) at user approval. Phone checks on next preview:
topbar shows honey jelly logo + HONEYBADGER flush left and the
hamburger flush right (applicant and admin); tapping it slides
the drawer in from the right; overlay tap, a nav link and
Escape close it; laptop layout unchanged (left sidebar, no
duplicate top-left brand).

## Stage 35 addendum (2026-12-15)

Dotted mascot opening + theme toggle icon locally
(BUILD_STAGE 35, SW `hb2-v35-1`) at user request. Phone checks
on next preview: homepage opens full-screen with amber dots
assembling into the honey jelly mascot, twinkling behind the
HONEYBADGER title; search bar and category tabs visible in the
hero; sun/moon icon top-right of the opening flips dark/light
and the choice sticks after reload (sidebar Theme select
matches); touching near the dots scatters and reforms them;
scrolling down shows Closing soon/Latest as before; sidebar
logo still static; reduced-motion phone shows still dots.

## Stage 36 addendum (2026-12-15)

Dotted opening deleted entirely at user request, Stage 34
homepage restored locally (BUILD_STAGE 36, SW `hb2-v36-1`).
Phone checks on next preview: homepage shows headline "What
opportunity are you looking for?", lede, search bar and
category tabs with no dotted canvas, no sun/moon icon and no
gradient title; theme changes only via the sidebar Theme
select; hamburger still top-right with drawer from the right;
sidebar/topbar logo still static.

## Stage 37 addendum (2026-12-15)

Drawer header + language switch + mode icon + Get Started
locally (BUILD_STAGE 37, SW `hb2-v37-1`). Phone checks on next
preview: tap hamburger (top right), drawer slides from right
with honey jelly logo + HONEYBADGER top-left and X top-right;
X closes it. At drawer bottom: translate icon + EN + language
list (English first, Krio second), moon/sun icon beside it,
coral Get Started below. Switch to Krio: nav, headline "Wetin
yu de luk fo?", search and categories change and stay after
reload; Arabic flips layout right-to-left. Mode icon flips
dark/light and sidebar Theme select matches. Get Started goes
to Create account signed out. No GitHub link, no page footer.
Desktop: no brand at sidebar top-left, controls at sidebar
bottom.


## Stage 38 addendum (2026-12-15)

Language pill dropdown + rearranged drawer bottom locally
(BUILD_STAGE 38, SW `hb2-v38-1`). Phone checks on next preview:
open drawer, drawer bottom shows small dark EN pill left and
small moon/sun icon right on one row, coral Get Started below,
no language text box and no Theme select in the drawer. Tap EN
pill: dropdown opens above it listing English (EN, checkmark),
Krio (KRI) and 17 more major languages — no Yoruba/Igbo/Hausa;
scroll the list, tap Krio: interface switches, menu closes,
pill reads KRI and stays after reload. Tap outside or press
back/Escape closes the menu without switching. Mode icon flips
dark/light. Install app, when offered, is an outline button
below Get Started. Desktop: sidebar bottom pill + mode icon +
Get Started + Theme select all present.


## Stage 39 addendum (2026-12-15)

Bare language/mode icons locally (BUILD_STAGE 39, SW
`hb2-v39-1`). Phone checks on next preview: open drawer,
drawer bottom shows bare translate icon + EN + chevron left
(no black box) and bare moon/sun icon right (no circle),
both smaller, coral Get Started below. Tap language: dropdown
still opens above it; switch language (e.g. Turkish reads TR)
and back. Mode icon still flips dark/light.

## Stage 40 phone checks (2026-12-15)

- Headline in Newsreader serif, body/menu in DM Sans,
  labels/badges in JetBrains Mono; buttons pill-shaped.
- Topbar: logo left, language + moon/sun icons, bare
  hamburger right (no box). Drawer X bare too.
- Language dropdown from topbar and drawer both work;
  Get Started shows arrow; theme icon flips both places.

## Stage 41 phone + laptop checks (2026-12-15)

- Laptop AND phone: header visible — logo + HONEYBADGER left;
  language, theme, hamburger right. Drawer closed until
  hamburger tapped; slides in from right; X/overlay closes.
- Language dropdown from header opens downward fully visible
  (English EN with check, 简体中文 中文); from drawer bottom
  opens upward; nothing clipped or zoomed.
- Phone 360px: hamburger fully visible, no sideways scroll.
- Drawer bottom: language + theme row, Get Started, Install
  app — no Theme select below Install app.
- Dark/light flip works from header and drawer icons.
