# HONEYBADGER application eligibility gate

## Enforcement points

The eligibility check is performed before the OpenRouter application-letter call in
`worker/worker.js`. All current application-letter call sites pass the application
record into `openRouterDraft`, so the UI draft action and Stage 10 agent drafting
share the same check.

The shared `queueApplicationCore` also evaluates eligibility before writing an
outbox row. This covers manually written application letters and automated queue
paths, not only AI-generated letters.

## Data flow

1. Load all `hb2_opportunity_eligibility_rules` for the opportunity.
2. Build a minimal individual-applicant fact set (applicant type and country only).
   Email, phone, session data and unrelated profile fields are not included in the
   eligibility snapshot.
3. Evaluate rules and source evidence with the versioned fail-closed evaluator.
4. Persist an immutable row in `hb2_eligibility_evaluations`.
5. Link the evaluation to the application only when it is eligible. The database
   integrity trigger proposal intentionally forbids linking blocked or ineligible
   evaluations.
6. Call the AI provider only when the result is `ELIGIBLE`.

## Fail-closed behaviour

AI drafting and queueing stop when the rules table or evaluation table is
unavailable, the opportunity has no confirmed applicant-type rule, evidence is
missing/stale/unverified, the deadline is missing or passed, or a required
applicant fact cannot be evaluated. Contradictory applicant-type allow/deny rows
require human review. No placeholder eligibility decision is inferred.

## Current coverage boundary

The existing Worker account/application model represents individual applicants.
This integration labels those accounts as `individual`. It does not infer that an
individual is an NGO, community group, or registered organisation. Organisation
membership, project ownership and organisation application flows must be built
and verified before those applicant types can be evaluated or drafted.

The public opportunity areas remain exactly: Scholarships, Fellowships, and
Development Projects & Funding. Grants remain an internal subtype of Development
Projects & Funding.

## Deployment and database status

This is a code change only. The additive HB2 organisation/eligibility SQL remains a
review proposal and has not been executed. The Worker entrypoint now imports local
eligibility modules, so any future Worker deployment must upload the complete
module bundle rather than only `worker/worker.js`.

No staging or production database, Worker deployment, secrets, traffic, email
delivery, or external application submission was changed. The global send cap
remains zero.
