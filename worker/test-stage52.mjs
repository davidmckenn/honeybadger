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

// --- Stage 51 ---------------------------------------------------------------
import { readFileSync } from "node:fs";
reset();
let r = await call("/health");
check("health: stage 71", r.text.includes('"stage":71'));
r = await call("/");
check("footer: simple footer with categories, Privacy/Terms, copyright",
  r.text.includes('class="site-footer"') && r.text.includes("© 2026 HONEYBADGER") &&
  r.text.includes('href="/privacy"') && r.text.includes('href="/terms"') &&
  r.text.includes("/opportunities/jobs") && !r.text.includes("Made in Sierra Leone"));
const src51 = readFileSync(new URL("./worker.js", import.meta.url), "utf8");
check("sl pack: government/mining/UN/scholarship sources present, unverified marked",
  ["EPA Sierra Leone","FG Gold Careers","Sierra Rutile","UNDP Sierra Leone",
   "Commonwealth Scholarships","Erasmus+","Public Service Commission SL (unverified)",
   "Chevening Scholarships (unverified)"].every((n) => src51.includes(n)) &&
  src51.includes("preReviewed: verified"));
check("diagnostics: plain reason labels in code",
  src51.includes("Source is not marked trusted") &&
  src51.includes("Deadline not stated") && src51.includes("diagnosticsHtml"));

reset();
const admin51 = await seedAdmin();
r = await call("/admin/scraper", { headers: admin51.headers });
check("start: one-button Start HONEYBADGER + plain nav labels",
  r.text.includes("Start HONEYBADGER — find and post opportunities now") &&
  r.text.includes("Check drafts") && r.text.includes("Posted on homepage") &&
  r.text.includes("Add sources"));
r = await call("/admin", { headers: admin51.headers });
check("overview: Start HONEYBADGER button", r.text.includes("▶ Start HONEYBADGER"));

// Start run: ReliefWeb SL RSS item, no deadline, no apply route stated.
externalRoutes.set("https://reliefweb.int/jobs/rss.xml?search=country%3A%22Sierra%20Leone%22", {
  status: 200, contentType: "application/rss+xml",
  body: `<?xml version="1.0"?><rss><channel><item><title>Nurse Vacancy Sierra Leone</title><link>https://reliefweb.int/job/123-nurse</link><description>Vacancy recruitment apply now https://reliefweb.int/job/123-nurse Nursing role in Freetown, Sierra Leone.</description></item></channel></rss>`,
});
aiResponder = () => ({
  title: "Nurse Vacancy Sierra Leone", organization: "Relief Org",
  category: "job", country_code: "SL", location_text: "Freetown",
  is_remote: false, deadline_at: null, application_email: null,
  application_url: null, rewritten_summary: null,
  eligibility: null, benefits: null, requirements: null,
  how_to_apply: null, funding_type: "paid",
});
r = await call("/admin/scraper", { headers: admin51.headers,
  form: { action: "start_honeybadger", csrf_token: admin51.csrf } });
check("start: result page with plain counts + reasons, never silent zero",
  r.response.status === 200 && r.text.includes("Start HONEYBADGER result") &&
  r.text.includes("Why each item did or did not post") &&
  r.text.includes("Posted to homepage:"));
const relief = db.hb2_sources.find((s) => s.name.includes("ReliefWeb Jobs — Sierra Leone"));
check("start: pre-reviewed source inserted active + trusted",
  Boolean(relief) && relief.is_active === true &&
  relief.config.trusted_auto_publish === true &&
  Boolean(relief.terms_reviewed_at) && Boolean(relief.robots_reviewed_at));
check("start: unverified source NOT auto-activated",
  !db.hb2_sources.some((s) => s.name.includes("Public Service Commission")));
const nurse51 = db.hb2_opportunities.find((o) => o.title.includes("Nurse Vacancy"));
check("direct post: trusted RSS no-deadline item published, apply=official link",
  nurse51?.status === "published" && nurse51.deadline_at === null &&
  nurse51.application_url === "https://reliefweb.int/job/123-nurse" &&
  Boolean(nurse51.rewritten_summary), JSON.stringify(nurse51 ?? {}));
r = await call("/");
check("homepage: posted item + Deadline not stated badge",
  r.text.includes("Nurse Vacancy Sierra Leone") &&
  r.text.includes("Deadline not stated"));
check("gates: cap 0, no email sent", capValue() === 0 && brevoCalls.length === 0);


// --- Stage 52: stale lock, fresh lock + reset, job priority ---------------
function seedLock(ageMinutes) {
  const t = new Date(Date.now() - ageMinutes * 60000).toISOString();
  db.hb2_settings.push({ key: "discovery_lock",
    value: { started_at: t }, created_at: t, updated_at: t });
}
function reliefRoute() {
  externalRoutes.set("https://reliefweb.int/jobs/rss.xml?search=country%3A%22Sierra%20Leone%22", {
    status: 200, contentType: "application/rss+xml",
    body: `<?xml version="1.0"?><rss><channel><item><title>Nurse Vacancy Sierra Leone</title><link>https://reliefweb.int/job/123-nurse</link><description>Vacancy recruitment apply now https://reliefweb.int/job/123-nurse Nursing role in Freetown, Sierra Leone.</description></item></channel></rss>`,
  });
  aiResponder = () => ({
    title: "Nurse Vacancy Sierra Leone", organization: "Relief Org",
    category: "job", country_code: "SL", location_text: "Freetown",
    is_remote: false, deadline_at: null, application_email: null,
    application_url: null, rewritten_summary: null,
    eligibility: null, benefits: null, requirements: null,
    how_to_apply: null, funding_type: "paid",
  });
}
reset();
const admin52 = await seedAdmin();
seedLock(11); reliefRoute();
r = await call("/admin/scraper", { headers: admin52.headers,
  form: { action: "start_honeybadger", csrf_token: admin52.csrf } });
