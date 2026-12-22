# HONEYBADGER — Governing Product Architecture

**Version:** 1.0  
**Date:** 22 December 2026  
**Status:** Founder-approved product direction; technical architecture proposal for review.  
**Scope:** Scholarships, Fellowships, and Development Projects & Funding.  
**Release posture:** Architecture and audit only. No production schema, code, secrets, or traffic changes are authorised by this document.

## 1. Product mandate

HONEYBADGER helps individuals and organisations discover authentic opportunities, understand eligibility, prepare evidence-based applications, and retain control over submission.

The platform has three public opportunity areas:

1. **Scholarships** — educational funding opportunities.
2. **Fellowships** — academic, professional, research, and leadership opportunities.
3. **Development Projects & Funding** — funding opportunities for individuals, community groups, NGOs, and registered organisations, subject to each provider's rules.

The public taxonomy is deliberately distinct from the applicant identity model. An opportunity category does not determine who may apply. Each provider's published eligibility controls the permitted applicant type.

### Governing eligibility rule

Before HONEYBADGER recommends or drafts an application, it must establish from provider evidence whether the opportunity accepts:
- individuals;
- community groups;
- NGOs;
- registered organisations; or
- more than one of these types.

The system must also evaluate any stated geography, legal/registration status, organisation age, sector, project stage, beneficiary group, funding range, co-funding, and other mandatory criteria.

**Fail closed:** if applicant-type eligibility is missing, contradictory, stale, or cannot be tied to reliable provider evidence, the AI must not prepare an application draft. It must explain the uncertainty and request human review or additional evidence. A model-generated label alone is never proof.

## 2. Core actors and identity model

### 2.1 Individual account

A person creates one personal account and maintains an individual applicant profile. Fields include:
- legal/preferred name and contact details;
- country, district/community and location;
- education/professional background where relevant;
- skills, experience and relevant track record;
- project idea or community need for project-funding applications;
- supporting documents and consent preferences.

The project idea is an application-specific record, not a generic profile field that is silently reused across unrelated applications.

### 2.2 Organisation profile

An authenticated person may create or be invited into one or more organisation profiles. An organisation profile is a distinct legal/applicant entity, not merely a second name field on a personal account.

Fields include:
- legal/operating name and organisation type;
- registration status, registration authority, number and date where applicable;
- mission, sector, operating history and governance;
- leadership and authorised representatives;
- country, district, community and operating locations;
- contact details and official website where available;
- project proposal, target beneficiaries, outcomes, delivery capacity and budget;
- supporting documents (registration certificate where applicable, constitution, governance/leadership list, financial records, project documents and other provider-required evidence).

Registration requirements are conditional. The platform must support community groups and NGOs where a provider accepts them, including groups that may not have formal registration. It must never invent registration details or describe an unregistered group as registered.

### 2.3 Organisation membership and authority

People access an organisation through explicit membership records. Initial roles:
- **Owner / authorised representative:** manages organisation profile and approves submissions.
- **Administrator:** maintains profile and documents.
- **Contributor:** prepares project information and drafts but cannot submit unless separately authorised.

Every organisation action is checked server-side against active membership and role. A person must not gain access merely by knowing an organisation ID. Membership invitations, acceptance, revocation, and role changes are auditable.

An individual may act for multiple organisations. Organisation applications must clearly identify the applicant entity and the person acting on its behalf.

## 3. Opportunity data model

Every opportunity has:
- category: scholarship | fellowship | development_project_funding;
- provider/implementing organisation and official source;
- title, description, geography, deadline and application route;
- benefits/funding amount/currency and funding conditions;
- mandatory and desirable requirements;
- source evidence, quote/snippet, URL, retrieval timestamp and verification status;
- eligibility rules structured separately from descriptive text.

### 3.1 Structured applicant eligibility

Represent applicant types as a controlled set:
- individual;
- community_group;
- ngo;
- registered_organisation.

Store eligibility as explicit allow/deny/unknown decisions with source evidence and effective/review dates. Where the provider uses broader language, retain the original wording and map it only when evidence supports the interpretation.

Also capture conditional criteria as structured rules where feasible:
- registration required / not required / unclear;
- eligible countries/regions;
- organisation age or legal form;
- sectors and thematic focus;
- project maturity and implementation period;
- minimum/maximum requested amount;
- co-funding or matching requirements;
- applicant restrictions and exclusions.

Do not collapse unknown into false or true. Unknown means no automatic drafting.

### 3.2 Evidence and provenance

For every eligibility decision preserve:
- exact official source URL and domain;
- retrieved timestamp and source version/hash;
- short supporting quotation or location within the document;
- extracted rule and normalized interpretation;
- verifier outcome: confirmed, contradicted, or unverifiable;
- reviewer and review timestamp if human intervention occurs.

A changed source or expired call invalidates the prior eligibility snapshot and requires re-verification before draft or submission.

## 4. Application model and AI workflow

An application belongs to exactly one opportunity and one applicant subject:
- individual applicant; or
- organisation applicant, with an authorised acting member.

