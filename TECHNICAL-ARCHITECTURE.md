# HONEYBADGER 2.0 — Technical Architecture

**Product promise:** Global Opportunities. Real Possibilities.  
**Opportunity categories:** Scholarships · Fellowships · Development Projects & Funding

**Status:** Governing target architecture for the redesign. This document does not authorize production changes, deployments, database migrations, source activation, or external submissions.

## 1. Governing product boundaries

HONEYBADGER supports exactly three opportunity categories:

1. `scholarship` — educational funding opportunities, including undergraduate, postgraduate, doctoral, and research scholarships.
2. `fellowship` — academic, professional, research, leadership, exchange, and development fellowships.
3. `development_project_funding` — development grants, community and humanitarian project funding, research and innovation grants, calls for proposals, and project funding.

Jobs, employment, internships, training, and general university admissions are out of scope. They must not be valid new opportunity categories, discovery targets, or public listing types. Existing historical records must be preserved; any legacy grant mapping must be explicit and evidence-based. Do not silently relabel unrelated records.

Opportunities may be open to individuals, organisations, or both, as determined by the funder's published rules. Global discovery has no geographical restriction and should prioritise legitimate official sources, including sources accessible to applicants in developing countries.

## 2. System architecture

The target platform has six connected systems:

1. **Global opportunity discovery** — official universities, governments, foundations, NGOs, development agencies, research institutions, and funding organisations.
2. **AI research and verification** — discovery, extraction, category classification, eligibility and deadline checks, source validation, duplicate detection, and confidence assessment.
3. **Opportunity portal** — standardised listings, source links, search and filters, permitted imagery, and expiry management.
4. **AI-assisted applications** — candidate context, eligibility checks, document checks, drafting, review, and per-submission approval.
5. **Manual application workspace** — templates, instructions, private documents, and applicant-controlled preparation and submission.
6. **Application tracking** — draft, awaiting review, approved, submitted, and outcome states, with a traceable event history.

## 3. Technology direction

Retain the existing free-tier-first direction unless repository and runtime inspection demonstrates a concrete reason to change it.

| Concern | Target technology |
|---|---|
| Application/backend API | Node.js + Express |
| Database | Supabase PostgreSQL |
| Authentication | Supabase Auth |
| Private documents | Supabase Storage private buckets and short-lived signed URLs |
| Frontend | HTML, CSS, vanilla JavaScript |
| Background automation | Cloudflare Workers |
| AI | Existing OpenRouter integration |
| Source control | GitHub |
| Development | Existing Termux / development environment |

### Compatibility and migration rule

The current repository and deployed Cloudflare Worker are existing systems, not blank-slate assumptions. Before implementing the target split between Express application API and Cloudflare background automation, map the current request paths, authentication, database access, scheduled work, and deployment topology. Prefer incremental compatibility and a documented migration plan over a risky rewrite. Do not duplicate business rules across Express and Workers; define shared contracts and clear ownership.

No paid API, hosting, plugin, or service may be introduced without explaining its cost and free-tier limits and obtaining explicit approval. Do not alter or expose the existing production OpenRouter key.

## 4. Data architecture

The following are target logical entities, not an instruction to create tables immediately:

| Entity | Responsibility |
|---|---|
| `opportunities` | Canonical scholarship, fellowship, and development project/funding records |
| `opportunity_sources` | Official source catalogue and source configuration |
| `source_checks` | Source validation and verification history |
| `candidates` | Individual applicant profiles |
| `organisations` | Registered organisations and NGOs |
| `organisation_members` | Organisation membership and role assignments |
| `candidate_documents` | Private applicant documents and metadata |
| `applications` | Candidate or organisation applications to opportunities |
| `application_documents` | Documents associated with an application |
| `application_drafts` | AI-generated and manually authored drafts |
| `application_approvals` | Explicit, per-submission permissions and approval evidence |
| `application_events` | Append-only application activity history |
| `project_proposals` | Development project proposals and supporting details |
| `notifications` | Deadline, missing-information, and workflow notifications |
| `audit_logs` | Security-sensitive and administrative activity records |

Reuse compatible existing tables and data where safe. Map existing schema before proposing migrations. Do not create, rename, drop, seed, or alter production tables without separate explicit approval and a reviewed migration/rollback plan.

## 5. Discovery, verification, and publishing

The intended workflow is:

1. Plan discovery across legitimate global sources.
2. Retrieve the official source page, feed, or API record.
3. Determine whether the item belongs to one of the three allowed categories.
4. Extract structured details, preserving source meaning.
5. Verify source legitimacy and the official opportunity/application URL.
6. Verify eligibility, applicant type, funding claims, requirements, and deadline against the source.
7. Check whether the opportunity remains open.
8. Detect duplicates using stable source identifiers and content similarity.
9. Generate a clear, consistent HONEYBADGER editorial listing without changing facts.
10. Attach only permitted, appropriately licensed imagery or an official institutional logo.
11. Publish automatically only when every required quality gate passes.
12. Preserve the official source and application links on the public listing.

