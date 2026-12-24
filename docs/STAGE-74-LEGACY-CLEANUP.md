# Stage 74 — Legacy discovery cleanup and executable checks

## Implemented
- Physically removes the dormant ATS provider registry, ATS listing normalizers, ATS fetcher, ATS domain allowlist, and related source-form values.
- Removes the ReliefWeb employment API parser, fetcher, endpoint constant, category fallback, and special-case route/logo handling.
- Ensures all supported source adapters can use the same bounded lawful fallback route chain.
- Filters the Sierra Leone starter pack to scholarships, fellowships, and grants before it becomes source suggestions.
- Keeps the curated global source pool limited to the same three categories.
- Repairs the source-editor feed URL field markup after removing the legacy provider-specific controls.

## Regression coverage
- Adds `test-stage74.mjs` to check that legacy adapter code and configuration are absent, only approved adapters remain, source pools are category-filtered, and all supported sources can use lawful fallbacks.
- Adds a GitHub Actions workflow to run Worker syntax validation and the Stage 73/74 regression scripts on relevant pushes and pull requests.

## Safety
- Draft code branch only. No database rows are deleted; existing out-of-scope source rows remain blocked by the discovery eligibility gate.
- No SQL, deployment, production configuration, cron activation, live crawling, emails, or application submissions.
- Global send cap remains zero and applicant-specific approval remains mandatory.
- CI execution must be observed before merge; adding a workflow is not the same as a passing workflow run.
