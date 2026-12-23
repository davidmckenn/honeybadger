# HONEYBADGER Stage 72 — source health and freshness automation

## What changed

- Each source discovery run measures elapsed wall-clock time.
- The source config records `last_run_duration_ms` and a health state:
  - `healthy`: the run completed successfully.
  - `degraded`: the source returned a partial result or candidate-level errors.
  - `failing`: the source fetch was blocked or failed.
  - `quarantined`: the repeated-failure threshold was reached and the source was automatically deactivated.
  - `unknown`: no successful/failed state has yet been established.
- The discovery audit event includes run duration, health state and consecutive failure count.
- A new daily automation run at 20:00 UTC refreshes approved-scope sources that have never been checked or have not been checked in seven days.
- Sources in retry backoff remain excluded from the stale refresh run. They are handled only by the due-retry run.
- The existing seven-day threshold does not override source activation, terms review, robots review, category scope, authenticity checks, or publication rules.

## Schedule addition

| Purpose | UTC cron | Behaviour |
|---|---|---|
| Stale source refresh | `0 20 * * *` | Refresh approved-scope sources never checked or last checked at least seven days ago. |

The complete Stage 71 schedule contract still applies. The production cron mismatch identified in the previous audit remains unresolved. This branch does not alter Cloudflare schedules or deploy code.

## Performance and reliability

- The Stage 71 bounded two-worker candidate pool remains in place.
- Run duration now makes it possible to identify slow sources and compare adapter performance over time.
- Existing source ordering continues to prioritise never-checked/oldest-checked sources.
- Repeated failures continue to use 4/12/24-hour retry backoff and quarantine after five consecutive failed runs.
- Partial results are labelled degraded rather than incorrectly resetting the source to healthy.

## Data and compatibility

No new database columns or SQL migration are required. The new health and timing fields are stored in the existing `hb2_sources.config` JSON object and audit metadata. Existing source records remain readable; missing health fields are treated as unknown.

## Validation and activation

Run from the Worker directory:

```sh
node --check worker.js
node test-stage71.mjs
node test-stage72.mjs
```

Stage 72 adds static contract checks. Runtime/preview tests are still required before enabling schedules. Do not enable the new cron in production until the entire Worker schedule has been reconciled and verified in preview.

## Safety boundary

Code-only proposal. No SQL, production database mutation, Cloudflare schedule change, Worker deployment, traffic change, email, or application submission. Global send cap remains 0. Candidate-specific approval remains mandatory.
