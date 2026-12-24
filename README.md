# HONEYBADGER

HONEYBADGER is a global opportunity discovery and AI application-assistance platform focused on exactly three areas:

1. **Scholarships** — educational funding opportunities.
2. **Fellowships** — academic, professional, research, and leadership opportunities.
3. **Development Projects & Funding** — funding opportunities for individuals, community groups, NGOs, and registered organisations.

The platform verifies provider authenticity, eligibility, deadlines, official application routes, and supporting evidence. It rewrites verified facts into original summaries and preserves official source links. AI may prepare an application and its attachments, but the applicant must review and explicitly approve that exact application before any submission. Manual application remains available.

## Architecture
- Cloudflare Worker (`worker/worker.js`) serves the API, embedded frontend, and scheduled handlers.
- Supabase Postgres stores opportunity, applicant, document, application, source, and audit data; private document storage remains private.
- OpenRouter provides AI; Brevo is reserved for transactional email.
- Secrets are Worker bindings, never committed to source control.

## Standing safety gates
- No jobs, internships, training, or general admissions discovery.
- Provider eligibility is checked before an application is prepared, including whether individuals, community groups, NGOs, or registered organisations may apply.
- Never submit an application or contact a provider without the applicant's separate explicit approval for that specific application.
- Global send cap stays **0** until the owner explicitly authorises a separately verified live-send phase.
- No production migration, deployment, traffic change, or cron activation without explicit approval naming the exact change.
- No real applicant data before production readiness is verified.
- Auto-publish remains a deterministic server-side decision; agents have no publish/send/approval tool.
- Respect provider terms, robots.txt, source attribution, and copyright. Store original summaries and official links, not copied third-party pages.

## Local checks
From the `worker` directory:
```sh
node --check worker.js
node test-stage71.mjs
node test-stage72.mjs
node test-stage73.mjs
```

## Copyright
Copyright © 2026 Abu David Mckenn. All rights reserved.
