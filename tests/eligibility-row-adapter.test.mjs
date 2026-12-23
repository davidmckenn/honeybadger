import assert from "node:assert/strict";
import { evaluateFromRows } from "../src/eligibility/evaluate-from-rows.js";
import { canDraft } from "../src/eligibility/evaluator.js";

const now = Date.parse("2026-12-22T12:00:00.000Z");
const deadline = "2027-01-31T23:59:59.000Z";

function row(overrides = {}) {
  return {
    id: "rule-1",
    rule_group: "applicant_type",
    applicant_type: "ngo",
    decision: "allow",
    is_mandatory: true,
    operator: null,
    criterion_key: null,
    expected_value: null,
    source_url: "https://provider.example.org/call",
    source_quote: "Eligible NGOs may apply.",
    source_hash: "sha256:example",
    source_retrieved_at: "2026-12-20T12:00:00.000Z",
    verification_status: "confirmed",
    effective_from: null,
    effective_until: null,
    ...overrides,
  };
}

function run(rows, applicant = { type: "ngo" }, extra = {}) {
  return evaluateFromRows({ applicant, rows, deadline, now, ...extra });
}

// A current, verified allow row permits drafting for the matching type.
const eligible = run([row()]);
assert.equal(eligible.outcome, "ELIGIBLE");
assert.equal(canDraft(eligible), true);

// A deny row for the matching applicant type blocks that applicant.
const denied = run([row({ decision: "deny" })]);
assert.equal(denied.outcome, "INELIGIBLE");
assert.equal(canDraft(denied), false);

// No matching applicant-type row means accepted types are not established.
const noTypeRule = run([row({ applicant_type: "registered_organisation" })]);
assert.equal(noTypeRule.outcome, "BLOCKED");

// Conflicting allow and deny rows for the same applicant type require review.
const conflict = run([row(), row({ id: "rule-2", decision: "deny" })]);
assert.equal(conflict.outcome, "BLOCKED");
assert.ok(conflict.blocked.includes("sources contradict each other"));
assert.equal(canDraft(conflict), false);

// Expired and not-yet-effective source evidence must fail closed.
const expired = run([row({ effective_until: "2026-12-22T11:59:59.000Z" })]);
assert.equal(expired.outcome, "BLOCKED");
assert.ok(expired.blocked.some((item) => item.includes("evidence not verified")));

const future = run([row({ effective_from: "2026-12-23T00:00:00.000Z" })]);
assert.equal(future.outcome, "BLOCKED");

// Unverified evidence and missing source fields must fail closed.
const unverified = run([row({ verification_status: "pending" })]);
assert.equal(unverified.outcome, "BLOCKED");
const incomplete = run([row({ source_quote: "" })]);
assert.equal(incomplete.outcome, "BLOCKED");

// Mandatory applicant facts are evaluated using mapped operators.
const countryRule = row({
  id: "country-rule",
  rule_group: "geography",
  applicant_type: null,
  decision: "allow",
  criterion_key: "country",
  operator: "in",
  expected_value: ["SL"],
});
assert.equal(run([row(), countryRule], { type: "ngo", country: "SL" }).outcome, "ELIGIBLE");
assert.equal(run([row(), countryRule], { type: "ngo", country: "GH" }).outcome, "INELIGIBLE");

// Numeric bounds map to min/max; unknown operators block instead of guessing.
const ageRule = row({
  id: "age-rule",
  rule_group: "organisation_age",
  applicant_type: null,
  decision: "allow",
  criterion_key: "years_active",
  operator: "gte",
  expected_value: 2,
});
assert.equal(run([row(), ageRule], { type: "ngo", years_active: 3 }).outcome, "ELIGIBLE");
assert.equal(run([row(), ageRule], { type: "ngo", years_active: 1 }).outcome, "INELIGIBLE");
const unsupported = row({
  id: "unsupported-rule",
  rule_group: "other",
  applicant_type: null,
  decision: "allow",
  criterion_key: "sector",
  operator: "contains",
  expected_value: "health",
});
assert.equal(run([row(), unsupported], { type: "ngo", sector: "health" }).outcome, "BLOCKED");

// Rules explicitly scoped to another applicant type do not affect this applicant.
const scoped = row({
  id: "org-only",
  rule_group: "registration",
  applicant_type: "registered_organisation",
  decision: "allow",
  criterion_key: "registration_number",
  operator: "equals",
  expected_value: "REG-123",
});
assert.equal(run([row(), scoped], { type: "ngo" }).outcome, "ELIGIBLE");

// Missing or expired opportunity deadline remains a hard block.
assert.equal(run([row()], { type: "ngo" }, { deadline: null }).outcome, "BLOCKED");
assert.equal(run([row()], { type: "ngo" }, { deadline: "2026-01-01T00:00:00.000Z" }).outcome, "INELIGIBLE");


 // Cover the remaining supported database operators.
const equalsRule = row({
  id: "equals-rule", rule_group: "registration", applicant_type: null,
  criterion_key: "registration_status", operator: "equals", expected_value: "active",
});
assert.equal(run([row(), equalsRule], { type: "ngo", registration_status: "active" }).outcome, "ELIGIBLE");
assert.equal(run([row(), equalsRule], { type: "ngo", registration_status: "pending" }).outcome, "INELIGIBLE");

const notInRule = row({
  id: "not-in-rule", rule_group: "exclusion", applicant_type: null,
  criterion_key: "country", operator: "not_in", expected_value: ["SL"],
});
assert.equal(run([row(), notInRule], { type: "ngo", country: "GH" }).outcome, "ELIGIBLE");
assert.equal(run([row(), notInRule], { type: "ngo", country: "SL" }).outcome, "INELIGIBLE");

const notEqualsRule = row({
  id: "not-equals-rule", rule_group: "exclusion", applicant_type: null,
  criterion_key: "sector", operator: "not_equals", expected_value: "tobacco",
});
assert.equal(run([row(), notEqualsRule], { type: "ngo", sector: "health" }).outcome, "ELIGIBLE");
assert.equal(run([row(), notEqualsRule], { type: "ngo", sector: "tobacco" }).outcome, "INELIGIBLE");

const maxRule = row({
  id: "max-rule", rule_group: "project_size", applicant_type: null,
  criterion_key: "requested_amount", operator: "lte", expected_value: 5000,
});
assert.equal(run([row(), maxRule], { type: "ngo", requested_amount: 4000 }).outcome, "ELIGIBLE");
assert.equal(run([row(), maxRule], { type: "ngo", requested_amount: 6000 }).outcome, "INELIGIBLE");

// A non-allow decision on a criterion is deliberately not interpreted as a pass.
const nonAllowCriterion = row({
  id: "deny-country-rule", rule_group: "geography", applicant_type: null,
  decision: "deny", criterion_key: "country", operator: "in", expected_value: ["SL"],
});
assert.equal(run([row(), nonAllowCriterion], { type: "ngo", country: "SL" }).outcome, "BLOCKED");

console.log("all eligibility row adapter checks passed");
