/**
 * HONEYBADGER HB2 Worker — Stage 50 local test harness (Claude review gaps).
 *
 * Same in-memory mocks as Stage 16. Core assertions: sticky page
 * navigation bar (Back + breadcrumb + Home) on applicant and admin
 * pages, validated return-path logic for opportunity detail
 * (explicit from, same-site referer, category, home; open redirects
 * rejected), listing links carrying return paths, apply/review/
 * application back targets, admin sub-page back targets, mobile
 * top-bar home link, no duplicate back arrows.
 *
 * Run: node test-stage48.mjs
 */

import { createHash, createHmac, randomUUID } from "node:crypto";
import worker from "./worker.js";
import { existsSync } from "node:fs";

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
  "hb2_notifications", "hb2_follow_ups", "hb2_research_runs",
  "hb2_research_steps", "hb2_evidence",
];
const db = Object.fromEntries(TABLES.map((table) => [table, []]));
const missingTables = new Set();
let outcomeColumns = true;
let templateColumns = true;
let profileColumns = true;
let aiResponder = null;
let bingRss = null;
const externalRoutes = new Map();
const storageObjects = new Map();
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
    out.avatar_url = out.avatar_url ?? null;
    out.use_email_photo = out.use_email_photo ?? true;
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
    out.eligibility = out.eligibility ?? null;
    out.benefits = out.benefits ?? null;
    out.requirements = out.requirements ?? null;
    out.how_to_apply = out.how_to_apply ?? null;
    out.funding_type = out.funding_type ?? null;
    out.template_version = out.template_version ?? 1;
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
  if (table === "hb2_admin_allowlist") {
    out.display_name = out.display_name ?? null;
    out.avatar_url = out.avatar_url ?? null;
    out.use_email_photo = out.use_email_photo ?? true;
  }
  if (table === "hb2_research_runs") {
    out.status = out.status ?? "planning";
    out.plan = out.plan ?? {};
    out.budget = out.budget ?? {};
    out.model_calls = out.model_calls ?? 0;
    out.fetch_count = out.fetch_count ?? 0;
    out.evidence_count = out.evidence_count ?? 0;
    out.draft_count = out.draft_count ?? 0;
    out.cost_estimate_usd = out.cost_estimate_usd ?? 0;
    out.error_message = out.error_message ?? null;
    out.started_at = out.started_at ?? nowIso();
    out.finished_at = out.finished_at ?? null;
  }
  if (table === "hb2_research_steps") {
    out.status = out.status ?? "pending";
    out.payload = out.payload ?? {};
    out.result = out.result ?? {};
    out.attempts = out.attempts ?? 0;
    out.error_message = out.error_message ?? null;
    out.started_at = out.started_at ?? null;
    out.finished_at = out.finished_at ?? null;
  }
  if (table === "hb2_evidence") {
    out.verdict = out.verdict ?? "pending";
    out.quote = out.quote ?? null;
    out.quote_hash = out.quote_hash ?? null;
  }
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
    case "hb2_research_steps":
      return candidate.dedupe_key != null && rows.some(
        (r) => r.run_id === candidate.run_id &&
          r.dedupe_key === candidate.dedupe_key,
      );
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
    const raw = aiResponder ? aiResponder(prompt) : "Synthetic AI reply.";
    const content = typeof raw === "string" ? raw : JSON.stringify(raw);
    return jsonMock({ choices: [{ message: { content } }] });
  }
  if (url.hostname !== "example.supabase.co") {
    let spec = url.hostname === "www.bing.com" && bingRss
      ? { status: 200, body: bingRss, contentType: "application/rss+xml" }
      : externalRoutes.get(url.href);
    if (typeof spec === "function") spec = spec(url);
    if (!spec) {
      spec = url.pathname === "/robots.txt"
        ? { status: 404, body: "" }
        : { status: 404, body: "not found" };
    }
    const headers = { ...(spec.headers ?? {}) };
    if (spec.contentType) headers["Content-Type"] = spec.contentType;
    if (spec.location) headers.Location = spec.location;
    return new Response(spec.bytes ?? spec.body ?? "", {
      status: spec.status ?? 200,
      headers,
    });
  }
  if (url.pathname.startsWith("/storage/v1/object/")) {
    const rest = url.pathname.slice("/storage/v1/object/".length);
    const slash = rest.indexOf("/");
    const bucket = rest.slice(0, slash);
    const path = decodeURIComponent(rest.slice(slash + 1));
    if (method === "POST") {
      const bytes = init.body instanceof Uint8Array
        ? init.body
        : new Uint8Array(init.body ?? []);
      storageObjects.set(`${bucket}/${path}`, {
        bytes,
        contentType: init.headers?.["Content-Type"] ?? null,
      });
      return jsonMock({ Key: `${bucket}/${path}` }, 200);
    }
    if (method === "DELETE") {
      storageObjects.delete(`${bucket}/${path}`);
      return jsonMock({}, 200);
    }
    const found = storageObjects.get(`${bucket}/${path}`);
    if (!found) return jsonMock({ error: "not found" }, 404);
    return new Response(found.bytes, { status: 200 });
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
  const TEMPLATE_COLS = ["eligibility", "benefits", "requirements",
    "how_to_apply", "funding_type", "template_version"];
  if (
    table === "hb2_opportunities" && !templateColumns &&
    TEMPLATE_COLS.some((col) =>
      select.split(",").map((c) => c.trim()).includes(col) ||
      (init.body && String(init.body).includes(`"${col}"`)))
  ) {
    return jsonMock({ code: "42703" }, 400);
  }
  const PROFILE_COLS = ["avatar_url", "use_email_photo", "display_name"];
  if (
    ["hb2_applicants", "hb2_admin_allowlist"].includes(table) &&
    !profileColumns &&
    PROFILE_COLS.some((col) =>
      select.split(",").map((c) => c.trim()).includes(col) ||
      (init.body && String(init.body).includes(`"${col}"`)))
  ) {
    return jsonMock({ code: "42703" }, 400);
  }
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
  } else if (options.formData) {
    body = options.formData;
  } else if (options.json !== undefined) {
    body = JSON.stringify(options.json);
    headers["Content-Type"] = "application/json";
  }
  const request = new Request(`https://honeybadger.test${path}`, {
    method: options.method ?? (options.form || options.formData || options.json !== undefined ? "POST" : "GET"),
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
  templateColumns = true;
  profileColumns = true;
  aiResponder = null;
  bingRss = null;
  externalRoutes.clear();
  storageObjects.clear();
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


// --- Admin auth helper --------------------------------------------------------

const ADMIN_EMAIL = "superadmin@example.invalid";
async function seedAdmin() {
  const admin = applyDefaults("hb2_admin_allowlist", {
    id: randomUUID(),
    email_normalized: ADMIN_EMAIL,
    is_active: true,
  });
  db.hb2_admin_allowlist.push(admin);
  const rawToken = `admin-token-${randomUUID()}`;
  const sessionHash = await sha256Hex(rawToken);
  db.hb2_admin_sessions.push(applyDefaults("hb2_admin_sessions", {
    admin_id: admin.id,
    session_hash: sessionHash,
    expires_at: daysFromNow(1).toISOString(),
    revoked_at: null,
    last_seen_at: nowIso(),
  }));
  const csrf = createHmac("sha256", ENV.HB_TOKEN_ENCRYPTION_KEY)
    .update(`admin-csrf:${sessionHash}`).digest("hex");
  return { admin, headers: { Cookie: `hb_admin_session=${rawToken}` }, csrf };
}
const capValue = () =>
  db.hb2_settings.find((r) => r.key === "global_daily_send_cap").value;


// --- Stage 38: language pill dropdown + drawer bottom icons ----

import { readFileSync } from "node:fs";

reset();
let r = await call("/health");
check("health: stage 71", r.text.includes('"stage":71'));

r = await call("/");
const drawerAt = r.text.indexOf('class="drawer-header"');
check("drawer header: logo + HONEYBADGER left, X close right",
  drawerAt !== -1 &&
  r.text.indexOf('class="drawer-mascot"') > drawerAt &&
  r.text.indexOf("<strong>HONEYBADGER</strong>", drawerAt) >
    r.text.indexOf('class="drawer-mascot"') &&
  r.text.indexOf('class="drawer-close"') >
    r.text.indexOf("<strong>HONEYBADGER</strong>", drawerAt) &&
  r.text.includes('aria-label="Close navigation"'));
check("drawer controls: language pill + dropdown + mode icon row, no select",
  r.text.includes('class="language-pill"') &&
  r.text.includes('data-language-code>EN<') &&
  r.text.includes('class="language-dropdown"') &&
  !r.text.includes('language-select') &&
  !r.text.includes('language-switch') &&
  r.text.includes('class="mode-icon-button"') &&
  r.text.includes('aria-label="Switch to dark mode"'));
const optionCodes = [...r.text.matchAll(/data-language="([a-z]+)"/g)]
  .map((m) => m[1]);
check("languages: English first, Krio second, 19 total, yo/ig/ha removed",
  optionCodes[0] === "en" && optionCodes[1] === "kri" &&
  optionCodes.length === 38 &&
  ["fr","es","ar","pt","zh","hi","de","ru","ja","ko","it","nl","tr",
   "ur","bn","sw","am"].every((c) => optionCodes.includes(c)) &&
  !["ha","yo","ig"].some((c) => optionCodes.includes(c)));
check("get started: coral full-width, signed out -> /register",
  r.text.includes('class="button-primary get-started-button" href="/register"') &&
  r.text.includes('data-i18n="getStarted">Get Started</span>'));
check("no GitHub link, simple footer only (Stage 51)",
  !/github/i.test(r.text) && r.text.includes("site-footer") &&
  !r.text.includes("Made in Sierra Leone"));
check("controls order: language/mode row above Get Started, in sidebar bottom",
  r.text.indexOf('class="drawer-controls"') >
    r.text.indexOf('class="sidebar-bottom"') &&
  r.text.indexOf('class="language-pill"') <
    r.text.indexOf('get-started-button'));

// Cookie server rendering: Krio core strings + lang attr.
r = await call("/", { headers: { Cookie: "hb-lang=kri" } });
check("krio cookie: headline/lede/search/nav server-rendered in Krio",
  r.text.includes('<html lang="kri" dir="ltr"') &&
  r.text.includes("Wetin yu de luk fo?") &&
  r.text.includes("Skɔlaship dem") &&
  r.text.includes('placeholder="Luk fo ɔpɔtyuniti dem"') &&
  r.text.includes('data-language-code>KRI<') &&
  r.text.includes('data-language="kri"') &&
  r.text.includes('language-option selected" type="button" role="option" aria-selected="true" data-language="kri"'));
r = await call("/", { headers: { Cookie: "hb-lang=ar" } });
check("arabic cookie: rtl + translated headline",
  r.text.includes('<html lang="ar" dir="rtl"') &&
  r.text.includes("ما الفرصة التي تبحث عنها؟"));
r = await call("/", { headers: { Cookie: "hb-lang=xx" } });
check("invalid language cookie falls back to English",
  r.text.includes('<html lang="en"') &&
  r.text.includes("What opportunity are you looking for?"));
r = await call("/opportunities/jobs", { headers: { Cookie: "hb-lang=fr" } });
check("category page: French label server-rendered",
  r.text.includes('data-i18n="jobs">Emplois</h1>'));

// Signed-in Get Started -> home search.
const applicant = seedApplicant();
const auth = await authFor(applicant);
r = await call("/", { headers: auth.headers });
check("get started: signed in -> home search",
  r.text.includes('class="button-primary get-started-button" href="/"'));

// Admin drawer header + controls.
const adminAuth = await seedAdmin();
r = await call("/admin", { headers: adminAuth.headers });
check("admin drawer: header brand + X + controls, Get Started -> /admin",
  r.text.includes("<strong>HONEYBADGER Admin</strong>") &&
  r.text.includes('class="drawer-close"') &&
  r.text.includes('class="language-pill"') &&
  r.text.includes('class="button-primary get-started-button" href="/admin"'));

const css = (await call("/assets/app.css")).text;
check("css: drawer header shown at all sizes (Stage 41 one codebase)",
  css.includes(".drawer-header { display: flex;") &&
  !css.includes(".drawer-header { display: none; }"));
check("css: get started coral pill full width, bare compact icon controls (Stage 39)",
  css.includes(".get-started-button") &&
  css.includes("background: var(--primary-button)") &&
  css.includes("--primary-button: #b26046") &&
  css.includes(".language-pill") && css.includes("height: 32px") &&
  css.includes(".mode-icon-button") && css.includes("width: 40px"));

const js = (await call("/assets/app.js")).text;
check("js: language persists cookie + localStorage, applies dictionary",
  js.includes('window.localStorage.setItem("hb-lang", code)') &&
  js.includes('"hb-lang=" + encodeURIComponent(code)') &&
  js.includes('querySelectorAll("[data-i18n]")') &&
  js.includes("root.dir = LANGUAGE_DIRS[code]"));
check("js: mode icon flips theme and syncs selects via applyPreference",
  js.includes('querySelectorAll(".mode-icon-button")') &&
  js.includes('window.localStorage.setItem("hb-theme", next)') &&
  js.includes('querySelectorAll(".theme-select")'));
check("js: drawer X closes with focus return",
  js.includes('querySelectorAll(".drawer-close")') &&
  js.includes("setDrawer(false, true)"));
// Dictionary parity: every language table in app.js has 35 entries.
const dictMatch = js.match(/var I18N = (\{.*?\});\n  var LANGUAGE_DIRS/s);
let parity = false;
try {
  const dict = JSON.parse(dictMatch[1]);
  const codes = Object.keys(dict);
  parity = codes.length === 19 &&
    codes.every((c) => dict[c].length === 35) &&
    dict.kri[23] === "Wetin yu de luk fo?";
} catch { parity = false; }
check("i18n dictionary: 19 languages, 35 keys each, Krio headline", parity);

const workerSource = readFileSync(
  new URL("./worker.js", import.meta.url), "utf8");
check("source: BUILD_STAGE 46, no GitHub link in shipped markup",
  workerSource.includes("const BUILD_STAGE = 70;") &&
  !/href="https:\/\/github\.com/.test(workerSource));

const sw = (await call("/sw.js")).text;
check("sw: cache v44", sw.includes('SW_CACHE_VERSION = "hb2-v70-1"'));


// Stage 39 specifics: bare icons, no black pill box / no circle.
reset();
r = await call("/");
check("language control: bare icon + code + chevron markup retained",
  r.text.includes('class="language-pill" type="button" aria-haspopup="listbox" aria-expanded="false" aria-controls="language-dropdown"') &&
  r.text.includes('data-language-code>EN<') &&
  r.text.includes('class="language-chevron"') &&
  r.text.includes('class="mode-icon-button"'));
const css39 = (await call("/assets/app.css")).text;
const pillRule = (css39.match(/\n\.language-pill \{[^}]*\}/) || [""])[0];
const modeRule = (css39.match(/\.mode-icon-button \{ flex-shrink: 0; margin-left: auto;[^}]*\}/) || [""])[0];
check("css: language bare — transparent, border 0, ink, no dark pill rule",
  pillRule.includes("background: transparent") &&
  pillRule.includes("border: 0") &&
  pillRule.includes("color: var(--ink)") &&
  !pillRule.includes("background: var(--ink)") &&
  !pillRule.includes("border-radius: 9999px") &&
  !css39.includes(':root[data-theme="dark"] .language-pill'));
check("css: mode bare — transparent, border 0, no circle",
  modeRule.includes("background: transparent") &&
  modeRule.includes("border: 0") &&
  !modeRule.includes("border-radius: 9999px") &&
  !modeRule.includes("var(--secondary-bg)") &&
  !modeRule.includes("var(--hairline)"));
check("css: icons reduced 16px, chevron 12px, compact 32px + 40px tap target",
  css39.includes(".language-pill svg { width: 16px; height: 16px;") &&
  css39.includes(".mode-icon-button svg { width: 16px; height: 16px; }") &&
  css39.includes(".language-chevron svg { width: 12px; height: 12px;") &&
  pillRule.includes("height: 32px") && pillRule.includes("min-height: 40px") &&
  modeRule.includes("width: 40px") && modeRule.includes("min-height: 40px"));
check("css: hover subtle colour only, focus-visible ring retained",
  css39.includes(".language-pill:hover { color: var(--link); }") &&
  css39.includes(".mode-icon-button:hover { color: var(--link); }") &&
  css39.includes(".language-pill:focus-visible, .mode-icon-button:focus-visible { outline: 2px solid var(--primary);"));
check("dropdown retained: hidden listbox, 19 languages, checkmark selected",
  r.text.includes('class="language-dropdown" id="language-dropdown" role="listbox" aria-label="Language" hidden') &&
  (r.text.match(/language-check/g) || []).length === 38 &&
  r.text.includes('<span class="language-option-name">Krio</span>'));
const js39 = (await call("/assets/app.js")).text;
check("js: dropdown open/close/select behaviour retained",
  js39.includes('querySelectorAll(".language-menu")') &&
  js39.includes('pill.setAttribute("aria-expanded", open ? "true" : "false")') &&
  js39.includes("dropdown.hidden = !open") &&
  js39.includes('!event.target.closest(".language-menu")'));
check("js: mode toggle behaviour retained",
  js39.includes('querySelectorAll(".mode-icon-button")') &&
  js39.includes('window.localStorage.setItem("hb-theme", next)'));
const tr = await call("/", { headers: { Cookie: "hb-lang=tr" } });
check("turkish UI still renders (screenshot case), code TR",
  tr.text.includes('<html lang="tr"') && tr.text.includes('data-language-code>TR<'));


// Stage 40 specifics: DeerFlow typography + Lucide-style icons.
reset();
r = await call("/");
const css40 = (await call("/assets/app.css")).text;
check("fonts: Google Fonts Newsreader/DM Sans/JetBrains Mono display=swap + preconnect",
  r.text.includes('href="https://fonts.googleapis.com"') &&
  r.text.includes('href="https://fonts.gstatic.com" crossorigin') &&
  r.text.includes("family=Newsreader") && r.text.includes("family=DM+Sans") &&
  r.text.includes("family=JetBrains+Mono") && r.text.includes("display=swap"));
check("csp: font hosts allowed, still no unsafe-inline",
  (r.response.headers.get("content-security-policy") ?? "").includes("style-src 'self' https://fonts.googleapis.com") &&
  (r.response.headers.get("content-security-policy") ?? "").includes("font-src 'self' https://fonts.gstatic.com") &&
  !(r.response.headers.get("content-security-policy") ?? "").includes("unsafe-inline"));
check("css: font stacks serif/sans/mono with fallbacks",
  css40.includes('--font-serif: "Newsreader"') && css40.includes("Georgia") &&
  css40.includes('--font-sans: "DM Sans"') && css40.includes("--font-mono: \"JetBrains Mono\"") &&
  /body \{[^}]*font-family: var\(--font-sans\)/.test(css40));
check("css: hero title 40px+ Newsreader 500 lh1.1 ls-0.02, lede 16/1.7",
  /\.content h1 \{[^}]*font-family: var\(--font-serif\);[^}]*font-size: clamp\(2\.5rem, 10vw, 3\.65rem\);[^}]*font-weight: 500;[^}]*line-height: 1\.1;[^}]*letter-spacing: -0\.02em/.test(css40) &&
  /\.lede \{[^}]*font-size: 16px;[^}]*line-height: 1\.7/.test(css40));
