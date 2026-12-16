# HONEYBADGER — Complete Project Document

**From project start to current development stage and final product build**
Prepared 15 December 2026 · Current build: Stage 41 · 1,288 automated checks passing
Status: preview only — production still runs the legacy version; nothing in this document claims live applicant operation.

---

## 1. Executive summary

HONEYBADGER is an automated personal opportunity discovery and application-assistance platform covering seven categories: **jobs, scholarships, grants, fellowships, internships, training and admissions**. It discovers authentic opportunities worldwide from approved sources, rewrites them into a checked standard template, matches them to applicants, helps draft applications from the applicant's real documents, and — only with the applicant's separate explicit approval for that specific application — sends them.

The founder is **Abu David Mckenn**, Founder & CEO of **FENWOKE**, a verified job-vacancies brand in Sierra Leone, and an HR professional. FENWOKE proves the demand and the trust model daily: job seekers want vacancies that are real, current and clearly explained. HONEYBADGER is the product form of that mission — the same verification discipline, automated and extended beyond jobs to every opportunity category, for Sierra Leone first and the world as the source pool.

Three principles define the product and have survived every design change:

1. **Never send without approval.** HONEYBADGER never submits an application or contacts an organisation without the applicant's separate explicit approval for that specific application.
2. **Proof over claims.** Deadlines, emails and application links are extracted only when they appear in the source; nothing is invented, and copied text is guarded against.
3. **The human admin decides.** One human administrator reviews drafts before publication. Automation proposes; the founder disposes.

As of 15 December 2026 the platform is built through **Stage 41** with **1,288 automated checks passing**, running on a no-traffic preview. Production still serves the legacy Worker at 100%. The global send cap is **0** — no application email can be sent — and will stay 0 until two-session concurrency tests pass and live sending is separately authorised.

## 2. How it started

### 2.1 Origin and the ChatGPT relay era

HONEYBADGER began as a build carried out through ChatGPT, with Muse acting as reviewer and prompt-writer: Muse drafted precise build prompts, the founder pasted them to ChatGPT, and ChatGPT's reports came back for review. By 13 November 2026 the agreed architecture was set: native intake in the applicant portal, Cloudflare Worker `honeybadger-api`, Supabase project `honeybadger`, OpenRouter for AI, Brevo for login and transactional email. The work was organised as four gaps, in the order **Gap 4 → Gap 1 → Gap 2 → Gap 3**, with Gap 4 being passwordless login.

The passwordless design was specified in detail: 10-minute single-use links, hash-only token storage, opening a link must not consume it (a separate Sign in action does), Brevo sends the email, no email-enumeration, no lockout, rate limits that cannot easily be turned into denial-of-service, a new link invalidates older unused links, and one identity per verified email even with duplicate submissions. The 15-to-10-minute token migration was executed and verified on 3 December 2026.

### 2.2 Jotform removal

The original intake used Jotform. On **19 November 2026** the founder removed Jotform completely and permanently: intake would be a native form inside the applicant portal, with no third-party form ever again. This is a standing ban — the current codebase contains zero Jotform references, verified repeatedly by grep. The same day, the founder directed that the real production product be built, not a staging toy: a clean, mobile-first educational web application, with staging kept only as a test bed.

### 2.3 Direction changes in December

On 3 December 2026 several decisions landed together: the mascot and its animations were retired in favour of a black-and-white emblem and clean AI-chat interface (later superseded again — see §3.5); no applicant information would be requested or used before production was finished, with live testing by real applicants only after the full build; and Muse and ChatGPT would build together, Muse acting as senior engineer. The handover completed in seven parts that day, establishing the approval model still in force: **Build** (edit working copy) / **Cloudflare setup** (upload candidate versions, bindings, preview URLs) / **Production release** (deploy a named version at a stated traffic percentage). "Full approval" means build + setup only.

### 2.4 The Phase 1 / HB2 rebuild and Muse takeover

By 13 December 2026 the project had a new launch scope, "HB2": a fresh database schema beside the untouched legacy tables, global send cap 0, no deployment without separate authorisation. The final Phase 1 SQL did not exist in either party's files, so Muse wrote the complete column-level schema specification (HB2-PHASE1-SPEC-001), reviewed ChatGPT's REVIEW-001 draft line by line, and then — at the founder's request on **13 December 2026, "take over from ChatGPT and build fast"** — took over building directly. The relay era ended. Muse has built HONEYBADGER directly in numbered stages since, each stage mock-tested, uploaded as a no-traffic preview version, and corrected on the founder's word from phone screenshots.

