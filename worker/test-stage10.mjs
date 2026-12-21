/**
 * HONEYBADGER HB2 Worker — Stage 10 local test harness (agent automation).
 *
 * Mocks PostgREST (filters, ordering, projection, unique violations,
 * missing REVIEW-005 tables, missing outcome columns), the rate-limit
 * and claim RPCs, Brevo and OpenRouter entirely in memory. No network,
 * synthetic data only. Core gate assertions: agents never email an
 * organisation; full-automation queueing goes through the UI gates and
 * the global cap (0) blocks dispatch; follow-up approval sends nothing.
 *
 * Run: node test-stage10.mjs
 */

import { createHash, createHmac, randomUUID } from "node:crypto";
import worker from "./worker.js";

const ENV = {
  SUPABASE_URL: "https://example.supabase.co",
  ADMIN_EMAIL: "admin@example.invalid",
  SUPABASE_SECRET_KEY: "TEST_SUPABASE_SECRET",
  BREVO_API_KEY: "TEST_BREVO_KEY",
  BREVO_SENDER_EMAIL: "sender@example.invalid",
  OPENROUTER_API_KEY: "TEST_OPENROUTER_KEY",
  OPENROUTER_MODEL: "test-model",
  HB_RATE_LIMIT_HMAC_KEY: "TEST_HMAC_KEY",
  HB_TOKEN_ENCRYPTION_KEY: "TEST_TOKEN_ENCRYPTION_KEY",
};

const TABLES = [
  "hb2_applicants", "hb2_login_tokens", "hb2_applicant_sessions",
  "hb2_rate_limits", "hb2_sources", "hb2_opportunities", "hb2_applications",
  "hb2_applicant_documents", "hb2_application_events",
  "hb2_saved_opportunities", "hb2_admin_allowlist", "hb2_admin_sessions",
  "hb2_admin_login_tokens", "hb2_settings", "hb2_audit_logs",
  "hb2_consents", "hb2_outbox", "hb2_jobs", "hb2_memories", "hb2_matches",
  "hb2_notifications", "hb2_follow_ups",
];
const db = Object.fromEntries(TABLES.map((table) => [table, []]));
const missingTables = new Set();
let outcomeColumns = true;
const brevoCalls = [];
const openRouterCalls = [];
const claimCalls = [];
const rateCounts = new Map();

const nowIso = () => new Date().toISOString();
const daysFromNow = (days) =>
  new Date(Date.now() + days * 24 * 60 * 60 * 1000);
const sha256Hex = async (text) =>
  createHash("sha256").update(String(text)).digest("hex");

function applyDefaults(table, row) {
  const out = { ...row };
  if (!["hb2_settings", "hb2_rate_limits", "hb2_saved_opportunities"].includes(table)) {
    out.id = out.id ?? randomUUID();
  }
  out.created_at = out.created_at ?? nowIso();
  out.updated_at = out.updated_at ?? out.created_at;
  if (table === "hb2_applicants") {
    out.is_paused = out.is_paused ?? false;
    out.application_mode = out.application_mode ?? "review_first";
    out.daily_send_limit = out.daily_send_limit ?? 3;
    out.email_verified_at = out.email_verified_at ?? nowIso();
    out.deleted_at = out.deleted_at ?? null;
    out.phone = out.phone ?? null;
    out.country_code = out.country_code ?? null;
    out.ai_consent_at = out.ai_consent_at ?? null;
    out.ai_consent_version = out.ai_consent_version ?? null;
    out.full_automation_authorized_at =
      out.full_automation_authorized_at ?? null;
  }
  if (table === "hb2_opportunities") {
    out.status = out.status ?? "draft";
    out.is_remote = out.is_remote ?? false;
    out.logo_url = out.logo_url ?? null;
    out.application_email = out.application_email ?? null;
    out.application_url = out.application_url ?? null;
    out.deadline_at = out.deadline_at ?? null;
    out.published_at = out.published_at ?? null;
    out.country_code = out.country_code ?? null;
    out.location_text = out.location_text ?? null;
  }
  if (table === "hb2_applications") {
    out.status = out.status ?? "draft";
    out.mode = out.mode ?? "review_first";
    out.approval_status = out.approval_status ?? "pending";
    out.cover_letter_text = out.cover_letter_text ?? "";
    out.application_content = out.application_content ?? {};
    out.outcome = out.outcome ?? null;
    out.outcome_recorded_at = out.outcome_recorded_at ?? null;
    out.sent_at = out.sent_at ?? null;
    out.queued_at = out.queued_at ?? null;
  }
  if (table === "hb2_outbox") {
    out.status = out.status ?? "pending";
    out.attempts = out.attempts ?? 0;
    out.max_attempts = out.max_attempts ?? 5;
    out.next_attempt_at = out.next_attempt_at ?? nowIso();
    out.claimed_at = out.claimed_at ?? null;
    out.sent_at = out.sent_at ?? null;
    out.last_error = out.last_error ?? null;
  }
  if (table === "hb2_jobs") {
    out.status = out.status ?? "queued";
    out.payload = out.payload ?? {};
    out.priority = out.priority ?? 0;
    out.run_after = out.run_after ?? nowIso();
    out.attempts = out.attempts ?? 0;
    out.max_attempts = out.max_attempts ?? 5;
    out.locked_at = out.locked_at ?? null;
    out.locked_by = out.locked_by ?? null;
    out.last_error = out.last_error ?? null;
    out.dedupe_key = out.dedupe_key ?? null;
  }
  if (table === "hb2_notifications") {
    out.read_at = out.read_at ?? null;
    out.emailed_at = out.emailed_at ?? null;
    out.application_id = out.application_id ?? null;
    out.opportunity_id = out.opportunity_id ?? null;
  }
  if (table === "hb2_follow_ups") {
    out.status = out.status ?? "scheduled";
    out.note = out.note ?? null;
    out.draft_text = out.draft_text ?? null;
    out.sent_at = out.sent_at ?? null;
  }
  if (table === "hb2_matches") out.status = out.status ?? "new";
  if (table === "hb2_consents") out.revoked_at = out.revoked_at ?? null;
  if (table === "hb2_sources") {
    out.is_active = out.is_active ?? false;
    out.config = out.config ?? {};
  }
  return out;
}