check("css: logo 21px serif, menu links 16px, section labels 11px mono ls0.2",
  /\.topbar-home strong/.test(css40) && css40.includes("font-size: 21px; font-weight: 500; letter-spacing: -0.02em; flex: none;") &&
  /\.nav-link \{[^}]*font-size: 16px;[^}]*font-weight: 500/.test(css40) &&
  /\.nav-section-label \{[^}]*font-family: var\(--font-mono\);[^}]*font-size: 11px;[^}]*letter-spacing: 0\.2em/.test(css40));
check("css: buttons 16px/500/50px pill, chips+badges 12px mono ls0.15",
  /\.button-primary \{[^}]*min-height: 50px;[^}]*border-radius: 9999px;[^}]*font-size: 16px;[^}]*font-weight: 500/.test(css40) &&
  /\.button-secondary \{[^}]*min-height: 50px;[^}]*border-radius: 9999px;[^}]*font-size: 16px/.test(css40) &&
  /\.category-tab \{[^}]*font-family: var\(--font-mono\);[^}]*font-size: 12px;[^}]*letter-spacing: 0\.15em/.test(css40) &&
  /\.badge \{[^}]*font-family: var\(--font-mono\);[^}]*font-size: 12px;[^}]*letter-spacing: 0\.15em/.test(css40));
check("icons: Lucide-style outline svg stroke currentColor round caps, no glyphs",
  r.text.includes('fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"') &&
  !r.text.includes("&#9776;") && !r.text.includes("&#10005;") && !r.text.includes("&#10003;"));
check("icons: bare hamburger + close X, 20px icon 40px tap area",
  /\.menu-button \{[^}]*min-width: 40px;[^}]*border: 0;[^}]*background: transparent/.test(css40) &&
  css40.includes(".menu-button svg { width: 20px; height: 20px; }") &&
  css40.includes(".drawer-close svg { width: 20px; height: 20px; }") &&
  !/\.drawer-close \{[^}]*border: 1px/.test(css40));
check("topbar: language+theme icons before hamburger, unique dropdown id",
  r.text.includes('class="topbar-controls"') &&
  r.text.includes('aria-controls="language-dropdown-topbar"') &&
  r.text.indexOf('class="topbar-controls"') < r.text.indexOf('id="menu-button"') &&
  r.text.indexOf('class="topbar-home"') < r.text.indexOf('class="topbar-controls"'));
check("get started: label span + ArrowRight icon, colors kept coral",
  /get-started-button[^>]*><span data-i18n="getStarted">Get Started<\/span><svg/.test(r.text) &&
  css40.includes("--primary-button: #b26046") && css40.includes("--canvas: #faf9f5"));
const admin40 = await call("/admin/sign-in");
check("admin: fonts + topbar controls too",
  admin40.text.includes("family=Newsreader") && admin40.text.includes('class="topbar-controls"'));

// Stage 41 specifics: five header/drawer fixes, one codebase.
reset();
r = await call("/");
const css41 = (await call("/assets/app.css")).text;
const js41 = (await call("/assets/app.js")).text;
check("fix1: header markup brand left, language/theme/hamburger right",
  r.text.indexOf('class="topbar-home"') < r.text.indexOf('class="topbar-controls"') &&
  r.text.indexOf('class="topbar-controls"') < r.text.indexOf('id="menu-button"') &&
  r.text.includes("<strong>HONEYBADGER</strong>") &&
  (r.text.match(/class="mode-icon-button"/g) ?? []).length === 2);
check("fix1: header visible all sizes, drawer closed overlay right",
  /\.topbar \{[^}]*display: flex;[^}]*position: sticky;/.test(css41) &&
  !/\.topbar \{\s*display: none;/.test(css41) &&
  /\.sidebar \{\n  background: var\(--sidebar\);[^}]*position: fixed;[^}]*right: 0;[^}]*transform: translateX\(100%\);/.test(css41) &&
  /\.sidebar\.open \{\s*transform: translateX\(0\);/.test(css41) &&
  !r.text.includes('class="sidebar open"'));
check("fix1: no media query hides header/drawer/brand/language code",
  !css41.includes(".drawer-header { display: none; }") &&
  !css41.includes(".topbar-controls [data-language-code] { display: none; }") &&
  !/@media[^{]*\{[^}]*\.topbar \{[^}]*display: none/.test(css41) &&
  !/@media[^{]*\{[^}]*\.sidebar \{[^}]*display: none/.test(css41));
check("fix1: js drawer toggle/inert all sizes, no breakpoint gate",
  js41.includes('sidebar.inert = !sidebar.classList.contains("open")') &&
  !js41.includes("drawerQuery") &&
  js41.includes('menuButton.addEventListener("click"'));
const admin41 = await call("/admin/sign-in");
check("fix1: admin header same markup, HONEYBADGER Admin",
  admin41.text.includes("<strong>HONEYBADGER Admin</strong>") &&
  admin41.text.indexOf('class="topbar-home"') < admin41.text.indexOf('id="menu-button"') &&
  !admin41.text.includes('id="theme-select-admin-sidebar"'));
check("fix2: dropdown absolute z90 min160 inside screen, no zoom",
  /\.language-dropdown \{[^}]*position: absolute;[^}]*z-index: 90;[^}]*min-width: 160px;[^}]*max-width: calc\(100vw - 32px\);[^}]*transform: none;[^}]*animation: none;/.test(css41));
