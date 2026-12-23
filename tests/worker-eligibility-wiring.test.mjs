import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const worker = readFileSync(new URL("../worker/worker.js", import.meta.url), "utf8");

assert.ok(worker.includes('import { evaluateAndRecordApplicationEligibility } from "../src/eligibility/application-gate.js";'));

const draftStart = worker.indexOf("async function openRouterDraft(");
const draftEnd = worker.indexOf("// Persist an AI-drafted letter", draftStart);
assert.ok(draftStart >= 0 && draftEnd > draftStart);
const draftFunction = worker.slice(draftStart, draftEnd);
assert.ok(
  draftFunction.indexOf("evaluateApplicationEligibility(") <
    draftFunction.indexOf('fetch("https://openrouter.ai/api/v1/chat/completions")'),
  "eligibility must be evaluated before contacting the AI provider",
);

const aiCallSites = [...worker.matchAll(/openRouterDraft\(/g)];
assert.equal(aiCallSites.length, 4, "one function declaration plus three call sites");
for (const match of aiCallSites.slice(1)) {
  assert.match(worker.slice(match.index, match.index + 120), /application\)/);
}

const queueStart = worker.indexOf("async function queueApplicationCore(");
const queueEnd = worker.indexOf("async function handleQueue(", queueStart);
assert.ok(queueStart >= 0 && queueEnd > queueStart);
const queueFunction = worker.slice(queueStart, queueEnd);
assert.ok(queueFunction.indexOf("evaluateApplicationEligibility(") >= 0);
assert.ok(
  queueFunction.indexOf("evaluateApplicationEligibility(") <
    queueFunction.indexOf('sbInsert(env, "hb2_outbox"'),
  "eligibility must be checked before an outbox row can be created",
);

const automationStart = worker.indexOf("async function fullAutomationForMatch(");
const automationEnd = worker.indexOf("async function matchOnePair(", automationStart);
const automationFunction = worker.slice(automationStart, automationEnd);
assert.ok(automationFunction.includes('"eligibility_blocked"'));
assert.ok(automationFunction.includes('"eligibility_unavailable"'));

const agentStart = worker.indexOf("async function draftApplicationAgent(");
const agentEnd = worker.indexOf("// --- Follow-up agent", agentStart);
const agentFunction = worker.slice(agentStart, agentEnd);
assert.ok(agentFunction.includes('"eligibility_blocked"'));
assert.ok(agentFunction.includes('"eligibility_unavailable"'));

console.log("all Worker eligibility wiring checks passed");