function uniqueViolation(table, candidate) {
  const rows = db[table];
  switch (table) {
    case "hb2_applicants":
      return rows.some((r) => r.email_normalized === candidate.email_normalized);
    case "hb2_consents":
      return rows.some(
        (r) => r.applicant_id === candidate.applicant_id &&
          r.consent_type === candidate.consent_type && !r.revoked_at &&
          !candidate.revoked_at,
      );
    case "hb2_outbox":
      return rows.some(
        (r) => r.application_id === candidate.application_id ||
          r.idempotency_key === candidate.idempotency_key,
      );
    case "hb2_jobs":
      return candidate.dedupe_key != null && rows.some(
        (r) => r.dedupe_key === candidate.dedupe_key &&
          ["queued", "running"].includes(r.status),
      );
    case "hb2_matches":
      return rows.some(
        (r) => r.applicant_id === candidate.applicant_id &&
          r.opportunity_id === candidate.opportunity_id,
      );
    case "hb2_memories":
      return rows.some(
        (r) => r.owner_type === candidate.owner_type &&
          (r.owner_id ?? null) === (candidate.owner_id ?? null) &&
          r.memory_type === candidate.memory_type && r.key === candidate.key,
      );
    case "hb2_saved_opportunities":
      return rows.some(
        (r) => r.applicant_id === candidate.applicant_id &&
          r.opportunity_id === candidate.opportunity_id,
      );
    case "hb2_settings":
      return rows.some((r) => r.key === candidate.key);
    case "hb2_opportunities":
      return rows.some((r) => r.source_url === candidate.source_url);
    case "hb2_sources":
      return rows.some((r) => r.name === candidate.name);
    default:
      return false;
  }
}

function cellValue(row, column) {
  if (column.includes("->>")) {
    const [base, key] = column.split("->>");
    return row[base] && typeof row[base] === "object" ? row[base][key] : null;
  }
  return row[column];
}

function matchesOne(row, filter) {
  const firstDot = filter.indexOf(".");
  const column = filter.slice(0, firstDot);
  const rest = filter.slice(firstDot + 1);
  const cell = cellValue(row, column);
  if (rest === "not.is.null") return cell !== null && cell !== undefined;
  const secondDot = rest.indexOf(".");
  const op = rest.slice(0, secondDot);
  const operand = rest.slice(secondDot + 1);
  if (op === "eq") return String(cell) === operand;
  if (op === "is" && operand === "null") return cell == null;
  if (op === "gt") return cell != null && String(cell) > operand;
  if (op === "gte") return cell != null && String(cell) >= operand;
  if (op === "lt") return cell != null && String(cell) < operand;
  if (op === "lte") return cell != null && String(cell) <= operand;
  if (op === "in") {
    return operand.replace(/^\(|\)$/g, "").split(",").includes(String(cell));
  }
  if (op === "ilike") {
    if (cell == null) return false;
    const pattern = operand
      .replace(/[.*+?^${}()|[\]\\]/g, (ch) => (ch === "*" ? ".*" : `\\${ch}`));
    return new RegExp(`^${pattern}$`, "i").test(String(cell));
  }
  return false;
}

function splitOrGroup(inner) {
  const parts = [];
  let depth = 0;
  let current = "";
  for (const ch of inner) {
    if (ch === "(") depth += 1;
    if (ch === ")") depth -= 1;
    if (ch === "," && depth === 0) {
      parts.push(current);
      current = "";
    } else current += ch;
  }
  if (current) parts.push(current);
  return parts;
}

function matchesFilters(row, params) {
  for (const [key, value] of params.entries()) {
    if (["select", "limit", "offset", "order"].includes(key)) continue;
    if (key === "or") {
      const inner = value.replace(/^\(|\)$/g, "");
      if (!splitOrGroup(inner).some((part) => matchesOne(row, part))) {
        return false;
      }
    } else if (!matchesOne(row, `${key}.${value}`)) return false;
  }
  return true;
}

function applyOrder(rows, orderParam) {
  if (!orderParam) return rows;
  const keys = orderParam.split(",").map((part) => {
    const [column, direction, nulls] = part.split(".");
    return { column, desc: direction === "desc", nullsLast: nulls === "nullslast" };
  });
  return [...rows].sort((a, b) => {
    for (const { column, desc, nullsLast } of keys) {
      const av = a[column];
      const bv = b[column];
      if (av == null || bv == null) {
        if ((av ?? null) === (bv ?? null)) continue;
        const aNull = av == null;
        if (nullsLast) return aNull ? 1 : -1;
        return aNull ? -1 : 1;
      }
      if (av < bv) return desc ? 1 : -1;
      if (av > bv) return desc ? 1 : 1;
    }
    return 0;
  });
}