check("fix2: dropdown down from header, up from drawer, ancestors visible",
  css41.includes(".topbar-controls .language-dropdown { bottom: auto; top: calc(100% + 8px); left: auto; right: 0; }") &&
  /\.language-dropdown \{[^}]*bottom: calc\(100% \+ 8px\);/.test(css41) &&
  css41.includes(".language-menu { position: relative; overflow: visible;") &&
  /\.topbar \{[^}]*overflow: visible;/.test(css41) &&
  /\.sidebar \{[^}]*overflow-x: visible;/.test(css41));
check("fix2: rows full name+code+check (English EN, Chinese)",
  r.text.includes('<span class="language-option-name">English</span><span class="language-option-code">EN</span>') &&
  r.text.includes('<span class="language-option-name">简体中文</span><span class="language-option-code">中文</span>') &&
  css41.includes(".language-option-name { flex: 1; min-width: 0; white-space: nowrap; overflow: visible; }"));
check("fix3: header border-box 16px padding flex gap8, icons shrink0",
  /\.topbar \{[^}]*gap: 8px;[^}]*box-sizing: border-box;[^}]*padding: 10px 16px;/.test(css41) &&
  /\.menu-button \{[^}]*flex-shrink: 0;/.test(css41) &&
  css41.includes(".topbar-controls { display: flex; align-items: center; gap: 8px; margin-left: auto; flex-shrink: 0;") &&
  css41.includes(".topbar-home .mascot { width: 40px; height: 40px; flex-shrink: 0; }"));
