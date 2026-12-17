/**
 * HONEYBADGER HB2 Worker — Stage 12 local test harness (profile photos, account pages, single human admin).
 *
 * Mocks PostgREST (filters, ordering, projection, unique violations,
 * missing REVIEW-006 tables/columns), discovery fetches, Storage,
 * Brevo and OpenRouter entirely in memory. No network, synthetic data
 * only. Core assertions: avatar precedence (uploaded > email photo
 * with opt-out > initial), upload validation, account hubs with back
 * arrows, and graceful degradation before REVIEW-007 columns exist.
 *
 * Run: node test-stage11.mjs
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
let templateColumns = true;
let profileColumns = true;
let aiResponder = null;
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
    const raw = aiResponder ? aiResponder(prompt) : "Synthetic AI reply.";
    const content = typeof raw === "string" ? raw : JSON.stringify(raw);
    return jsonMock({ choices: [{ message: { content } }] });
  }
  if (url.hostname !== "example.supabase.co") {
    let spec = externalRoutes.get(url.href);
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
    title: "Synthetic Programme Officer",
    organization: "Synthetic Relief Org",
    category: "job",
    country_code: "SL",
    location_text: "Freetown",
    source_url: `https://example.invalid/jobs/${randomUUID()}`,
    application_email: "jobs@synthetic.example.invalid",
    rewritten_summary: "A synthetic programme role in Sierra Leone.",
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
const PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4,
]);
function futureDateText(days) {
  const date = daysFromNow(days);
  return date.toLocaleDateString("en-GB", {
    day: "numeric", month: "long", year: "numeric", timeZone: "UTC",
  });
}

// --- Health + registration photo ------------------------------------------------

reset();
let r = await call("/health");
check("health: stage 57", r.text.includes('"stage":57'));

r = await call("/register");
check("register: optional profile photo field, multipart",
  r.response.status === 200 &&
  r.text.includes('enctype="multipart/form-data"') &&
  r.text.includes('name="photo"') &&
  r.text.includes("first letter of your email"));

function registerForm({ name, email, photoFile = null }) {
  const form = new FormData();
  form.set("full_name", name);
  form.set("email", email);
  form.set("consent_ai_processing", "yes");
  form.set("password", "Synthetic-Password-53");
  form.set("confirm_password", "Synthetic-Password-53");
  if (photoFile) form.set("photo", photoFile);
  return form;
}
const pngFile = (name = "me.png") =>
  new File([PNG_BYTES], name, { type: "image/png" });

r = await call("/register", {
  formData: registerForm({
    name: "Photo Applicant",
    email: "photo@example.invalid",
    photoFile: pngFile(),
  }),
});
const photoApplicant = db.hb2_applicants.find(
  (a) => a.email_normalized === "photo@example.invalid",
);
check("register: PNG photo stored in public bucket + avatar_url",
  r.response.status === 303 &&
  photoApplicant &&
  photoApplicant.avatar_url ===
    `https://example.supabase.co/storage/v1/object/public/hb2-public-assets/avatars/${photoApplicant.id}.png` &&
  storageObjects.has(
    `hb2-public-assets/avatars/${photoApplicant.id}.png`,
  ));

r = await call("/register", {
  formData: registerForm({
    name: "Bad Photo",
    email: "badphoto@example.invalid",
    photoFile: new File(["not an image"], "me.png", { type: "image/png" }),
  }),
});
check("register: non-image photo rejected, no account",
  r.response.status === 400 &&
  r.text.includes("PNG, JPEG or WebP") &&
  !db.hb2_applicants.some(
    (a) => a.email_normalized === "badphoto@example.invalid",
  ));

const oversize = new Uint8Array(2 * 1024 * 1024 + 1);
oversize.set(PNG_BYTES);
r = await call("/register", {
  formData: registerForm({
    name: "Big Photo",
    email: "bigphoto@example.invalid",
    photoFile: new File([oversize], "big.png", { type: "image/png" }),
  }),
});
check("register: oversize photo rejected, no account",
  r.response.status === 400 &&
  r.text.includes("2 MB or smaller") &&
  !db.hb2_applicants.some(
    (a) => a.email_normalized === "bigphoto@example.invalid",
  ));

const storageBeforeExisting = storageObjects.size;
r = await call("/register", {
  formData: registerForm({
    name: "Photo Applicant Again",
    email: "photo@example.invalid",
    photoFile: pngFile("other.png"),
  }),
});
check("register: existing email photo discarded, generic response",
  r.response.status === 200 &&
  storageObjects.size === storageBeforeExisting &&
  db.hb2_applicants.filter(
    (a) => a.email_normalized === "photo@example.invalid",
  ).length === 1);

r = await call("/register", {
  formData: registerForm({
    name: "No Photo Applicant",
    email: "nophoto@example.invalid",
  }),
});
const noPhoto = db.hb2_applicants.find(
  (a) => a.email_normalized === "nophoto@example.invalid",
);
check("register: without photo account created, avatar empty",
  r.response.status === 303 && noPhoto && !noPhoto.avatar_url);

// --- Avatar precedence: uploaded > email photo > initial ------------------------

const photoAuth = await authFor(photoApplicant);
r = await call("/", { headers: photoAuth.headers });
check("sidebar: profile block links account with uploaded photo",
  r.text.includes('class="profile-block" href="/account"') &&
  r.text.includes(photoApplicant.avatar_url) &&
  r.text.includes("Photo Applicant") &&
  r.text.includes('aria-label="Account settings"'));

const noPhotoAuth = await authFor(noPhoto);
const expectedGravatar =
  `https://www.gravatar.com/avatar/${await sha256Hex("nophoto@example.invalid")}?s=256&amp;d=404&amp;r=g`;
r = await call("/account", { headers: noPhotoAuth.headers });
check("avatar: email photo (Gravatar d=404) when no upload, initial fallback present",
  r.response.status === 200 &&
  r.text.includes(expectedGravatar) &&
  r.text.includes("data-avatar-tile") &&
  r.text.includes(">N</span>"));
check("account: back arrow, sections, mode, sign out",
  r.text.includes('aria-label="Back to home"') &&
  r.text.includes("Account management") &&
  r.text.includes("Application mode") &&
  r.text.includes("What HONEYBADGER remembers") &&
  r.text.includes("Notifications") &&
  r.text.includes("Documents") &&
  r.text.includes("My applications") &&
  r.text.includes("Appearance") &&
  r.text.includes("Review first") &&
  r.text.includes("Daily send limit") &&
  r.text.includes("Sign out"));

r = await call("/account/profile", {
  headers: noPhotoAuth.headers,
  form: { csrf_token: noPhotoAuth.csrf, full_name: "Renamed Applicant" },
});
check("account: profile save renames + email-photo opt-out",
  r.response.status === 303 &&
  noPhoto.full_name === "Renamed Applicant" &&
  noPhoto.use_email_photo === false);
r = await call("/account", { headers: noPhotoAuth.headers });
check("avatar: opt-out renders no Gravatar, email-initial tile only",
  !r.text.includes("gravatar.com") &&
  r.text.includes(">N</span>") &&
  !r.text.includes("data-avatar-img"));

// --- Account photo upload / validation / removal --------------------------------

const uploadForm = new FormData();
uploadForm.set("csrf_token", noPhotoAuth.csrf);
uploadForm.set("photo", pngFile());
r = await call("/account/photo", {
  headers: noPhotoAuth.headers,
  formData: uploadForm,
});
check("account: photo upload stored + avatar_url set",
  r.response.status === 303 &&
  noPhoto.avatar_url ===
    `https://example.supabase.co/storage/v1/object/public/hb2-public-assets/avatars/${noPhoto.id}.png` &&
  storageObjects.has(`hb2-public-assets/avatars/${noPhoto.id}.png`));

const badUpload = new FormData();
badUpload.set("csrf_token", noPhotoAuth.csrf);
badUpload.set(
  "photo",
  new File(["plain text"], "x.jpg", { type: "image/jpeg" }),
);
r = await call("/account/photo", {
  headers: noPhotoAuth.headers,
  formData: badUpload,
});
check("account: wrong-type photo rejected 400",
  r.response.status === 400 && r.text.includes("PNG, JPEG or WebP"));

const bigUpload = new FormData();
bigUpload.set("csrf_token", noPhotoAuth.csrf);
bigUpload.set("photo", new File([oversize], "big.png", { type: "image/png" }));
r = await call("/account/photo", {
  headers: noPhotoAuth.headers,
  formData: bigUpload,
});
check("account: oversize photo rejected 400",
  r.response.status === 400 && r.text.includes("2 MB or smaller"));

r = await call("/account/photo/delete", {
  headers: noPhotoAuth.headers,
  form: { csrf_token: noPhotoAuth.csrf },
});
check("account: photo removal deletes object + clears column",
  r.response.status === 303 &&
  !noPhoto.avatar_url &&
  !storageObjects.has(`hb2-public-assets/avatars/${noPhoto.id}.png`));

// --- Application detail self avatar ----------------------------------------------

const detailOpp = seedOpportunity({ title: "Avatar Detail Role" });
const detailApplication = applyDefaults("hb2_applications", {
  applicant_id: photoApplicant.id,
  opportunity_id: detailOpp.id,
  status: "draft",
  application_content: {},
});
db.hb2_applications.push(detailApplication);
r = await call(`/applications/${detailApplication.id}`, {
  headers: photoAuth.headers,
});
check("application detail: applying-as avatar shown",
  r.response.status === 200 &&
  r.text.includes("Applying as Photo Applicant") &&
  r.text.includes(photoApplicant.avatar_url));

// --- Admin account ----------------------------------------------------------------

reset();
const adminAuth = await seedAdmin();
r = await call("/admin/account", { headers: adminAuth.headers });
check("admin account: back arrow, profile, summary, quick links",
  r.response.status === 200 &&
  r.text.includes('aria-label="Back to admin dashboard"') &&
  r.text.includes("only human admin") &&
  r.text.includes("System overview") &&
  r.text.includes("Send cap 0") &&
  r.text.includes('href="/admin/post-opportunity"') &&
  r.text.includes('href="/admin/sources"') &&
  r.text.includes('href="/admin/settings"') &&
  r.text.includes("Sign out"));
check("admin sidebar: profile block links admin account",
  r.text.includes('class="profile-block" href="/admin/account"') &&
  r.text.includes('aria-label="Account settings"'));

r = await call("/admin/account/profile", {
  headers: adminAuth.headers,
  form: {
    csrf_token: adminAuth.csrf,
    display_name: "Abu David",
    use_email_photo: "yes",
  },
});
check("admin account: display name saved",
  r.response.status === 303 && adminAuth.admin.display_name === "Abu David");

const adminUpload = new FormData();
adminUpload.set("csrf_token", adminAuth.csrf);
adminUpload.set("photo", pngFile("admin.png"));
r = await call("/admin/account/photo", {
  headers: adminAuth.headers,
  formData: adminUpload,
});
check("admin account: photo upload stored",
  r.response.status === 303 &&
  adminAuth.admin.avatar_url ===
    `https://example.supabase.co/storage/v1/object/public/hb2-public-assets/avatars/${adminAuth.admin.id}.png` &&
  storageObjects.has(`hb2-public-assets/avatars/${adminAuth.admin.id}.png`));

r = await call("/admin/account/photo/delete", {
  headers: adminAuth.headers,
  form: { csrf_token: adminAuth.csrf },
});
check("admin account: photo removal deletes object + clears column",
  r.response.status === 303 &&
  !adminAuth.admin.avatar_url &&
  !storageObjects.has(`hb2-public-assets/avatars/${adminAuth.admin.id}.png`));

r = await call("/admin/account/profile", {
  headers: adminAuth.headers,
  form: { csrf_token: adminAuth.csrf, display_name: "Abu David" },
});
r = await call("/admin/account", { headers: adminAuth.headers });
check("admin avatar: opt-out renders email initial, no Gravatar",
  adminAuth.admin.use_email_photo === false &&
  !r.text.includes("gravatar.com") &&
  r.text.includes(">S</span>"));

const listedApplicant = seedApplicant({
  full_name: "Listed Person",
  email_normalized: "listed@example.invalid",
});
r = await call("/admin/applicants", { headers: adminAuth.headers });
check("admin applicants: avatar beside name",
  r.response.status === 200 &&
  r.text.includes("Listed Person") &&
  r.text.includes("avatar avatar-sm") &&
  r.text.includes("gravatar.com"));

// --- Degradation pre-REVIEW-007 -----------------------------------------------------

reset();
profileColumns = false;
const degradedApplicant = seedApplicant({
  full_name: "Degraded Person",
  email_normalized: "degraded@example.invalid",
});
const degradedAuth = await authFor(degradedApplicant);
r = await call("/account", { headers: degradedAuth.headers });
check("degradation: account renders without profile columns",
  r.response.status === 200 && r.text.includes("Degraded Person"));
const degradedUpload = new FormData();
degradedUpload.set("csrf_token", degradedAuth.csrf);
degradedUpload.set("photo", pngFile());
const storageBeforeDegraded = storageObjects.size;
r = await call("/account/photo", {
  headers: degradedAuth.headers,
  formData: degradedUpload,
});
check("degradation: photo upload explains, object cleaned up",
  r.response.status === 400 &&
  r.text.includes("not switched on yet") &&
  storageObjects.size === storageBeforeDegraded);
r = await call("/register", {
  formData: registerForm({
    name: "Degraded Register",
    email: "degraded-register@example.invalid",
    photoFile: pngFile(),
  }),
});
check("degradation: register with photo still creates account",
  r.response.status === 303 &&
  db.hb2_applicants.some(
    (a) => a.email_normalized === "degraded-register@example.invalid",
  ) &&
  storageObjects.size === storageBeforeDegraded);
const degradedAdmin = await seedAdmin();
r = await call("/admin/account", { headers: degradedAdmin.headers });
check("degradation: admin account renders without profile columns",
  r.response.status === 200 && r.text.includes("only human admin"));
r = await call("/admin/account/profile", {
  headers: degradedAdmin.headers,
  form: { csrf_token: degradedAdmin.csrf, display_name: "Nobody" },
});
check("degradation: admin profile save refused cleanly",
  r.response.status === 400 && r.text.includes("not switched on yet"));
profileColumns = true;

check("gates: cap untouched at 0", capValue() === 0);


const failed = results.filter((result) => !result.pass);
console.log(
  `\n${results.length - failed.length}/${results.length} checks passed` +
    (failed.length
      ? `; FAILURES: ${failed.map((f) => f.name).join("; ")}`
      : ""),
);
if (failed.length) process.exit(1);