That same day the design direction changed to a warm editorial system from a supplied design file, superseding the black/white palette. The HB2 database migrations REVIEW-002 to REVIEW-007 were executed with explicit approvals (see §3.2), and Stages 1–30 were built within roughly a day, with Stages 31–41 following on 14–15 December.

## 3. Architecture

### 3.1 Runtime

- **Cloudflare Worker `honeybadger-api`** — one Worker serves the public frontend (embedded HTML), applicant area, admin area, API routes, cron handlers and static assets. No separate Pages site or second Worker. Each candidate build uploads as a version with its own preview URL and no traffic; production deployment is a separate gated act.
- **Supabase** — production project `honeybadger` (eu-west-1) holds both the legacy tables (untouched) and the HB2 schema. A staging project exists as test bed. Row Level Security is on for every table with no browser policies: only the Worker's server secret can read or write, and the frontend never calls Supabase directly.
- **OpenRouter** — AI provider for extraction, rewriting, matching support and application drafting. AI processing requires applicant consent.
- **Brevo** — sign-in and transactional email. Sign-in email delivery is proven: the admin sign-in email arrived in the founder's Gmail inbox on 13 December 2026 and was read. Applicant application sending is **not** operational; it is gated at cap 0.
- **PWA** — installable web app (standalone manifest, icons, service worker caching only public static assets, offline page; private pages are never cached).

### 3.2 HB2 database (REVIEW-002 … REVIEW-007)

Six migrations, each executed only after explicit approval naming the exact version, each with forward SQL, rollback SQL and behaviour tests:

| Migration | Date (2026) | Content |
|---|---|---|
| REVIEW-002 | 13 Dec | 16 tables (applicants, login tokens, sessions, rate limits, opportunities, sources, documents, applications, events, saved, admin allowlist/sessions, settings, audit, consents, outbox), 4 functions, RLS on all, private documents bucket, cap 0, sole admin seeded |
| REVIEW-003 | 13 Dec | Admin single-use login token table + consume function (17 tables) |
| REVIEW-004 | 13 Dec | Discovery support: opportunity logo URL, public assets bucket |
| REVIEW-005 | 13 Dec | Agent automation: jobs, memories, matches, notifications, follow-ups, application outcomes (22 tables) |
| REVIEW-006 | 13 Dec | Rewrite-template fields; AI-admin tables (later removed) |
| REVIEW-007 | 13 Dec | AI admins removed (back to 22 tables); profile-photo fields |

Global schema rules: UUID primary keys, hash-only tokens (64-hex checks), text-plus-check vocabularies, RLS with no policies, grants to service role only, audit logs with hashed identifiers and no raw emails, documents private (PDF/DOC/DOCX/JPEG/PNG, max 20 MB) and explicitly **not antivirus-scanned** — the product never claims they are safe. The send-claim function enforces the global cap, per-applicant daily limit (1–10, default 3), consent, approval and expiry with plain-language refusal reasons.

### 3.3 Design system

Warm editorial: cream canvas `#faf9f5`, coral primary `#cc785c` (buttons `#b26046` for AA contrast), dark canvas `#181715`, hairline borders, 8px button radius, 12px cards, pill badges, tap targets at least 44px (icon controls smaller visually with transparent hit areas). Light and dark themes throughout. Since Stage 40 the typography matches DeerFlow's real source values: **Newsreader** serif for headings and logo, **DM Sans** for body and menu, **JetBrains Mono** for labels, badges and numbers, with Lucide-style outline icons. Since Stage 41 there is **one codebase for phone and laptop**: the same header (logo + HONEYBADGER left; language, theme, hamburger right) and the same right-side drawer, closed until the hamburger is tapped, at every screen size.

### 3.4 Languages

Stage 37–39 added a DeerFlow-style language switch: English first, **Krio second**, then French, Spanish, Arabic, Portuguese, Chinese (Simplified), Hindi, German, Russian, Japanese, Korean, Italian, Dutch, Turkish, Urdu, Bengali, Swahili and Amharic — 19 languages. Core interface strings translate instantly and persist; Arabic and Urdu render right-to-left; untranslated strings fall back to English.

