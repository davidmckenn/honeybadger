import assert from "node:assert/strict";
import { evaluateAndRecordApplicationEligibility } from "../src/eligibility/application-gate.js";

const now = Date.parse("2026-12-23T02:00:00.000Z");
const opportunity = {
  id: "opportunity-1",
  deadline_at: "2027-02-01T00:00:00.000Z",
};

function rule(overrides = {}) {
  return {
    id: "rule-individual",
    rule_group: "applicant_type",
    applicant_type: "individual",
    criterion_key: "applicant_type",
    operator: "equals",
    expected_value: "individual",
    decision: "allow",
    is_mandatory: true,
    source_url: "https://provider.example.org/call",
    source_quote: "Individuals may apply.",
    source_hash: "sha256:provider-rule",
    source_retrieved_at: "2026-12-22T12:00:00.000Z",
    effective_from: null,
    effective_until: null,
    verification_status: "confirmed",
    ...overrides,
  };
}

function setup(rows) {
  const calls = { saved: [], linked: [] };
  return {
    calls,
    options: {
      applicant: {
        id: "applicant-1",
        full_name: "Example Applicant",
        email_normalized: "private@example.org",
        phone: "+23200000000",
        country_code: "SL",
      },
      opportunity,
      now,
      loadRules: async (id) => {
        assert.equal(id, opportunity.id);
        return rows;
      },
      saveEvaluation: async (payload) => {
        calls.saved.push(payload);
        return { id: "evaluation-1" };
      },
      linkEvaluation: async (id) => calls.linked.push(id),
    },
  };
}

{
  const { calls, options } = setup([rule()]);
  const result = await evaluateAndRecordApplicationEligibility(options);
  assert.equal(result.allowed, true);
  assert.equal(result.outcome, "ELIGIBLE");
  assert.equal(result.evaluationId, "evaluation-1");
  assert.equal(calls.saved.length, 1);
  assert.equal(calls.saved[0].result, "eligible");
  assert.equal(calls.saved[0].drafting_allowed, true);
  assert.deepEqual(calls.linked, ["evaluation-1"]);
  assert.deepEqual(calls.saved[0].applicant_facts_snapshot, {
    type: "individual",
    country: "SL",
    country_code: "SL",
  });
  assert.equal(JSON.stringify(calls.saved[0]).includes("private@example.org"), false);
  assert.equal(JSON.stringify(calls.saved[0]).includes("+23200000000"), false);
}

{
  const { calls, options } = setup([]);
  const result = await evaluateAndRecordApplicationEligibility(options);
  assert.equal(result.allowed, false);
  assert.equal(result.outcome, "BLOCKED");
  assert.equal(calls.saved[0].result, "needs_review");
  assert.equal(calls.saved[0].drafting_allowed, false);
  assert.equal(calls.linked.length, 0);
}

{
  const { calls, options } = setup([rule({ decision: "deny" })]);
  const result = await evaluateAndRecordApplicationEligibility(options);
  assert.equal(result.allowed, false);
  assert.equal(result.outcome, "INELIGIBLE");
  assert.equal(calls.saved[0].result, "ineligible");
  assert.equal(calls.linked.length, 0);
}

{
  const { calls, options } = setup([rule({ effective_until: "2026-12-23T01:59:59.000Z" })]);
  const result = await evaluateAndRecordApplicationEligibility(options);
  assert.equal(result.allowed, false);
  assert.equal(result.outcome, "BLOCKED");
  assert.equal(calls.saved[0].result, "needs_review");
  assert.equal(calls.linked.length, 0);
}

{
  const { calls, options } = setup([
    rule(),
    rule({ id: "rule-deny", decision: "deny" }),
  ]);
  const result = await evaluateAndRecordApplicationEligibility(options);
  assert.equal(result.allowed, false);
  assert.equal(result.outcome, "BLOCKED");
  assert.ok(result.result.blocked.includes("sources contradict each other"));
  assert.equal(calls.saved[0].drafting_allowed, false);
  assert.equal(calls.linked.length, 0);
}

{
  const { calls, options } = setup([rule()]);
  options.loadRules = async () => { throw new Error("rules table unavailable"); };
  await assert.rejects(() => evaluateAndRecordApplicationEligibility(options));
  assert.equal(calls.saved.length, 0);
  assert.equal(calls.linked.length, 0);
}

{
  const { calls, options } = setup([rule()]);
  options.saveEvaluation = async () => null;
  await assert.rejects(() => evaluateAndRecordApplicationEligibility(options));
  assert.equal(calls.linked.length, 0);
}

{
  const { calls, options } = setup([rule()]);
  options.linkEvaluation = async () => { throw new Error("application link failed"); };
  await assert.rejects(() => evaluateAndRecordApplicationEligibility(options));
  assert.equal(calls.saved.length, 1);
}

console.log("all application eligibility gate checks passed");
