/**
 * HONEYBADGER Stage 71 — focused product scope and automation regression tests.
 * Run: node test-stage71.mjs
 * Static contract tests: no database, network, secrets, or production access.
 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const worker = await readFile(new URL("./worker.js", import.meta.url), "utf8");
const block = (start, end) => {
  const i = worker.indexOf(start);
  assert.notEqual(i, -1, `missing source marker: ${start}`);
  const j = worker.indexOf(end, i);
  assert.notEqual(j, -1, `missing end marker: ${end}`);
  return worker.slice(i, j);
};

const categories = block("const CATEGORIES = [", "const CATEGORY_BY_SLUG");
const values = [...categories.matchAll(/value: "([^"]+)"/g)].map((m) => m[1]);
const slugs = [...categories.matchAll(/slug: "([^"]+)"/g)].map((m) => m[1]);
assert.deepEqual(values.sort(), ["fellowship", "grant", "scholarship"].sort());
assert.deepEqual(slugs.sort(), ["fellowships", "grants", "scholarships"].sort());
assert.match(categories, /Development Projects & Funding/);

const adapters = block("const DISCOVERY_ADAPTERS =", "const AUTONOMOUS_AUTHENTICITY_MIN");
assert.match(adapters, /\["api", "rss", "sitemap", "html_list", "search"\]/);
assert.doesNotMatch(adapters, /\bats\b|reliefweb/i);
assert.match(adapters, /const SOURCE_ROUTE_ORDER = \["api", "rss", "sitemap", "html_list", "search"\]/);

const runs = block("const AUTOMATION_RUNS = [", "const AUTOMATION_BY_CRON");
assert.match(runs, /id: "sl_priority"/);
assert.match(runs, /id: "global_scholarships_grants"/);
assert.match(runs, /id: "retry_due_sources"/);
assert.doesNotMatch(runs, /\bats\b|training_admissions|admission/i);

const matcher = block("function automationRunMatches(", "function selectAutomationSources(");
assert.match(matcher, /\["scholarship", "fellowship", "grant"\]/);
assert.match(matcher, /runId === "retry_due_sources"/);
assert.doesNotMatch(matcher, /runId === "ats"|training_admissions/);

const sourceGate = block("function discoveryEligible(", "function discoveryMaxItems(");
assert.match(sourceGate, /inScopeCategory/);
assert.match(sourceGate, /\["scholarship", "fellowship", "grant"\]/);

assert.match(worker, /const DISPATCH_CRON = "\*\/1 \* \* \* \*"/);
assert.match(worker, /const CLEANUP_CRON = "17 3 \* \* \*"/);
assert.match(worker, /const DISCOVERY_CRON = "23 \*\/6 \* \* \*"/);
assert.match(worker, /const REMINDER_CRON = "0 6 \* \* \*"/);

// Publishing remains a deterministic server-side decision; no agent receives
// a publish/send/approval tool. This is a safety invariant, not a UI convention.
assert.match(worker, /const FORBIDDEN_AGENT_TOOLS = \[[\s\S]*?"publish"[\s\S]*?"send"/);
assert.match(worker, /const DISCOVERY_CANDIDATE_CONCURRENCY = 2/);
assert.match(worker, /await Promise\.all\(Array\.from\(\{ length: workerCount \}/);
assert.match(worker, /async function maybeAutoPublishOpportunityInner/);
console.log("Stage 71 scope + automation contract: all checks passed.");