Each application stores a snapshot of:
- applicant subject type and subject ID;
- opportunity version and deadline;
- provider eligibility rules and evidence used;
- profile/project data used;
- selected supporting documents;
- AI outputs, warnings and missing items;
- final content hash and applicant approval record.

### Required workflow

1. Discover opportunity from an approved source.
2. Extract facts and preserve source evidence.
3. Verify provider authenticity, deadline, application route and eligibility.
4. Normalize eligible applicant types and mandatory conditions.
5. Match the selected individual/organisation profile against every mandatory condition.
6. Return a transparent fit result: eligible, potentially eligible / needs clarification, or ineligible.
7. Only when eligibility is sufficiently confirmed, prepare a draft using the selected applicant profile and its authorised documents.
8. Validate every factual claim in the draft against profile documents or user-supplied facts; mark gaps rather than fabricate.
9. Show the complete application and evidence/eligibility explanation to the applicant or authorised organisation representative.
10. Require separate, explicit approval of the exact content and exact application before any external submission.
11. Record the decision, content hash, actor, timestamp and outcome.

AI must not:
- infer that an organisation is registered;
- create registration numbers or leadership names;
- convert an individual into an organisation applicant;
- assume that an organisation may apply because the provider funds projects;
- draft against unknown/contradictory eligibility;
- submit, email, or contact a provider without the separately approved action.

## 5. Proposed logical architecture

Keep the existing Cloudflare Worker + Supabase foundation unless the audit proves a compelling reason to replace it. Avoid introducing paid infrastructure or a new frontend framework without a demonstrated need.

### Application layers

- **Public web experience:** three opportunity areas, search, filters, detail pages, eligibility summary, source provenance.
- **Identity and access:** personal accounts, organisation membership, role checks, sessions, consent.
- **Profile service:** individual profiles, organisation profiles, project records and document metadata.
- **Opportunity service:** category taxonomy, provider/source registry, opportunity records and publication state.
- **Evidence and eligibility service:** evidence collection, normalization, verification, eligibility evaluation and stale-evidence invalidation.
- **Application workspace:** application snapshots, draft versions, attachments, approvals and outcomes.
- **AI orchestration:** bounded discovery, extraction, verification, matching and drafting agents. Agents have no direct authority to publish, approve, submit or alter send limits.
- **Admin and audit:** source review, opportunity moderation, organisation verification where appropriate, abuse handling, audit trail and operational controls.
- **Storage:** private object storage for applicant/organisation documents; signed, short-lived downloads; strict ownership and membership checks.

### Suggested additive data entities

Names are logical proposals, not approved migration names:
- `hb2_organisations`
- `hb2_organisation_memberships`
- `hb2_organisation_invitations`
- `hb2_organisation_documents` (or a carefully generalized subject-document relation)
- `hb2_projects` (project ideas/proposals owned by an individual or organisation)
- `hb2_opportunity_eligibility_rules`
- `hb2_eligibility_evidence` (or extend the existing evidence model with typed facts)
- application subject columns / subject relation on `hb2_applications`
- eligibility snapshot and evaluation records linked to each application.

Prefer additive migrations and explicit backfills. Do not overload `hb2_applicants` with organisation legal data, and do not put all organisation data into unvalidated JSON on the person record. Preserve existing application history and document ownership.

## 6. Security, privacy and governance requirements

- Keep Supabase secret/service-role credentials server-side only.
- Enable RLS on every exposed table; browser roles receive no broad access.
- Enforce organisation membership and role authorization on every read/write, not only in UI.
- Ensure private document paths are scoped to the owning individual or organisation and application; test cross-account and cross-organisation denial.
- Use least-privilege storage policies and short-lived signed URLs.
- Validate uploads by type, size and file signature. Do not claim antivirus scanning unless implemented and verified.
- Keep audit logs for membership, role, profile, document, eligibility override, draft, approval and submission actions.
- Record AI consent separately from consent to submit an application.
- No email or external application sending until concurrency, idempotency, duplicate-delivery and approval-binding tests pass and the founder separately authorises live sending.
- Keep the global send cap at 0 until those gates pass.
- Use synthetic test data in staging. Never use production applicants as test fixtures.

## 7. Release and migration strategy

1. Freeze production at its current version and retain rollback information.
2. Create a clean architecture branch and keep documentation separate from implementation.
3. Complete the code/schema/security audit.
4. Design additive HB2 migrations and rollback plans; review them statically.
5. Implement in a feature branch with tests for both applicant subjects.
6. Align staging Worker, Supabase schema, bindings and storage before deployment.
7. Test individual and organisation journeys with synthetic data, including cross-tenant denial and provider eligibility edge cases.
8. Run regression, security, concurrency and delivery-gate tests.
9. Obtain founder review of staging UI and exact release candidate.
10. Production migration/deployment requires separate explicit approval naming the exact migration/version and traffic percentage.

No step in this architecture authorizes production writes, deployment, traffic changes, external emails, or applications.

