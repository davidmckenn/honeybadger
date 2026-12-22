// HONEYBADGER eligibility gate (blueprint section 4).
// Pure, fail-closed evaluator. Intentionally not wired into worker.js yet.

export const EVALUATOR_VERSION = "gate-1";
export const APPLICANT_TYPES = ["individual", "community_group", "ngo", "registered_organisation"];

// A rule: {id, fact, op, value, mandatory, evidence:{sourceUrl, quote, retrievedAt, hash, status}}
const OPS = {
  in: (a, v) => Array.isArray(v) && v.includes(a),
  not_in: (a, v) => Array.isArray(v) && !v.includes(a),
  equals: (a, v) => a === v,
  min: (a, v) => typeof a === "number" && typeof v === "number" ? a >= v : null,
  max: (a, v) => typeof a === "number" && typeof v === "number" ? a <= v : null,
};

function evidenceProblem(e, now, maxAgeDays) {
  if (!e || !e.sourceUrl?.startsWith("https://") || !e.quote?.trim() || !e.hash) return "evidence incomplete";
  if (e.status !== "verified") return "evidence not verified";
  const age = (now - Date.parse(e.retrievedAt)) / 864e5;
  if (!(age >= 0 && age <= maxAgeDays)) return "evidence expired or undated";
  return null;
}

export function evaluateEligibility({ applicant, rules, deadline, now = Date.now(), maxAgeDays = 30 }) {
  const blocked = [], failed = [];
  if (!APPLICANT_TYPES.includes(applicant?.type)) blocked.push("unknown applicant type");
  // Every opportunity must state which applicant types it accepts.
  if (!rules?.some((r) => r.fact === "type" && r.mandatory)) blocked.push("accepted applicant types not established");
  const end = Date.parse(deadline);
  if (Number.isNaN(end)) blocked.push("deadline unknown");
  else if (end < now) failed.push("deadline passed");

  for (const r of rules ?? []) {
    if (r.mandatory === false) continue;
    const bad = evidenceProblem(r.evidence, now, maxAgeDays);
    if (bad) { blocked.push(`${r.id}: ${bad}`); continue; }
    const fact = applicant?.[r.fact];
    if (fact === undefined || fact === null || fact === "") { blocked.push(`${r.id}: applicant information missing`); continue; }
    const ok = OPS[r.op]?.(fact, r.value) ?? null;
    if (ok === null) blocked.push(`${r.id}: rule cannot be evaluated`);
    else if (!ok) failed.push(`${r.id}: requirement not met`);
  }
  const outcome = failed.length ? "INELIGIBLE" : blocked.length ? "BLOCKED" : "ELIGIBLE";
  return {
    outcome,
    failed,
    blocked,
    evaluatedAt: new Date(now).toISOString(),
    evaluatorVersion: EVALUATOR_VERSION,
    snapshot: structuredClone({ applicant, rules, deadline }),
  };
}

export const canDraft = (result) => result?.outcome === "ELIGIBLE";