function jsonMock(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function project(row, select) {
  if (!select) return { ...row };
  const out = {};
  for (const column of select.split(",").map((c) => c.trim())) {
    out[column] = row[column] ?? null;
  }
  return out;
}

function claimSendSlot(args) {
  claimCalls.push(args);
  const application = db.hb2_applications.find(
    (r) => r.id === args.p_application_id,
  );
  const outbox = db.hb2_outbox.find(
    (r) => r.application_id === args.p_application_id &&
      r.idempotency_key === args.p_idempotency_key,
  );
  if (!application || !outbox) return "not_found";
  const event = (type, details) =>
    db.hb2_application_events.push(applyDefaults("hb2_application_events", {
      application_id: application.id, event_type: type, actor: "system",
      details,
    }));
  if (application.status !== "queued" || outbox.status !== "pending") {
    event("send_blocked", { reason: "not_queued" });
    return "not_queued";
  }
  const capRow = db.hb2_settings.find((r) => r.key === "global_daily_send_cap");
  const cap = capRow ? Number(capRow.value) : 0;
  if (!(cap > 0)) {
    event("send_blocked", { reason: "global_cap_zero" });
    return "global_cap_zero";
  }
  const applicant = db.hb2_applicants.find((r) => r.id === application.applicant_id);
  if (application.mode === "full_automation") {
    const midnight = new Date();
    midnight.setUTCHours(0, 0, 0, 0);
    const ownIds = new Set(
      db.hb2_applications
        .filter((r) => r.applicant_id === applicant.id && r.mode === "full_automation")
        .map((r) => r.id),
    );
    const claimedToday = db.hb2_outbox.filter(
      (r) => ownIds.has(r.application_id) &&
        ["sending", "sent"].includes(r.status) &&
        r.claimed_at && r.claimed_at >= midnight.toISOString(),
    ).length;
    if (claimedToday >= applicant.daily_send_limit) {
      event("send_blocked", { reason: "daily_limit_reached" });
      return "daily_limit_reached";
    }
  }
  outbox.status = "sending";
  outbox.attempts += 1;
  outbox.claimed_at = nowIso();
  application.status = "sending";
  event("send_claimed", { attempt: outbox.attempts });
  return "claimed";
}

globalThis.fetch = async (input, init = {}) => {
  const url = new URL(String(input && input.url ? input.url : input));
  const method = (init.method ?? "GET").toUpperCase();
  if (url.hostname === "api.brevo.com") {
    brevoCalls.push(JSON.parse(init.body));
    return jsonMock({ messageId: `mock-${brevoCalls.length}` }, 201);
  }
  if (url.hostname === "openrouter.ai") {
    const payload = JSON.parse(init.body);
    openRouterCalls.push(payload);
    const prompt = payload.messages.map((m) => m.content).join("\n");
    const content = prompt.includes("follow-up")
      ? "Dear team,\n\nAI follow-up draft marker.\n\nKind regards"
      : "Dear team,\n\nAI drafted letter marker. I would welcome the chance to contribute.\n\nKind regards";
    return jsonMock({ choices: [{ message: { content } }] });
  }
  if (url.hostname !== "example.supabase.co") {
    throw new Error(`unexpected fetch: ${url.href}`);
  }
  const path = url.pathname.replace(/^\/rest\/v1\//, "");
  if (path.startsWith("rpc/")) {
    const fn = path.slice(4);
    const args = init.body ? JSON.parse(init.body) : {};
    if (fn === "hb2_increment_rate_limit") {
      const key = `${args.p_scope}:${args.p_key_hash}:${args.p_window_start}`;
      const count = (rateCounts.get(key) ?? 0) + 1;
      rateCounts.set(key, count);
      return jsonMock(count);
    }
    if (fn === "hb2_claim_send_slot") return jsonMock(claimSendSlot(args));
    if (fn === "hb2_cleanup_expired_artifacts") return jsonMock(0);
    return jsonMock({ code: "PGRST202" }, 404);
  }
  const table = path.split("/")[0];
  if (!(table in db) || missingTables.has(table)) {
    return jsonMock({ code: "PGRST205" }, 404);
  }
  const params = url.searchParams;
  const select = params.get("select") ?? "";
  if (
    table === "hb2_applications" && !outcomeColumns &&
    (select.includes("outcome") ||
      (init.body && String(init.body).includes('"outcome"')))
  ) {
    return jsonMock({ code: "42703" }, 400);
  }
  if (method === "GET") {
    let rows = db[table].filter((row) => matchesFilters(row, params));
    rows = applyOrder(rows, params.get("order"));
    const offset = Number(params.get("offset") ?? 0);
    const limit = params.get("limit") ? Number(params.get("limit")) : rows.length;
    rows = rows.slice(offset, offset + limit);
    return jsonMock(rows.map((row) => project(row, select)));
  }
  if (method === "POST") {
    const incoming = JSON.parse(init.body);
    const list = Array.isArray(incoming) ? incoming : [incoming];
    const inserted = [];
    for (const raw of list) {
      const row = applyDefaults(table, raw);
      if (uniqueViolation(table, row)) {
        return jsonMock({ code: "23505" }, 409);
      }
      db[table].push(row);
      inserted.push(row);
    }
    return jsonMock(inserted.map((row) => project(row, select || null)), 201);
  }
  if (method === "PATCH") {
    const patch = JSON.parse(init.body);
    const changed = [];
    for (const row of db[table]) {
      if (matchesFilters(row, params)) {
        Object.assign(row, patch);
        changed.push(row);
      }
    }
    const prefer = init.headers?.Prefer ?? init.headers?.prefer ?? "";
    return jsonMock(
      prefer.includes("return=representation")
        ? changed.map((row) => project(row, select || null))
        : [],
    );
  }
  if (method === "DELETE") {
    db[table] = db[table].filter((row) => !matchesFilters(row, params));
    return jsonMock([]);
  }
  return jsonMock({ code: "PGRST202" }, 404);
};

// --- Harness helpers ---------------------------------------------------------

const results = [];
function check(name, condition, extra = "") {
  results.push({ name, pass: Boolean(condition) });
  console.log(`${condition ? "PASS" : "FAIL"}  ${name}${extra ? ` — ${extra}` : ""}`);
}

async function call(path, options = {}) {
  const pending = [];
  const ctx = { waitUntil: (promise) => pending.push(promise) };
  const headers = { Origin: "https://honeybadger.test", ...(options.headers ?? {}) };
  let body;
  if (options.form) {
    body = new URLSearchParams(options.form);
    headers["Content-Type"] = "application/x-www-form-urlencoded";
  } else if (options.json !== undefined) {
    body = JSON.stringify(options.json);
    headers["Content-Type"] = "application/json";
  }
  const request = new Request(`https://honeybadger.test${path}`, {
    method: options.method ?? (options.form || options.json !== undefined ? "POST" : "GET"),
    headers,
    body,
    redirect: "manual",
  });
  const response = await worker.fetch(request, options.env ?? { ...ENV }, ctx);
  await Promise.allSettled(pending);
  return { response, text: await response.text() };
}

async function cron(expression, env = { ...ENV }) {
  const pending = [];
  await worker.scheduled(
    { cron: expression, scheduledTime: Date.now() },
    env,
    { waitUntil: (promise) => pending.push(promise) },
  );
  await Promise.allSettled(pending);
}

function reset() {
  for (const table of TABLES) db[table] = [];
  missingTables.clear();
  outcomeColumns = true;
  brevoCalls.length = 0;
  openRouterCalls.length = 0;
  claimCalls.length = 0;
  rateCounts.clear();
  db.hb2_settings.push({
    key: "global_daily_send_cap", value: 0, created_at: nowIso(),
    updated_at: nowIso(),
  });
  db.hb2_sources.push(applyDefaults("hb2_sources", {
    id: randomUUID(), name: "Synthetic source", source_type: "manual",
    is_active: true, terms_reviewed_at: nowIso(), robots_reviewed_at: nowIso(),
  }));
}
const sourceId = () => db.hb2_sources[0].id;
const setCap = (value) => {
  db.hb2_settings.find((r) => r.key === "global_daily_send_cap").value = value;
};

let applicantCounter = 0;
function seedApplicant(overrides = {}) {
  applicantCounter += 1;
  const applicant = applyDefaults("hb2_applicants", {
    id: randomUUID(),
    email_normalized: `applicant${applicantCounter}@example.invalid`,
    full_name: `Synthetic Applicant ${applicantCounter}`,
    country_code: "SL",
    phone: "+232 76 000000",
    ai_consent_at: nowIso(),
    ai_consent_version: "2026-12-13.1",
    ...overrides,
  });
  db.hb2_applicants.push(applicant);
  return applicant;
}
function grantConsents(applicant, types) {
  for (const type of types) {
    db.hb2_consents.push(applyDefaults("hb2_consents", {
      applicant_id: applicant.id, consent_type: type,
      consent_version: "2026-12-13.1",
    }));
  }
}
async function authFor(applicant) {
  const rawToken = `token-${randomUUID()}`;
  const sessionHash = await sha256Hex(rawToken);
  db.hb2_applicant_sessions.push(applyDefaults("hb2_applicant_sessions", {
    applicant_id: applicant.id, session_hash: sessionHash,
    expires_at: daysFromNow(30).toISOString(), revoked_at: null,
    last_seen_at: nowIso(),
  }));
  const csrf = createHmac("sha256", ENV.HB_TOKEN_ENCRYPTION_KEY)
    .update(`csrf:${sessionHash}`).digest("hex");
  return { headers: { Cookie: `hb_session=${rawToken}` }, csrf };
}
function seedOpportunity(overrides = {}) {
  const opportunity = applyDefaults("hb2_opportunities", {
    id: randomUUID(),
    source_id: sourceId(),
    title: "Synthetic Scholarship Award",
    organization: "Synthetic Relief Org",
    category: "scholarship",
    country_code: "SL",
    location_text: "Freetown",
    source_url: `https://example.invalid/scholarships/${randomUUID()}`,
    application_email: "awards@synthetic.example.invalid",
    rewritten_summary: "A synthetic scholarship award for eligible applicants in Sierra Leone.",
    deadline_at: daysFromNow(30).toISOString(),
    status: "published",
    published_at: nowIso(),
    ...overrides,
  });
  db.hb2_opportunities.push(opportunity);
  return opportunity;
}
function seedJob(jobType, payload = {}, overrides = {}) {
  const job = applyDefaults("hb2_jobs", {
    job_type: jobType, payload, ...overrides,
  });
  db.hb2_jobs.push(job);
  return job;
}
async function contentHashFor(recipient, subject, body) {
  const bodyHash = await sha256Hex(body);
  return sha256Hex(
    ["hb2-content-v1", `recipient:${recipient}`, `subject:${subject}`,
     `body-sha256:${bodyHash}`, "attachments:"].join("\n"),
  );
}
const referenceFor = (id) =>
  `HB-${id.replaceAll("-", "").slice(0, 12).toUpperCase()}`;

// --- Health + webhook disabled ------------------------------------------------

reset();
let r = await call("/health");
check("health: stage 71", r.text.includes('"stage":71'));
r = await call("/webhooks/email-inbound", { json: { from: "a@b.example", subject: "x", text: "y" } });
check("inbound: 404 while secret binding unset", r.response.status === 404);

// --- Registration hook + enqueue dedupe ---------------------------------------

reset();
r = await call("/register", {
  form: {
    full_name: "New Synthetic", email: "new@example.invalid", password: "Synthetic-Password-53", confirm_password: "Synthetic-Password-53",
    country_code: "SL", consent_ai_processing: "yes",
    consent_opportunity_matching: "yes",
  },
});
check("register: signed in at once (Stage 53 password)", r.response.status === 303);
const registered = db.hb2_applicants.find((a) => a.email_normalized === "new@example.invalid");
check("hook: applicant_registered enqueues match_applicant",
  db.hb2_jobs.some((j) => j.job_type === "match_applicant" &&
    j.payload.applicant_id === registered.id && j.status === "queued"));
await cron("*/1 * * * *");
check("job: match_applicant processed to done",
  db.hb2_jobs.every((j) => j.status === "done") &&
  db.hb2_audit_logs.some((a) => a.action === "job_done"));

const settingsApplicant = seedApplicant();
grantConsents(settingsApplicant, ["ai_processing", "opportunity_matching"]);
const settingsAuth = await authFor(settingsApplicant);
for (let i = 0; i < 2; i += 1) {
  await call("/settings", {
    headers: settingsAuth.headers,
    form: {
      csrf_token: settingsAuth.csrf, application_mode: "review_first",
      daily_send_limit: "3",
    },
  });
}
check("enqueue: dedupe key collapses repeat profile_updated hooks",
  db.hb2_jobs.filter((j) => j.job_type === "match_applicant" &&
    j.payload.applicant_id === settingsApplicant.id &&
    j.status === "queued").length === 1);

// --- Matching: review-first -----------------------------------------------------

reset();
const matcher = seedApplicant();
grantConsents(matcher, ["ai_processing", "opportunity_matching"]);
db.hb2_memories.push(applyDefaults("hb2_memories", {
  owner_type: "applicant", owner_id: matcher.id, memory_type: "preference",
  key: "categories", value: { categories: ["scholarship"] }, confidence: 1,
  source: "explicit",
}));
const goodOpp = seedOpportunity();
const weakOpp = seedOpportunity({
  title: "Distant Grant", organization: "Far Org", category: "grant",
  country_code: "FR", deadline_at: daysFromNow(2).toISOString(),
});
seedJob("match_applicant", { applicant_id: matcher.id });
await cron("*/1 * * * *");
const match = db.hb2_matches.find((m) => m.opportunity_id === goodOpp.id);
check("matching: score >= threshold stored with reasons",
  match && match.score === 70 && match.reasons.includes("category_preference") &&
  match.reasons.includes("country_match") && match.reasons.includes("deadline_runway"),
  match ? `score ${match.score}` : "no match");
check("matching: below-threshold opportunity not stored",
  !db.hb2_matches.some((m) => m.opportunity_id === weakOpp.id));
check("matching: in-app notification, no email",
  db.hb2_notifications.some((n) => n.kind === "match_found" &&
    n.applicant_id === matcher.id) && brevoCalls.length === 0);
check("matching: review-first creates no draft/application",
  db.hb2_applications.length === 0 && db.hb2_outbox.length === 0);

const matcherAuth = await authFor(matcher);
r = await call("/", { headers: matcherAuth.headers });
check("ui: home shows Matched for you with score and reasons",
  r.text.includes("Matched for you") && r.text.includes("Match 70/100") &&
  r.text.includes("Category you prefer"));
check("ui: unread badge in nav", r.text.includes("nav-badge"));
r = await call(`/matches/${match.id}/dismiss`, {
  headers: matcherAuth.headers, form: { csrf_token: matcherAuth.csrf },
});
check("ui: dismiss match", r.response.status === 303 && match.status === "dismissed");
seedJob("match_applicant", { applicant_id: matcher.id });
await cron("*/1 * * * *");
check("matching: dismissed match never resurrected",
  match.status === "dismissed" &&
  db.hb2_notifications.filter((n) => n.kind === "match_found").length === 1);

// Organisation memory boost at minimum sample.
const orgApplicant = seedApplicant();
grantConsents(orgApplicant, ["ai_processing", "opportunity_matching"]);
const savedJob = seedOpportunity({
  title: "Saved Job Elsewhere", country_code: "FR",
  organization: "Other Org",
});
db.hb2_saved_opportunities.push({
  applicant_id: orgApplicant.id, opportunity_id: savedJob.id,
  created_at: nowIso(),
});
const responsiveOpp = seedOpportunity({
  title: "Responsive Org Role", organization: "Responsive Org",
  deadline_at: daysFromNow(5).toISOString(),
});
const orgKey = `org:${(await sha256Hex("responsive org")).slice(0, 32)}`;
db.hb2_memories.push(applyDefaults("hb2_memories", {
  owner_type: "organization", owner_id: null, memory_type: "pattern",
  key: orgKey,
  value: { organization: "Responsive Org", sample: 3, responses: 3, response_rate: 1 },
  confidence: 0.3, source: "inferred",
}));
seedJob("match_applicant", { applicant_id: orgApplicant.id });
await cron("*/1 * * * *");
const orgMatch = db.hb2_matches.find(
  (m) => m.applicant_id === orgApplicant.id && m.opportunity_id === responsiveOpp.id,
);
check("matching: organisation memory boost only at min sample",
  orgMatch && orgMatch.score === 50 &&
  orgMatch.reasons.includes("organisation_responsive"),
  orgMatch ? `score ${orgMatch.score}` : "no match");

// --- Full automation: queue through gates, cap 0 blocks -------------------------

reset();
const fullAuto = seedApplicant({
  application_mode: "full_automation",
  full_automation_authorized_at: nowIso(), daily_send_limit: 3,
});
grantConsents(fullAuto, ["ai_processing", "opportunity_matching", "full_automation"]);
db.hb2_memories.push(applyDefaults("hb2_memories", {
  owner_type: "applicant", owner_id: fullAuto.id, memory_type: "preference",
  key: "categories", value: { categories: ["scholarship"] }, confidence: 1,
  source: "explicit",
}));
const fullOpp = seedOpportunity();
seedJob("match_applicant", { applicant_id: fullAuto.id });
await cron("*/1 * * * *");
const fullApp = db.hb2_applications.find((a) => a.applicant_id === fullAuto.id);
const fullOutbox = db.hb2_outbox.find((o) => o.application_id === fullApp?.id);
check("full-auto: match drafts (AI, consent) and queues via core gates",
  fullApp && fullApp.status === "queued" && fullOutbox &&
  fullOutbox.status === "pending" &&
  fullApp.cover_letter_text.includes("AI drafted letter marker"));
check("full-auto: reference footer in queued body, subject unchanged",
  fullOutbox.body_text.endsWith(
    `\n\n—\nReference: ${referenceFor(fullApp.id)} (please keep this reference in your reply)`,
  ) && !fullOutbox.subject.includes("HB-") &&
  fullOutbox.content_snapshot.reference === referenceFor(fullApp.id));
check("full-auto: match marked applied",
  db.hb2_matches.some((m) => m.applicant_id === fullAuto.id && m.status === "applied"));
check("cap 0: dispatch claims nothing and Brevo is never called",
  brevoCalls.length === 0 && claimCalls.length === 0 &&
  fullOutbox.status === "pending");
await cron("*/1 * * * *");
check("cap 0: second tick still pending, still no Brevo/claim",
  brevoCalls.length === 0 && claimCalls.length === 0 &&
  fullOutbox.status === "pending");

// Daily limit respected before queueing.
const limited = seedApplicant({
  application_mode: "full_automation",
  full_automation_authorized_at: nowIso(), daily_send_limit: 1,
});
grantConsents(limited, ["ai_processing", "opportunity_matching", "full_automation"]);
db.hb2_memories.push(applyDefaults("hb2_memories", {
  owner_type: "applicant", owner_id: limited.id, memory_type: "preference",
  key: "categories", value: { categories: ["scholarship"] }, confidence: 1,
  source: "explicit",
}));
const priorOpp = seedOpportunity({ title: "Prior Role" });
const priorApp = applyDefaults("hb2_applications", {
  applicant_id: limited.id, opportunity_id: priorOpp.id,
  mode: "full_automation", status: "sent", sent_at: nowIso(),
  approval_status: "not_required",
});
db.hb2_applications.push(priorApp);
db.hb2_outbox.push(applyDefaults("hb2_outbox", {
  application_id: priorApp.id, idempotency_key: `hb2-${priorApp.id}`,
  recipient_email: "jobs@synthetic.example.invalid", subject: "Prior",
  body_text: "Prior letter", status: "sent", claimed_at: nowIso(),
  sent_at: nowIso(),
}));
const limitedOpp = seedOpportunity({ title: "Limited Role" });
seedJob("match_applicant", { applicant_id: limited.id });
await cron("*/1 * * * *");
check("full-auto: daily limit blocks queueing a second application",
  !db.hb2_outbox.some((o) => {
    const app = db.hb2_applications.find((a) => a.id === o.application_id);
    return app && app.applicant_id === limited.id &&
      app.opportunity_id === limitedOpp.id;
  }) && db.hb2_audit_logs.some((a) => a.action === "agent_queue_blocked" &&
    a.details.reason === "daily_limit_reached") && brevoCalls.length === 0);

// Full-automation mode without consent: match only.
const unconsented = seedApplicant({
  application_mode: "full_automation",
  full_automation_authorized_at: nowIso(),
});
grantConsents(unconsented, ["ai_processing", "opportunity_matching"]);
db.hb2_memories.push(applyDefaults("hb2_memories", {
  owner_type: "applicant", owner_id: unconsented.id,
  memory_type: "preference", key: "categories",
  value: { categories: ["scholarship"] }, confidence: 1, source: "explicit",
}));
seedJob("match_applicant", { applicant_id: unconsented.id });
await cron("*/1 * * * *");
check("full-auto: missing full_automation consent means match only",
  db.hb2_matches.some((m) => m.applicant_id === unconsented.id) &&
  !db.hb2_applications.some((a) => a.applicant_id === unconsented.id));

// --- Job runtime: claim, stale lock, backoff, dead-letter -----------------------

reset();
const jobApplicant = seedApplicant();
const unknownJob = seedJob("not_a_real_type", {});
const failingJob = seedJob("follow_up_check", { follow_up_id: randomUUID() });
const dyingJob = seedJob("follow_up_check", { follow_up_id: randomUUID() },
  { attempts: 4, max_attempts: 5 });
const staleJob = seedJob("memory_update", { applicant_id: jobApplicant.id },
  { status: "running", locked_at: daysFromNow(-1).toISOString(), locked_by: "dead-worker" });
const freshJob = seedJob("memory_update", { applicant_id: jobApplicant.id },
  { status: "running", locked_at: nowIso(), locked_by: "live-worker" });
const before = Date.now();
await cron("*/1 * * * *");
check("jobs: unknown type dead-letters", unknownJob.status === "dead" &&
  unknownJob.last_error === "unknown_job_type");
check("jobs: permanent failure dead-letters at once (Stage 45)",
  failingJob.status === "dead" && failingJob.attempts === 1 &&
  failingJob.last_error === "follow_up_not_found");
check("jobs: dead after max_attempts", dyingJob.status === "dead" &&
  dyingJob.attempts === 5 &&
  db.hb2_audit_logs.some((a) => a.action === "job_dead"));
check("jobs: stale lock (>10m) reclaimed and completed",
  staleJob.status === "done" && staleJob.locked_by === null);
check("jobs: fresh lock untouched", freshJob.status === "running" &&
  freshJob.locked_by === "live-worker");

// Drafting + discovery handlers.
const draftApplicant = seedApplicant();
grantConsents(draftApplicant, ["ai_processing"]);
const draftOpp = seedOpportunity();
seedJob("draft_application", {
  applicant_id: draftApplicant.id, opportunity_id: draftOpp.id,
});
seedJob("discovery_run", {});
await cron("*/1 * * * *");
const drafted = db.hb2_applications.find((a) => a.applicant_id === draftApplicant.id);
check("drafting agent: AI draft created, never queued",
  drafted && drafted.status === "draft" &&
  drafted.cover_letter_text.includes("AI drafted letter marker") &&
  db.hb2_outbox.length === 0 && brevoCalls.length === 0);
check("discovery agent: job wraps Stage 8 run and completes",
  db.hb2_jobs.find((j) => j.job_type === "discovery_run").status === "done");
const noConsentApplicant = seedApplicant({ ai_consent_at: null, ai_consent_version: null });
seedJob("draft_application", {
  applicant_id: noConsentApplicant.id, opportunity_id: draftOpp.id,
});
await cron("*/1 * * * *");
check("drafting agent: no ai_processing consent, no draft",
  !db.hb2_applications.some((a) => a.applicant_id === noConsentApplicant.id));

// --- Application sent hooks, follow-ups, outcome, memory ------------------------

reset();
setCap(5);
const sender = seedApplicant();
grantConsents(sender, ["ai_processing", "opportunity_matching"]);
const senderAuth = await authFor(sender);
const sendOpp = seedOpportunity();
const letter = "Dear team,\n\nMy approved letter.\n\nKind regards";
const subject = `Application for ${sendOpp.title}`;
const hash = await contentHashFor(sendOpp.application_email, subject, letter);
const sendApp = applyDefaults("hb2_applications", {
  applicant_id: sender.id, opportunity_id: sendOpp.id, status: "queued",
  cover_letter_text: letter,
  application_content: {
    version: 1, recipient_email: sendOpp.application_email, subject,
    attachment_document_ids: [], ai_drafted: false,
    application_method: "email",
  },
  content_hash: hash, approval_status: "approved", approved_at: nowIso(),
  approved_content_hash: hash, queued_at: nowIso(),
});
db.hb2_applications.push(sendApp);
const queuedBody =
  letter + `\n\n—\nReference: ${referenceFor(sendApp.id)} (please keep this reference in your reply)`;
db.hb2_outbox.push(applyDefaults("hb2_outbox", {
  application_id: sendApp.id, idempotency_key: `hb2-${sendApp.id}`,
  recipient_email: sendOpp.application_email, subject, body_text: queuedBody,
  body_html: "<p>letter</p>",
  content_snapshot: {
    version: 1, application_id: sendApp.id, opportunity_id: sendOpp.id,
    mode: "review_first",
    approval: { status: "approved", approved_at: sendApp.approved_at, approved_content_hash: hash },
    recipient: sendOpp.application_email, subject, content_hash: hash,
    reference: referenceFor(sendApp.id),
    body_text_sha256: await sha256Hex(queuedBody),
    body_html_sha256: await sha256Hex("<p>letter</p>"),
    attachments: [], queued_at: nowIso(),
  },
}));
await cron("*/1 * * * *");
check("dispatch: sent with reference footer intact",
  sendApp.status === "sent" &&
  brevoCalls.some((c) => c.textContent === queuedBody));
const followUps = db.hb2_follow_ups.filter((f) => f.application_id === sendApp.id);
check("hook: application_sent schedules day 3/7/14 follow-ups",
  followUps.length === 3 &&
  followUps.filter((f) => f.kind === "check_in").length === 2 &&
  followUps.some((f) => f.kind === "outcome_ask") &&
  followUps.every((f) => f.status === "scheduled"));
check("hook: application_sent notification + memory/outcome jobs",
  db.hb2_notifications.some((n) => n.kind === "application_update" &&
    n.title === "Application sent") &&
  db.hb2_jobs.some((j) => j.job_type === "memory_update") &&
  db.hb2_jobs.some((j) => j.job_type === "outcome_check" &&
    Date.parse(j.run_after) > Date.now() + 13 * 24 * 60 * 60 * 1000));
await cron("*/1 * * * *");
check("memory agent: applied categories remembered (inferred)",
  db.hb2_memories.some((m) => m.owner_id === sender.id &&
    m.key === "applied_categories" && m.value.counts.scholarship === 1 &&
    m.source === "inferred"));

// Follow-up due with AI draft (consent present).
const firstFollowUp = followUps.sort((a, b) => a.due_at.localeCompare(b.due_at))[0];
firstFollowUp.due_at = daysFromNow(-1).toISOString();
seedJob("follow_up_check", { follow_up_id: firstFollowUp.id, application_id: sendApp.id });
const brevoBeforeFollowUp = brevoCalls.length;
await cron("*/1 * * * *");
check("follow-up agent: due + AI draft + notification, never sent",
  firstFollowUp.status === "due" &&
  firstFollowUp.draft_text.includes("AI follow-up draft marker") &&
  db.hb2_notifications.some((n) => n.kind === "follow_up_due") &&
  brevoCalls.length === brevoBeforeFollowUp && !firstFollowUp.sent_at);

r = await call(`/applications/${sendApp.id}`, { headers: senderAuth.headers });
check("ui: application detail shows follow-up timeline + outcome form",
  r.text.includes("Follow-ups") && r.text.includes("Approve and send") &&
  r.text.includes("Outcome") && r.text.includes("Record outcome"));

r = await call(
  `/applications/${sendApp.id}/follow-ups/${firstFollowUp.id}/save`,
  { headers: senderAuth.headers,
    form: { csrf_token: senderAuth.csrf, draft_text: "Edited follow-up draft." } },
);
check("ui: follow-up draft editable",
  r.response.status === 303 && firstFollowUp.draft_text === "Edited follow-up draft.");
r = await call(
  `/applications/${sendApp.id}/follow-ups/${firstFollowUp.id}/approve-send`,
  { headers: senderAuth.headers, form: { csrf_token: senderAuth.csrf } },
);
check("follow-up approve: approval recorded, nothing sent",
  r.response.status === 303 &&
  db.hb2_audit_logs.some((a) => a.action === "follow_up_approved") &&
  db.hb2_jobs.some((j) => j.payload.action === "send_approved" &&
    j.status === "queued") &&
  brevoCalls.length === brevoBeforeFollowUp);
await cron("*/1 * * * *");
const sendJob = db.hb2_jobs.find((j) => j.payload.action === "send_approved");
check("follow-up send job: fails closed pending REVIEW-005 outbox change",
  sendJob.status === "dead" && sendJob.attempts === 1 &&
  sendJob.last_error === "outbox_unique_pending_review005" &&
  firstFollowUp.status === "due" && !firstFollowUp.sent_at &&
  brevoCalls.length === brevoBeforeFollowUp &&
  db.hb2_audit_logs.some((a) => a.action === "follow_up_send_blocked"));

// Template fallback without AI consent.
const templateApplicant = seedApplicant({ ai_consent_at: null, ai_consent_version: null });
const templateApp = applyDefaults("hb2_applications", {
  applicant_id: templateApplicant.id, opportunity_id: sendOpp.id,
  status: "sent", sent_at: daysFromNow(-3).toISOString(),
});
db.hb2_applications.push(templateApp);
const templateFollowUp = applyDefaults("hb2_follow_ups", {
  application_id: templateApp.id, kind: "check_in", status: "scheduled",
  due_at: daysFromNow(-1).toISOString(),
});
db.hb2_follow_ups.push(templateFollowUp);
seedJob("follow_up_check", { follow_up_id: templateFollowUp.id });
await cron("*/1 * * * *");
check("follow-up agent: template draft without AI consent",
  templateFollowUp.status === "due" &&
  templateFollowUp.draft_text.includes("Dear Synthetic Relief Org team"));

// Outcome recording + memory transparency.
r = await call(`/applications/${sendApp.id}/outcome`, {
  headers: senderAuth.headers,
  form: { csrf_token: senderAuth.csrf, outcome: "interview" },
});
check("outcome: recorded on application",
  r.response.status === 303 && sendApp.outcome === "interview" &&
  Boolean(sendApp.outcome_recorded_at) &&
  db.hb2_application_events.some((e) => e.event_type === "outcome_recorded"));
await cron("*/1 * * * *");
check("memory agent: last outcome explicit + organisation pattern aggregate",
  db.hb2_memories.some((m) => m.owner_id === sender.id &&
    m.key === "last_outcome" && m.source === "explicit" &&
    m.value.outcome === "interview") &&
  db.hb2_memories.some((m) => m.owner_type === "organization" &&
    m.value.organization === "Synthetic Relief Org" &&
    m.value.sample >= 1 && m.value.responses >= 1));
r = await call("/settings", { headers: senderAuth.headers });
check("ui: settings lists what HONEYBADGER remembers, labelled",
  r.text.includes("What HONEYBADGER remembers") &&
  r.text.includes("Inferred") && r.text.includes("You told HONEYBADGER") &&
  r.text.includes("Delete this memory"));
const deletable = db.hb2_memories.find(
  (m) => m.owner_id === sender.id && m.key === "applied_categories",
);
r = await call(`/settings/memories/${deletable.id}/delete`, {
  headers: senderAuth.headers, form: { csrf_token: senderAuth.csrf },
});
check("ui: per-item memory delete (CSRF POST)",
  r.response.status === 303 &&
  !db.hb2_memories.some((m) => m.id === deletable.id));

// --- Daily scan: deadlines, outcomes, digest ------------------------------------

reset();
const scanner = seedApplicant();
grantConsents(scanner, ["ai_processing", "opportunity_matching"]);
const deadlineDate = (days) => {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + days);
  date.setUTCHours(12, 0, 0, 0);
  return date.toISOString();
};
const savedOpp = seedOpportunity({
  title: "Closing In A Week", deadline_at: deadlineDate(7),
});
db.hb2_saved_opportunities.push({
  applicant_id: scanner.id, opportunity_id: savedOpp.id, created_at: nowIso(),
});
const draftDeadlineOpp = seedOpportunity({
  title: "Draft Closing Soon", deadline_at: deadlineDate(3),
});
db.hb2_applications.push(applyDefaults("hb2_applications", {
  applicant_id: scanner.id, opportunity_id: draftDeadlineOpp.id,
  status: "draft",
}));
const oldSentApp = applyDefaults("hb2_applications", {
  applicant_id: scanner.id, opportunity_id: savedOpp.id, status: "sent",
  sent_at: daysFromNow(-20).toISOString(),
});
db.hb2_applications.push(oldSentApp);
await cron("0 6 * * *");
check("daily scan: 7/3-day deadline reminders for saved + draft",
  db.hb2_notifications.filter((n) => n.kind === "deadline_reminder").length === 2);
check("daily scan: outcome check for old sent application",
  db.hb2_notifications.some((n) => n.kind === "outcome_check" &&
    n.application_id === oldSentApp.id));
check("daily scan: matching digest job enqueued, no email",
  db.hb2_jobs.some((j) => j.job_type === "match_applicant" &&
    j.payload.applicant_id === scanner.id) && brevoCalls.length === 0);
await cron("0 6 * * *");
check("daily scan: deadline reminders deduped per window",
  db.hb2_notifications.filter((n) => n.kind === "deadline_reminder").length === 2);

// --- Notifications UI --------------------------------------------------------------

const scannerAuth = await authFor(scanner);
r = await call("/notifications", { headers: scannerAuth.headers });
check("ui: notifications page lists reminders with mark-read",
  r.response.status === 200 && r.text.includes("Closing In A Week") &&
  r.text.includes("Mark all read"));
const unread = db.hb2_notifications.find((n) => !n.read_at);
r = await call(`/notifications/${unread.id}/read`, {
  headers: scannerAuth.headers, form: { csrf_token: scannerAuth.csrf },
});
check("ui: mark one notification read", r.response.status === 303 && Boolean(unread.read_at));
r = await call("/notifications/read-all", {
  headers: scannerAuth.headers, form: { csrf_token: scannerAuth.csrf },
});
check("ui: mark all read",
  r.response.status === 303 &&
  db.hb2_notifications.every((n) => n.read_at));

// --- Admin publish hook ---------------------------------------------------------------

reset();
const publishApplicant = seedApplicant();
grantConsents(publishApplicant, ["ai_processing", "opportunity_matching"]);
db.hb2_memories.push(applyDefaults("hb2_memories", {
  owner_type: "applicant", owner_id: publishApplicant.id,
  memory_type: "preference", key: "categories",
  value: { categories: ["scholarship"] }, confidence: 1, source: "explicit",
}));
const draftToPublish = seedOpportunity({ status: "draft", published_at: null });
const admin = applyDefaults("hb2_admin_allowlist", {
  email_normalized: "admin@example.invalid", is_active: true,
});
db.hb2_admin_allowlist.push(admin);
const adminToken = `admin-token-${randomUUID()}`;
const adminSessionHash = await sha256Hex(adminToken);
db.hb2_admin_sessions.push(applyDefaults("hb2_admin_sessions", {
  admin_id: admin.id, session_hash: adminSessionHash,
  expires_at: daysFromNow(1).toISOString(), revoked_at: null,
}));
const adminCsrf = createHmac("sha256", ENV.HB_TOKEN_ENCRYPTION_KEY)
  .update(`admin-csrf:${adminSessionHash}`).digest("hex");
r = await call(`/admin/opportunities/${draftToPublish.id}/publish`, {
  headers: { Cookie: `hb_admin_session=${adminToken}` },
  form: { csrf_token: adminCsrf },
});
check("hook: admin publish enqueues match_opportunity",
  draftToPublish.status === "published" &&
  db.hb2_jobs.some((j) => j.job_type === "match_opportunity" &&
    j.payload.opportunity_id === draftToPublish.id));
await cron("*/1 * * * *");
check("matching: match_opportunity agent matches consented applicants",
  db.hb2_matches.some((m) => m.applicant_id === publishApplicant.id &&
    m.opportunity_id === draftToPublish.id));

// --- Inbound email webhook -------------------------------------------------------------

reset();
const inboundApplicant = seedApplicant();
const inboundOpp = seedOpportunity();
const inboundApp = applyDefaults("hb2_applications", {
  applicant_id: inboundApplicant.id, opportunity_id: inboundOpp.id,
  status: "sent", sent_at: nowIso(),
});
db.hb2_applications.push(inboundApp);
const inboundEnv = { ...ENV, INBOUND_EMAIL_SECRET: "test-inbound-secret" };
r = await call("/webhooks/email-inbound", {
  env: inboundEnv, headers: { "x-hb-inbound-secret": "wrong" },
  json: { from: "hr@org.example", subject: "Re: application", text: "hello" },
});
check("inbound: wrong secret rejected", r.response.status === 401);
const brevoBeforeInbound = brevoCalls.length;
r = await call("/webhooks/email-inbound", {
  env: inboundEnv, headers: { "x-hb-inbound-secret": "test-inbound-secret" },
  json: {
    items: [{
      From: { Address: "hr@synthetic.example.invalid" },
      Subject: `Re: your application ${referenceFor(inboundApp.id)}`,
      RawTextBody: "SECRET BODY MARKER thank you for applying",
    }],
  },
});
check("inbound: Brevo shape + reference matched",
  r.response.status === 200 && r.text.includes('"matched":true') &&
  db.hb2_application_events.some((e) => e.event_type === "organisation_replied" &&
    e.details.sender_domain === "synthetic.example.invalid" &&
    typeof e.details.excerpt_hash === "string") &&
  db.hb2_notifications.some((n) => n.title === "The organisation replied"));
check("inbound: no raw body stored, never auto-replies",
  !JSON.stringify(db.hb2_audit_logs).includes("SECRET BODY MARKER") &&
  !JSON.stringify(db.hb2_application_events).includes("SECRET BODY MARKER") &&
  brevoCalls.length === brevoBeforeInbound &&
  db.hb2_jobs.some((j) => j.job_type === "email_reply_process"));
r = await call("/webhooks/email-inbound", {
  env: inboundEnv, headers: { "x-hb-inbound-secret": "test-inbound-secret" },
  json: { from: "someone@else.example", subject: "No reference", text: "hello" },
});
check("inbound: Cloudflare-ish shape, unmatched audited count only, 200",
  r.response.status === 200 && r.text.includes('"matched":false') &&
  db.hb2_audit_logs.some((a) => a.action === "inbound_email_unmatched" &&
    a.details.count === 1));

// --- Assisted-apply checklist -------------------------------------------------------------

reset();
const checklistApplicant = seedApplicant();
const checklistAuth = await authFor(checklistApplicant);
const urlOpp = seedOpportunity({
  title: "Portal Scholarship", category: "scholarship",
  application_email: null,
  application_url: "https://portal.example.invalid/apply",
});
db.hb2_applicant_documents.push(applyDefaults("hb2_applicant_documents", {
  applicant_id: checklistApplicant.id, application_id: null,
  document_type: "cv", original_filename: "cv.pdf",
  storage_path: `${checklistApplicant.id}/cv.pdf`,
  mime_type: "application/pdf", size_bytes: 1024, upload_status: "stored",
}));
r = await call(`/opportunity/${urlOpp.id}`, { headers: checklistAuth.headers });
check("checklist: URL-only opportunity shows documents + copy fields + official link",
  r.text.includes("Assisted-apply checklist") &&
  r.text.includes("CV — in your documents") &&
  r.text.includes("data-copy-target") &&
  r.text.includes("https://portal.example.invalid/apply") &&
  !r.text.includes(checklistApplicant.email_normalized));
check("checklist: no browser-control claim",
  r.text.includes("does not fill in, submit") &&
  !r.text.toLowerCase().includes("automatically fills"));
r = await call("/assets/app.js");
check("checklist: app.js copy-button handler", r.text.includes("data-copy-target") &&
  r.text.includes("clipboard"));

// --- Graceful degradation without REVIEW-005 ---------------------------------------------

reset();
const degradedApplicant = seedApplicant();
grantConsents(degradedApplicant, ["ai_processing", "opportunity_matching"]);
const degradedAuth = await authFor(degradedApplicant);
const degradedOpp = seedOpportunity();
for (const table of ["hb2_jobs", "hb2_memories", "hb2_matches", "hb2_notifications", "hb2_follow_ups"]) {
  missingTables.add(table);
}
outcomeColumns = false;
r = await call("/", { headers: degradedAuth.headers });
check("degradation: home still 200, no matched section, no badge",
  r.response.status === 200 && !r.text.includes("Matched for you") &&
  !r.text.includes("icon-button-badge"));
r = await call("/sign-in");
check("degradation: sign-in still 200", r.response.status === 200);
r = await call("/settings", { headers: degradedAuth.headers });
check("degradation: settings 200 without memories section",
  r.response.status === 200 && !r.text.includes("What HONEYBADGER remembers"));
r = await call("/notifications", { headers: degradedAuth.headers });
check("degradation: notifications page explains not switched on",
  r.response.status === 200 && r.text.includes("not switched on yet"));
await cron("*/1 * * * *");
await cron("0 6 * * *");
check("degradation: cron ticks no-op without tables", brevoCalls.length === 0);
r = await call("/register", {
  form: {
    full_name: "Degraded Synthetic", email: "degraded@example.invalid", password: "Synthetic-Password-53", confirm_password: "Synthetic-Password-53",
    consent_ai_processing: "yes", consent_opportunity_matching: "yes",
  },
});
check("degradation: registration flow unaffected",
  r.response.status === 303 &&
  db.hb2_applicants.some((a) => a.email_normalized === "degraded@example.invalid"));
missingTables.clear();
const degradedApp = applyDefaults("hb2_applications", {
  applicant_id: degradedApplicant.id, opportunity_id: degradedOpp.id,
  status: "sent", sent_at: nowIso(),
});
db.hb2_applications.push(degradedApp);
r = await call(`/applications/${degradedApp.id}/outcome`, {
  headers: degradedAuth.headers,
  form: { csrf_token: degradedAuth.csrf, outcome: "offer" },
});
check("degradation: outcome columns absent fails soft with notice",
  r.response.status === 303 &&
  (r.response.headers.get("location") ?? "").includes("outcome_unavailable"));


// Account matched section + status-change notification.
reset();
const accountApplicant = seedApplicant();
grantConsents(accountApplicant, ["ai_processing", "opportunity_matching"]);
const accountAuth = await authFor(accountApplicant);
const accountOpp = seedOpportunity();
db.hb2_matches.push(applyDefaults("hb2_matches", {
  applicant_id: accountApplicant.id, opportunity_id: accountOpp.id,
  score: 80, reasons: ["country_match"], status: "new",
}));
r = await call("/account", { headers: accountAuth.headers });
check("ui: account shows Matched for you",
  r.text.includes("Matched for you") && r.text.includes("1 match"));
const cancelApp = applyDefaults("hb2_applications", {
  applicant_id: accountApplicant.id, opportunity_id: accountOpp.id,
  status: "draft",
});
db.hb2_applications.push(cancelApp);
r = await call(`/applications/${cancelApp.id}/cancel`, {
  headers: accountAuth.headers, form: { csrf_token: accountAuth.csrf },
});
check("hook: application status change creates notification",
  r.response.status === 303 && cancelApp.status === "withdrawn" &&
  db.hb2_notifications.some((n) => n.kind === "application_update" &&
    n.title === "Application cancelled"));

// --- Summary -----------------------------------------------------------------------------

const passed = results.filter((entry) => entry.pass).length;
console.log(`\n${passed}/${results.length} checks passed`);
if (passed !== results.length) process.exit(1);
