# HONEYBADGER 2.0 — Ingestion and Publishing Path Audit

**Branch:** `honeybadger/global-opportunity-rebuild`  
**Scope:** Read-only trace of opportunity creation, extraction, import, research, publishing, and public listing paths in `worker/worker.js`.  
**Status:** Audit only. No application code, database, source configuration, Worker deployment, or schedule was changed.

## Executive finding

The existing Worker has five concrete opportunity insertion call sites, all routed through the shared `insertOpportunity()` helper. This is a useful central enforcement point, but it is not sufficient by itself: extraction and request validation must reject unsupported categories before writing, publication must independently re-check category, and public reads must exclude unsupported historical rows.

The current code still contains explicit excluded-category behaviour. In particular, research input falls back to `job`, the ReliefWeb extraction path defaults to `job`, the admin new-opportunity form defaults to `job`, and scheduled automation has a training/admissions retry group. These are confirmed implementation defects against the agreed product scope.

## 1. Opportunity creation and ingestion paths

### A. Shared database insert helper

- `insertOpportunity(env, row)` is defined around line 5347.
- It writes to `hb2_opportunities` and retries only when optional columns are missing.
- All five application insertion call sites below use this helper.
- The helper currently has no category allowlist guard. A category supplied by any caller can reach the database.

**Required change:** make the shared helper reject any new row whose canonical category is not exactly `scholarship`, `fellowship`, or `development_project_funding`. Keep caller-level validation too, so bad input is rejected with a useful message before an insert is attempted.

### B. Manual admin opportunity creation

- Form parsing and validation: `validateOpportunityInput()`, around line 14654.
- It currently validates against `CATEGORY_BY_VALUE`, which is derived from the seven-category legacy list.
- New-opportunity page defaults to `{ category: "job" }` around line 14988.
- Insert occurs in `handleOpportunityCreate()`, around line 15075.
- The update handler `handleOpportunityUpdate()`, around line 15272, uses the same validator and can change an existing record's category.

**Required change:** replace the seven-category validator with the three-category canonical allowlist; remove the job default; ensure editing an old excluded-category record cannot silently convert it or republish it without an explicit, valid reclassification.

### C. Browser preview and import

- `handleBrowserImport()`, around line 14418, obtains a requested category, fetches the page, runs `extractBrowserPreview()`, then inserts a draft around line 14447.
- The insert trusts `preview.category` after only checking that it is present.
- Browser import does not auto-publish; it creates a draft for admin review.

**Required change:** validate the preview category against the canonical allowlist immediately before insert and again in the shared insert helper. Unsupported or ambiguous items must be rejected/quarantined, not guessed into one of the three categories.

### D. Manual “Post opportunity” route

- `handlePostOpportunity()`, around line 15793, uses `validateOpportunityInput()`.
- It inserts a draft around line 15867.
- The optional manual publish path subsequently writes evidence and checks `evidencePublishGate()`, with a manual evidence waiver path.

**Required change:** use the same three-category validation and independent publication category gate. The evidence waiver must never waive the category rule.

### E. Scheduled source discovery and extraction

- Source routes support ATS, API, RSS, ReliefWeb, sitemap, HTML listing, and search adapters.
- `fetchSearchCandidates()` uses the configured source category as search context.
- `validateExtraction()`, around line 21648, validates the extracted category against `CATEGORY_BY_VALUE`, then falls back to the source's `category_default`.
- It contains a specific ReliefWeb fallback to `job` around lines 21672–21674.
- `processDiscoveryCandidate()` validates the extraction and inserts a draft around line 22430.
- It then writes evidence and may call `maybeAutoPublishOpportunity()` around line 22482.
- The shared helper currently does not independently validate category.

**Required change:** remove the ReliefWeb job fallback. ReliefWeb may only be used if individual results can be classified as one of the three permitted categories from their own evidence. Otherwise skip/quarantine them. Source defaults may guide extraction but must not override contradictory item-level evidence.

### F. Admin research-run extraction

- `handleAdminResearchStart()`, around line 17051, reads a requested category.
- Invalid or absent category currently falls back to `job` around line 17057.
- `researchRunExtract()`, around line 25557, derives category from payload, plan, or preview.
- Its insert around line 25617 contains a second explicit fallback: invalid category becomes `job` around line 25621.
- Research verification and scoring later call `maybeAutoPublishOpportunity()`.

**Required change:** reject invalid research categories at run creation. During extraction, require a valid item-level category or valid explicitly selected research category; never use a job/default catch-all. If category is uncertain, do not insert a public-eligible opportunity draft.

## 2. Publication and status transitions

### Automatic publication

