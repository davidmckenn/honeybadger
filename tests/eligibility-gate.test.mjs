import assert from "node:assert/strict";
import { evaluateEligibility as ev, canDraft } from "../src/eligibility/evaluator.js";

const now = Date.parse("2026-12-22T00:00:00Z");
const evidence = {
  sourceUrl: "https://example.invalid/call",
  quote: "Registered NGOs may apply",
  retrievedAt: "2026-12-20",
  hash: "abc",
  status: "verified",
};
const rules = [{
  id: "type",
  fact: "type",
  op: "in",
  value: ["ngo"],
  mandatory: true,
  evidence,
}];
const run = (o = {}) => ev({
  applicant: { type: "ngo" },
  rules,
  deadline: "2027-01-31",
  now,
  ...o,
});

assert.equal(run().outcome, "ELIGIBLE");
assert.equal(run({ applicant: { type: "community_group" } }).outcome, "INELIGIBLE");
assert.equal(run({ rules: [] }).outcome, "BLOCKED");
assert.equal(run({ deadline: null }).outcome, "BLOCKED");
assert.equal(run({ deadline: "2026-01-01" }).outcome, "INELIGIBLE");
assert.equal(run({
  rules: [{ ...rules[0], evidence: { ...evidence, retrievedAt: "2026-01-01" } }],
}).outcome, "BLOCKED");
assert.equal(run({
  rules: [{ ...rules[0], evidence: { ...evidence, status: "contradicted" } }],
}).outcome, "BLOCKED");
assert.equal(run({
  rules: [...rules, {
    id: "country",
    fact: "country",
    op: "in",
    value: ["SL"],
    mandatory: true,
    evidence,
  }],
}).outcome, "BLOCKED");
assert.equal(canDraft(run({ rules: [] })), false);

console.log("all eligibility gate checks passed");
