# HONEYBADGER Category Architecture Audit

Audit date: 2026-12-19
Branch: honeybadger/global-opportunity-rebuild
Scope: read-only source review; no production systems or database records changed.

## Confirmed findings

### 1. Public category allowlist is seven categories
In `worker/worker.js`, the `CATEGORIES` array (around line 305) currently exposes:
- scholarship
- job
- grant
- fellowship
- internship
- training
- admission

The category maps are derived directly from this array. Home category chips, search filters, category routes, and category labels consume these maps. This is a central public-facing control, but it is not by itself a complete ingestion/publication security boundary.

### 2. Frontend copy and language dictionary also encode excluded categories
The same Worker embeds the internationalisation keys and dictionaries for Jobs, Grants, Internships, Training and Admissions, as well as copy that advertises all seven categories. The README also describes the seven-category product and 19 languages including Krio. The agreed replacement scope is English only; the UI dictionary therefore needs a separate, carefully reviewed simplification rather than just changing the category array.

### 3. Discovery adapters and source catalogue are employment-oriented
The Worker includes Greenhouse, Lever and Ashby ATS job-board adapters, a ReliefWeb jobs API endpoint, employment-specific source entries, and a large curated source catalogue containing job, internship, training and admissions providers. Some sources are tagged `mixed`, which currently means they can appear in every category pool. This mixed-category behaviour needs to be replaced by explicit classification so a mixed feed cannot bypass the three-category boundary.

### 4. Admin source configuration accepts only current public category values
Admin source validation checks `category_default` against `CATEGORY_BY_VALUE`. The source pool UI also presents the category array and has separate mixed handling. Changing only the public labels would leave old source configurations and source-pool records requiring a safe migration/mapping plan.

### 5. Opportunity list and detail rendering use the category maps
The public list/detail templates resolve labels through `CATEGORY_BY_VALUE`. If a historical row has an excluded or unmapped category, it can currently fall back to displaying the raw category value. Public query paths must explicitly exclude unsupported legacy categories, while preserving historical rows in storage and audit history.

### 6. Existing tests are not category-focused
The checked-in Stage 69/70 harness describes navigation and return-path assertions, not an explicit category allowlist or ingestion rejection suite. Test harness naming and README/build-spec stage references are inconsistent. The current test package has no scripts; tests are run directly with Node.

## Required implementation sequence

1. Trace every opportunity ingestion path, including manual admin creation, RSS/API/HTML extraction, research/search paths, source-pool activation, and auto-publication.
2. Define one canonical category normaliser and strict three-category allowlist:
   - `scholarship` → Scholarships
   - `fellowship` → Fellowships
   - `development_project_funding` → Development Projects & Funding
   Historical `grant` rows and source defaults require an explicit, non-destructive compatibility mapping; do not silently relabel unrelated records.
3. Ensure mixed sources are classified per individual opportunity, never automatically accepted as a fourth category or allowed to bypass validation.
4. Enforce category validation at every create/update/import/publication boundary and in public read queries.
5. Review source catalogue entries: retain scholarship/fellowship/funding sources; disable or exclude job, internship, training and general admissions sources from the new product. Do not activate or delete production source records as part of code-only work.
6. Update public navigation, search, home copy, admin controls and English-only UI strings.
7. Add focused tests for allowed values, legacy grant mapping, invalid categories, mixed feeds, manual creation, discovery ingestion, auto-publication, and historical-row visibility rules.
8. Run the complete local test suite and record exact results before any release discussion.

## Safety constraints
- This audit changed no application code, database schema/data, Worker configuration, secrets, schedules, traffic, or deployments.
- All future code changes remain on this development branch.
- Production migration, Worker deployment, cron activation, email sending, and application submission remain separately gated and require explicit approval.
- Use synthetic test data only.
