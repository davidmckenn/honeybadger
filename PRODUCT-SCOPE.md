# HONEYBADGER Product Scope

## Purpose
HONEYBADGER helps people and eligible organisations discover and apply for legitimate scholarships, fellowships, and development-project funding opportunities, with particular attention to applicants in developing countries.

## The three public opportunity categories

1. **Scholarships** — fully or partially funded educational opportunities, including undergraduate, postgraduate, master's, doctoral, and research scholarships.
2. **Fellowships** — academic, professional, research, leadership, exchange, and development fellowships.
3. **Development Projects & Funding** — development grants, community and humanitarian project funding, research and innovation grants, calls for proposals, and other project-funding opportunities.

Existing grant records and capabilities should be reviewed and mapped into Development Projects & Funding where appropriate; historical records must not be destructively deleted.

## Out of scope
The replacement product must not publish or present jobs, employment, internships, training programmes, or general university admissions as opportunity categories. These exclusions must be enforced in backend validation and publication gates, not only hidden in the user interface.

## Applicant types
An opportunity may accept individuals, organisations, or both. Eligibility must be taken from the funder's published rules and checked for the specific opportunity. Organisation applicants may include community groups and registered organisations/NGOs where the funder permits them.

## Application modes
- **AI-assisted:** AI may assess eligibility and requirements, identify missing information, and prepare drafts and supporting materials. Each external submission requires the applicant's explicit approval for that specific application.
- **Manual:** Applicants prepare and submit their own applications using HONEYBADGER's workspace, templates, documents, and instructions.

AI must not invent qualifications, experience, funding, eligibility, or project achievements. General AI-autonomy consent is not permission to submit applications.

## Publishing and verification
Before publication, deterministic checks must confirm source legitimacy, an official source/application link, deadline, eligibility, funding claims, required fields, duplicate status, and that the opportunity is still open. Uncertain or failed records must not be marked verified or automatically published. Expired opportunities should be removed from public display while retained in the database and audit history.

## Safety and operational constraints
- Keep external application/email submission disabled unless separately authorised; the global send cap remains zero pending concurrency testing and explicit authorisation.
- Use synthetic test data only until production is approved.
- Do not change production Cloudflare Workers, production Supabase schema/data, secrets, provider keys, traffic, or schedules without separate explicit approval.
- Do not deploy or activate cron schedules as part of this branch work.
- Preserve useful existing functionality and make changes incrementally, with tests and verification.
- Prefer free-tier services; disclose costs and free-tier limits and obtain approval before introducing paid services.

## Engineering direction
Apply this scope consistently across backend category definitions, discovery queries and source adapters, extraction and normalisation, eligibility and verification, admin controls, public filters/pages, and tests. Maintain compatibility with historical records through a reviewed, non-destructive mapping plan. Do not implement broad category changes until all affected code paths and data assumptions have been audited.