check("stale lock: Start recovers lock, runs discovery, posts",
  r.text.includes("Stale engine lock recovered") &&
  db.hb2_opportunities.some((o) => o.status === "published") &&
  db.hb2_audit_logs.some((a) => a.action === "discovery_stale_lock_recovered") &&
  !db.hb2_settings.some((x) => x.key === "discovery_lock"),
  r.text.slice(0, 400));
r = await call("/");
check("stale lock: homepage shows posted item",
  r.text.includes("Nurse Vacancy Sierra Leone"));

reset();
const admin52b = await seedAdmin();
seedLock(1); reliefRoute();
r = await call("/admin/scraper", { headers: admin52b.headers,
  form: { action: "start_honeybadger", csrf_token: admin52b.csrf } });
check("fresh lock: result page shows plain skipped reason, never silent",
  r.text.includes("Discovery was skipped") &&
  r.text.includes("Reset engine lock") &&
  r.text.includes("Discovery skipped: another run holds the engine lock") &&
  db.hb2_audit_logs.some((a) => a.action === "discovery_skipped_locked" &&
    a.details?.lock_age_ms != null));
r = await call("/admin/scraper", { headers: admin52b.headers });
check("scraper page: engine lock status + Reset engine lock button",
  r.text.includes("Engine lock") && r.text.includes("Reset engine lock"));
r = await call("/admin/scraper", { headers: admin52b.headers,
  form: { action: "reset_engine_lock", csrf_token: admin52b.csrf } });
check("reset: lock deleted + audited + notice",
  r.response.status === 303 &&
  r.response.headers.get("location")?.includes("engine_lock_reset") &&
  !db.hb2_settings.some((x) => x.key === "discovery_lock") &&
  db.hb2_audit_logs.some((a) => a.action === "engine_lock_reset"));
r = await call("/admin/scraper", { headers: admin52b.headers,
  form: { action: "start_honeybadger", csrf_token: admin52b.csrf } });
check("after reset: Start posts to homepage",
  db.hb2_opportunities.some((o) => o.status === "published"));

reset();
const admin52c = await seedAdmin();
const applicant52 = seedApplicant();
for (let i = 0; i < 12; i += 1) {
  seedJob("match_applicant", { applicant_id: applicant52.id },
    { priority: 999 });
}
reliefRoute();
// Trusted active ReliefWeb SL source so scrape posts.
db.hb2_sources.push(applyDefaults("hb2_sources", {
  id: randomUUID(), name: "ReliefWeb Jobs — Sierra Leone",
  source_type: "rss", base_url: "https://reliefweb.int/jobs",
  is_active: true, terms_reviewed_at: nowIso(), robots_reviewed_at: nowIso(),
  config: { adapter: "rss", trusted_auto_publish: true,
    feed_url: "https://reliefweb.int/jobs/rss.xml?search=country%3A%22Sierra%20Leone%22",
    category_default: "job", country_default: "SL", max_items: 20,
    link_pattern: "/*" },
}));
r = await call("/admin/scraper", { headers: admin52c.headers,
  form: { action: "start_scrape", category: "job", country: "SL",
    csrf_token: admin52c.csrf } });
const doneTypes = db.hb2_audit_logs
  .filter((a) => a.action === "job_done").map((a) => a.details?.job_type);
check("priority: scrape + poster run before old match jobs",
  doneTypes[0] === "scrape_run" && doneTypes[1] === "post_opportunities",
  doneTypes.join(","));
check("priority: scrape/post jobs done, item published",
  db.hb2_jobs.filter((j) => ["scrape_run", "post_opportunities"]
    .includes(j.job_type)).every((j) => j.status === "done") &&
  db.hb2_opportunities.some((o) => o.status === "published"));
const started52 = db.hb2_audit_logs.find((a) => a.action === "scraper_started");
check("priority: audit shows by_type + no remaining priority jobs",
  started52?.details?.by_type?.scrape_run === 1 &&
  started52?.details?.remaining_priority_jobs === 0,
  JSON.stringify(started52?.details ?? {}));
check("gates: cap 0, no email (stage 54)",
  capValue() === 0 && brevoCalls.length === 0);

const failed51 = results.filter((x) => !x.pass);
console.log(`\n${results.length - failed51.length}/${results.length} checks passed` +
  (failed51.length ? `; FAILURES: ${failed51.map((x) => x.name).join("; ")}` : ""));
if (failed51.length) process.exitCode = 1;