- `maybeAutoPublishOpportunity()` and `maybeAutoPublishOpportunityInner()` are around lines 22129–22146.
- The inner function loads the draft, evaluates the autonomous publication rules, and updates status to `published` around line 22181.
- The publication evaluator is evidence/source/relevance oriented. The traced publication wrapper does not independently reject unsupported opportunity categories before changing status.

**Required change:** add a hard category allowlist check inside the final publication function immediately before the status update. Unsupported categories must remain unpublished regardless of source trust, evidence, score, or waiver.

### Manual publication and other status changes

- Manual post route can set status to published after evidence checks (around line 15930).
- Existing opportunity edit page exposes publish/unpublish/archive actions.
- Admin posted actions can unpublish, withdraw, or delete records.
- Autonomous maintenance withdraws expired published records and marks some stale records back to draft.

**Required change:** every path that changes an opportunity to `published` must pass the same category gate. Unpublish, withdraw, archive, and history-preserving maintenance must continue to work for legacy rows so old data is not destroyed.

## 3. Public listing and legacy records

- `listOpportunities()`, around line 4625, queries all rows with `status=published` and unexpired deadlines.
- It optionally filters by a requested category but has no global three-category allowlist filter.
- `opportunityRow()` looks up the category label and falls back to rendering the raw stored category when no label is found.
- Consequently, a legacy published job/training/admissions row could still appear on a public page if one exists.

**Required change:** enforce the allowed categories in every public list and detail read, including saved-opportunity and direct-detail paths. Do not delete historical rows. Do not expose excluded legacy categories publicly, even if they remain marked published in storage.

## 4. Source catalogue and automation findings

- Source configuration validates `category_default` against the current legacy `CATEGORY_BY_VALUE` set.
- Source-pool entries can carry categories outside the new product scope; mixed entries intentionally have no default.
- Automation matching contains a `global_scholarships_grants` group that includes `grant`, and a `training_admissions_retry` group that explicitly selects `training` and `admission`.
- The scheduled source selector therefore still has legacy out-of-scope category routing.
- Source configurations and existing source rows must be reviewed/mapped; do not activate, delete, or mutate production sources as part of this code change.

**Required change:** replace legacy category routing with the three permitted categories; remove the training/admissions automation group and job-specific adapters/queries from the HONEYBADGER discovery scope. Preserve source records and history. Mixed sources must classify each item independently.

## 5. Confirmed category defects to eliminate

1. Admin new-opportunity default is `job`.
2. Research-start invalid-category fallback is `job`.
3. Research extraction invalid-category fallback is `job`.
4. ReliefWeb extraction fallback is `job`.
5. Source automation still has a training/admissions retry group.
6. Source catalogue and source-pool configuration still contain job, internship, training, admissions, and mixed-source assumptions.
7. Shared insert helper has no canonical category guard.
8. Automatic publish function has no independent category guard.
9. Public list query has no global allowlist restriction and the renderer can show raw legacy category values.
10. Existing category validation is derived from the seven-category legacy `CATEGORIES` array.

## 6. Recommended implementation order

1. Define one canonical three-category allowlist and normalizer; document the explicit legacy grant mapping rule.
2. Add category guards to shared insert, manual create/update, browser import, research start/extraction, and scheduled discovery extraction.
3. Add an independent category guard to every publication transition, including automatic publishing.
4. Add a public-read allowlist to list, detail, and saved-opportunity retrieval paths; preserve old rows in storage.
5. Remove excluded category defaults, source-pool entries, automation groups, and job-specific search prompts/routes.
6. Update category navigation, labels, admin forms, public copy, and English-only interface strings.
7. Add focused tests for all three allowed values, excluded values, grant mapping, mixed feeds, all five insertion paths, manual/automatic publish, public detail/list, and legacy-history preservation.
8. Run the full local Worker test suite and record exact results before considering any release.

## 7. Operational boundaries

This audit did not modify source code, Supabase, Cloudflare configuration, source records, schedules, production traffic, or applicant data. All implementation work must remain on `honeybadger/global-opportunity-rebuild`. Do not deploy or mutate production without separate explicit approval.


## 8. Backend enforcement progress (development branch only)

Implementation commits after this audit:

- `a9ce45e009a360b1d814f62a49afb78cc2e0e3e2` — canonical three-category UI/validation map; shared insert guard; invalid research-category rejection; removal of the ReliefWeb job fallback; automatic and manual publication guards; public list allowlist; removal of the training/admissions retry group.
- `b9dc216fbec2bf28eedd72cabf187186800c0df9` — public detail allowlist; source-pool filtering to supported categories (plus mixed sources); retry runs skip sources with unsupported explicit defaults; scraper start rejects invalid categories.