### 3.5 Mascot and logo history

The mascot changed several times at the founder's direction, and each removal stayed removed: cartoon honey-badger head (Stages 1–17) → fluffy black-and-white plush with a full animation set (Stages 18–24) → the founder's glossy **honey-jelly mascot** on true transparency (Stage 25). Animations were then removed piece by piece on request — centre-circle, music mode, triple-tap, all tap effects — until Stage 26 removed **all logo and image animations and their code**. The logo today is the completely static transparent honey-jelly mascot. A dotted-particle opening screen was built at Stage 35 and deleted entirely at Stage 36 on the founder's word. Non-image motion (page fade, card hover, drawer slide) remains.


## 4. Development stages 1–41

All stages were built 13–15 December 2026, each mock-tested and uploaded as a no-traffic preview. Check counts are cumulative automated checks at that stage.

### 4.1 Foundation (Stages 1–7, 13 Dec)

- **Stage 1** — Router, health endpoint, security headers, sidebar/drawer shell, theme, homepage search and categories.
- **Stage 2** — Passwordless auth and native intake: registration with separate unchecked consents (AI processing consent required), sign-in rate limits, byte-identical generic responses (no enumeration), old tokens invalidated, explicit confirm action, 30-day applicant sessions, Brevo sending, hashed audit. A half-configured captcha secret initially locked out all forms; fixed so captcha enforces only when secret and site key are both set.
- **Stage 3** — Browse, search and saved: published-and-unexpired only, deadline order, safe search, opportunity detail, save toggle.
- **Stage 4** — Documents and applications: upload validation by magic bytes, private storage, drafts with up to 5 attachments, canonical content hash, consent-gated AI drafting, approval bound to the exact approved hash, queue re-checking every gate, one idempotent outbox row. Zero email sent in these paths.
- **Stage 5** — Admin: table-backed single-use admin tokens, 12-hour admin sessions, overview with the send cap prominent, source management (activation requires terms and robots review), opportunity management with AI rewrite and publish validation, typed cap-change confirmation, read-only oversight. No admin approve/queue/send route exists.
- **Stage 6** — Sending pipeline: scheduled dispatch and cleanup handlers (triggers not set live), claim reasons, pre-send snapshot/hash/attachment verification failing closed, Reply-To set to the applicant, backoff retries. A known limit is documented: the email provider offers no true idempotency, so a crash after acceptance could duplicate — mitigated, not hidden.
- **Stage 7** — QA hardening: cap-0 pre-check with zero claims, plain-language blocked reasons, render QA, AA contrast verification.

### 4.2 Discovery, PWA and agent automation (Stages 8–12)

- **Stage 8** — Automated worldwide discovery: only active, terms- and robots-reviewed sources are crawled; robots.txt honoured and failing closed; honest user-agent; rewritten summary and facts only, raw text hashed and discarded, copied-sentence guard; drafts by default with per-source auto-publish opt-in. Homepage gained **Closing soon** and **Latest** sections; expired opportunities disappear automatically. First source seeded active: ReliefWeb Jobs RSS, auto-publish off. The ReliefWeb API itself requires an approved app name (pending).
- **Stage 9** — Installable PWA: manifest, icons, install button, offline page, private pages never cached.
- **Stage 10** — Agent automation runtime, modelled on modern agent architecture at the founder's request: background job queue with dedupe, backoff and dead-letter; event hooks (publish → match, sent → follow-ups at day 3/7/14, daily deadline scan); deterministic matching with reason codes; applicant/organisation memory with view/delete; notifications; outcome recording; assisted-apply checklist. Honest limits: follow-up email sending fails closed pending a dedicated design; the inbound-email endpoint is built but unconnected pending a domain-routing decision and never auto-replies; browser automation is design-only pending a cost/terms decision.
- **Stage 11** — Rewrite template agent (About / Eligibility / Benefits / Requirements / How to apply / Deadline, evidence-checked, nothing invented or copied), manual **Post opportunity** form, and nine AI admins — removed in the next stage.
- **Stage 12** — Single human admin only, at the founder's direction to avoid duplicated tasks. Profile photos: uploaded photo, else email photo with opt-out, else a coloured first-letter tile. Account hubs added.

### 4.3 Account experience and mascot era (Stages 13–26)

