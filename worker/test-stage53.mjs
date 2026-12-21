/**
 * HONEYBADGER HB2 Worker — Stage 53 local test harness (password login).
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
  if (["hb2_login_tokens", "hb2_admin_login_tokens"].includes(table)) {
    out.expires_at = out.expires_at ??
      new Date(Date.now() + 10 * 60 * 1000).toISOString();
    out.consumed_at = out.consumed_at ?? null;
    out.invalidated_at = out.invalidated_at ?? null;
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
    if (fn === "hb2_consume_login_token") {
      const token = db.hb2_login_tokens.find(
        (r) => r.token_hash === args.p_token_hash &&
          r.purpose === "set_password" && !r.consumed_at &&
          !r.invalidated_at && r.expires_at > nowIso(),
      );
      if (!token) return jsonMock(null);
      token.consumed_at = nowIso();
      const applicant = db.hb2_applicants.find((r) => r.id === token.applicant_id);
      if (applicant && !applicant.email_verified_at) {
        applicant.email_verified_at = nowIso();
      }
      return jsonMock(token.applicant_id);
    }
    if (fn === "hb2_consume_admin_login_token") {
      const token = db.hb2_admin_login_tokens.find(
        (r) => r.token_hash === args.p_token_hash &&
          r.purpose === "admin_set_password" && !r.consumed_at &&
          !r.invalidated_at && r.expires_at > nowIso() &&
          db.hb2_admin_allowlist.some(
            (a) => a.email_normalized === r.email_normalized && a.is_active,
          ),
      );
      if (!token) return jsonMock(null);
      token.consumed_at = nowIso();
      return jsonMock(token.email_normalized);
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

// --- Stage 53: password login, passwordless removed -------------------------
import { readFileSync } from "node:fs";
const PW = "Synthetic-Password-53";
const PW_NEW = "Synthetic-Password-New-53";
const tokenFrom = (email) =>
  email?.textContent?.match(/password code is:\s*(\d{6})/)?.[1] ?? null;

reset();
let r = await call("/health");
check("health: stage 71", r.text.includes('"stage":71'));

r = await call("/sign-in");
check("sign-in page: email + password, show/hide, caps warning, forgot link",
  r.text.includes('name="password"') &&
    r.text.includes('autocomplete="current-password"') &&
    r.text.includes("data-password-toggle") &&
    r.text.includes("Caps Lock is on") &&
    r.text.includes('href="/forgot-password"') &&
    !r.text.includes("Email me a sign-in link"));
r = await call("/register");
check("register page: password + confirm, min length hint",
  r.text.includes('name="password"') &&
    r.text.includes('name="confirm_password"') &&
    r.text.includes('autocomplete="new-password"') &&
    r.text.includes("At least 10 characters"));
r = await call("/admin/sign-in");
check("admin sign-in page: email + password + forgot link",
  r.text.includes('name="password"') &&
    r.text.includes('href="/admin/forgot-password"') &&
    !r.text.includes("Email me a sign-in link"));

// Weak / mismatched registration passwords rejected, no account.
r = await call("/register", { form: {
  full_name: "Weak Synthetic", email: "weak@example.invalid",
  password: "short", confirm_password: "short",
  consent_ai_processing: "yes",
} });
check("register weak password: 400, no account",
  r.response.status === 400 &&
    r.text.includes("at least 10 characters") &&
    !db.hb2_applicants.some((a) => a.email_normalized === "weak@example.invalid"));
r = await call("/register", { form: {
  full_name: "Mismatch Synthetic", email: "mismatch@example.invalid",
  password: PW, confirm_password: PW_NEW,
  consent_ai_processing: "yes",
} });
check("register mismatched passwords: 400, no account",
  r.response.status === 400 &&
    r.text.includes("do not match") &&
    !db.hb2_applicants.some((a) => a.email_normalized === "mismatch@example.invalid"));

// Registration sets password directly + signs in, no email link.
r = await call("/register", { form: {
  full_name: "Password Synthetic", email: "pw@example.invalid",
  password: PW, confirm_password: PW, consent_ai_processing: "yes",
} });
const pwApplicant = db.hb2_applicants.find(
  (a) => a.email_normalized === "pw@example.invalid",
);
check("register: 303 signed in, salted PBKDF2 hash, no email/token",
  r.response.status === 303 &&
    (r.response.headers.get("set-cookie") ?? "").includes("Max-Age=2592000") &&
    /^pbkdf2-sha256\$100000\$[0-9a-f]{64}$/.test(pwApplicant?.password_hash ?? "") &&
    /^[0-9a-f]{32}$/.test(pwApplicant?.password_salt ?? "") &&
    brevoCalls.length === 0 && db.hb2_login_tokens.length === 0 &&
    !JSON.stringify(db.hb2_applicants).includes(PW));

// Password sign-in success / wrong / unknown generic.
r = await call("/sign-in", { form: { email: "pw@example.invalid", password: PW } });
check("login correct: 303 /account + 30-day cookie",
  r.response.status === 303 &&
    r.response.headers.get("location") === "/account" &&
    (r.response.headers.get("set-cookie") ?? "").includes("hb_session="));
const wrong = await call("/sign-in", {
  form: { email: "pw@example.invalid", password: "Wrong-Password-53" },
});
const unknown = await call("/sign-in", {
  form: { email: "ghost@example.invalid", password: PW },
});
check("login wrong vs unknown: identical generic failure, no email",
  wrong.response.status === 400 && unknown.response.status === 400 &&
    wrong.text.replaceAll("pw@example.invalid", "E") ===
      unknown.text.replaceAll("ghost@example.invalid", "E") &&
    brevoCalls.length === 0);

// Email-only POST can no longer sign anyone in (passwordless removed).
const sessionsBefore = db.hb2_applicant_sessions.length;
r = await call("/sign-in", { form: { email: "pw@example.invalid" } });
check("passwordless removed: email-only sign-in fails, no session/email",
  r.response.status === 400 &&
    db.hb2_applicant_sessions.length === sessionsBefore &&
    brevoCalls.length === 0);

// Existing account without a password: login generic, set via link.
const legacy = seedApplicant({ email_normalized: "legacy@example.invalid" });
const legacyAuth = await authFor(legacy);
r = await call("/sign-in", {
  form: { email: "legacy@example.invalid", password: PW },
});
check("legacy no-password login: generic failure",
  r.response.status === 400 && r.text.includes("do not match"));
r = await call("/forgot-password", {
  form: { email: "legacy@example.invalid" },
});
const legacyToken = tokenFrom(brevoCalls[brevoCalls.length - 1]);
check("legacy forgot: generic page + set-password link emailed",
  r.response.status === 200 && r.text.includes("Check your email") &&
    Boolean(legacyToken) &&
    brevoCalls[brevoCalls.length - 1].subject.includes("Set your") &&
    db.hb2_login_tokens.at(-1).purpose === "set_password");
r = await call("/auth/confirm", { form: {
  email: "legacy@example.invalid", code: legacyToken, password: "short", confirm_password: "short",
} });
check("set-password weak: 400, token unburned",
  r.response.status === 400 && !db.hb2_login_tokens.at(-1).consumed_at);
r = await call("/auth/confirm", { form: {
  email: "legacy@example.invalid", code: legacyToken, password: PW, confirm_password: PW,
} });
check("set-password valid: 303, hash stored, old sessions revoked",
  r.response.status === 303 &&
    /^pbkdf2-sha256\$/.test(legacy.password_hash ?? "") &&
    db.hb2_applicant_sessions
      .filter((row) => row.applicant_id === legacy.id)
      .slice(0, -1)
      .every((row) => row.revoked_at !== null));
r = await call("/account", { headers: legacyAuth.headers });
check("set-password: pre-reset session no longer works",
  r.response.status === 302);
r = await call("/sign-in", {
  form: { email: "legacy@example.invalid", password: PW },
});
check("legacy login after set: 303", r.response.status === 303);

// Reset: new password replaces old.
await call("/forgot-password", { form: { email: "legacy@example.invalid" } });
const resetToken = tokenFrom(brevoCalls[brevoCalls.length - 1]);
r = await call("/auth/confirm", { form: {
  email: "legacy@example.invalid", code: resetToken, password: PW_NEW, confirm_password: PW_NEW,
} });
check("reset valid: 303", r.response.status === 303);
r = await call("/sign-in", {
  form: { email: "legacy@example.invalid", password: PW },
});
check("reset: old password rejected", r.response.status === 400);
r = await call("/sign-in", {
  form: { email: "legacy@example.invalid", password: PW_NEW },
});
check("reset: new password accepted", r.response.status === 303);

// Login rate limit: 5 attempts/hour per email, 6th blocked generically
// even with the correct password.
reset();
await call("/register", { form: {
  full_name: "Rate Synthetic", email: "rate@example.invalid",
  password: PW, confirm_password: PW, consent_ai_processing: "yes",
} });
for (let i = 0; i < 5; i += 1) {
  await call("/sign-in", {
    form: { email: "rate@example.invalid", password: "Wrong-Password-53" },
  });
}
r = await call("/sign-in", {
  form: { email: "rate@example.invalid", password: PW },
});
check("login rate limit: 6th attempt generic failure despite correct password",
  r.response.status === 400 && r.text.includes("do not match") &&
    db.hb2_audit_logs.some(
      (a) => a.action === "login_failed" && a.details?.reason === "rate_limited",
    ));

// Admin: no password -> generic; forgot link sets it; then password login.
reset();
const adminSeed = await seedAdmin();
db.hb2_admin_sessions = [];
r = await call("/admin/sign-in", {
  form: { email: ADMIN_EMAIL, password: PW },
});
check("admin no-password login: generic failure, no session",
  r.response.status === 400 && db.hb2_admin_sessions.length === 0);
const brevoBeforeAdmin = brevoCalls.length;
r = await call("/admin/forgot-password", {
  form: { email: "nobody@example.invalid" },
});
check("admin forgot unknown: generic page, no email",
  r.response.status === 200 && r.text.includes("Check your email") &&
    brevoCalls.length === brevoBeforeAdmin);
r = await call("/admin/forgot-password", { form: { email: ADMIN_EMAIL } });
const adminToken = tokenFrom(brevoCalls[brevoCalls.length - 1]);
check("admin forgot: set-password link emailed, purpose recorded",
  r.response.status === 200 && Boolean(adminToken) &&
    db.hb2_admin_login_tokens.at(-1).purpose === "admin_set_password");
r = await call("/admin/auth/confirm", { form: {
  email: ADMIN_EMAIL, code: adminToken, password: PW, confirm_password: PW,
} });
const adminCookie = r.response.headers.get("set-cookie") ?? "";
check("admin set-password: 303 /admin, 30-day /admin cookie, hash stored",
  r.response.status === 303 &&
    r.response.headers.get("location") === "/admin" &&
    adminCookie.includes("Path=/admin") &&
    adminCookie.includes("Max-Age=2592000") &&
    /^pbkdf2-sha256\$100000\$[0-9a-f]{64}$/.test(
      adminSeed.admin.password_hash ?? "",
    ) &&
    !JSON.stringify(db.hb2_admin_allowlist).includes(PW));
r = await call("/admin/sign-in", {
  form: { email: ADMIN_EMAIL, password: "Wrong-Password-53" },
});
check("admin wrong password: generic failure", r.response.status === 400);
r = await call("/admin/sign-in", {
  form: { email: ADMIN_EMAIL, password: PW },
});
check("admin password login: 303 /admin",
  r.response.status === 303 &&
    r.response.headers.get("location") === "/admin");

// Admin forgot rate limit + audit hygiene + privacy copy + source scan.
for (let i = 0; i < 6; i += 1) {
  r = await call("/admin/forgot-password", {
    form: { email: "rate-admin@example.invalid" },
  });
}
check("admin forgot rate limit: still generic, audited rate_limited",
  r.response.status === 200 && r.text.includes("Check your email") &&
    db.hb2_audit_logs.some(
      (a) => a.action === "admin_set_password_requested" &&
        a.details?.result === "rate_limited",
    ));
check("audit: no plaintext passwords anywhere",
  !JSON.stringify(db.hb2_audit_logs).includes(PW) &&
    !JSON.stringify(db.hb2_audit_logs).includes(PW_NEW));
r = await call("/privacy");
check("privacy: password hashing copy, no passwordless claim",
  r.text.includes("salted, one-way") &&
    !r.text.includes("has no passwords"));
const src53 = readFileSync(new URL("./worker.js", import.meta.url), "utf8");
check("source: no passwordless sign-in routes/copy remain",
  !src53.includes('purpose: "sign_in"') &&
    !src53.includes('purpose: "admin_sign_in"') &&
    !src53.includes("Email me a sign-in link") &&
    src53.includes("PBKDF2") &&
    src53.includes('purpose: "set_password"') &&
    src53.includes('purpose: "admin_set_password"'));
check("cap untouched at 0, no application email sent",
  capValue() === 0 &&
    brevoCalls.every((c) => /password/i.test(c.subject)));

const failed53 = results.filter((entry) => !entry.pass);
console.log(
  `\n${results.length - failed53.length}/${results.length} checks passed` +
    (failed53.length
      ? `; FAILURES: ${failed53.map((f) => f.name).join("; ")}`
      : ""),
);
process.exitCode = failed53.length ? 1 : 0;