## 8. Initial acceptance criteria

- The public navigation contains exactly Scholarships, Fellowships, and Development Projects & Funding.
- Each category can display only correctly classified, evidence-backed opportunities.
- A development funding call can accept one or more applicant types without assuming all types are eligible.
- An individual profile and an organisation profile are distinct and independently permissioned.
- An individual can belong to multiple organisations with different roles.
- An organisation profile can represent a community group, NGO or registered organisation, with registration fields required only when the provider requires them.
- The AI checks applicant-type and mandatory eligibility before drafting.
- Unknown, contradictory, expired or unsupported eligibility blocks automatic drafting.
- The application snapshot records the applicant subject, evidence, profile facts and document set used.
- A member without submission authority cannot approve or submit for an organisation.
- Cross-applicant and cross-organisation document/profile access is denied.
- Draft claims are traceable to verified profile facts or uploaded evidence.
- No external action occurs without exact, separate approval.
- Global send cap remains 0 until separately approved.

## 9. First-pass code and database audit (22 December 2026)

This audit is read-only and based on the GitHub `main` source plus catalog metadata from production and staging Supabase. No production or staging writes were made.

### Existing foundation

- One Cloudflare Worker serves the embedded frontend, APIs, scheduled work and AI agents.
- Supabase HB2 schema is present in both production and staging.
- Existing opportunity fields include category, provider/organisation name, eligibility text, requirements, how-to-apply, funding type, deadline and source metadata.
- Existing evidence model stores fact keys including eligibility, deadline and application route with source URL, quote, hash, confidence and verdict.
- Existing applicant accounts, private applicant documents, application drafts, content hashes, approval state, audit events, discovery and agent/research infrastructure provide reusable foundations.
- Main-branch category constants already include scholarships, jobs, grants, fellowships, internships, training and admissions.

### Confirmed architecture gaps

1. **No distinct organisation applicant model found.** Current `hb2_applicants` represents people. The inspected schema has no organisation entity or organisation membership/role tables.
2. **No organisation-scoped application subject found.** Current `hb2_applications` links to `applicant_id` and `opportunity_id`; it does not identify an organisation applicant or authorised representative.
3. **No structured eligible-applicant-type field found.** Opportunity eligibility is currently free text; no explicit individual/community-group/NGO/registered-organisation rule model was found.
4. **No project proposal entity found.** The inspected schema has no dedicated project record for project idea, beneficiaries, objectives, activities, outcomes, budget and implementation plan.
5. **Current applicant profile is personal-only.** The inspected profile update handler validates and updates the person's full name and photo preference; it does not maintain organisation registration, leadership or project fields.
6. **Category taxonomy is not the final taxonomy.** Main currently has seven categories. It must be reconciled to the three founder-approved public areas; grants should be represented within Development Projects & Funding where appropriate, rather than exposed as a fourth public area.
7. **Eligibility presentation is not proof of applicant-type authorization.** The Worker renders an Eligibility section and has evidence checks, but the inspected schema/code does not yet establish the structured applicant-type evaluation required before AI drafting.
8. **Release branch conflict.** Open draft PR #1 explicitly restricts public discovery to scholarships only and excludes fellowships and grants. It is not merged. That scope conflicts with this governing specification and must not be merged as-is.
9. **Documentation drift.** README, build-stage labels and older project documents describe different build stages/scopes. They need a single source of truth and current release matrix.
10. **Environment parity is a separate gate.** Prior PR #1 notes staging Worker/schema/bindings mismatch. Even though the catalog audit now shows the selected HB2 tables in both databases, full schema, Worker version, bindings and storage parity must be verified together before candidate deployment.

### Risk classification

- **Release-blocking:** organisation profiles/memberships/authorization; organisation-subject applications; structured eligibility rules and evidence gate; project proposal data model; cross-organisation storage and access tests.
- **Important:** final three-category taxonomy and source discovery rules; AI draft provenance; admin review and audit UX; stale/contradictory eligibility handling.
- **Operational:** staging Worker/schema/bindings/storage parity; regression suite reconciliation; duplicate-delivery/idempotency; documentation and branch governance.

### Recommended implementation order

A. Reconcile branch governance: preserve current main and production; do not merge the scholarship-only PR #1.  
B. Finalize schema design for organisation identity, membership, project proposals, eligibility rules/evidence and application subject snapshots.  
C. Implement server-side authorization and private document isolation before organisation UI.  
D. Implement the three-category opportunity taxonomy and provider discovery/verification.  
E. Implement deterministic eligibility evaluation, then AI drafting that consumes only a confirmed eligibility result.  
F. Build individual and organisation application workspaces and admin review.  
G. Test all journeys in isolated staging with synthetic data and preserve the zero-send gate.

**Audit conclusion:** HONEYBADGER has reusable discovery, evidence, personal applicant, document and application infrastructure. It is not yet architecturally complete for the approved organisation-funded-project workflow. The safest path is an additive HB2 extension and controlled feature build—not a production rewrite or blind merge of the scholarship-only branch.
