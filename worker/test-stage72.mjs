/**
 * HONEYBADGER Stage 72 — current-build regression and safety tests.
 * Run from worker/: node test-stage72.mjs
 *
 * Historical test-stage*.mjs files are milestone snapshots. They contain
 * hard-coded build-stage assertions and pre-Stage-71 non-scholarship fixtures;
 * they are not a cumulative suite for the current integrated Worker.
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
function section(startText, endText) {
  const start = source.indexOf(startText);
  const end = source.indexOf(endText, start + startText.length);
  assert.ok(start >= 0 && end > start, "section not found: " + startText);
  return source.slice(start, end);
}

check("current build is Stage 71", () => {
  assert.ok(source.includes("const BUILD_STAGE = 71;"));
});
check("public category allowlist is scholarship only", () => {
  const block = section("const CATEGORIES =", "const CATEGORY_BY_SLUG");
  assert.ok(block.includes('value: "scholarship"'));
  for (const value of ["job", "grant", "fellowship", "internship", "training", "admission"]) {
    assert.ok(!block.includes('value: "' + value + '"'));
  }
});
check("public listings enforce scholarship filter regardless of caller input", () => {
  const block = section("async function listOpportunities", "async function findPublishedOpportunity");
  assert.ok(block.includes('category: "eq.scholarship"'));
  assert.ok(!block.includes("options.categoryValue"));
});
check("published detail lookup enforces scholarship filter", () => {
  const block = section("async function findPublishedOpportunity", "async function ");
  assert.ok(block.includes('category: "eq.scholarship"'));
});
check("matched applicant feed is scholarship-only", () => {
  const block = section("async function matchedSectionHtml", "async function ");
  assert.ok(block.includes('category: "eq.scholarship"'));
});
check("source catalogue is scholarship-only", () => {
  assert.ok(source.includes('.filter((entry) => entry.category === "scholarship");'));
});
check("discovery source config rejects explicit non-scholarship categories", () => {
  const block = section("async function runDiscoveryForSource", "async function ");
  assert.ok(block.includes("category_default"));
  assert.ok(block.includes('!== "scholarship"'));
  assert.ok(block.includes("skipped_out_of_scope"));
});
check("every extracted discovery candidate passes evidence guard before insert", () => {
  const block = section("async function processCandidate", "async function ");
  assert.ok(block.includes("scholarshipScopeAssessment(candidate, fields)"));
  assert.ok(block.indexOf("scholarshipScopeAssessment") < block.indexOf("insertOpportunity"));
});
check("manual import passes the same evidence guard before insert", () => {
  const block = section("async function handleBrowserImport", "async function ");
  assert.ok(block.includes("scholarshipScopeAssessment(preview.candidate, preview)"));
  assert.ok(block.indexOf("scholarshipScopeAssessment") < block.indexOf("insertOpportunity"));
});
check("send cap is read from global setting and nonnumeric values fail closed", () => {
  const block = section("async function readSendCap", "function statCard");
  assert.ok(block.includes("global_daily_send_cap"));
  assert.ok(block.includes('typeof row.value === "number"'));
  assert.ok(block.includes("Number.isFinite"));
  assert.ok(block.includes("value: null"));
});
check("zero or missing send cap blocks dispatch batch", async () => {
  const block = section("async function dispatchCapAllowsBatch", "async function dispatchOutbox");
  const sandbox = { readSendCap: async () => ({ value: 0 }), console };
  vm.runInNewContext(block + "\nglobalThis.run = dispatchCapAllowsBatch;", sandbox);
  assert.equal(await sandbox.run({}), false);
  sandbox.readSendCap = async () => ({ value: null });
  assert.equal(await sandbox.run({}), false);
  sandbox.readSendCap = async () => ({ value: 5 });
  assert.equal(await sandbox.run({}), true);
});
check("review-first queue requires approval of exact current content hash", () => {
  const block = section("async function queueApplicationCore", "async function ");
  assert.ok(block.includes('application.approval_status !== "approved"'));
  assert.ok(block.includes("approved_content_hash !== application.content_hash"));
});
check("full automation requires explicit authorisation and current consent", () => {
  const block = section("async function queueApplicationCore", "async function ");
  assert.ok(block.includes("full_automation_authorized_at"));
  assert.ok(block.includes('consentCurrent(consents, "full_automation")'));
  assert.ok(block.includes('consentCurrent(consents, "ai_processing")'));
});
check("dispatch requires database claim before provider send", () => {
  const block = section("async function dispatchOne", "async function dispatchOutbox");
  assert.ok(block.includes("hb2_claim_send_slot"));
  assert.ok(block.indexOf("hb2_claim_send_slot") < block.indexOf("sendApplicationEmail"));
});
check("applicant documents use private bucket and signed access", () => {
  assert.ok(source.includes("hb2-private-documents"));
  assert.ok(source.toLowerCase().includes("signedurl"));
});
check("Supabase service secret is read from server environment", () => {
  assert.ok(source.includes("env.SUPABASE_SECRET_KEY"));
  assert.ok(!source.includes('SUPABASE_SECRET_KEY = "'));
});
check("provider idempotency limitation remains documented", () => {
  assert.ok(source.includes("Brevo's transactional API has no true idempotency-key deduplication"));
});

console.log("\n" + passed + "/16 Stage 72 current-build checks passed");
if (passed !== 16) process.exitCode = 1;
