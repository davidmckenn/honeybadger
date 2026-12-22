# HONEYBADGER HB2 additive schema design — organisations and eligibility

**Status:** Proposed design for review; not applied to any database.  
**Date:** 22 December 2026  
**Parent:** `docs/HONEYBADGER-GOVERNING-ARCHITECTURE-AND-CODE-AUDIT.md`  
**Scope:** Individual + organisation applicant support and provider eligibility gate.

## 1. Existing-schema facts verified in staging (read-only)

The current HB2 schema already contains `hb2_applicants`, `hb2_applications`, `hb2_applicant_documents`, `hb2_opportunities`, `hb2_evidence`, `hb2_application_events`, and `hb2_audit_logs`. Applications currently require `applicant_id` and `opportunity_id`; applicant documents currently belong to an applicant and may optionally link to an application. Opportunity eligibility is free text. There are no organisation, organisation-membership, project-proposal, structured opportunity eligibility, or eligibility-evaluation tables in the inspected staging catalog.

This proposal deliberately preserves the existing `applicant_id` on applications as the authenticated person acting on the application. Organisation applications additionally identify the organisation applicant. Existing rows remain individual applications through a defaulted subject type.

## 2. Domain model

- `hb2_organisations`: legal/operating entity profile. `organisation_type` supports community groups, NGOs, registered organisations, and other provider-recognised forms. Registration status is explicit and may be not-required, pending, registered, or not-registered; registration fields are not universally mandatory.
- `hb2_organisation_memberships`: person-to-organisation relationship and server-enforced role. A person may belong to multiple organisations.
- `hb2_organisation_invitations`: hashed, expiring, single-use membership invitation; never store raw invite tokens.
- `hb2_projects`: project-specific idea/proposal with exactly one owner (individual or organisation). This avoids silently reusing a generic profile idea across unrelated applications.
- `hb2_organisation_documents`: private organisation evidence metadata, separate from personal document ownership.
- `hb2_opportunity_eligibility_rules`: normalized rules for applicant types and other mandatory criteria. Unknown is a first-class state; never convert it to allow or deny.
- `hb2_eligibility_evaluations`: immutable evaluation snapshots, including applicant subject, rule/evidence versions, outcomes and blockers.
- `hb2_applications` additive fields: subject type, organisation subject, project, and eligibility evaluation. Existing `applicant_id` remains the acting person and owner for individual legacy rows.

Applicant-type keys are exactly: `individual`, `community_group`, `ngo`, `registered_organisation`. Public opportunity areas remain exactly Scholarships, Fellowships, and Development Projects & Funding. These applicant-type values are not public opportunity categories.

## 3. Eligibility and drafting contract

The Worker must evaluate current, provider-sourced rules before invoking any drafting model. Drafting is allowed only when:
1. the selected applicant type has a current `allow` rule supported by provider evidence;
2. all mandatory criteria evaluate as satisfied;
3. no applicable rule is `unknown`, contradictory, expired, or unverifiable;
4. the provider source and opportunity are still current; and
5. the applicant facts used in the evaluation are available and verified.

An `eligible` evaluation is a necessary gate, not permission to submit. A separate explicit approval of the exact final content remains mandatory. Re-check eligibility when the provider source, opportunity, deadline, applicant facts, or project changes.

## 4. Authorization and document isolation

All new tables must have RLS enabled. Do not add broad browser-role policies as part of this schema-only step. Keep database access through the existing server-side Worker credential; never expose the Supabase secret/service-role key. Worker handlers must check active membership and role on every organisation read/write. Contributor may prepare but cannot approve/submit. Only owner/authorised representative can approve/submit. Invitation acceptance, role changes and membership revocation must be audited.

Organisation document storage paths must be server-generated and tenant-scoped, for example `organisations/{organisation_id}/documents/{document_id}`. Keep the bucket private; signed URLs must be short-lived and issued only after membership authorization. Do not reuse personal document paths or expose raw storage paths to other tenants.

## 5. Migration and rollout constraints

This is a design and SQL proposal only. It has **not** been executed against staging or production. Before any application:
- reconcile actual branch migrations and naming conventions;
- confirm exact foreign-key and unique-constraint names against both environments;
- add Worker-side authorization and validation in the same feature sequence;
- define safe rollback (new objects/nullable columns only; no destructive conversion);
- test on an isolated staging clone with synthetic users, organisations, projects, rules and evidence;
- prove cross-account/cross-organisation denial and fail-closed eligibility behavior;
- preserve the global send cap at 0 and disable all real external sending.

No production changes, staging DDL, deployment, merge, or traffic changes are authorized by this proposal.

## 6. Required test matrix

| Scenario | Expected result |
|---|---|
| Legacy application row | Reads as `individual`; no backfill of personal data required |
| Individual applicant + provider allows individual | May proceed only if all other mandatory rules pass |
| Individual applicant + provider denies individual | Draft blocked |
| Organisation applicant + provider allows registered organisations | Registered org may proceed if evidence and all other rules pass |
| Community group + registration not required | May proceed if provider explicitly accepts community groups |
| Community group + provider requires formal registration | Block unless registration requirement is met |
| Applicant type absent/unknown | Block drafting; request review |
| Conflicting official sources | Block drafting; request human review |
| Expired evidence/deadline/source changed | Re-evaluate; block until current evidence exists |
| Contributor attempts organisation approval | Denied server-side |
| Member from Org A requests Org B data | Denied server-side and storage access |
| Applicant changes project after evaluation | Invalidate/re-run eligibility and draft snapshot |
| Any application submit/send in test | No real external action; global send cap remains 0 |

## 7. Implementation order

1. Review this schema proposal against the complete migration history.
2. Generate the formal migration through the repository's Supabase CLI workflow (do not hand-invent a migration timestamp).
3. Apply only to isolated staging after review; verify catalog, constraints, RLS and advisor output.
4. Implement Worker membership/role authorization and document isolation.
5. Implement structured eligibility extraction, evidence review, deterministic evaluator and fail-closed drafting gate.
6. Add individual/organisation application UI and test with synthetic data.
7. Request founder approval of a specific release candidate before any production action.


## 8. Public opportunity-area mapping

The existing HB2 `category` constraint includes legacy values beyond the founder-approved public taxonomy. Do not delete or rewrite those historical values as part of this feature. Add a separate nullable `public_area` field constrained to exactly:
- `scholarships`
- `fellowships`
- `development_projects_funding`

Map existing `scholarship` to `scholarships`, `fellowship` to `fellowships`, and `grant` to `development_projects_funding`. Leave jobs, internships, training and admissions as legacy/internal values with no public area; do not expose them as additional public opportunity areas. New discovery, public browse, search filters and admin publishing must use only the three approved `public_area` values. Development-funding subtype details belong within the third area, not as new public categories.