The updated Worker was fetched from the branch after both commits. Static verification confirmed:
- The main `CATEGORIES` array contains exactly three values: `scholarship`, `fellowship`, and `development_project_funding`.
- Shared inserts reject unsupported categories.
- Automatic and manual publication paths reject unsupported categories.
- Public list and public detail lookups filter to the three supported categories.
- The ReliefWeb `job` extraction fallback, research `job` fallback, scraper `job` fallback, and training/admissions automation group are absent.
- The source pool only exposes supported categories and mixed sources.

**Not yet complete:** excluded-category strings and job-oriented source definitions remain in parts of the legacy source catalogue and language dictionaries; ATS/job-specific adapters and some older source records need a deliberate compatibility review. Public/admin UI copy and the full source catalogue still require cleanup. Existing historical database records have not been changed.

**Testing limitation:** the repository test harness is present in GitHub but the project is not mounted in an executable local workspace in this session. No Node test suite has been run. Static fetch-and-check verification is not a substitute for runtime tests. Before further release work, run the local Worker test suite and add category-specific regression tests covering all insertion paths, invalid categories, legacy records, and publication/listing guards.


## 9. Source catalogue and interface cleanup progress

Development-only implementation commit:

- `8f2f48e0425d9f5f6db7db516f1019dd8224a540` — removed out-of-scope job, internship, training, and admissions entries from the built-in source catalogue; mapped the catalogue's grant/funding sources to the canonical `development_project_funding` category; retained scholarship and fellowship sources; retained mixed feeds only as mixed sources requiring item-level classification; removed ATS job-board discovery from the advertised adapter and route order; reduced the interface language registry and dictionary to English; replaced the public search description with the three-category product scope.

Static verification after the commit:
- The fetched Worker blob is `2e0243aed9aaa29de7ceca634d45ba8de63ed5c4`.
- The category labels in the UI dictionary are exactly Scholarships, Fellowships, and Development Projects & Funding.
- The language registry and translation dictionary contain English only.
- The built-in source pool contains no explicit job, internship, training, admissions, or legacy `grant` category assignments.
- The expansion catalogue retains 19 scholarship sources, 4 fellowship sources, 9 development-project/funding sources, and 3 mixed sources. The base catalogue retains scholarship, fellowship, development-project/funding, and mixed sources.
- The ATS adapter is no longer offered as a supported discovery adapter or included in route order. Legacy ATS-related helper code and historical database source records have not been deleted.
- The three mixed feeds remain intentionally mixed; every extracted item must still pass the canonical category guard before insertion/publication. Mixed does not mean publishable without classification.

**Important compatibility boundary:** the catalogue edit changes only the development branch's built-in source definitions. It does not update, delete, activate, or deactivate any existing Supabase source rows. Existing source records and historical opportunities remain untouched.

**Remaining work:** inspect any remaining UI/admin text and source-specific discovery behaviour; implement category-specific regression tests; obtain an executable local checkout and run the Worker test suite. No runtime tests, deployment, database migration, source activation, or production mutation has occurred.


## 10. Admin source UI and remaining catalogue cleanup

Follow-up development commits:

- `1a87dd31c3e63dda3913737be143de91c5f90443` — corrected the admin source-pool introduction so it describes only the three supported categories and explains that mixed feeds require individual classification.
- `7dc30ff5058d7c63f3d1f8478ae1b7b2c1303499` — removed out-of-scope job, admissions, training, and generic CARE homepage entries from the Sierra Leone source pack; updated the PWA manifest description; limited browser-search category terms to scholarships, fellowships, and development-project funding; removed the single-option language selector from the drawer and header while retaining theme controls; corrected stale interface comments.

The Sierra Leone pack now retains scholarship sources only. Generic organisation homepages were not relabelled as project-funding sources without evidence that they publish relevant funding calls. The old generic CARE homepage entry was removed rather than misclassified.

Static verification on the latest fetched Worker blob `666857e16ff0ff2d7e869fad4cad9d4b34400320` confirmed:
- English is the only registered interface language and no language picker is rendered.
- The interface category dictionary contains only the three approved category keys.
- The built-in source catalogue and Sierra Leone pack no longer assign job, internship, training, admissions, or legacy grant categories.
- Browser search category prompts contain only the three approved opportunity types.
- The PWA manifest and source-pool introduction describe the agreed product scope.
- The admin source-pool entries still add as inactive and with auto-publishing disabled.

Some legacy ATS/job adapter implementation and generic text-matching terms remain in the Worker source for compatibility or to recognize and reject unrelated content. The ATS adapter is not exposed in the supported discovery adapter list or route order. These dormant helpers are not a source of permission to ingest employment opportunities.

**Still not done:** production Supabase source rows have not been changed; legacy opportunity history remains untouched; no runtime tests have been run. The next engineering stage is category regression coverage and local execution of the existing Worker test suite.