- **Stage 13** — Gear-icon account hub: profile bar, bell with unread badge, grouped account cards, red sign-out.
- **Stage 14** — Email privacy: email addresses are displayed nowhere for admin or applicant; identity shows as photo or email-initial tile.
- **Stages 15–24** — Animation system, living mascot, sticky Back/breadcrumb/Home navigation (Stage 17), fluffy plush mascot (18), full animation set (19), centre-circle mascot added (20) and removed (21), Jolly-style animations (22), then removals: music and triple-tap (23), all tap effects (24).
- **Stage 25** — Honey-jelly mascot replaces the plush everywhere; animation fit audit.
- **Stage 26** — All logo/image animations and code removed; static transparent logo. This rule stands.

### 4.4 Polish, source pool and opportunity browser (Stages 27–30)

- **Stage 27** — Theme label and select bold black in light, bold white in dark.
- **Stage 28** — Visible search label above search bars removed; placeholder retained.
- **Stage 29** — Admin **Source Pool**: curated catalog to pick from instead of manual searching; adding copies a source in inactive and unreviewed, auto-publish off.
- **Stage 30** — Pool expanded to **112 verified sources** by category (Jobs 57, Scholarships 27, Grants 16, Training 13, Internships 12, Admissions 12, Fellowships 11) and sector (Government 27, NGO/UN 42, Private 17, University 7, Aggregator 19). Admin **Opportunity Browser**: search the web by words, category, sector and country, with authenticity badges, Preview, Import as draft (never auto-published) and Add site as source. Search uses a free public feed verified live on 13 December 2026 — unofficial, admin-review only, to be replaced by an official search API. Duplicate desktop brand removed.

### 4.5 Footer, privacy, navigation (Stages 31–36, 15 Dec)

- **Stage 31** — Footer plus About/Privacy/Terms/Contact pages added.
- **Stage 32** — Entire footer deleted at the founder's direction (it exposed company information); About and Contact pages removed with it. Privacy and Terms remain only as consent-linked legal pages.
- **Stage 33** — Service-provider names removed from the Privacy page; generic wording only.
- **Stage 34** — Hamburger moved to the right; drawer slides from the right; brand owns the left.
- **Stages 35–36** — Dotted-particle mascot opening built, then deleted entirely; previous homepage restored.

### 4.6 Languages and DeerFlow restyle (Stages 37–41, 15 Dec)

- **Stages 37–39** — Drawer header (brand left, X right), language switch (English, Krio, 17 more major languages), light/dark mode icon, coral Get Started button; language control refined to a bare icon + code + chevron with a DeerFlow-style dropdown; Yoruba, Igbo and Hausa removed at the founder's direction.
- **DeerFlow study** — The founder supplied the ByteDance DeerFlow repository (2.3.0-dev, MIT) for reverse engineering. Finding: DeerFlow is a developer platform needing a paid server; HONEYBADGER is a product on free-tier infrastructure. Recommendation: adopt its agent patterns natively, do not deploy it, do not copy code (see §8.3).
- **Stage 40** — DeerFlow fonts, sizes and Lucide-style icons applied, CSS/fonts/icons only; backend untouched.
- **Stage 41** — One-codebase header/drawer fixes: header visible on laptop and phone, language dropdown unclipped, hamburger crop fixed, duplicate theme control removed. **1,288 checks passing.**

## 5. Current state (15 December 2026)

- **Build:** Stage 41. Latest preview version `5d3f7772`, https://5d3f7772-honeybadger-api.abudavidmckenn5.workers.dev — no traffic; older preview links are stale.
- **Production:** legacy Worker version still serving 100%. HB2 is not deployed.
- **Database:** HB2 live in production Supabase, 22 `hb2_*` tables, RLS on all, sole human admin, **global send cap 0**.
- **Discovery:** first admin-triggered discovery run and first publish are still pending the founder; the homepage therefore shows no live opportunities yet. ReliefWeb Jobs RSS is seeded active with auto-publish off.
- **Proven:** passwordless sign-in email delivery (13 Dec). **Not proven / not claimed:** applicant application sending, follow-up sending, inbound email, PWA install confirmation on the founder's phone.

### Standing gates

