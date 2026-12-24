/**
 * HONEYBADGER Stage 74 — legacy discovery cleanup regression contracts.
 * Run: node test-stage74.mjs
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

const adapters = block("const DISCOVERY_ADAPTERS =", "const DISCOVERY_ADAPTER_LABELS");
assert.match(adapters, /\["api", "rss", "sitemap", "html_list", "search"\]/);
assert.doesNotMatch(adapters, /ats|reliefweb|job|employment/i);

for (const legacy of [
  "ATS_PROVIDERS", "ATS_PROVIDER_IDS", "KNOWN_ATS_DOMAINS",
  "fetchAtsCandidates", "fetchReliefWebCandidates", "reliefWebCandidates",
  "RELIEFWEB_API_URL", "ats_provider", "ats_board",
]) {
  assert.equal(worker.includes(legacy), false, "legacy adapter reference remains: " + legacy);
}

const sourcePool = block("const SOURCE_POOL =", "const SOURCE_POOL_BY_ID");
assert.match(sourcePool, /filter\(\(entry\) => \["scholarship", "fellowship", "grant"\]\.includes\(entry\.category\)\)/);

const sierraPack = block("const SL_PACK_ROWS =", "const SOURCE_POOL_SIERRA_LEONE");
assert.match(sierraPack, /filter\(\(row\) => \["scholarship", "fellowship", "grant"\]\.includes\(row\[2\]\)\)/);

const routes = block("function sourceRoutes(", "async function fetchSourceCandidates(");
assert.doesNotMatch(routes, /ats|reliefweb/i);
assert.match(routes, /if \(origin && origin\.startsWith\("https:\/\/"\)\)/);
assert.match(routes, /add\("sitemap"/);
assert.match(routes, /add\("search"/);

const extraction = block("function validateExtraction(", "function extractionComplete(");
assert.doesNotMatch(extraction, /"job"|reliefweb/i);

const sourceEditor = block("function sourceFormFields(", "async function listSources(");
assert.ok(sourceEditor.includes('<div class="form-field">'));
assert.ok(sourceEditor.includes('for="${idPrefix}-feed-url">Feed / listing URL'));
assert.doesNotMatch(sourceEditor, /ats_provider|ats_board|ReliefWeb API/);

const logo = block("async function attachOpportunityLogo(", "function logoImageType(");
assert.ok(logo.includes('if (config.adapter !== "manual")'));
assert.doesNotMatch(logo, /reliefweb/);

console.log("Stage 74 legacy discovery cleanup contracts: all checks passed.");
