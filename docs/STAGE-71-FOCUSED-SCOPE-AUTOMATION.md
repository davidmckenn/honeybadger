# HONEYBADGER Stage 71 — focused scope and automation

## Product scope (enforced at discovery configuration)

The public opportunity categories are now limited to:

1. Scholarships
2. Fellowships
3. Development Projects & Funding (stored using the existing `grant` category value)

Jobs, internships, training and general admissions are not public opportunity categories. Legacy ATS/job-board and ReliefWeb employment adapters are no longer selectable as discovery source adapters. Their old implementation is dormant pending a separately reviewed cleanup; it is not part of the active source contract.

The existing database category value `grant` is deliberately retained to avoid an unreviewed database migration. Development-project calls and funding calls must still be distinguished by verified listing facts and the existing funding-type/template fields; never infer a funding type from a source's name.

## Automated discovery schedule expected by the Worker

Cloudflare Cron Triggers must match these exact expressions. A scheduled handler silently ignores any expression it does not recognise.

| Purpose | UTC cron | What it does |
|---|---|---|
| Durable queue/outbox processor | `*/1 * * * *` | Processes due background jobs and checks the outbox. The send cap remains 0, so no external email is sent. |
| Deadline reminders and daily maintenance | `0 6 * * *` | Runs reminders, maintenance and the daily agent scan. |
| Source cleanup | `17 3 * * *` | Cleans expired artifacts and related housekeeping data. |
| Broad discovery safety-net pass | `23 */6 * * *` | Runs discovery and maintenance. |
| Sierra Leone priority | `0 5 * * *` | Prioritises approved-scope sources in Sierra Leone. |
| Global opportunities | `0 12 * * *` | Scans approved-scope sources outside Sierra Leone. |
| Due-source retries | `0 16 * * *` | Retries approved-scope sources whose backoff has elapsed. |

**Important operational blocker:** the last read-only production audit found only one cron expression configured on the production Worker (`30 2 * * *`). That does not match this Worker schedule. Therefore the code's automated jobs cannot be assumed to be running in production. This branch does not change Cloudflare schedules or deploy anything. Before activation, reconcile the exact schedule in the Cloudflare Worker settings and run a preview verification.

## Reliability and speed controls already present

- Source must be active and have both terms and robots review timestamps.
- HTTPS/public-host validation, redirect checks, response-size caps and timeouts.
- Robots rules fail closed; no login, paywall or CAPTCHA bypass.
- Source selection prioritises least-recently-checked sources; repeated failures quarantine a source and apply retry backoff.
- Duplicate URL checks happen before AI extraction, with the database uniqueness constraint as a race-condition backstop.
- Per-run source caps and subrequest budgets constrain Worker execution. Candidate extraction now uses a fixed two-worker pool to overlap network/model waits without creating an unbounded request burst.
- Opportunity publication is a deterministic server-side gate; an LLM cannot publish or send.
- Expired listings are removed from public visibility while audit history is retained.

## Next engineering increments

1. Measure the two-worker pool under preview load (duration, provider throttling, subrequest consumption and partial-failure recovery). Increase concurrency only with measured headroom.
2. Add per-source latency, extraction yield, duplicate rate, verification failure rate and publish-exception metrics. Use these to prioritise healthy high-yield sources, not to weaken authenticity gates.
3. Add a source freshness monitor and a stale-source queue so a source that has not been checked recently is visible and retried predictably.
4. Complete the individual/community-group/registered-organisation eligibility workflow and connect it to the fail-closed eligibility evaluator only after schema and integration tests are reviewed.
5. Test the expiry path and schedule mapping against a preview environment before any production activation.

## Safety boundary

This is a code-only proposal branch. No SQL, production database, Cloudflare schedule, Worker deployment, traffic change, email, applicant submission or live application was performed. The global send cap remains 0. Candidate-specific application approval remains mandatory.
