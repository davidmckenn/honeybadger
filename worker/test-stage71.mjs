/**
 * HONEYBADGER Stage 71 — scholarship-only scope regression tests.
 * Run from worker/: node test-stage71.mjs
 *
 * These checks are additive. The inherited Stage 2–70 suites remain
 * unchanged and must also pass before a preview candidate is accepted.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("./worker.js", import.meta.url), "utf8");
let passed = 0;
function check(name, fn) {
  try {
    fn();
    passed += 1;
    console.log("PASS", name);
  } catch (error) {
    console.error("FAIL", name, error?.message ?? error);
    process.exitCode = 1;
  }
}

check("build stage is 71", () => {
  assert.match(source, /const BUILD_STAGE = 71;/);
});

check("public category allowlist contains scholarships only", () => {
  assert.match(source,
    /const CATEGORIES = \[\s*\{ slug: "scholarships", value: "scholarship", label: "Scholarships" \},\s*\];/);
});

check("public opportunity listing is server-filtered to scholarship", () => {
  assert.match(source,
    /async function listOpportunities\(env, options = \{\}\) \{[\s\S]{0,700}category: "eq\.scholarship"/);
});

check("published detail lookup is server-filtered to scholarship", () => {
  assert.match(source,
    /async function findPublishedOpportunity\(env, id, columns\) \{[\s\S]{0,450}category: "eq\.scholarship"/);
});

check("discovery has an explicit scholarship scope guard", () => {
  assert.match(source, /scholarshipScopeAssessment\(candidate, fields\)/);
});

check("automation schedules select scholarship sources only", () => {
  assert.match(source,
    /function automationRunMatches\(runId, source, now\) \{[\s\S]{0,900}category === "scholarship"/);
  assert.doesNotMatch(source,
    /return \["scholarship", "fellowship", "grant"\]/);
});

check("applicant homepage matches are scholarship-filtered", () => {
  assert.match(source,
    /async function matchedSectionHtml\(env, auth\) \{[\s\S]{0,1100}category: "eq\.scholarship"/);
});

check("browser form rejects explicitly selected non-scholarship categories", () => {
  assert.match(source,
    /const category = poolCategoryValue\(form\.get\("category"\)\);[\s\S]{0,220}category !== "scholarship"/);
});

check("manual browser import uses the same evidence scope guard", () => {
  assert.match(source,
    /async function handleBrowserImport\(request, env, url, admin\) \{[\s\S]{0,1800}scholarshipScopeAssessment\(preview\.candidate, preview\)/);
});

check("manual browser source addition requires scholarship category", () => {
  assert.match(source,
    /async function handleBrowserAddSource\(request, env, url, admin\) \{[\s\S]{0,350}category !== "scholarship"/);
});

check("sources explicitly configured for other categories are skipped", () => {
  assert.match(source,
    /config\.category_default &&[\s\S]{0,260}source_out_of_scope/);
});

check("source pool excludes non-scholarship entries", () => {
  assert.match(source,
    /const SOURCE_POOL = \[[\s\S]{0,700}\.filter\(\(entry\) => entry\.category === "scholarship"\);/);
});

check("legacy job category cannot be manually selected", () => {
  const categoryBlock = source.match(/const CATEGORIES = \[([\s\S]*?)\];/)?.[1] ?? "";
  assert.doesNotMatch(categoryBlock, /value: "(?:job|grant|fellowship|internship|training|admission)"/);
});

const helperStart = source.indexOf("const SCHOLARSHIP_EVIDENCE_PATTERN =");
const helperEnd = source.indexOf("async function processCandidate", helperStart);
assert.ok(helperStart >= 0 && helperEnd > helperStart, "scholarship helper must exist");
const helperSource = source.slice(helperStart, helperEnd) +
  "\nglobalThis.__assess = scholarshipScopeAssessment;";
const sandbox = {};
vm.runInNewContext(helperSource, sandbox);
const assess = sandbox.__assess;

check("scholarship with direct evidence is accepted", () => {
  const result = assess(
    { title: "Chevening Scholarship 2027", raw_text_excerpt: "Applications open for scholarship funding." },
    { category: "scholarship", title: "Chevening Scholarship 2027",
      rewritten_summary: "Fully funded postgraduate scholarship." },
  );
  assert.equal(result.eligible, true);
});

check("bursary with correct category is accepted", () => {
  const result = assess(
    { title: "University bursary", raw_text_excerpt: "Student bursaries available." },
    { category: "scholarship", title: "University Bursary" },
  );
  assert.equal(result.eligible, true);
});

check("job category is rejected even when text mentions a scholarship", () => {
  const result = assess(
    { title: "Scholarship programme", raw_text_excerpt: "Scholarship funding." },
    { category: "job", title: "Scholarship programme" },
  );
  assert.equal(result.eligible, false);
  assert.equal(result.reason, "category_not_scholarship");
});

check("scholarship label without evidence is rejected", () => {
  const result = assess(
    { title: "Open programme", raw_text_excerpt: "Applications are now open." },
    { category: "scholarship", title: "Open programme",
      rewritten_summary: "An opportunity for applicants." },
  );
  assert.equal(result.eligible, false);
  assert.equal(result.reason, "scholarship_evidence_missing");
});

check("employment listing is rejected even if AI labels it scholarship", () => {
  const result = assess(
    { title: "Graduate Jobs and Vacancies", raw_text_excerpt: "Scholarship information." },
    { category: "scholarship", title: "Graduate Jobs and Vacancies",
      rewritten_summary: "Scholarship information." },
  );
  assert.equal(result.eligible, false);
  assert.equal(result.reason, "non_scholarship_title");
});

check("internships and fellowships are excluded", () => {
  for (const title of ["Summer Internship", "Research Fellowship"]) {
    const result = assess(
      { title, raw_text_excerpt: "Fully funded study scholarship." },
      { category: "scholarship", title,
        rewritten_summary: "Fully funded study scholarship." },
    );
    assert.equal(result.eligible, false, title);
  }
});

check("scholarship evidence matching is case-insensitive", () => {
  const result = assess(
    { title: "GLOBAL STUDENT FUNDING", raw_text_excerpt: "FINANCIAL AID." },
    { category: "scholarship", title: "Global Student Funding" },
  );
  assert.equal(result.eligible, true);
});

console.log(`\n${passed}/20 Stage 71 checks passed`);
if (passed !== 20) process.exitCode = 1;
