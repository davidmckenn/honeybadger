# Stage 73 — Global opportunity discovery and scope integrity

## Changes
- Re-centres the global opportunity browser on the three approved areas: scholarships, fellowships, and development-project/grant funding.
- Adds relevance signals for community projects, NGO/civil-society applicants, project proposals, concept notes, implementation plans, budgets, and funding calls.
- Replaces the private-sector search hint with foundations, philanthropy, and corporate social-responsibility funding.
- Restricts the curated source-pool UI to scholarship, fellowship, and grant sources. Legacy job, internship, training, and admissions entries are no longer offered as source suggestions.
- Removes legacy ATS adapter controls and configuration writes from the admin source form.
- Removes ATS and ReliefWeb employment adapter routing from the active discovery route chain. In-scope sources use the same lawful fallback sequence.
- Removes the broad ATS-host exception from trusted auto-publish and application-route checks. Official source domains and source-specific admin-approved apply domains remain the allowlist.

## Safety and compatibility
- Code-only proposal on a draft branch; no historical database rows are deleted and production is not modified.
- Existing out-of-scope source rows fail the approved-category / approved-adapter discovery gate and are not fetched.
- Existing published content is not modified.
- Applicant-specific approval before any application submission remains mandatory; global send cap remains zero.
- Provider eligibility, authenticity, source attribution, copyright, robots.txt, terms, and deterministic publication checks remain in force.

## Validation
- Adds `test-stage73.mjs` static contracts for category scope, global search terms, source-pool filtering, adapter routing, and admin form fields.
- Tests have not been executed in a local Node runtime in this environment; they must pass in CI or a local checkout before merge.
- No SQL, deployment, cron changes, live discovery, email, or application submission was performed.
