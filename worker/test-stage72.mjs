/**
 * HONEYBADGER Stage 72 — current-build regression and production safety tests.
 * Run from worker/: node test-stage72.mjs
 *
 * Historical test-stage*.mjs files are milestone snapshots. They contain
 * hard-coded build-stage assertions and pre-Stage-71 category fixtures, so
 * they are not a cumulative suite for the current integrated Worker.
 *
 * All external verification calls below use synthetic values and mocked fetch.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("./worker.js", import.meta.url), "utf8");
let passed = 0;
let failed = 0;

function check(name, fn) {
  try {
    fn();
    passed += 1;
    console.log("PASS", name);
  } catch (error) {
    failed += 1;
    console.error("FAIL", name, error?.message ?? error);
  }
}

async function checkAsync(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log("PASS", name);
  } catch (error) {
    failed += 1;
    console.error("FAIL", name, error?.message ?? error);
  }
}

function section(startText, endText) {
  const start = source.indexOf(startText);
  const end = source.indexOf(endText, start + startText.length);
  assert.ok(start >= 0 && end > start, "section not found: " + startText);
  return source.slice(start, end);
}

function turnstileHarness(fetchImpl) {
  const start = source.indexOf("async function turnstileOk");
  const end = source.indexOf("// Email subjects must never carry CR/LF", start);
  assert.ok(start >= 0 && end > start, "turnstileOk helper must exist");
  const helper = source.slice(start, end) +
    "\nglobalThis.__turnstileOk = turnstileOk;";
  const sandbox = {
    URLSearchParams,
    clientIp: () => "192.0.2.10",
    fetch: fetchImpl,
  };
  vm.runInNewContext(helper, sandbox);
  return sandbox.__turnstileOk;
}

check("current build is Stage 71", () => {
  assert.match(source, /const BUILD_STAGE = 71;/);
});

check("public category allowlist is scholarship only", () => {
  const block = section("const CATEGORIES =", "const CATEGORY_BY_SLUG");
  assert.match(block, /value: "scholarship"/);
  assert.doesNotMatch(block, /value: "(?:job|grant|fellowship|internship|training|admission)"/);
});

check("public listings enforce scholarship filter regardless of caller input", () => {
  const block = section("async function listOpportunities", "async function findPublishedOpportunity");
  assert.match(block, /category: "eq\.scholarship"/);
  assert.doesNotMatch(block, /options\.categoryValue/);
});

check("published detail lookup enforces scholarship filter", () => {
  const block = section("async function findPublishedOpportunity", "async function ");
  assert.match(block, /category: "eq\.scholarship"/);
});

check("matched applicant feed is scholarship-only", () => {
  const block = section("async function matchedSectionHtml", "async function ");
  assert.match(block, /category: "eq\.scholarship"/);
});

check("source catalogue is scholarship-only", () => {
  assert.match(source, /const SOURCE_POOL = \[([\s\S]*?)\]\.filter\(\(entry\) => entry\.category === "scholarship"\);/);
});

check("discovery source config rejects explicit non-scholarship categories", () => {
  const block = section("async function runDiscoveryForSource", "async function ");
  assert.match(block, /category_default[\s\S]{0,180}!== "scholarship"/);
  assert.match(block, /skipped_out_of_scope/);
});

check("every extracted discovery candidate passes evidence guard before insert", () => {
  const block = section("async function processCandidate", "async function ");
  assert.match(block, /scholarshipScopeAssessment\(candidate, fields\)/);
  assert.ok(block.indexOf("scholarshipScopeAssessment") < block.indexOf("insertOpportunity"));
});

check("manual import passes the same evidence guard before insert", () => {
  const block = section("async function handleBrowserImport", "async function ");
  assert.match(block, /scholarshipScopeAssessment\(preview\.candidate, preview\)/);
  assert.ok(block.indexOf("scholarshipScopeAssessment") < block.indexOf("insertOpportunity"));
});

check("send cap is read from the global setting and nonnumeric values fail closed", () => {
  const block = section("async function readSendCap", "function statCard");
  assert.match(block, /global_daily_send_cap/);
  assert.match(block, /typeof row\.value === "number"/);
  assert.match(block, /Number\.isFinite/);
  assert.match(block, /: null;\\s*return \\{ row, value \\}/);
});

check("zero or missing send cap blocks the dispatch batch", async () => {
  const block = section("async function dispatchCapAllowsBatch", "async function dispatchOutbox");
  const sandbox = { readSendCap: async () => ({ value: 0 }), console };
  vm.runInNewContext(block + "\nglobalThis.run = dispatchCapAllowsBatch;", sandbox);
  assert.equal(await sandbox.run({}), false);
  sandbox.readSendCap = async () => ({ value: null });
  assert.equal(await sandbox.run({}), false);
  sandbox.readSendCap = async () => ({ value: 5 });
  assert.equal(await sandbox.run({}), true);
});

check("review-first queue requires approval of the exact current content hash", () => {
  const block = section("async function queueApplicationCore", "async function ");
  assert.match(block, /application\.approval_status !== "approved"/);
  assert.match(block, /approved_content_hash !== application\.content_hash/);
});

check("full automation requires explicit authorisation and current consent", () => {
  const block = section("async function queueApplicationCore", "async function ");
  assert.match(block, /full_automation_authorized_at/);
  assert.match(block, /consentCurrent\(consents, "full_automation"\)/);
  assert.match(block, /consentCurrent\(consents, "ai_processing"\)/);
});

check("dispatch requires database claim before provider send", () => {
  const block = section("async function dispatchOne", "async function dispatchCapAllowsBatch");
  const claimed = section("async function dispatchClaimed", "// One due outbox row.");
  assert.ok(block.indexOf("hb2_claim_send_slot") >= 0);
  assert.ok(block.indexOf("hb2_claim_send_slot") < block.indexOf("dispatchClaimed"));
  assert.ok(claimed.indexOf("sendApplicationEmail") >= 0);
});

check("applicant document storage uses private bucket and signed access", () => {
  assert.match(source, /hb2-private-documents/);
  assert.match(source, /async function storageRequest[\\s\\S]{0,700}Authorization: `Bearer \\${key}`/);
  assert.match(source, /async function storageDownload[\\s\\S]{0,180}storageRequest\\(env, "GET", storagePath\\)/);
});

check("Supabase secret is read only from server environment", () => {
  assert.match(source, /env\.SUPABASE_SECRET_KEY/);
  assert.doesNotMatch(source, /SUPABASE_SECRET_KEY\s*[:=]\s*["'][^"']+["']/);
});

check("native intake code has no Jotform webhook dependency", () => {
  assert.doesNotMatch(source, /JOTFORM_WEBHOOK_SECRET|jotform/i);
});

check("provider idempotency limitation remains explicitly documented", () => {
  assert.match(source, /Brevo's transactional API has no true\\s+idempotency-key deduplication/);
});

await checkAsync("Turnstile is disabled only when neither setting exists", async () => {
  let calls = 0;
  const verify = turnstileHarness(async () => {
    calls += 1;
    return { json: async () => ({ success: true }) };
  });
  assert.equal(await verify({}, {}, { get: () => "synthetic-token" }), true);
  assert.equal(calls, 0);
});

await checkAsync("Turnstile secret without site key fails closed", async () => {
  let calls = 0;
  const verify = turnstileHarness(async () => {
    calls += 1;
    return { json: async () => ({ success: true }) };
  });
  assert.equal(await verify(
    { TURNSTILE_SECRET: "synthetic-secret" },
    {},
    { get: () => "synthetic-token" },
  ), false);
  assert.equal(calls, 0);
});

await checkAsync("Turnstile site key without secret fails closed", async () => {
  let calls = 0;
  const verify = turnstileHarness(async () => {
    calls += 1;
    return { json: async () => ({ success: true }) };
  });
  assert.equal(await verify(
    { TURNSTILE_SITE_KEY: "synthetic-site-key" },
    {},
    { get: () => "synthetic-token" },
  ), false);
  assert.equal(calls, 0);
});

await checkAsync("configured Turnstile requires a submitted challenge token", async () => {
  let calls = 0;
  const verify = turnstileHarness(async () => {
    calls += 1;
    return { json: async () => ({ success: true }) };
  });
  assert.equal(await verify(
    { TURNSTILE_SECRET: "synthetic-secret", TURNSTILE_SITE_KEY: "synthetic-site-key" },
    {},
    null,
  ), false);
  assert.equal(calls, 0);
});

await checkAsync("valid Turnstile token is verified server-side", async () => {
  let request;
  const verify = turnstileHarness(async (url, options) => {
    request = { url, options };
    return { json: async () => ({ success: true }) };
  });
  const ok = await verify(
    { TURNSTILE_SECRET: "synthetic-secret", TURNSTILE_SITE_KEY: "synthetic-site-key" },
    {},
    { get: (name) => name === "cf-turnstile-response" ? "synthetic-token" : null },
  );
  assert.equal(ok, true);
  assert.equal(request.url, "https://challenges.cloudflare.com/turnstile/v0/siteverify");
  const body = String(request.options.body);
  assert.match(body, /secret=synthetic-secret/);
  assert.match(body, /response=synthetic-token/);
  assert.match(body, /remoteip=192\.0\.2\.10/);
});

await checkAsync("Turnstile rejection remains rejected", async () => {
  const verify = turnstileHarness(async () => ({ json: async () => ({ success: false }) }));
  assert.equal(await verify(
    { TURNSTILE_SECRET: "synthetic-secret", TURNSTILE_SITE_KEY: "synthetic-site-key" },
    {},
    { get: () => "synthetic-token" },
  ), false);
});

await checkAsync("Turnstile network failure fails closed", async () => {
  const verify = turnstileHarness(async () => { throw new Error("synthetic network failure"); });
  assert.equal(await verify(
    { TURNSTILE_SECRET: "synthetic-secret", TURNSTILE_SITE_KEY: "synthetic-site-key" },
    {},
    { get: () => "synthetic-token" },
  ), false);
});

console.log("\n" + passed + "/" + (passed + failed) + " Stage 72 current-build checks passed");
if (failed !== 0) process.exitCode = 1;