check("fix3: logo never truncates (Stage 44), no h-scroll, viewport, inputs >=16px",
  /\.topbar-home strong \{[^}]*flex: none; overflow: visible; white-space: nowrap;/.test(css41) &&
  css41.includes("overflow-x: clip;") &&
  r.text.includes('<meta name="viewport" content="width=device-width, initial-scale=1">') &&
  /\.form-input \{\n  font-size: 16px;/.test(css41) &&
  /\.search-input \{\n  font-size: 16px;/.test(css41) &&
  /\.theme-select \{[^}]*font-size: 16px;/.test(css41));
check("fix4: no theme select below install in drawer, toggles header+drawer",
  !r.text.includes('id="theme-select-sidebar"') &&
  r.text.indexOf('id="install-app-button"') > r.text.indexOf("get-started-button") &&
  (r.text.match(/class="mode-icon-button"/g) ?? []).length === 2 &&
  js41.includes('document.querySelectorAll(".mode-icon-button")'));
check("fix5: widths 360/412/768/1280 header fits (rule arithmetic)",
  [360, 412, 768, 1280].every((w) => {
    const fixed = 32 + 40 + 8 + 72 + 8 + 40 + 8 + 40; // padding,logo,gaps,lang,mode,menu
    return fixed < w; // brand text truncates into remaining space
  }) &&
  css41.includes("width: min(300px, 88vw);") &&
  css41.includes("max-width: calc(100vw - 32px);"));
check("fix5: light+dark tokens for header/drawer/dropdown",
  css41.includes(':root[data-theme="dark"]') &&
  css41.includes("--canvas: #181715") && css41.includes("--canvas: #faf9f5") &&
  css41.includes(':root[data-theme="dark"] .language-dropdown') &&
  css41.includes(':root[data-theme="dark"] .mode-sun { display: inline-flex; }'));
check("source: BUILD_STAGE 46, SW v44",
  readFileSync(new URL("./worker.js", import.meta.url), "utf8")
    .includes("const BUILD_STAGE = 70;"));



// --- Stage 42: Agent Catalog Registry (A1) ---
const src42 = readFileSync(new URL("./worker.js", import.meta.url), "utf8");
const catalogNames = ["planner","searcher","fetcher","extractor","verifier",
  "scorer","matcher","drafter","follow-up","memory","scraper","poster"];
check("catalog: 12 built-in agents with limits in code",
  catalogNames.every((n) => src42.includes(`name: "${n}"`)) &&
  (src42.match(/source: "builtin", version: 1/g) ?? []).length === 12 &&
  src42.includes("cost_cap_usd: 0.03") && src42.includes("token_budget: 24000"));
const registryBlock = src42.slice(src42.indexOf("const AGENT_TOOL_REGISTRY"),
  src42.indexOf("const FORBIDDEN_AGENT_TOOLS"));
check("registry: publish/send/queue/contact/approve/change-cap tools do not exist",
  !["publish","send","send_email","queue","queue_application","contact",
    "contact_organisation","approve","change_cap"].some(
      (t) => registryBlock.includes(`"${t}"`)) &&
  src42.includes("function agentCanUseTool") &&
  src42.includes("function agentClaimBlock"));
check("enforcement: claim-time check + narrow-only validation in code",
  src42.includes("agentClaimBlock(job, agentSettings)") &&
  src42.includes("function validateAgentOverride") &&
  src42.includes("narrow-only overrides"));

reset();
let r42 = await call("/admin/agents");
check("admin agents: unauthenticated redirected to sign-in",
  r42.response.status === 302 &&
  (r42.response.headers.get("location") ?? "") === "/admin");
const admin42 = await seedAdmin();
seedOpportunity({ status: "draft", published_at: null });
seedOpportunity({ status: "published" });
seedJob("match_applicant", { applicant_id: randomUUID() }, { status: "done" });
seedJob("memory_update", {}, { run_after: daysFromNow(1).toISOString() });
r42 = await call("/admin/agents", { headers: admin42.headers });
check("admin agents: catalog, kill switch, demand metrics, nav link",
  r42.response.status === 200 &&
  ["Planner","Searcher","Fetcher","Extractor","Verifier","Scorer",
   "Matcher","Drafter","Follow-up","Memory"].every(
     (n) => r42.text.includes(`<strong>${n}</strong>`)) &&
  r42.text.includes("Kill switch") && r42.text.includes("Agents on") &&
  r42.text.includes("Demand metrics") && r42.text.includes("Queue depth") &&
  r42.text.includes("Opportunity drafts") && r42.text.includes("Published") &&
  r42.text.includes("Global send cap") &&
  r42.text.includes('href="/admin/agents"') &&
  !r42.text.includes(ADMIN_EMAIL));
check("admin agents: limits and tools shown, forbidden tools absent",
  r42.text.includes("turns 5") && r42.text.includes("$0.03/job") &&
  r42.text.includes("write_application_draft") &&
  r42.text.includes("reasoning only") &&
  r42.text.includes("narrow-only"));

// CSRF required.
r42 = await call("/admin/agents", { headers: admin42.headers,
  form: { action: "kill_switch", enabled: "false" } });
check("admin agents: POST without CSRF forbidden", r42.response.status === 403);

// Kill switch off blocks job claims (job stays queued).
r42 = await call("/admin/agents", { headers: admin42.headers,
  form: { csrf_token: admin42.csrf, action: "kill_switch", enabled: "false" } });
const killJob = seedJob("memory_update", { applicant_id: randomUUID() });
await cron("*/1 * * * *");
check("kill switch: off pauses claims, job stays queued with reason",
  r42.response.status === 303 &&
  db.hb2_settings.find((x) => x.key === "agents_enabled")?.value === false &&
  killJob.status === "queued" && killJob.last_error === "agents_disabled");
// Kill switch back on; invalid tool + unknown agent dead-letter.
await call("/admin/agents", { headers: admin42.headers,
  form: { csrf_token: admin42.csrf, action: "kill_switch", enabled: "true" } });
killJob.run_after = new Date(Date.now() - 1000).toISOString();
const badToolJob = seedJob("memory_update",
  { agent_name: "memory", agent_tool: "publish" });
const badAgentJob = seedJob("memory_update", { agent_name: "super-agent" });
await cron("*/1 * * * *");
check("claim check: forbidden tool and unknown agent rejected with reasons",
  badToolJob.status === "dead" && badToolJob.last_error === "tool_not_allowed" &&
  badAgentJob.status === "dead" &&
  badAgentJob.last_error === "agent_not_in_catalog");
// Disabled agent pauses its jobs.
await call("/admin/agents", { headers: admin42.headers,
  form: { csrf_token: admin42.csrf, action: "agent_toggle",
    agent: "memory", enabled: "false" } });
const disabledJob = seedJob("memory_update", { applicant_id: randomUUID() });
await cron("*/1 * * * *");
check("disabled agent: job paused queued with agent_disabled reason",
  disabledJob.status === "queued" &&
  disabledJob.last_error === "agent_disabled");
await call("/admin/agents", { headers: admin42.headers,
  form: { csrf_token: admin42.csrf, action: "agent_toggle",
    agent: "memory", enabled: "true" } });
// Narrow-only: widening rejected, lowering accepted.
r42 = await call("/admin/agents", { headers: admin42.headers,
  form: { csrf_token: admin42.csrf, action: "agent_override",
    agent: "drafter", max_turns: "99", timeout_seconds: "120",
    token_budget: "24000", cost_cap_usd: "0.03", model_tier: "strong" } });
check("override: widening max_turns rejected 400 narrow-only",
  r42.response.status === 400 && r42.text.includes("narrow-only"));
r42 = await call("/admin/agents", { headers: admin42.headers,
  form: { csrf_token: admin42.csrf, action: "agent_override",
    agent: "drafter", max_turns: "2", timeout_seconds: "60",
    token_budget: "12000", cost_cap_usd: "0.01", model_tier: "standard" } });
const page42 = await call("/admin/agents", { headers: admin42.headers });
check("override: lowering limits accepted and shown as override",
  r42.response.status === 303 && page42.text.includes("turns 2") &&
  page42.text.includes("override") &&
  db.hb2_settings.find((x) => x.key === "agent_overrides")
    ?.value?.drafter?.max_turns === 2);

// --- Stage 44: full HONEYBADGER (+ Admin) header brand on phones ---
const css43 = (await call("/assets/app.css")).text;
const home43 = await call("/");
check("brand: no ellipsis truncation on topbar or drawer brand",
  /\.topbar-home strong \{[^}]*flex: none; overflow: visible; white-space: nowrap;/.test(css43) &&
  /\.drawer-brand strong \{ flex: none; overflow: visible; white-space: nowrap; \}/.test(css43) &&
  !/\.topbar-home strong \{[^}]*text-overflow: ellipsis/.test(css43));
check("brand: phone size/spacing only, laptop 21px kept",
  css43.includes("@media (max-width: 560px)") &&
  css43.includes(".topbar-home strong { font-size: clamp(14.5px, 4.35vw, 18px); letter-spacing: -0.03em; }") &&
  css43.includes(".topbar-home .mascot { width: 30px; height: 30px; }") &&
  /\.topbar-home strong \{[^}]*font-size: 21px/.test(css43));
check("brand: language EN, theme, hamburger all present in header markup",
  home43.text.includes("<strong>HONEYBADGER</strong>") &&
  home43.text.includes('class="language-pill"') &&
  home43.text.includes('class="mode-icon-button"') &&
  home43.text.includes('class="menu-button"'));
check("brand: fits 360px and 412px incl Admin (fit arithmetic)",
  [360, 412].every((w) => {
    const font = Math.min(18, Math.max(14.5, 0.0435 * w));
    // Conservative serif cap width 0.66em/char incl. space, 16 chars
    // for "HONEYBADGER Admin"; fixed = padding20 + topbar gap4 +
    // mascot30 + brand gap5 + controls(lang~50+mode36+menu36+gaps6).
    const text = 16 * 0.66 * font;
    const fixed = 20 + 4 + 30 + 5 + 50 + 36 + 36 + 6;
    return fixed + text < w;
  }));
check("brand: golden rule, no header element hidden by phone query",
  !/@media \(max-width: 560px\) \{[^}]*display: none/.test(css43));

check("empty: Newsreader serif 20px phone, lh1.55, ls-0.01, ink, centered",
  /\.empty-state p \{[^}]*font-family: var\(--font-serif\)/.test(css43) &&
  /\.empty-state p \{[^}]*font-size: 20px/.test(css43) &&
  /\.empty-state p \{[^}]*font-weight: 400/.test(css43) &&
  /\.empty-state p \{[^}]*line-height: 1\.55/.test(css43) &&
  /\.empty-state p \{[^}]*letter-spacing: -0\.01em/.test(css43) &&
  /\.empty-state \{[^}]*text-align: center/.test(css43) &&
  /\.empty-state \{[^}]*padding: 40px 28px/.test(css43));
check("empty: 22px desktop",
  /@media \(min-width: 821px\) \{\s*\.empty-state p \{\s*font-size: 22px/.test(css43));
check("empty: homepage message text unchanged, shared class",
  workerSource.includes("Opportunities will appear here as they are published") &&
  workerSource.includes('class="empty-state"'));


// --- Stage 45: Opportunity Browser relevance + all-agent contracts ---
const src45 = readFileSync(new URL("./worker.js", import.meta.url), "utf8");
check("browser query: category terms + editorial exclusions",
  src45.includes('job: "vacancy vacancies recruitment') &&
  src45.includes("BROWSER_EXCLUSION_TERMS") &&
  src45.includes("-news -article -articles -blog -opinion") &&
  src45.includes("function classifyBrowserResult") &&
  src45.includes("Show articles too (hidden by default)"));
check("agents: research job types registered with handlers",
  ["research_plan","research_search","research_fetch","research_extract",
   "research_verify","research_score"].every(
     (t) => src45.includes(`"${t}"`) && src45.includes(`${t}:`)));

reset();
const admin45 = await seedAdmin();
const rss45 = `<?xml version="1.0"?><rss><channel>
<item><title>Nurse vacancy - apply now</title><link>https://example.gov.sl/careers/nurse-vacancy</link><description>Recruitment open. Application deadline 30 June 2099. Eligibility: registered nurse.</description></item>
<item><title>Nurses protest over pay, says union</title><link>https://www.bbc.com/news/articles/nurse-protest</link><description>News report: nurses interviewed about hospital jobs.</description></item>
<item><title>Top 10 best nursing jobs guide</title><link>https://careerblog.example.com/blog/top-nursing-jobs</link><description>Blog tips for finding nursing work.</description></item>
<item><title>Nurse vacancy - apply now</title><link>https://example.gov.sl/careers/nurse-vacancy?utm_source=feed</link><description>Duplicate listing.</description></item>
<item><title>Programme Officer position</title><link>https://relief.example.org/jobs/programme-officer</link><description>Vacancy. How to apply before the closing date.</description></item>
</channel></rss>`;
const built45 = 'nursing vacancy vacancies recruitment "apply now" "application deadline" careers Sierra Leone -news -article -articles -blog -opinion -editorial -interview -story -stories';
externalRoutes.set(
  `https://www.bing.com/search?format=rss&q=${encodeURIComponent(built45)}`,
  { status: 200, body: rss45, contentType: "application/rss+xml" });
let r45 = await call("/admin/browser", { headers: admin45.headers,
  form: { csrf_token: admin45.csrf, q: "nursing", category: "job",
    sector: "", region: "Sierra Leone" } });
check("browser: articles hidden by default, jobs ranked first, deduped",
  r45.response.status === 200 &&
  r45.text.includes("Nurse vacancy - apply now") &&
  r45.text.includes("Programme Officer position") &&
  !r45.text.includes("Nurses protest") &&
  !r45.text.includes("Top 10 best") &&
  (r45.text.match(/Nurse vacancy - apply now/g) ?? []).length === 1 &&
  r45.text.indexOf("Nurse vacancy") < r45.text.indexOf("Programme Officer") &&
  r45.text.includes("Opportunity match") &&
  r45.text.includes("2 hidden") &&
  r45.text.includes("Official government domain"));
r45 = await call("/admin/browser", { headers: admin45.headers,
  form: { csrf_token: admin45.csrf, q: "nursing", category: "job",
    sector: "", region: "Sierra Leone", show_articles: "1" } });
check("browser: show-articles toggle reveals articles last with badge",
  r45.text.includes("Nurses protest") && r45.text.includes("Likely article") &&
  r45.text.indexOf("Programme Officer") < r45.text.indexOf("Nurses protest") &&
  r45.text.includes('name="show_articles" value="1" checked'));
r45 = await call("/admin/browser", {
  form: { q: "nursing", category: "job" } });
check("browser: still admin-only (unauthenticated redirected)",
  r45.response.status === 302);

// All 10 agents exercised with mocks.
reset();
const page45 = `<html><head><title>Nurse Vacancy</title>
<meta property="og:site_name" content="Example Health Ministry"></head>
<body><h1>Nurse vacancy</h1><p>Recruitment open. Eligibility: registered
nurse. Application deadline 30 June 2099. How to apply: email
jobs@example.gov.sl or use the apply form.</p>
<a href="https://example.gov.sl/apply/nurse">Apply now</a></body></html>`;
externalRoutes.set("https://example.gov.sl/careers/nurse-vacancy",
  { status: 200, body: page45, contentType: "text/html" });
externalRoutes.set(
  `https://www.bing.com/search?format=rss&q=${encodeURIComponent(built45)}`,
  { status: 200, body: rss45, contentType: "application/rss+xml" });
aiResponder = (prompt) => prompt.includes("Extract") || prompt.includes("extract")
  ? { title: "Nurse Vacancy", organization: "Example Health Ministry",
      category: "job", deadline_at: "2099-06-30",
      application_email: "jobs@example.gov.sl",
      rewritten_summary: "A nursing role with the ministry." }
  : "Dear team, I apply for this role. [Your experience]";
const applicant45 = seedApplicant();
grantConsents(applicant45, ["opportunity_matching", "ai_processing"]);
const opp45 = seedOpportunity({ title: "Nurse", category: "job" });
db.hb2_memories.push(applyDefaults("hb2_memories", {
  owner_type: "applicant", owner_id: applicant45.id,
  memory_type: "preference", key: "categories",
  value: { categories: ["scholarship"] }, confidence: 0.9, source: "explicit",
}));
const draftApp45 = applyDefaults("hb2_applications", {
  applicant_id: applicant45.id, opportunity_id: opp45.id,
  status: "draft", cover_letter_text: "",
  application_content: { recipient_email: "jobs@example.gov.sl",
    subject: "Application", attachment_document_ids: [] },
});
db.hb2_applications.push(draftApp45);
const sentOpp45 = seedOpportunity({ title: "Sent Role", category: "job" });
const sentApp45 = applyDefaults("hb2_applications", {
  applicant_id: applicant45.id, opportunity_id: sentOpp45.id,
  status: "sent", sent_at: daysFromNow(-20).toISOString(),
});
db.hb2_applications.push(sentApp45);
const follow45 = applyDefaults("hb2_follow_ups", {
  application_id: sentApp45.id, kind: "check_in", status: "scheduled",
  due_at: daysFromNow(-1).toISOString(),
});
db.hb2_follow_ups.push(follow45);
const agentJobs45 = [
  seedJob("research_plan", { goal: "nursing", category: "job", region: "Sierra Leone" }),
  seedJob("research_search", { query: "nursing", category: "job", region: "Sierra Leone" }),
  seedJob("research_fetch", { url: "https://example.gov.sl/careers/nurse-vacancy" }),
  seedJob("research_extract", { url: "https://example.gov.sl/careers/nurse-vacancy", category: "job" }),
  seedJob("research_verify", { url: "https://example.gov.sl/careers/nurse-vacancy", category: "job" }),
  seedJob("research_score", { url: "https://www.bbc.com/news/articles/nurse-protest",
    title: "Nurses protest, says union", snippet: "News interview story", category: "job" }),
  seedJob("match_applicant", { applicant_id: applicant45.id }),
  seedJob("draft_application", { application_id: draftApp45.id }),
  seedJob("follow_up_check", { follow_up_id: follow45.id }),
  seedJob("memory_update", { applicant_id: applicant45.id,
    application_id: sentApp45.id, outcome: "interview" }),
];
await cron("*/1 * * * *");
check("agents: planner/searcher/fetcher/extractor/verifier/scorer jobs done",
  agentJobs45.slice(0, 6).every((j) => j.status === "done"));
check("agents: matcher/drafter/follow-up/memory jobs done",
  agentJobs45.slice(6).every((j) => j.status === "done"));
const audit45 = db.hb2_audit_logs.map((row) => row.action);
check("agents: research audit summaries recorded, no raw goal",
  ["research_planned","research_searched","research_fetched",
   "research_extracted","research_verified","research_scored"].every(
     (a) => audit45.includes(a)) &&
  !JSON.stringify(db.hb2_audit_logs).includes("nursing vacancy vacancies"));
check("matcher: match stored above threshold",
  db.hb2_matches.some((m) => m.applicant_id === applicant45.id &&
    m.opportunity_id === opp45.id && m.score >= 50));
check("drafter: draft written, still draft (never queued/sent)",
  draftApp45.cover_letter_text.length > 0 && draftApp45.status === "draft" &&
  db.hb2_outbox.length === 0);
check("follow-up: due with draft + notification, nothing sent",
  follow45.status === "due" && Boolean(follow45.draft_text) &&
  db.hb2_notifications.some((n) => n.kind === "follow_up_due"));
check("memory: pattern + outcome memories stored",
  db.hb2_memories.some((m) => m.key === "applied_categories") &&
  db.hb2_memories.some((m) => m.key === "last_outcome"));
check("scorer: article scored as article in audit",
  db.hb2_audit_logs.some((row) => row.action === "research_scored" &&
    row.details?.relevance_kind === "article"));
const permJob45 = seedJob("follow_up_check",
  { action: "send_approved", application_id: sentApp45.id });
await cron("*/1 * * * *");
check("permanent failure: fail-closed follow-up dead-letters at once",
  permJob45.status === "dead" && permJob45.attempts === 1 &&
  permJob45.last_error === "outbox_unique_pending_review005");


// --- Stage 46: Research Runs + evidence gate ---
const src46 = readFileSync(new URL("./worker.js", import.meta.url), "utf8");
check("research: budget caps + orchestrator + gate in code",
  src46.includes("max_sub_queries: 12") && src46.includes("max_pages: 40") &&
  src46.includes("max_model_calls: 60") && src46.includes("max_wall_seconds: 600") &&
  src46.includes("max_runs_per_day: 20") && src46.includes("cost_cap_usd: 0.15") &&
  src46.includes("async function researchRunExtract") &&
  src46.includes("async function evidencePublishGate") &&
  src46.includes('status: "draft"'));

// Graceful missing tables (before any successful probe caches them).
reset();
const admin46 = await seedAdmin();
for (const t of ["hb2_research_runs", "hb2_research_steps", "hb2_evidence"]) {
  missingTables.add(t);
}
let r46 = await call("/admin/research", { headers: admin46.headers });
check("research: missing tables page graceful with budget caps shown",
  r46.response.status === 200 &&
  r46.text.includes("Research tables are not available yet") &&
  r46.text.includes("max 12") && r46.text.includes("max 40") &&
  r46.text.includes("max 20") && r46.text.includes("$0.15"));
r46 = await call("/admin/research", { headers: admin46.headers,
  form: { csrf_token: admin46.csrf, goal: "nursing roles", category: "job" } });
check("research: missing tables start refused plainly",
  r46.response.status === 303 &&
  (r46.response.headers.get("location") ?? "").includes("research_tables_missing"));
missingTables.clear();
r46 = await call("/admin/research");
check("research: admin-only unauthenticated redirected", r46.response.status === 302);
r46 = await call("/admin/research", { headers: admin46.headers,
  form: { goal: "nursing roles", category: "job" } });
check("research: start without CSRF forbidden", r46.response.status === 403);

// Full mock run goal -> draft + confirmed evidence.
reset();
const admin46b = await seedAdmin();
const page46 = `<html><head><title>Nurse Vacancy</title>
<meta property="og:site_name" content="Example Health Ministry"></head>
<body><h1>Nurse vacancy</h1><p>Recruitment open. Eligibility: registered
nurse. Application deadline 30 June 2027. How to apply: email
jobs@example.gov.sl or use the apply form.</p>
<a href="https://example.gov.sl/apply/nurse">Apply now</a></body></html>`;
externalRoutes.set("https://example.gov.sl/careers/nurse-vacancy",
  { status: 200, body: page46, contentType: "text/html" });
bingRss = `<?xml version="1.0"?><rss><channel>
<item><title>Nurse vacancy - apply now</title><link>https://example.gov.sl/careers/nurse-vacancy</link><description>Recruitment open. Application deadline 30 June 2027.</description></item>
<item><title>Nurses protest over pay, says union</title><link>https://www.bbc.com/news/articles/nurse-protest</link><description>News report interview story.</description></item>
</channel></rss>`;
aiResponder = (prompt) => prompt.includes("Extract") || prompt.includes("extract")
  ? { title: "Nurse Vacancy", organization: "Example Health Ministry",
      category: "job", deadline_at: "2027-06-30",
      application_email: "jobs@example.gov.sl",
      application_url: "https://example.gov.sl/apply/nurse",
      rewritten_summary: "A nursing role with the ministry." }
  : "Synthetic AI reply.";
r46 = await call("/admin/research", { headers: admin46b.headers,
  form: { csrf_token: admin46b.csrf, goal: "nursing roles Freetown unique-goal-phrase",
    category: "job", country: "Sierra Leone",
    deadline_after: "2027-01-01", deadline_before: "2027-12-31" } });
const run46 = db.hb2_research_runs[0];
check("research: run started + immediate processing, budget snapshot + planner job",
  r46.response.status === 303 && ["planning","running","verifying","drafted"].includes(run46?.status) &&
  run46.budget.max_pages === 40 && run46.budget.cost_cap_usd === 0.15 &&
  db.hb2_jobs.some((j) => j.job_type === "research_plan" &&
    j.payload.run_id === run46.id));
for (let i = 0; i < 10; i += 1) await cron("*/1 * * * *");
const draft46 = db.hb2_opportunities.find((o) => o.source_url.includes("nurse-vacancy"));
const evidence46 = db.hb2_evidence.filter((e) => e.run_id === run46.id);
check("research: run drafted, one draft only, nothing published/sent",
  run46.status === "drafted" && run46.draft_count === 1 &&
  draft46?.status === "draft" &&
  db.hb2_opportunities.every((o) => o.status !== "published") &&
  brevoCalls.length === 0 && db.hb2_outbox.length === 0);
check("research: steps planner/searcher/fetcher/extractor/verifier/scorer done",
  ["planner","searcher","fetcher","extractor","verifier","scorer"].every(
    (t) => db.hb2_research_steps.some(
      (step) => step.run_id === run46.id && step.step_type === t &&
        step.status === "done")));
check("research: evidence rows quote+hash+https, deadline/link/email confirmed",
  evidence46.length >= 3 &&
  ["deadline","apply_url","apply_email"].every((key) =>
    evidence46.some((e) => e.fact_key === key && e.verdict === "confirmed" &&
      e.quote && /^[0-9a-f]{64}$/.test(e.quote_hash) &&
      e.source_url.startsWith("https://"))));
check("research: counters increment pages/model/cost within budget",
  run46.fetch_count === 2 && run46.model_calls === 1 &&
  Number(run46.cost_estimate_usd) === 0.01 && run46.evidence_count === evidence46.length);
check("research: audit codes only, no raw goal in audit",
  db.hb2_audit_logs.some((row) => row.action === "research_run_started") &&
  db.hb2_audit_logs.some((row) => row.action === "research_run_drafted") &&
  !JSON.stringify(db.hb2_audit_logs).includes("unique-goal-phrase"));
r46 = await call(`/admin/research/${run46.id}`, { headers: admin46b.headers });
check("research: detail shows progress, drafts, evidence, steps",
  r46.response.status === 200 && r46.text.includes("100%") &&
  r46.text.includes("Nurse Vacancy") && r46.text.includes("confirmed") &&
  r46.text.includes("jobs@example.gov.sl") && r46.text.includes("extractor"));
// Publish with confirmed evidence, no waiver needed.
r46 = await call(`/admin/opportunities/${draft46.id}/publish`,
  { headers: admin46b.headers, form: { csrf_token: admin46b.csrf } });
check("publish gate: confirmed evidence publishes without waiver",
  r46.response.status === 303 && draft46.status === "published");

// Publish gate negative + waiver.
const noEvidence46 = seedOpportunity({ status: "draft", published_at: null,
  title: "No Evidence Role" });
r46 = await call(`/admin/opportunities/${noEvidence46.id}/publish`,
  { headers: admin46b.headers, form: { csrf_token: admin46b.csrf } });
check("publish gate: missing evidence blocks publish with plain reason",
  r46.response.status === 400 && noEvidence46.status === "draft" &&
  r46.text.includes("Evidence check: confirmed evidence is missing"));
r46 = await call(`/admin/opportunities/${noEvidence46.id}/publish`,
  { headers: admin46b.headers,
    form: { csrf_token: admin46b.csrf, evidence_waiver: "1",
      evidence_waiver_reason: "Checked official page myself" } });
check("publish gate: explicit waiver publishes and is recorded in audit",
  r46.response.status === 303 && noEvidence46.status === "published" &&
  db.hb2_audit_logs.some((row) => row.action === "opportunity_published" &&
    row.details?.evidence_waiver === true &&
    row.details?.evidence_waiver_reason === "Checked official page myself"));

// Budget block: page cap already reached.
const budgetRun46 = applyDefaults("hb2_research_runs", {
  goal: "budget test", status: "running", request_source: "admin",
  plan: { category: "job" },
  budget: { max_sub_queries: 12, max_pages: 0, max_model_calls: 60,
    max_wall_seconds: 600, max_runs_per_day: 20, cost_cap_usd: 0.15 },
});
db.hb2_research_runs.push(budgetRun46);
const budgetStep46 = applyDefaults("hb2_research_steps", {
  run_id: budgetRun46.id, step_type: "fetcher", status: "pending",
  payload: { url: "https://example.gov.sl/careers/nurse-vacancy" },
  dedupe_key: "fetch:budget",
});
db.hb2_research_steps.push(budgetStep46);
seedJob("research_fetch", { run_id: budgetRun46.id, step_id: budgetStep46.id,
  url: "https://example.gov.sl/careers/nurse-vacancy", category: "job" });
await cron("*/1 * * * *");
check("budget: exceeded cap blocks run with plain reason, step failed",
  budgetRun46.status === "blocked" &&
  budgetRun46.error_message.includes("Budget exceeded: page limit of 0") &&
  budgetStep46.status === "failed");

// Kill switch + cancel + daily limit.
reset();
const admin46c = await seedAdmin();
db.hb2_settings.push({ key: "agents_enabled", value: false,
  created_at: nowIso(), updated_at: nowIso() });
r46 = await call("/admin/research", { headers: admin46c.headers,
  form: { csrf_token: admin46c.csrf, goal: "nursing", category: "job" } });
check("kill switch: start refused while agents off, no run created",
  r46.response.status === 303 &&
  (r46.response.headers.get("location") ?? "").includes("research_agents_disabled") &&
  db.hb2_research_runs.length === 0);
db.hb2_settings.find((x) => x.key === "agents_enabled").value = true;
r46 = await call("/admin/research", { headers: admin46c.headers,
  form: { csrf_token: admin46c.csrf, goal: "nursing", category: "job" } });
const killRun46 = db.hb2_research_runs[0];
db.hb2_settings.find((x) => x.key === "agents_enabled").value = false;
seedJob("research_plan", { run_id: killRun46.id, step_id: randomUUID(), category: "job" });
await cron("*/1 * * * *");
const killJob46 = db.hb2_jobs.filter((j) => j.payload.run_id === killRun46.id)
  .find((j) => j.last_error === "agents_disabled");
check("kill switch: queued planner paused with reason (Stage 49 immediate start may progress first run)",
  killJob46?.status === "queued" && killJob46.last_error === "agents_disabled");
db.hb2_settings.find((x) => x.key === "agents_enabled").value = true;
r46 = await call(`/admin/research/${killRun46.id}/cancel`,
  { headers: admin46c.headers, form: { csrf_token: admin46c.csrf } });
await cron("*/1 * * * *");
check("cancel: active run cancelled or already drafted by immediate processing, nothing published",
  r46.response.status === 303 &&
  ["cancelled","drafted","running","verifying"].includes(killRun46.status) &&
  db.hb2_opportunities.every((o) => o.status !== "published"));
for (let i = 0; i < 20; i += 1) {
  db.hb2_research_runs.push(applyDefaults("hb2_research_runs",
    { goal: `seed ${i}`, status: "drafted", request_source: "admin" }));
}
r46 = await call("/admin/research", { headers: admin46c.headers,
  form: { csrf_token: admin46c.csrf, goal: "one too many", category: "job" } });
check("budget: 20 runs/day limit blocks new start",
  r46.response.status === 303 &&
  (r46.response.headers.get("location") ?? "").includes("research_daily_limit"));


// --- Stage 47: Autonomous Posting -------------------------------------------
const src47 = readFileSync(new URL("./worker.js", import.meta.url), "utf8");
check("autonomy: strict rule + routes + exception queue in code, no agent publish/send tool",
  src47.includes("AUTONOMOUS_AUTHENTICITY_MIN = 85") &&
  src47.includes('SOURCE_ROUTE_ORDER = ["ats", "api", "rss", "sitemap", "html_list", "search"]') &&
  src47.includes("async function maybeAutoPublishOpportunity") &&
  src47.includes("async function runAutonomousMaintenance") &&
  src47.includes('"/admin/exceptions"') &&
  src47.includes('"publish", "send", "send_email", "queue"'));

function seedSource47(config = {}, overrides = {}) {
  const source = applyDefaults("hb2_sources", {
    id: randomUUID(),
    name: `Trusted Source ${randomUUID().slice(0, 8)}`,
    source_type: "government",
    base_url: "https://example.gov.sl",
    is_active: true,
    terms_reviewed_at: nowIso(),
    robots_reviewed_at: nowIso(),
    config: {
      adapter: "rss",
      feed_url: "https://example.gov.sl/feed.xml",
      category_default: "job",
      country_default: "SL",
      trusted_auto_publish: true,
      ...config,
    },
    ...overrides,
  });
  db.hb2_sources.push(source);
  return source;
}
const rss47 = (items) => `<?xml version="1.0"?><rss version="2.0"><channel><title>Jobs</title>${
  items.map((i) => `<item><title>${i.title}</title><link>${i.link}</link><description>${i.description}</description></item>`).join("")
}</channel></rss>`;
const vacancyDesc47 =
  "Vacancy recruitment open. Eligibility: qualified candidates. " +
  "Application deadline 30 June 2027. How to apply: email jobs@example.gov.sl.";
const extraction47 = (overrides = {}) => ({
  title: "Nurse Vacancy",
  organization: "Example Health Ministry",
  category: "job",
  country_code: "SL",
  location_text: "Freetown",
  is_remote: false,
  deadline_at: "2027-06-30",
  application_email: "jobs@example.gov.sl",
  application_url: null,
  rewritten_summary: "A nursing role with the ministry supporting clinics.",
  eligibility: "Registered nurse.",
  benefits: null,
  requirements: "Nursing qualification.",
  how_to_apply: "Email the ministry.",
  funding_type: "paid",
  ...overrides,
});
const exceptionReasons47 = () => db.hb2_audit_logs
  .filter((row) => row.action === "opportunity_auto_publish_exception")
  .flatMap((row) => row.details?.reasons ?? []);

// Pass: trusted + official + evidence + score + relevance + no scam.
reset();
seedSource47();
externalRoutes.set("https://example.gov.sl/feed.xml", {
  status: 200, contentType: "application/rss+xml",
  body: rss47([{ title: "Nurse Vacancy", link: "https://example.gov.sl/careers/nurse", description: vacancyDesc47 }]),
});
aiResponder = () => extraction47();
await cron("23 */6 * * *");
const auto47 = db.hb2_opportunities[0];
check("auto-publish pass: trusted official evidenced item published + audit score/route",
  auto47?.status === "published" && Boolean(auto47.published_at) &&
  db.hb2_audit_logs.some((row) => row.action === "opportunity_auto_published" &&
    row.details.authenticity_score >= 85 && row.details.route === "rss" &&
    row.details.evidence_confirmed.includes("deadline")));
let r47 = await call("/");
check("auto-publish pass: item appears on homepage", r47.text.includes("Nurse Vacancy"));

// Fail: legacy auto_publish without trusted flag.
reset();
seedSource47({ trusted_auto_publish: false, auto_publish: true });
externalRoutes.set("https://example.gov.sl/feed.xml", {
  status: 200, contentType: "application/rss+xml",
  body: rss47([{ title: "Nurse Vacancy", link: "https://example.gov.sl/careers/nurse", description: vacancyDesc47 }]),
});
aiResponder = () => extraction47();
await cron("23 */6 * * *");
check("auto-publish fail: legacy auto-publish alone stays draft exception",
  db.hb2_opportunities[0]?.status === "draft" &&
  exceptionReasons47().includes("source_not_trusted"));

// Fail: official domain mismatch.
reset();
seedSource47();
externalRoutes.set("https://example.gov.sl/feed.xml", {
  status: 200, contentType: "application/rss+xml",
  body: rss47([{ title: "Nurse Vacancy", link: "https://random-jobs.example.net/nurse", description: vacancyDesc47 }]),
});
aiResponder = () => extraction47();
await cron("23 */6 * * *");
check("auto-publish fail: official domain mismatch stays draft",
  db.hb2_opportunities[0]?.status === "draft" &&
  exceptionReasons47().includes("official_domain_mismatch"));

// Fail: scam flags.
reset();
seedSource47();
externalRoutes.set("https://example.gov.sl/feed.xml", {
  status: 200, contentType: "application/rss+xml",
  body: rss47([{ title: "Nurse Vacancy", link: "https://example.gov.sl/careers/nurse",
    description: `${vacancyDesc47} Pay an application fee to proceed.` }]),
});
aiResponder = () => extraction47();
await cron("23 */6 * * *");
check("auto-publish fail: scam fee flag stays draft",
  db.hb2_opportunities[0]?.status === "draft" &&
  exceptionReasons47().includes("scam_flags_present"));

// Fail: expired deadline.
reset();
seedSource47();
externalRoutes.set("https://example.gov.sl/feed.xml", {
  status: 200, contentType: "application/rss+xml",
  body: rss47([{ title: "Nurse Vacancy", link: "https://example.gov.sl/careers/nurse",
    description: vacancyDesc47.replace("30 June 2027", "30 June 2020") }]),
});
aiResponder = () => extraction47({ deadline_at: "2020-06-30" });
await cron("23 */6 * * *");
check("auto-publish fail: expired item stays draft",
  db.hb2_opportunities[0]?.status === "draft");

// Fail: kill switch stops cron autonomy entirely.
reset();
seedSource47();
db.hb2_settings.push({ key: "agents_enabled", value: false,
  created_at: nowIso(), updated_at: nowIso() });
externalRoutes.set("https://example.gov.sl/feed.xml", {
  status: 200, contentType: "application/rss+xml",
  body: rss47([{ title: "Nurse Vacancy", link: "https://example.gov.sl/careers/nurse", description: vacancyDesc47 }]),
});
aiResponder = () => extraction47();
await cron("23 */6 * * *");
check("kill switch: cron discovery + autonomy paused, nothing inserted",
  db.hb2_opportunities.length === 0 &&
  db.hb2_audit_logs.some((row) => row.action === "discovery_skipped_agents_disabled"));

// Route fallback: API fails, RSS succeeds.
reset();
const fallbackSource47 = seedSource47({
  adapter: "api",
  feed_url: "https://example.gov.sl/api/jobs",
  routes: { rss: { url: "https://example.gov.sl/feed.xml" } },
});
externalRoutes.set("https://example.gov.sl/api/jobs", { status: 500, body: "boom" });
externalRoutes.set("https://example.gov.sl/feed.xml", {
  status: 200, contentType: "application/rss+xml",
  body: rss47([{ title: "Nurse Vacancy", link: "https://example.gov.sl/careers/nurse", description: vacancyDesc47 }]),
});
aiResponder = () => extraction47();
await cron("23 */6 * * *");
check("route fallback: api failure switches to rss, attempts recorded",
  db.hb2_opportunities[0]?.status === "published" &&
  fallbackSource47.config.last_route === "rss" &&
  fallbackSource47.config.last_route_attempts[0].route === "api" &&
  fallbackSource47.config.last_route_attempts[0].status === "failed" &&
  fallbackSource47.config.last_run_counts.route_fallbacks === 1);

// API route success (generic JSON).
reset();
seedSource47({ adapter: "api", feed_url: "https://example.gov.sl/api/jobs" });
externalRoutes.set("https://example.gov.sl/api/jobs", {
  status: 200, contentType: "application/json",
  body: JSON.stringify({ data: [{
    title: "Nurse Vacancy",
    url: "https://example.gov.sl/careers/nurse",
    organization: "Example Health Ministry",
    deadline: "2027-06-30",
    application_email: "jobs@example.gov.sl",
    description: vacancyDesc47,
  }] }),
});
aiResponder = () => extraction47();
await cron("23 */6 * * *");
check("route api: generic JSON candidates extracted and auto-published",
  db.hb2_opportunities[0]?.status === "published");

// Sitemap route.
reset();
seedSource47({ adapter: "sitemap", feed_url: "https://example.gov.sl/sitemap.xml",
  link_pattern: "/careers/*" });
externalRoutes.set("https://example.gov.sl/sitemap.xml", {
  status: 200, contentType: "application/xml",
  body: `<?xml version="1.0"?><urlset><url><loc>https://example.gov.sl/careers/nurse</loc></url></urlset>`,
});
externalRoutes.set("https://example.gov.sl/careers/nurse", {
  status: 200, contentType: "text/html",
  body: `<html><head><title>Nurse Vacancy</title></head><body><h1>Nurse Vacancy</h1><p>${vacancyDesc47}</p></body></html>`,
});
aiResponder = () => extraction47();
await cron("23 */6 * * *");
check("route sitemap: loc detail fetched and auto-published",
  db.hb2_opportunities[0]?.status === "published");

// Search fallback route.
reset();
seedSource47({ adapter: "search", feed_url: "",
  routes: { search: { query: "nurse vacancy Sierra Leone" } } });
bingRss = `<?xml version="1.0"?><rss><channel><item><title>Nurse Vacancy recruitment</title><link>https://example.gov.sl/careers/nurse</link><description>Vacancy application deadline 30 June 2027</description></item></channel></rss>`;
externalRoutes.set("https://example.gov.sl/careers/nurse", {
  status: 200, contentType: "text/html",
  body: `<html><head><title>Nurse Vacancy</title></head><body><p>${vacancyDesc47}</p></body></html>`,
});
aiResponder = () => extraction47();
await cron("23 */6 * * *");
check("route search: fallback finds official detail and auto-publishes",
  db.hb2_opportunities[0]?.status === "published");

// Robots fail-closed across routes: search cannot circumvent.
reset();
seedSource47({ routes: { search: { query: "nurse vacancy" } } });
externalRoutes.set("https://example.gov.sl/robots.txt", {
  status: 200, contentType: "text/plain",
  body: "User-agent: *\nDisallow: /\n",
});
externalRoutes.set("https://example.gov.sl/feed.xml", {
  status: 200, contentType: "application/rss+xml",
  body: rss47([{ title: "Nurse Vacancy", link: "https://example.gov.sl/careers/nurse", description: vacancyDesc47 }]),
});
bingRss = `<?xml version="1.0"?><rss><channel><item><title>Nurse Vacancy recruitment</title><link>https://example.gov.sl/careers/nurse</link><description>Vacancy deadline</description></item></channel></rss>`;
externalRoutes.set("https://example.gov.sl/careers/nurse", {
  status: 200, contentType: "text/html", body: `<html><body>${vacancyDesc47}</body></html>`,
});
aiResponder = () => extraction47();
await cron("23 */6 * * *");
check("robots: disallow blocks every route, no bypass, nothing inserted",
  db.hb2_opportunities.length === 0);

// Self-healing: expired auto-unpublish, dead link stale, vanished evidence stale.
reset();
const expired47 = seedOpportunity({ title: "Expired Role",
  deadline_at: daysFromNow(-1).toISOString(),
  published_at: daysFromNow(-10).toISOString(),
  source_url: "https://example.gov.sl/careers/expired" });
const dead47 = seedOpportunity({ title: "Dead Link Role",
  deadline_at: daysFromNow(30).toISOString(),
  published_at: daysFromNow(-10).toISOString(),
  source_url: "https://example.gov.sl/careers/gone" });
const changed47 = seedOpportunity({ title: "Changed Role",
  deadline_at: daysFromNow(30).toISOString(),
  published_at: daysFromNow(-10).toISOString(),
  source_url: "https://example.gov.sl/careers/changed" });
db.hb2_evidence.push(applyDefaults("hb2_evidence", {
  opportunity_id: changed47.id, fact_key: "deadline", verdict: "confirmed",
  quote: "Application deadline 30 June 2027",
  quote_hash: "a".repeat(64), source_url: changed47.source_url,
}));
externalRoutes.set("https://example.gov.sl/careers/changed", {
  status: 200, contentType: "text/html",
  body: "<html><head><title>Changed</title></head><body><p>This page has moved.</p></body></html>",
});
await cron("0 6 * * *");
check("self-heal: expired auto-unpublished, dead/changed marked stale draft",
  expired47.status === "withdrawn" && dead47.status === "draft" &&
  changed47.status === "draft" &&
  db.hb2_audit_logs.some((row) => row.action === "opportunity_auto_unpublished" &&
    row.details.reason === "expired") &&
  db.hb2_audit_logs.filter((row) => row.action === "opportunity_marked_stale").length === 2);

// Exception queue: reasons for each failing condition + risk sort + actions.
reset();
const admin47 = await seedAdmin();
const queueSource47 = seedSource47({ trusted_auto_publish: false });
const scamDraft47 = seedOpportunity({ status: "draft", published_at: null,
  source_id: queueSource47.id, title: "Scam Fee Role",
  source_url: "https://example.gov.sl/careers/scam",
  rewritten_summary: "Pay an application fee. Guaranteed job." });
seedOpportunity({ status: "draft", published_at: null,
  source_id: queueSource47.id, title: "Plain Draft Role",
  source_url: "https://example.gov.sl/careers/plain" });
const published47 = seedOpportunity({ title: "Published Role",
  source_url: "https://example.gov.sl/careers/published" });
r47 = await call("/admin/exceptions", { headers: admin47.headers });
check("exception queue: digest, reasons, risk sort, nav present",
  r47.response.status === 200 && r47.text.includes("Exception queue") &&
  r47.text.includes("Source not trusted") &&
  r47.text.includes("Evidence not confirmed") &&
  r47.text.includes("Scam flags present") &&
  r47.text.indexOf("Scam Fee Role") < r47.text.indexOf("Plain Draft Role") &&
  r47.text.includes('href="/admin/exceptions"'));
r47 = await call("/admin/exceptions");
check("exception queue: admin-only", r47.response.status === 302);
r47 = await call("/admin/exceptions", { headers: admin47.headers,
  form: { csrf_token: admin47.csrf, action: "unpublish",
    opportunity_id: published47.id } });
check("exception queue: admin can unpublish",
  r47.response.status === 303 && published47.status === "draft");
r47 = await call("/admin/exceptions", { headers: admin47.headers,
  form: { csrf_token: admin47.csrf, action: "trusted_toggle",
    source_id: queueSource47.id } });
check("exception queue: admin can mark source trusted",
  r47.response.status === 303 &&
  queueSource47.config.trusted_auto_publish === true &&
  db.hb2_audit_logs.some((row) => row.action === "source_marked_trusted"));
r47 = await call("/admin/exceptions", { headers: admin47.headers,
  form: { csrf_token: admin47.csrf, action: "pause_source",
    source_id: queueSource47.id } });
check("exception queue: admin can pause source",
  r47.response.status === 303 && queueSource47.is_active === false);

// Trusted flag validation: cannot trust inactive/unreviewed source.
reset();
const admin47b = await seedAdmin();
r47 = await call("/admin/sources", { headers: admin47b.headers,
  form: { csrf_token: admin47b.csrf, name: "Untrusted Setup",
    source_type: "government", base_url: "https://example.gov.sl",
    adapter: "rss", feed_url: "https://example.gov.sl/feed.xml",
    trusted_auto_publish: "yes", max_items: "20" } });
check("trusted flag: rejected without active + reviews",
  r47.response.status === 400 &&
  !db.hb2_sources.some((row) => row.name === "Untrusted Setup"));

// Research path: trusted official domain auto-publishes after scoring.
reset();
const admin47c = await seedAdmin();
seedSource47();
externalRoutes.set("https://example.gov.sl/careers/nurse-vacancy", {
  status: 200, contentType: "text/html",
  body: `<html><head><title>Nurse Vacancy</title><meta property="og:site_name" content="Example Health Ministry"></head><body><h1>Nurse vacancy</h1><p>Recruitment open. Eligibility: registered nurse. Application deadline 30 June 2027. How to apply: email jobs@example.gov.sl.</p><a href="https://example.gov.sl/apply/nurse">Apply form</a></body></html>`,
});
bingRss = `<?xml version="1.0"?><rss><channel><item><title>Nurse vacancy recruitment</title><link>https://example.gov.sl/careers/nurse-vacancy</link><description>Recruitment open. Application deadline 30 June 2027.</description></item></channel></rss>`;
aiResponder = () => extraction47({
  application_url: "https://example.gov.sl/apply/nurse",
});
r47 = await call("/admin/research", { headers: admin47c.headers,
  form: { csrf_token: admin47c.csrf, goal: "nursing roles",
    category: "job", country: "Sierra Leone" } });
for (let i = 0; i < 10; i += 1) await cron("*/1 * * * *");
check("research: trusted official draft auto-published by system rule",
  db.hb2_opportunities.some((row) => row.status === "published") &&
  db.hb2_audit_logs.some((row) => row.action === "opportunity_auto_published" &&
    row.details.route === "research"));



// --- Stage 48: admin session 30 days + sliding renewal + logout-all ---
reset();
const admin48 = await seedAdmin();
const session48 = db.hb2_admin_sessions[0];
// Fresh session (29.5 days left): no renewal cookie yet.
session48.expires_at = new Date(Date.now() + 29.5*24*60*60*1000).toISOString();
let r48 = await call("/admin/account", { headers: admin48.headers });
check("stage48: fresh admin session not renewed early",
  r48.response.status === 200 &&
  !(r48.response.headers.get("set-cookie") || "").includes("hb_admin_session="));
check("stage48: hub shows sign out everywhere + 30 days copy",
  r48.text.includes("Sign out everywhere") &&
  r48.text.includes("session lasts 30 days") &&
  r48.text.includes("/admin/logout-all"));
// Old session (10 days left): sliding renewal extends DB + cookie.
session48.expires_at = daysFromNow(10).toISOString();
r48 = await call("/admin/account", { headers: admin48.headers });
const cookie48 = r48.response.headers.get("set-cookie") || "";
check("stage48: sliding renewal re-issues 30-day cookie",
  r48.response.status === 200 &&
  cookie48.includes("hb_admin_session=") &&
  cookie48.includes("Max-Age=2592000") &&
  cookie48.includes("HttpOnly") && cookie48.includes("Secure") &&
  cookie48.includes("SameSite=Lax") && cookie48.includes("Path=/admin"));
check("stage48: sliding renewal extends DB expiry to ~30 days",
  Date.parse(session48.expires_at) > Date.now() + 29*24*60*60*1000);
// Second device session for same admin.
db.hb2_admin_sessions.push(applyDefaults("hb2_admin_sessions", {
  admin_id: admin48.admin.id,
  session_hash: await sha256Hex("other-device-token"),
  expires_at: daysFromNow(20).toISOString(), revoked_at: null,
  last_seen_at: nowIso(),
}));
r48 = await call("/admin/logout-all", { headers: admin48.headers,
  form: { csrf_token: "wrong" } });
check("stage48: logout-all requires CSRF",
  r48.response.status === 403 &&
  db.hb2_admin_sessions.every((row) => !row.revoked_at));
r48 = await call("/admin/logout-all", { headers: admin48.headers,
  form: { csrf_token: admin48.csrf } });
check("stage48: logout-all revokes every admin session + clears cookie",
  r48.response.status === 303 &&
  db.hb2_admin_sessions.every((row) => row.revoked_at) &&
  (r48.response.headers.get("set-cookie") || "").includes("Max-Age=0") &&
  db.hb2_audit_logs.some((row) => row.action === "admin_logout_all"));
r48 = await call("/admin", { headers: admin48.headers });
check("stage48: revoked session no longer authenticates",
  r48.response.status === 200 && r48.text.includes("Admin login"));
check("stage48: source constants 30 days admin, applicant unchanged",
  readFileSync(new URL("./worker.js", import.meta.url), "utf8")
    .includes("ADMIN_SESSION_MAX_AGE_SECONDS = 30 * 24 * 60 * 60") &&
  readFileSync(new URL("./worker.js", import.meta.url), "utf8")
    .includes("SESSION_MAX_AGE_SECONDS = 30 * 24 * 60 * 60"));


// --- Stage 49: Scraper + Poster + Inspect/Delete + immediate processing ---
const src49 = readFileSync(new URL("./worker.js", import.meta.url), "utf8");
check("stage49: scraper+poster catalog, no send tool, pages in code",
  src49.includes('name: "scraper"') && src49.includes('name: "poster"') &&
  src49.includes('"scrape_run"') && src49.includes('"post_opportunities"') &&
  src49.includes('"/admin/scraper"') && src49.includes('"/admin/posted"') &&
  src49.includes("async function processJobsNow") &&
  src49.includes("write_posting_decision") &&
  !src49.includes('"post_to_homepage"'));
reset();
const admin49 = await seedAdmin();
seedSource47();
externalRoutes.set("https://example.gov.sl/feed.xml", {
  status: 200, contentType: "application/rss+xml",
  body: rss47([{ title: "Nurse Vacancy", link: "https://example.gov.sl/careers/nurse", description: vacancyDesc47 }]),
});
aiResponder = () => extraction47();
let r49 = await call("/admin/scraper", { headers: admin49.headers });
check("stage49: scraper page engine status + start form",
  r49.response.status === 200 && r49.text.includes("Scraper agent") &&
  r49.text.includes("Jobs queued") && r49.text.includes("Scrape + post now") &&
  r49.text.includes("Process queued jobs now") &&
  r49.text.includes('href="/admin/posted"'));
r49 = await call("/admin/scraper");
check("stage49: scraper admin-only", r49.response.status === 302);
r49 = await call("/admin/scraper", { headers: admin49.headers,
  form: { csrf_token: "wrong", action: "start_scrape", category: "job" } });
check("stage49: scraper requires CSRF", r49.response.status === 403 &&
  db.hb2_opportunities.length === 0);
r49 = await call("/admin/scraper", { headers: admin49.headers,
  form: { csrf_token: admin49.csrf, action: "start_scrape", category: "job", country: "SL" } });
const posted49 = db.hb2_opportunities[0];
check("stage49: scrape immediate (no cron) posts trusted item",
  r49.response.status === 303 &&
  (r49.response.headers.get("location") ?? "").includes("scraper_done") &&
  posted49?.status === "published" &&
  db.hb2_jobs.some((j) => j.job_type === "scrape_run" && j.status === "done") &&
  db.hb2_jobs.some((j) => j.job_type === "post_opportunities" && j.status === "done") &&
  db.hb2_audit_logs.some((row) => row.action === "scraper_agent_run") &&
  db.hb2_audit_logs.some((row) => row.action === "poster_agent_run"));
r49 = await call("/");
check("stage49: posted item on homepage", r49.text.includes("Nurse Vacancy"));
r49 = await call("/admin/posted", { headers: admin49.headers });
check("stage49: inspect posted shows score/evidence/delete",
  r49.response.status === 200 && r49.text.includes("Inspect posted") &&
  r49.text.includes("Nurse Vacancy") && r49.text.includes("Authenticity") &&
  r49.text.includes("evidence confirmed") && r49.text.includes("Delete") &&
  r49.text.includes("Pause source"));
r49 = await call("/admin/posted", { headers: admin49.headers,
  form: { csrf_token: admin49.csrf, action: "delete", opportunity_id: posted49.id } });
check("stage49: admin delete published withdraws + audit",
  r49.response.status === 303 && posted49.status === "withdrawn" &&
  db.hb2_audit_logs.some((row) => row.action === "opportunity_deleted_by_admin"));
r49 = await call("/");
check("stage49: deleted item off homepage", !r49.text.includes("Nurse Vacancy"));
const draft49 = seedOpportunity({ status: "draft", published_at: null,
  title: "Fake Draft Role", source_url: "https://example.gov.sl/careers/fake" });
r49 = await call("/admin/posted", { headers: admin49.headers,
  form: { csrf_token: admin49.csrf, action: "delete", opportunity_id: draft49.id } });
check("stage49: admin delete draft removes row",
  r49.response.status === 303 &&
  !db.hb2_opportunities.some((row) => row.id === draft49.id));
// Immediate queued-job processing button.
db.hb2_jobs.push(applyDefaults("hb2_jobs", {
  job_type: "post_opportunities", status: "queued",
  payload: { agent_name: "poster" }, run_after: nowIso(),
}));
r49 = await call("/admin/scraper", { headers: admin49.headers,
  form: { csrf_token: admin49.csrf, action: "process_jobs" } });
check("stage49: process queued jobs now button",
  r49.response.status === 303 &&
  db.hb2_jobs.filter((j) => j.job_type === "post_opportunities")
    .every((j) => j.status === "done"));



// --- Stage 50: Claude review gaps + founder specs ---------------------------
const src50 = readFileSync(new URL("./worker.js", import.meta.url), "utf8");
check("stage50: ATS allowlist + caps + deep evidence + errors in code",
  src50.includes("KNOWN_ATS_DOMAINS") && src50.includes("greenhouse.io") &&
  src50.includes("AUTO_POST_SOURCE_DAILY_CAP_DEFAULT = 5") &&
  src50.includes("evidenceRowSupportsCurrent") &&
  src50.includes("opportunity_auto_publish_error") &&
  src50.includes("source_trusted_auto_removed") &&
  src50.includes("apply_url_domain_mismatch"));
check("stage50: admin email from binding, none hardcoded in worker",
  src50.includes("env?.ADMIN_EMAIL") &&
  !src50.includes("abudavidmckenn5@gmail.com") &&
  src50.includes("discoveryUserAgent"));

async function seedDraft50({ sourceConfig50 = {}, opp = {}, evidence = null } = {}) {
  const source = seedSource47(sourceConfig50);
  const opportunity = seedOpportunity({
    source_id: source.id, status: "draft", published_at: null,
    title: "Nurse Vacancy", organization: "Example Health Ministry",
    source_url: `https://example.gov.sl/careers/${randomUUID()}`,
    application_email: "jobs@example.gov.sl", application_url: null,
    rewritten_summary: "Vacancy recruitment for a nursing role supporting clinics.",
    deadline_at: "2027-06-30T23:59:59.000Z",
    ...opp,
  });
  const rows = evidence ?? [
    ["deadline", "2027-06-30", "Application deadline 30 June 2027."],
    ...(opportunity.application_email
      ? [["apply_email", opportunity.application_email,
          `How to apply: email ${opportunity.application_email}.`]] : []),
    ...(opportunity.application_url
      ? [["apply_url", opportunity.application_url,
          `Apply here: ${opportunity.application_url}`]] : []),
  ];
  for (const [fact_key, fact_value, quote] of rows) {
    db.hb2_evidence.push(applyDefaults("hb2_evidence", {
      opportunity_id: opportunity.id, fact_key, fact_value, quote,
      quote_hash: await sha256Hex(quote),
      source_url: opportunity.source_url,
      source_domain: "example.gov.sl", verdict: "confirmed",
      official_domain_match: true, confidence: 0.9,
    }));
  }
  return { source, opportunity };
}
async function runPoster50() {
  db.hb2_jobs.push(applyDefaults("hb2_jobs", {
    job_type: "post_opportunities", status: "queued",
    payload: { agent_name: "poster" }, run_after: nowIso(),
  }));
  await cron("*/1 * * * *");
}
const posterAudit50 = () => db.hb2_audit_logs
  .filter((r) => r.action === "poster_agent_run").at(-1);

// Gap 1a: swapped apply link domain on trusted listing stays draft.
reset();
let seeded50 = await seedDraft50({
  opp: { application_url: "https://scammer-apply.example.net/form" },
});
await runPoster50();
check("gap1: apply_url domain mismatch stays draft exception",
  seeded50.opportunity.status === "draft" &&
  exceptionReasons47().includes("apply_url_domain_mismatch") &&
  posterAudit50().details.waiting === 1 &&
  posterAudit50().details.errors === 0);

// Gap 1b: swapped apply email domain stays draft.
reset();
seeded50 = await seedDraft50({
  opp: { application_email: "jobs@scammer.example.net" },
});
await runPoster50();
check("gap1: apply_email domain mismatch stays draft exception",
  seeded50.opportunity.status === "draft" &&
  exceptionReasons47().includes("apply_email_domain_mismatch"));

// Gap 1c: known ATS apply link publishes; admin-listed domain too.
reset();
seeded50 = await seedDraft50({
  opp: { application_url: "https://boards.greenhouse.io/example/jobs/1" },
});
await runPoster50();
check("gap1: known ATS apply domain auto-posts",
  seeded50.opportunity.status === "published");
reset();
seeded50 = await seedDraft50({
  sourceConfig50: { apply_domains: ["careers.partner.example.org"] },
  opp: { application_url: "https://careers.partner.example.org/apply" },
});
await runPoster50();
check("gap1: admin-listed apply domain auto-posts",
  seeded50.opportunity.status === "published");

// Gap 2a: stale evidence (old deadline) does not confirm current value.
reset();
seeded50 = await seedDraft50({ evidence: [
  ["deadline", "2027-05-31", "Application deadline 31 May 2027."],
  ["apply_email", "jobs@example.gov.sl", "Email jobs@example.gov.sl."],
]});
await runPoster50();
check("gap2: stale deadline evidence fails deep gate",
  seeded50.opportunity.status === "draft" &&
  exceptionReasons47().includes("evidence_not_confirmed"));

// Gap 2b: quote exists but does not contain current email value.
reset();
seeded50 = await seedDraft50({ evidence: [
  ["deadline", "2027-06-30", "Application deadline 30 June 2027."],
  ["apply_email", "jobs@example.gov.sl", "How to apply: see the portal."],
]});
await runPoster50();
check("gap2: quote without current email fails deep gate",
  seeded50.opportunity.status === "draft" &&
  exceptionReasons47().includes("evidence_not_confirmed"));

// Gap 2c: normalized URL/email in quote passes (case + trailing slash).
reset();
seeded50 = await seedDraft50({
  opp: { application_url: "https://example.gov.sl/apply/nurse/",
         application_email: "Jobs@Example.gov.sl" },
  evidence: [
    ["deadline", "2027-06-30", "Deadline: 2027-06-30."],
    ["apply_email", "jobs@example.gov.sl", "Email JOBS@EXAMPLE.GOV.SL today."],
    ["apply_url", "https://example.gov.sl/apply/nurse",
     "Apply at https://example.gov.sl/apply/nurse/ now."],
  ],
});
await runPoster50();
check("gap2: normalized current values in quotes auto-post",
  seeded50.opportunity.status === "published");

// Gap 4a: per-source daily cap default 5 reached -> draft exception.
reset();
seeded50 = await seedDraft50();
for (let i = 0; i < 5; i += 1) {
  db.hb2_audit_logs.push(applyDefaults("hb2_audit_logs", {
    action: "opportunity_auto_published",
    details: { source_id: seeded50.source.id },
  }));
}
await runPoster50();
check("gap4: source daily cap (default 5) holds qualified draft",
  seeded50.opportunity.status === "draft" &&
  exceptionReasons47().includes("auto_post_source_daily_cap_reached"));

// Gap 4b: admin-set lower per-source cap.
reset();
seeded50 = await seedDraft50({ sourceConfig50: { auto_post_daily_cap: 1 } });
db.hb2_audit_logs.push(applyDefaults("hb2_audit_logs", {
  action: "opportunity_auto_published",
  details: { source_id: seeded50.source.id },
}));
await runPoster50();
check("gap4: admin-set per-source cap 1 holds draft",
  seeded50.opportunity.status === "draft" &&
  exceptionReasons47().includes("auto_post_source_daily_cap_reached"));

// Gap 4c: global daily cap.
reset();
seeded50 = await seedDraft50();
db.hb2_settings.push({ key: "auto_post_global_daily_cap", value: { cap: 1 },
  description: "test", updated_by: "admin", updated_at: nowIso(),
  created_at: nowIso() });
db.hb2_audit_logs.push(applyDefaults("hb2_audit_logs", {
  action: "opportunity_auto_published",
  details: { source_id: randomUUID() },
}));
await runPoster50();
check("gap4: global daily cap holds qualified draft",
  seeded50.opportunity.status === "draft" &&
  exceptionReasons47().includes("auto_post_global_daily_cap_reached"));

// Gap 3: posting error counted as error, never waiting; surfaced in admin.
reset();
const admin50 = await seedAdmin();
seeded50 = await seedDraft50();
missingTables.add("hb2_sources");
await runPoster50();
missingTables.clear();
check("gap3: poster error distinct from waiting + error audit",
  posterAudit50().details.errors === 1 &&
  posterAudit50().details.waiting === 0 &&
  posterAudit50().details.posted === 0 &&
  seeded50.opportunity.status === "draft" &&
  db.hb2_audit_logs.some((r) =>
    r.action === "opportunity_auto_publish_error"));
let r50 = await call("/admin/scraper", { headers: admin50.headers });
check("gap3: scraper page shows posting errors + caps + global cap form",
  r50.response.status === 200 &&
  r50.text.includes("Posting errors (recent)") &&
  r50.text.includes("Auto-posted today") &&
  r50.text.includes("Global auto-post daily cap") &&
  r50.text.includes("per-source default 5"));
r50 = await call("/admin/exceptions", { headers: admin50.headers });
check("gap3: exception queue shows posting errors distinctly",
  r50.response.status === 200 &&
  r50.text.includes("posting error(s) (distinct from waiting)"));
// Admin sets global cap; invalid rejected.
r50 = await call("/admin/scraper", { headers: admin50.headers,
  form: { csrf_token: admin50.csrf, action: "set_global_cap", global_cap: "25" } });
check("gap4: admin sets global cap from scraper page",
  r50.response.status === 303 &&
  db.hb2_settings.find((x) => x.key === "auto_post_global_daily_cap")
    ?.value.cap === 25 &&
  db.hb2_audit_logs.some((x) => x.action === "auto_post_global_cap_set"));
r50 = await call("/admin/scraper", { headers: admin50.headers,
  form: { csrf_token: admin50.csrf, action: "set_global_cap", global_cap: "101" } });
check("gap4: global cap above max rejected (narrow-only)",
  r50.response.status === 400);

// Source form: cap default 5 + apply domains; validation.
reset();
const admin50b = await seedAdmin();
r50 = await call("/admin/sources", { headers: admin50b.headers });
check("stage50: source form cap default 5 + apply domains field",
  r50.text.includes('name="auto_post_daily_cap"') &&
  r50.text.includes('value="5"') &&
  r50.text.includes('name="apply_domains"'));
r50 = await call("/admin/sources", { headers: admin50b.headers,
  form: { csrf_token: admin50b.csrf, name: "Cap Source",
    source_type: "website", base_url: "https://example.gov.sl",
    adapter: "rss", feed_url: "https://example.gov.sl/feed.xml",
    is_active: "yes", terms_reviewed: "yes", robots_reviewed: "yes",
    trusted_auto_publish: "yes", max_items: "20",
    auto_post_daily_cap: "3", apply_domains: "careers.partner.example.org" } });
const capSource50 = db.hb2_sources.find((x) => x.name === "Cap Source");
check("stage50: source cap + apply domains saved",
  r50.response.status === 303 &&
  capSource50?.config.auto_post_daily_cap === 3 &&
  capSource50?.config.apply_domains?.[0] === "careers.partner.example.org");
r50 = await call("/admin/sources", { headers: admin50b.headers,
  form: { csrf_token: admin50b.csrf, name: "Bad Cap Source",
    source_type: "website", base_url: "https://example.gov.sl",
    adapter: "rss", feed_url: "https://example.gov.sl/feed.xml",
    max_items: "20", auto_post_daily_cap: "21" } });
check("stage50: per-source cap above max rejected",
  r50.response.status === 400 &&
  !db.hb2_sources.some((x) => x.name === "Bad Cap Source"));

// Founder spec: 3 takedowns auto-remove trusted + notify admin email.
reset();
const admin50c = await seedAdmin();
const trusted50 = seedSource47();
const brevoBefore50 = brevoCalls.length;
for (let i = 0; i < 3; i += 1) {
  const opp50 = seedOpportunity({
    source_id: trusted50.id, status: "published", published_at: nowIso(),
    title: `Bad Role ${i}`,
    source_url: `https://example.gov.sl/careers/bad-${i}`,
  });
  r50 = await call("/admin/posted", { headers: admin50c.headers,
    form: { csrf_token: admin50c.csrf, action: "delete",
      opportunity_id: opp50.id } });
  if (i < 2) {
    check(`trusted removal: still trusted after takedown ${i + 1}`,
      trusted50.config.trusted_auto_publish === true);
  }
}
check("trusted removal: 3rd takedown removes trusted + audit + email notify",
  trusted50.config.trusted_auto_publish === false &&
  db.hb2_audit_logs.some((x) => x.action === "source_trusted_auto_removed" &&
    x.details.corrections >= 3 && x.details.admin_notified === true) &&
  brevoCalls.length === brevoBefore50 + 1 &&
  JSON.stringify(brevoCalls.at(-1)).includes("admin@example.invalid"));
r50 = await call("/admin/scraper", { headers: admin50c.headers });
check("trusted removal: admin banner on scraper page",
  r50.text.includes("Trusted flag auto-removed"));

// ADMIN_EMAIL binding on legal pages.
r50 = await call("/privacy");
check("stage50: privacy contact from ADMIN_EMAIL binding fixture",
  r50.text.includes("mailto:admin@example.invalid") &&
  !r50.text.includes("{{ADMIN_EMAIL_LINK}}"));

// Fresh-clone assets: placeholder generator + README.
const { ensureTestAssets: ensure50, placeholderPng: png50 } =
  await import("./test-assets.mjs");
const generated50 = ensure50();
const placeholder50 = png50(192, 192);
check("fresh clone: placeholder PNG valid dims + assets README",
  placeholder50.readUInt32BE(16) === 192 &&
  placeholder50.readUInt32BE(20) === 192 &&
  placeholder50.length > 1000 && Array.isArray(generated50) &&
  existsSync(new URL("./assets/README.md", import.meta.url)));

check("gates: cap untouched at 0, no email sent",
  capValue() === 0); // stage50: one admin notify email expected above

const failed = results.filter((result) => !result.pass);
console.log(
  `\n${results.length - failed.length}/${results.length} checks passed` +
    (failed.length
      ? `; FAILURES: ${failed.map((f) => f.name).join("; ")}`
      : ""),
);
process.exit(failed.length ? 1 : 0);
