# HONEYBADGER

HONEYBADGER is an evidence-led scholarship discovery and applicant-assistance platform. Its first release is deliberately **scholarships only**: it discovers and verifies scholarship opportunities, helps applicants assess eligibility, organises their own documents, and prepares application materials for review. Jobs, general admissions, internships, fellowships, grants and training are outside the first-release public scope.

**Current build:** Stage 71 — scholarship-only scope enforcement and discovery safeguards.

## Stage 71 delivery

- Public category navigation, search, listing and published-detail lookup are restricted to scholarships.
- The admin source catalogue exposes scholarship sources only.
- Sources explicitly configured for another category are skipped by scheduled/manual discovery.
- A deterministic post-extraction guard requires the scholarship category and positive scholarship/bursary/financial-aid evidence; employment, internship, fellowship and training titles are rejected.
- Existing source terms/robots checks, evidence verification, authenticity/scam checks, trusted-source rules, duplicate handling, expiry maintenance and audit logging remain in force.
- No database schema changes are introduced in Stage 71.

The Stage 71 code is on `build/stage-71-scholarship-discovery`. It has **not** been deployed. Production changes and traffic shifts require separate founder approval naming the exact version and traffic percentage.

## Architecture

- Single Cloudflare Worker (`worker/worker.js`) serving the embedded frontend, API, discovery engine, background jobs and scheduled handlers.
- Supabase Postgres (`hb2_*` tables; schema/migration specifications in the repository), with server-side-only database access from the Worker.
- OpenRouter for AI processing and Brevo for transactional email. Secrets belong in Worker secret bindings, never in source code.
- Mobile-first responsive editorial interface and installable PWA.

## Standing safety gates

- Scholarship scope only for the first release. No jobs, general admissions, internships, fellowships, grants or training listings.
- Never submit an application or contact an organisation without the applicant's separate explicit approval for that specific application.
- Global send cap stays **0**. No email or application submission during this build.
- No production migration or deploy without explicit founder approval naming the exact version (and traffic percentage for a deploy).
- No third-party form intake; native intake only.
- Use synthetic applicant data until production is finished.
- CVs and uploads are not antivirus-scanned; never claim they are safe.
- Auto-publish remains restricted to admin-marked trusted sources passing all strict checks. Agents cannot publish or send.

## Verification

Run from the `worker/` directory:

```sh
node --check worker.js
node test-stage71.mjs
```

The Stage 71 regression suite contains 17 scholarship-scope checks and is wired to a pinned GitHub Actions checkout workflow. Before accepting a preview candidate, also run the inherited Stage 2–70 suites. The previous README recorded a 2,125-check baseline at Stage 49; that historical count is not a claim that the Stage 71 branch has already passed the full suite.

## Copyright

Copyright © 2026 Abu David Mckenn. All rights reserved. No license has been chosen; no permission is granted to use, copy, modify or distribute this code.

## Contact

Founder: Abu David Mckenn. Contact via the project owner profile.
