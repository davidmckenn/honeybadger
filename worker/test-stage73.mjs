/**
 * HONEYBADGER Stage 73 — global discovery scope regression contracts.
 * Run: node test-stage73.mjs
 * Static checks only: no network, database, secrets, or production access.
 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const worker = await readFile(new URL("./worker.js", import.meta.url), "utf8");
const block = (start, end) => {
  const i = worker.indexOf(start);
  assert.notEqual(i, -1, "missing source marker: " + start);
  const j = worker.indexOf(end, i + start.length);
  assert.notEqual(j, -1, "missing end marker: " + end);
  return worker.slice(i, j);
};

const categories = block("const CATEGORIES = [", "const CATEGORY_BY_SLUG");
assert.deepEqual(
  [...categories.matchAll(/value: "([^"]+)"/g)].map((m) => m[1]).sort(),
  ["fellowship", "grant", "scholarship"],
);

const queryTerms = block("const BROWSER_CATEGORY_TERMS = {", "const BROWSER_EXCLUSION_TERMS");
assert.match(queryTerms, /scholarship bursary educational funding/);
assert.match(queryTerms, /fellowship research leadership professional academic/);
assert.match(queryTerms, /grant funding.*community project NGO nonprofit foundation/);
assert.doesNotMatch(queryTerms, /job:|internship:|training:|admission:/);

const signals = block("const BROWSER_OPPORTUNITY_SIGNALS = [", "const BROWSER_ARTICLE_SIGNALS");
for (const signal of ["education_funding", "fellowship", "project_funding", "community_project", "eligible_applicant", "proposal"]) {
  assert.ok(signals.includes(signal), "missing discovery relevance signal: " + signal);
}
assert.doesNotMatch(signals, /vacanc|recruitment|internship/);

const sourcePool = block("const SOURCE_POOL =", "const SOURCE_POOL_BY_ID");
assert.match(sourcePool, /filter\(\(entry\) => \["scholarship", "fellowship", "grant"\]\.includes\(entry\.category\)\)/);

const adapters = block("const DISCOVERY_ADAPTERS =", "const AUTONOMOUS_AUTHENTICITY_MIN");
assert.match(adapters, /\["api", "rss", "sitemap", "html_list", "search"\]/);
assert.doesNotMatch(adapters, /ats|reliefweb/i);

const routes = block("function sourceRoutes(", "async function fetchSourceCandidates(");
assert.doesNotMatch(routes, /config\.adapter === "ats"|config\.adapter === "reliefweb"|route\.type === "ats"|route\.url === "reliefweb"/);

const gate = block("function discoveryEligible(", "function discoveryMaxItems(");
assert.match(gate, /\["scholarship", "fellowship", "grant"\]/);
assert.match(gate, /DISCOVERY_ADAPTERS\.includes\(config\.adapter\)/);

assert.doesNotMatch(worker, /name="ats_provider"|name="ats_board"|ATS provider \(only for ATS job board adapter\)/);
assert.doesNotMatch(worker, /config\.adapter === "ats"\) add|config\.adapter === "reliefweb"\) add/);

console.log("Stage 73 global discovery scope contracts: all checks passed.");