Never invent or infer as fact a deadline, funding amount, eligibility condition, qualification, requirement, or application link. If a material field is missing or uncertain, keep the record in a review/rejected state rather than publishing it as verified. Expired records must leave public listings while remaining preserved for audit/history.

Publishing principle: **Automate publication, but do not automate trust.** Use deterministic server-side gates for category, source trust, required fields, deadline, duplicate status, and publication eligibility. An LLM may assist extraction and editorial work but must not bypass those gates or directly grant itself publication authority.

## 6. Applicant and organisation accounts

Support:
- Individual applicants.
- Organisation representatives.
- Organisation profiles and membership.
- Private document uploads.
- Saved opportunities.
- Application history.

Applicants may choose AI-assisted or manual preparation as their preference and change it later. That preference never overrides the rules or submission process of the opportunity provider.

## 7. Application modes and approval

### AI-assisted mode

The assistant may:
- Read the opportunity requirements.
- Compare stated requirements with candidate-provided information.
- Identify eligibility uncertainty and missing documents.
- Ask the applicant for missing information.
- Draft letters, statements, responses, emails, and project proposals.
- Prepare an application package for review.
- Show the exact final content and destination before submission.
- Submit only through an authorised, supported channel after explicit approval for that specific submission.
- Record submission confirmation and status.

The AI must never fabricate qualifications, experience, achievements, eligibility, project outcomes, references, or documents. General consent to AI assistance is not consent to submit. Approval must be specific to the exact application, content/package, destination, and action.

### Manual mode

Provide instructions, templates, a workspace, and private document attachments. The applicant remains in control of preparation and submission.

No email, external contact, application submission, or other consequential external action may occur without explicit user approval.

## 8. Security and privacy

Implement and test:
- Private document storage.
- Supabase Row Level Security.
- Short-lived signed download links.
- Strict candidate-to-candidate isolation.
- Organisation-level access control and membership permissions.
- Restricted administrative roles and least privilege.
- Audit records for document access, role changes, approvals, and submissions.
- Secure authentication and session handling.
- Data minimisation: provide AI only the information and documents needed for the specific task.

Passports, academic records, CVs, and application documents must never be publicly accessible. Use synthetic test data only until production readiness is approved.

## 9. Specialist agents and workflow reliability

Potential specialist responsibilities:

| Agent | Responsibility |
|---|---|
| Research Planner | Plans global source coverage and research runs |
| Discovery Agent | Finds candidate opportunities |
| Source Verification Agent | Checks source authenticity and authority |
| Extraction Agent | Extracts structured facts and source evidence |
| Eligibility Agent | Evaluates published eligibility criteria |
| Editorial Agent | Produces faithful HONEYBADGER listings |
| Image Agent | Finds/validates permitted imagery |
| Publishing Agent | Requests publication through deterministic gates |
| Expiry Agent | Removes expired listings from public views |
| Candidate Assistant | Supports applicants with grounded information |
| Document Agent | Checks required supporting documents |
| Proposal Agent | Helps draft development project proposals |
| Application Tracker | Tracks events and application status |

Implement reliable queues, bounded retries, idempotency, timeouts, dead-letter handling, run locks/leases, and monitoring. A failed or timed-out research run must not block future runs. Avoid an unrestricted autonomous agent with direct production database write or submission authority.

## 10. Implementation sequence

1. Preserve the project, inspect repository/runtime, and map existing architecture.
2. Enforce the three-category model across backend creation, imports, discovery, publication, and public reads; preserve history with explicit legacy mapping.
3. Improve global source coverage, discovery, extraction, verification, duplicate detection, and safe publishing.
4. Build/refine the public portal, search, filters, source attribution, and expiry handling.
5. Build candidate and organisation accounts, profiles, private documents, and permissions.
6. Build the manual application workspace.
7. Build AI-assisted eligibility, drafting, document selection, review, and explicit per-submission approval.
8. Test with synthetic data, security checks, failure/retry tests, and production-readiness review.

Each stage follows: **do → test → verify → record → next**. Do not skip verification or claim a test passed unless it was actually run and its result recorded.

## 11. Existing-system baseline and constraints

Prior read-only audit findings (not fixes):
- Production Cloudflare Worker version 45 served production traffic at the time of audit.
- Worker version 111 was a preview candidate and did not serve production traffic.
- The audited opportunity source table contained 34 sources.
- The audited opportunity table contained zero published opportunities.
- Automatic editorial rewriting was not connected to the discovery workflow.
- Global discovery coverage and scheduling needed further investigation.

Recheck current state before relying on these observations; they may have changed.

### Non-negotiable operating constraints

- Development changes only on `honeybadger/global-opportunity-rebuild`.
- Keep production Worker `honeybadger-api` untouched unless separately authorised.
- Do not deploy, alter production traffic, activate cron schedules, change production database schema/data, create buckets, seed data, activate sources, or contact third parties without explicit approval.
- Preserve production OpenRouter credentials and configuration.
- No Jotform integration or references in the product.
- Synthetic test data only until production approval.
- Global send cap remains zero pending concurrency testing and separate authorisation.
- No external application submission or email without explicit approval.
- Free-tier-first; no paid services without cost disclosure and approval.
- Prefer non-destructive, incremental changes with rollback plans.
