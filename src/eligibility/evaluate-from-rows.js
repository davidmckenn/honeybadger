// Turns database rule rows into gate input.
// Keep alongside src/eligibility/evaluator.js.
import { evaluateEligibility } from "./evaluator.js";

const OP = {
  equals: "equals",
  in: "in",
  not_in: "not_in",
  gte: "min",
  lte: "max",
  not_equals: "not_in",
};

export function evaluateFromRows({ applicant, rows, deadline, now = Date.now() }) {
  const evidence = (r) => ({
    sourceUrl: r.source_url,
    quote: r.source_quote,
    hash: r.source_hash,
    retrievedAt: r.source_retrieved_at,
    status:
      (r.effective_until && Date.parse(r.effective_until) <= now) ||
      (r.effective_from && Date.parse(r.effective_from) > now)
        ? "not_current"
        : r.verification_status === "confirmed"
          ? "verified"
          : r.verification_status,
  });

  const types = rows.filter((r) => r.rule_group === "applicant_type");
  const mine = types.filter((r) => r.applicant_type === applicant?.type);
  const rules = [];

  if (mine.length) {
    rules.push(
      ...mine.map((r) => ({
        id: r.id,
        fact: "type",
        mandatory: true,
        evidence: evidence(r),
        op:
          r.decision === "allow"
            ? "in"
            : r.decision === "deny"
              ? "not_in"
              : "unknown",
        value: [r.applicant_type],
      })),
    );
  }

  for (const r of rows.filter(
    (r) => r.rule_group !== "applicant_type" && r.is_mandatory,
  )) {
    if (r.applicant_type && r.applicant_type !== applicant?.type) continue;
    rules.push({
      id: r.id,
      fact: r.criterion_key,
      mandatory: true,
      evidence: evidence(r),
      op:
        r.decision === "allow"
          ? OP[r.operator] ?? "unsupported"
          : "unknown",
      value:
        r.operator === "not_equals" ? [r.expected_value] : r.expected_value,
    });
  }

  const result = evaluateEligibility({ applicant, rules, deadline, now });

  // Allow and deny together is a contradiction: a person must review it.
  if (
    mine.some((r) => r.decision === "allow") &&
    mine.some((r) => r.decision === "deny")
  ) {
    return {
      ...result,
      outcome: "BLOCKED",
      blocked: [...result.blocked, "sources contradict each other"],
    };
  }

  return result;
}
