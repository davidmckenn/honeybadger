import { evaluateFromRows } from "./evaluate-from-rows.js";
import { canDraft } from "./evaluator.js";

const storedResult = (outcome) =>
  outcome === "ELIGIBLE"
    ? "eligible"
    : outcome === "INELIGIBLE"
      ? "ineligible"
      : "needs_review";

/**
 * Evaluates a draft against provider rules, stores an immutable evaluation
 * snapshot, and links it to the application before any AI provider is called.
 *
 * The current Worker only supports individual applicant accounts. Organisation
 * subjects must use a separately verified organisation/membership context;
 * they must never be inferred from an individual's profile.
 */
export async function evaluateAndRecordApplicationEligibility({
  applicant,
  opportunity,
  loadRules,
  saveEvaluation,
  linkEvaluation,
  now = Date.now(),
}) {
  if (!applicant?.id || !opportunity?.id) {
    throw new TypeError("applicant_and_opportunity_required");
  }
  if (typeof loadRules !== "function" ||
      typeof saveEvaluation !== "function" ||
      typeof linkEvaluation !== "function") {
    throw new TypeError("eligibility_persistence_callbacks_required");
  }

  // Keep the snapshot minimal: never persist email, phone, or session data.
  const facts = {
    type: "individual",
    country: applicant.country_code || undefined,
    country_code: applicant.country_code || undefined,
  };

  const rows = await loadRules(opportunity.id);
  if (!Array.isArray(rows)) throw new TypeError("eligibility_rules_unavailable");

  const result = evaluateFromRows({
    applicant: facts,
    rows,
    deadline: opportunity.deadline_at,
    now,
  });
  const allowed = canDraft(result);
  const blockers = [...new Set([...(result.blocked ?? []), ...(result.failed ?? [])])];

  const evaluation = await saveEvaluation({
    opportunity_id: opportunity.id,
    applicant_id: applicant.id,
    applicant_type: "individual",
    result: storedResult(result.outcome),
    drafting_allowed: allowed,
    blocker_codes: blockers,
    applicant_facts_snapshot: facts,
    rule_snapshot: result.snapshot.rules,
    evidence_snapshot: rows.map((row) => ({
      rule_id: row.id,
      source_url: row.source_url,
      source_quote: row.source_quote,
      source_hash: row.source_hash,
      source_retrieved_at: row.source_retrieved_at,
      effective_from: row.effective_from,
      effective_until: row.effective_until,
      verification_status: row.verification_status,
    })),
    evaluator_version: result.evaluatorVersion,
  });

  if (!evaluation?.id) throw new Error("eligibility_evaluation_not_saved");
  // The database integrity trigger permits only eligible evaluations to be linked.
  if (allowed) await linkEvaluation(evaluation.id);

  return {
    allowed,
    outcome: result.outcome,
    result,
    evaluationId: evaluation.id,
  };
}
