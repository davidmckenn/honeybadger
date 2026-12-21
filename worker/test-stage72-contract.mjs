/**
 * HONEYBADGER Stage 72 contract regression.
 * Static contract check between the Worker and the live-catalog-derived
 * schema baseline. No network, credentials, or database writes.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const worker = readFileSync(new URL("./worker.js", import.meta.url), "utf8");
const snapshotMd = readFileSync(
  new URL("../phase1/STAGE-72H-PRODUCTION-SCHEMA-CATALOG-SNAPSHOT.json.md", import.meta.url),
  "utf8",
);
const snapshotMatch = snapshotMd.match(
  /## Full catalog snapshot\s*```json\s*([\s\S]*?)\s*```/,
);
assert.ok(snapshotMatch, "production schema snapshot must contain full JSON");
const snapshot = JSON.parse(snapshotMatch[1]);
const knownObjects = new Set([
  ...snapshot.tables.map((table) => table.name),
  ...snapshot.functions.map((fn) => fn.signature.split("(")[0]),
]);
const workerObjects = new Set(worker.match(/\bhb2_[a-z][a-z0-9_]*/g) ?? []);
const unknown = [...workerObjects].filter((name) => !knownObjects.has(name));

assert.equal(snapshot.tables.length, 25, "schema contract must contain 25 tables");
assert.equal(snapshot.tables.reduce((n, table) => n + table.columns.length, 0), 286,
  "schema contract must contain 286 columns");
assert.equal(snapshot.constraints.length, 181, "schema contract must contain 181 constraints");
assert.equal(snapshot.indexes.length, 74, "schema contract must contain 74 indexes");
assert.equal(snapshot.functions.length, 5, "schema contract must contain five functions");
assert.equal(worker.match(/const BUILD_STAGE = (\d+);/)?.[1], "71",
  "Worker must identify as Stage 71");
assert.deepEqual(unknown, [], "Worker must not reference unknown HB2 tables or functions");
assert.match(worker,
  /const CATEGORIES = \[\s*\{ slug: "scholarships", value: "scholarship", label: "Scholarships" \},\s*\];/,
  "public category catalog must remain scholarship-only");

const baselineMd = readFileSync(
  new URL("../phase1/STAGE-72J-STAGING-SCHEMA-BASELINE-DRAFT.md", import.meta.url),
  "utf8",
);
const baselineMatch = baselineMd.match(/## SQL draft\s*```sql\s*([\s\S]*?)\s*```/);
assert.ok(baselineMatch, "staging baseline must contain a SQL draft");
const baseline = baselineMatch[1];
assert.equal((baseline.match(/CREATE TABLE public\./g) ?? []).length, 25);
assert.equal((baseline.match(/ADD CONSTRAINT/g) ?? []).length, 181);
assert.equal((baseline.match(/CREATE OR REPLACE FUNCTION/g) ?? []).length, 5);
assert.equal((baseline.match(/ENABLE ROW LEVEL SECURITY/g) ?? []).length, 25);
assert.doesNotMatch(baseline, /\bDROP\s+(?:TABLE|SCHEMA|FUNCTION)\b/i);

const synthetic = readFileSync(
  new URL("../phase1/STAGE-72K-STAGING-SYNTHETIC-TESTS.sql", import.meta.url),
  "utf8",
);
assert.match(synthetic, /v_table_count <> 25/);
assert.match(synthetic, /v_function_count <> 5/);
assert.match(synthetic, /hb2_consume_admin_login_token/);
assert.match(synthetic.trim(), /ROLLBACK;$/);

console.log("PASS Stage 72 Worker/schema contract: 25 tables, 286 columns, 181 constraints, 74 indexes, 5 functions");
console.log("PASS Worker references: all HB2 objects exist in the production catalog");
console.log("PASS staging baseline: additive, RLS enabled, no DROP statements");
console.log("PASS synthetic SQL tests: rollback protected");
