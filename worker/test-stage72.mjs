/**
 * HONEYBADGER Stage 72 — source health and freshness automation contracts.
 * Run: node test-stage72.mjs
 * Static checks only: no network, database, secrets, or production access.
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

const runs = block("const AUTOMATION_RUNS = [", "const AUTOMATION_BY_CRON");
assert.ok(runs.includes('cron: "0 20 * * *"'));
assert.match(runs, /id: "stale_source_refresh"/);
assert.match(runs, /seven days/);

const matcher = block("function automationRunMatches(", "function selectAutomationSources(");
assert.match(matcher, /runId === "stale_source_refresh"/);
assert.match(matcher, /SOURCE_STALE_AFTER_MS/);
assert.match(matcher, /!checkedAt/);
assert.match(matcher, /!retryDue/);

assert.match(worker, /const SOURCE_STALE_AFTER_MS = 7 \* 24 \* 60 \* 60 \* 1000/);
const record = block("async function recordDiscoveryRun(", "async function runDiscoveryForSource(");
assert.match(record, /last_run_duration_ms/);
assert.match(record, /health_state:/);
assert.match(record, /"quarantined"/);
assert.match(record, /"failing"/);
assert.match(record, /"degraded"/);
assert.match(record, /"healthy"/);
assert.match(record, /duration_ms:/);
assert.match(record, /consecutive_failures: failures/);

const statusDisplay = block("function formatLastRun(", "function validateSourceInput(");
assert.ok(statusDisplay.includes("health ${config.health_state"));
assert.match(statusDisplay, /durationLabel/);
assert.match(statusDisplay, /last_run_duration_ms/);

const sourceRun = block("async function runDiscoveryForSource(", "// Run lock in hb2_settings");
assert.match(sourceRun, /const startedAt = Date\.now\(\)/);
assert.match(sourceRun, /elapsedMs\(\)/);
console.log("Stage 72 source health + freshness automation contract: all checks passed.");