1. Never submit an application or contact an organisation without the applicant's separate explicit approval for that specific application.
2. Global send cap stays 0 until two-session concurrency tests pass; live-send authorisation is separate again.
3. No production migration or deploy without explicit approval naming the exact version (deploy also naming traffic percentage).
4. Cron triggers and live-send authorisation each need separate approvals.
5. Jotform banned permanently; native intake only.
6. No real applicant data before production is finished; then live testing with real applicants.
7. CVs are not antivirus-scanned; never claim they are safe.
8. No paid upgrades without decision; email addresses never displayed; removed features stay removed.

## 6. Features inventory

**Applicant:** passwordless sign-in; native registration with separate consents; browse/search/save across seven categories; Closing soon and Latest; opportunity detail with "apply yourself on the official site" or "let HONEYBADGER apply for you"; document vault; application drafts with AI assistance under consent; approval review bound to content hash; matched-for-you section; notifications; outcome recording; account hub with profile photo; settings with consent withdrawal and memory view/delete; 19-language interface; light/dark theme; installable PWA.

**Admin (single human):** overview with cap prominent; Source Pool (112 sources) and source management with terms/robots review; Opportunity Browser with authenticity badges and draft-only import; discovery runs; draft review and publish; manual Post opportunity template; read-only applicant/application oversight (letters and recipients never rendered); audit log; send-cap settings with typed confirmation.

**Agents (background, system functions — no "AI admin" branding):** discovery crawler; evidence-checked rewrite; matching; drafting support; follow-up drafting (sending fails closed); deadline reminders and digest scan; memory; notifications. Every agent output lands as a draft, a notification or a queue entry behind the same gates.

## 7. Security, privacy and approval model

- Hash-only, single-use, 10-minute sign-in tokens; link-open does not consume; generic responses prevent enumeration; rate limits on sign-in, registration and confirmation.
- Sessions: applicant 30 days, admin 12 hours; CSRF and Origin checks on state-changing actions.
- RLS on every table, no browser policies, server-secret-only data access; frontend never holds secrets; strict content-security policy with no inline script/style.
- SSRF-guarded fetching for discovery and browser preview; robots honoured, failing closed; login walls rejected.
- Audit logs store hashed identifiers, never raw emails; email addresses are not displayed in the interface.
- Consent model: separate, unchecked, revocable consents; AI processing consent required for AI features; approval bound to the exact content hash, so what the applicant approved is byte-identical to what would be sent; full automation only by explicit opt-in, still behind the global cap.
- Privacy/Terms pages exist as consent-linked drafts, provisional pending legal review; consent wording version is provisional. Account self-deletion is not yet built; deletion is by request — stated honestly in the Privacy page.

## 8. Final product build

### 8.1 Launch sequence

Each phase needs its own approval; none is implied by the previous:

1. **Synthetic end-to-end test** on preview (sign-in proof already done; full applicant journey with synthetic data).
2. **Two-session concurrency tests** — rate-limit exactness and send-claim races; any temporary cap window needs explicit approval, synthetic recipients, claim-only, cap restored to 0 immediately after.
3. **Production deploy** — explicit approval naming the exact version and traffic percentage; cron triggers added at deploy (dispatch, discovery, cleanup, daily scan); rollback is redeploying the legacy version. Deploying HB2 removes legacy routes, including the old Jotform webhook.
4. **Live-send authorisation** — separate again, after concurrency tests pass; cap raised deliberately.
5. **Live testing with real applicants**, per the founder's direction.

### 8.2 Final product: the journeys

**Applicant journey.** Discover HONEYBADGER → create account with passwordless sign-in and clear consents → set profile and upload documents once → receive matched, verified opportunities with deadlines → open one, see eligibility, benefits, requirements and how to apply in the standard template, with the official link → choose apply-yourself with a checklist, or let HONEYBADGER draft from their real documents → review the exact letter, approve it → HONEYBADGER sends under the cap, tracks follow-ups and deadlines, records the outcome, and learns for the next application.

**Admin journey.** Sign in → check overview and cap → run discovery or search the Opportunity Browser → review drafts with evidence and authenticity signals → publish → watch matches, applications and outcomes in read-only oversight → manage sources from the 112-source pool. One person operates what a human agency team does manually.

**Positioning vs human agent companies.** Human agents search one website at a time, forward screenshots, guess eligibility, forget deadlines and charge per application. HONEYBADGER's final form searches in parallel across government, NGO, university and company sources; shows proof for every fact; gives requirement-by-requirement eligibility verdicts; drafts from evidence with no invented experience; watches every deadline and reply without sleeping; and remembers each applicant and organisation. Speed, coverage, proof and memory at near-zero marginal cost — with the founder's approval gates as the trust layer human agents cannot systematise.

### 8.3 DeerFlow-pattern roadmap (native, gated)

From the 15 December reverse-engineering study — patterns only, no DeerFlow deployment, no code copied:

- **Stage A — Research runs:** goal → planner decomposes into sub-queries → parallel fetch steps on the existing job queue → acceptance-checked synthesis; admin progress view. (Migration approval needed.)
- **Stage B — Multi-query Opportunity Browser:** one search becomes 4–8 query variants, parallel fetch, dedupe, authenticity ranking.
- **Stage C — Evidence and authenticity scoring:** stored evidence snippets per draft; reflection step re-checks the official page and scores authenticity before admin review; low score warns, never auto-rejects or auto-publishes.
- **Stage D — Tool registry:** discovery, browser, matching and drafting formalised as registered tools with contracts and provenance.
- **Stage E — Memory judging:** periodic scoring and decay of stale memory patterns, applicant-visible with delete.

Beyond the roadmap, the recommended capability build-out: deep eligibility matching with gap-closing plans, evidence-based drafting, deadline/follow-up intelligence, and source-health/fraud detection (dead links, expired postings, duplicate scams, fee-charging fraud patterns flagged automatically).

## 9. Outstanding decisions and risks

- **Cloudflare token cleanup:** a broad-permission token is still in use; replace with a scoped token (Workers Scripts Edit + Account Settings Read) and delete the broad one. Its current expiry is unverified.
- **Captcha configuration:** site key and secret must be set together, or remain off by decision.
- **Consent and legal:** Privacy/Terms are drafts pending legal review; consent wording provisional; avatar moderation/takedown before real applicants; account deletion design.
- **Search legitimacy:** the Opportunity Browser's free search feed is unofficial; an official search API (key and cost decision) should replace it. Authenticity scoring plus admin review remain the safety net meanwhile.
- **ReliefWeb API app name** approval pending; initial sources beyond ReliefWeb RSS need per-source terms/robots review; auto-publish stays off by default.
- **Follow-up sends migration** and **inbound email routing** (provider choice, Reply-To design) are designed but unconnected; follow-up sending fails closed until built.
- **Browser automation** for assisted apply is design-only pending a Browser Rendering plan/cost/terms decision.
- **Email deliverability:** SPF/DKIM and attachment-size limits versus provider limits need confirmation before live sending; confirmation-email copy needs approval.
- **Preview-link churn:** every stage has its own URL; one permanent link arrives only with the gated production deploy. Always test the newest labelled link.
- **Founder actions pending:** first discovery run and publish; PWA install confirmation.

## 10. Timeline

| Date | Milestone |
|---|---|
| Nov 2026 | HONEYBADGER built via ChatGPT relay; architecture and gap order agreed (13 Nov) |
| 19 Nov 2026 | Jotform removed permanently; native intake decided; production product directed |
| 3 Dec 2026 | Passwordless 10-minute migration executed; mascot retired (later reversed); no applicant data before production; seven-part handover complete; approval model adopted |
| 6 Dec 2026 | Cloudflare connector established; baseline Worker verified |
| 13 Dec 2026 | HB2 schema specified; Muse takes over building directly; REVIEW-002…007 executed; Stages 1–30 built; Brevo sign-in delivery proven; discovery, PWA, agent automation, source pool (112) and Opportunity Browser live on preview |
| 14 Dec 2026 | Footer question raised |
| 15 Dec 2026 | Stages 31–41: footer added then deleted, Privacy cleaned, hamburger right, dotted opening built then deleted, 19 languages with Krio second, DeerFlow reverse-engineered, DeerFlow fonts/icons, one-codebase header. Stage 41, 1,288 checks, preview `5d3f7772` |
| Next | Founder discovery run → synthetic E2E → concurrency tests → deploy approval (version + traffic) → cron triggers → live-send authorisation → real-applicant testing |

---

*Sources: project memory and topic file, HB2 build specification (SPEC-041), preview plan, and the DeerFlow reverse-engineering report of 15 December 2026. Provisional and unverified items are marked as such in the text. No secrets, tokens, keys or passwords are included.*
