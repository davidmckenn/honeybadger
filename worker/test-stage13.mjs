/**
 * HONEYBADGER HB2 Worker — Stage 13 local test harness (account/settings UI: profile bar, account hub, manage sub-pages).
 *
 * Mocks PostgREST (filters, ordering, projection, unique violations,
 * missing REVIEW-006 tables/columns), discovery fetches, Storage,
 * Brevo and OpenRouter entirely in memory. No network, synthetic data
 * only. Core assertions: sidebar profile bar (avatar/name, bell with
 * unread badge, gear), account hub structure with grouped rows and
 * real status text, manage sub-page forms, admin variant, back
 * arrows, sign-out rows.
 *
 * Run: node test-stage13.mjs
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
// --- Health + sidebar profile bar --------------------------------------------

reset();
let r = await call("/health");
check("health: stage 71", r.text.includes('"stage":71'));

const applicant = seedApplicant({
  full_name: "Hub Applicant",
  email_normalized: "hub@example.invalid",
  application_mode: "review_first",
  daily_send_limit: 3,
});
grantConsents(applicant, ["ai_processing", "opportunity_matching"]);
const auth = await authFor(applicant);
const opp = seedOpportunity({ title: "Hub Role" });
db.hb2_matches.push(applyDefaults("hb2_matches", {
  applicant_id: applicant.id, opportunity_id: opp.id,
  score: 80, reasons: ["country_match"], status: "new",
}));
db.hb2_applications.push(applyDefaults("hb2_applications", {
  applicant_id: applicant.id, opportunity_id: opp.id, status: "draft",
}));
db.hb2_applicant_documents.push(applyDefaults("hb2_applicant_documents", {
  applicant_id: applicant.id, document_type: "cv",
  original_filename: "cv.pdf", storage_path: "applicants/x/cv.pdf",
  mime_type: "application/pdf", size_bytes: 10, content_hash: "a".repeat(64),
}));
db.hb2_saved_opportunities.push({
  applicant_id: applicant.id, opportunity_id: opp.id, created_at: nowIso(),
});
for (let i = 0; i < 3; i += 1) {
  db.hb2_notifications.push(applyDefaults("hb2_notifications", {
    applicant_id: applicant.id, kind: "match_found",
    title: `Notice ${i}`, body: "Synthetic",
  }));
}
db.hb2_notifications.push(applyDefaults("hb2_notifications", {
  applicant_id: applicant.id, kind: "match_found",
  title: "Read notice", body: "Synthetic", read_at: nowIso(),
}));
db.hb2_memories.push(applyDefaults("hb2_memories", {
  owner_type: "applicant", owner_id: applicant.id,
  memory_type: "preference", key: "preferred_categories",
  value: { categories: ["scholarship"] }, confidence: 0.9, source: "explicit",
}));
db.hb2_memories.push(applyDefaults("hb2_memories", {
  owner_type: "applicant", owner_id: applicant.id,
  memory_type: "outcome", key: "last_outcome",
  value: { outcome: "interview" }, confidence: 1, source: "system",
}));

r = await call("/", { headers: auth.headers });
check("sidebar: profile bar avatar+name, bell badge, gear",
  r.response.status === 200 &&
  r.text.includes('class="profile-bar"') &&
  r.text.includes('class="profile-block" href="/account"') &&
  r.text.includes("Hub Applicant") &&
  r.text.includes('href="/notifications" aria-label="Notifications, 3 unread"') &&
  r.text.includes('class="icon-button-badge"') &&
  r.text.includes(">3</span>") &&
  r.text.includes('href="/account" aria-label="Account settings"') &&
  r.text.includes("<svg"));
check("sidebar: no sign-out form in bar (hub owns sign out)",
  !r.text.includes('action="/logout"'));

// --- Applicant account hub -----------------------------------------------------

r = await call("/account", { headers: auth.headers });
check("hub: back arrow, big avatar, name, subtitle (no email), manage pill",
  r.response.status === 200 &&
  r.text.includes('aria-label="Back to home"') &&
  r.text.includes("avatar avatar-xl") &&
  r.text.includes("<h1>Hub Applicant</h1>") &&
  r.text.includes("Applicant account") &&
  !r.text.includes("hub@example.invalid") &&
  r.text.includes('class="account-manage-pill" href="/account/manage"') &&
  r.text.includes("Account management"));
check("hub: group 1 rows with real statuses",
  r.text.includes("Application mode") && r.text.includes("Review first") &&
  r.text.includes("Daily send limit") && r.text.includes("3 per day") &&
  r.text.includes("Profile photo") && r.text.includes("Email photo") &&
  r.text.includes("Appearance") && r.text.includes("data-theme-status"));
check("hub: group 2 rows memory/notifications/consents statuses",
  r.text.includes("What HONEYBADGER remembers") &&
  r.text.includes("On · 2 memories") &&
  r.text.includes('href="/settings#memories"') &&
  r.text.includes("Notifications") && r.text.includes("3 unread") &&
  r.text.includes("Consents") && r.text.includes("2 of 4 granted") &&
  r.text.includes('href="/settings#consents"'));
check("hub: group 3 rows counts",
  r.text.includes("My applications") && r.text.includes("1 application") &&
  r.text.includes("Documents") && r.text.includes("1 document") &&
  r.text.includes("Saved opportunities") && r.text.includes("1 saved") &&
  r.text.includes("Matched for you") && r.text.includes("1 match"));
check("hub: grouped cards, icon tiles, chevrons, sign-out row",
  (r.text.match(/class="settings-group"/g) ?? []).length === 4 &&
  r.text.includes("settings-tile tile-coral") &&
  r.text.includes("settings-row-chevron") &&
  r.text.includes('action="/logout"') &&
  r.text.includes("settings-row-danger") &&
  r.text.includes("Sign out") &&
  !r.text.includes("onclick="));

applicant.is_paused = true;
applicant.application_mode = "full_automation";
r = await call("/account", { headers: auth.headers });
check("hub: mode status reflects full automation + paused",
  r.text.includes("Full automation · Paused"));
applicant.is_paused = false;
applicant.application_mode = "review_first";
applicant.use_email_photo = false;
r = await call("/account", { headers: auth.headers });
check("hub: photo status email initial when email photo off",
  r.text.includes("Email initial") && !r.text.includes("gravatar.com"));
applicant.use_email_photo = true;

// --- Manage sub-page -------------------------------------------------------------

r = await call("/account/manage", { headers: auth.headers });
check("manage: back to hub, profile form, photo, appearance",
  r.response.status === 200 &&
  r.text.includes('aria-label="Back to account"') &&
  r.text.includes('href="/account"') &&
  r.text.includes("Account management") &&
  r.text.includes('action="/account/profile"') &&
  r.text.includes("Use my email photo") &&
  r.text.includes('id="photo"') &&
  r.text.includes('action="/account/photo"') &&
  r.text.includes('id="appearance"') &&
  r.text.includes("theme-select-account"));
r = await call("/account/manage");
check("manage: unauthed redirects to sign-in",
  r.response.status === 302 &&
  r.response.headers.get("location") === "/sign-in");

r = await call("/account/profile", {
  headers: auth.headers,
  form: {
    csrf_token: auth.csrf,
    full_name: "Hub Renamed",
    use_email_photo: "yes",
  },
});
check("manage: profile save redirects to manage with notice",
  r.response.status === 303 &&
  (r.response.headers.get("location") ?? "") ===
    "/account/manage?notice=profile_saved" &&
  applicant.full_name === "Hub Renamed");

const pngFile = (name = "me.png") =>
  new File([PNG_BYTES], name, { type: "image/png" });
const uploadForm = new FormData();
uploadForm.set("csrf_token", auth.csrf);
uploadForm.set("photo", pngFile());
r = await call("/account/photo", { headers: auth.headers, formData: uploadForm });
check("manage: photo upload redirects to manage, avatar stored",
  r.response.status === 303 &&
  (r.response.headers.get("location") ?? "") ===
    "/account/manage?notice=photo_updated" &&
  Boolean(applicant.avatar_url));
r = await call("/account", { headers: auth.headers });
check("hub: photo status uploaded after upload",
  r.text.includes("Uploaded") && r.text.includes(applicant.avatar_url));

const badUpload = new FormData();
badUpload.set("csrf_token", auth.csrf);
badUpload.set("photo", new File(["plain text"], "x.jpg", { type: "image/jpeg" }));
r = await call("/account/photo", { headers: auth.headers, formData: badUpload });
check("manage: wrong-type photo error renders manage page 400",
  r.response.status === 400 &&
  r.text.includes("Account management") &&
  r.text.includes("PNG, JPEG or WebP"));

r = await call("/account/photo/delete", {
  headers: auth.headers,
  form: { csrf_token: auth.csrf },
});
check("manage: photo removal redirects to manage, column cleared",
  r.response.status === 303 &&
  (r.response.headers.get("location") ?? "") ===
    "/account/manage?notice=photo_removed" &&
  !applicant.avatar_url);

// --- Settings anchors + matched anchor -------------------------------------------

r = await call("/settings", { headers: auth.headers });
check("settings: consents + memories anchors exist",
  r.response.status === 200 &&
  r.text.includes('id="consents"') &&
  r.text.includes('id="memories"'));
r = await call("/", { headers: auth.headers });
check("home: matched section anchor exists",
  r.text.includes('id="matched"') && r.text.includes("Matched for you"));

// --- Admin hub + manage ------------------------------------------------------------

reset();
const adminAuth = await seedAdmin();
db.hb2_sources[0].is_active = true;
db.hb2_sources[0].config = { last_run_at: nowIso() };
seedOpportunity({ title: "Published Role", status: "published" });
seedOpportunity({ title: "Draft Role", status: "draft" });
const adminApplicant = seedApplicant({ full_name: "Counted Person" });
db.hb2_applications.push(applyDefaults("hb2_applications", {
  applicant_id: adminApplicant.id, opportunity_id: db.hb2_opportunities[0].id,
  status: "failed",
}));

r = await call("/admin", { headers: adminAuth.headers });
check("admin sidebar: profile bar, bell to overview, gear to account",
  r.response.status === 200 &&
  r.text.includes('class="profile-bar"') &&
  r.text.includes('class="profile-block" href="/admin/account"') &&
  r.text.includes("Super admin") &&
  r.text.includes('href="/admin" aria-label="Needs your attention"') &&
  r.text.includes('href="/admin/account" aria-label="Account settings"') &&
  !r.text.includes('action="/admin/logout"'));

r = await call("/admin/account", { headers: adminAuth.headers });
check("admin hub: back arrow, big avatar, name, subtitle (no email), pill, note",
  r.response.status === 200 &&
  r.text.includes('aria-label="Back to admin dashboard"') &&
  r.text.includes("avatar avatar-xl") &&
  r.text.includes("<h1>Super admin</h1>") &&
  r.text.includes("Admin account") &&
  !r.text.includes(ADMIN_EMAIL) &&
  r.text.includes("only human admin") &&
  r.text.includes('class="account-manage-pill" href="/admin/account/manage"'));
check("admin hub: rows with real statuses",
  r.text.includes("System overview") && r.text.includes("Send cap 0") &&
  r.text.includes("Post opportunity") && r.text.includes("1 published") &&
  r.text.includes("Opportunities") && r.text.includes("1 drafts") &&
  r.text.includes("Discovery sources") && r.text.includes("1 of 1 active") &&
  r.text.includes("Applicants") &&
  r.text.includes("Applications") && r.text.includes("1 failed") &&
  r.text.includes("Audit log") &&
  r.text.includes("Settings") &&
  r.text.includes("Appearance") && r.text.includes("data-theme-status"));
check("admin hub: sign-out row posts admin logout",
  r.text.includes('action="/admin/logout"') &&
  r.text.includes("settings-row-danger") &&
  r.text.includes("Sign out"));

r = await call("/admin/account/manage", { headers: adminAuth.headers });
check("admin manage: back to hub, profile form, photo, appearance",
  r.response.status === 200 &&
  r.text.includes('class="page-nav"') &&
  r.text.includes('aria-label="Back to account"') &&
  r.text.includes('action="/admin/account/profile"') &&
  r.text.includes("Use my email photo") &&
  r.text.includes('id="photo"') &&
  r.text.includes('action="/admin/account/photo"') &&
  r.text.includes('id="appearance"'));

r = await call("/admin/account/profile", {
  headers: adminAuth.headers,
  form: { csrf_token: adminAuth.csrf, display_name: "Abu David", use_email_photo: "yes" },
});
check("admin manage: profile save redirects to manage",
  r.response.status === 303 &&
  (r.response.headers.get("location") ?? "") ===
    "/admin/account/manage?notice=profile_saved" &&
  adminAuth.admin.display_name === "Abu David");
r = await call("/admin/account", { headers: adminAuth.headers });
check("admin hub: display name shown after save",
  r.text.includes("<h1>Abu David</h1>"));

const adminUpload = new FormData();
adminUpload.set("csrf_token", adminAuth.csrf);
adminUpload.set("photo", pngFile("admin.png"));
r = await call("/admin/account/photo", {
  headers: adminAuth.headers, formData: adminUpload,
});
check("admin manage: photo upload redirects to manage",
  r.response.status === 303 &&
  (r.response.headers.get("location") ?? "") ===
    "/admin/account/manage?notice=photo_updated" &&
  Boolean(adminAuth.admin.avatar_url));
r = await call("/admin/account/photo/delete", {
  headers: adminAuth.headers,
  form: { csrf_token: adminAuth.csrf },
});
check("admin manage: photo removal redirects to manage",
  r.response.status === 303 &&
  (r.response.headers.get("location") ?? "") ===
    "/admin/account/manage?notice=photo_removed" &&
  !adminAuth.admin.avatar_url);

// --- Assets: theme status wiring, CSS tap targets ----------------------------------

r = await call("/assets/app.js");
check("app.js: appearance status mirrors theme preference",
  r.response.status === 200 && r.text.includes("data-theme-status"));
r = await call("/assets/app.css");
check("css: profile bar + settings rows + 44px icon buttons",
  r.response.status === 200 &&
  r.text.includes(".profile-bar") &&
  r.text.includes(".settings-group") &&
  r.text.includes(".settings-tile") &&
  r.text.includes("width: 44px") &&
  r.text.includes(".avatar-xl"));

check("gates: cap untouched at 0, no email sent",
  capValue() === 0 && brevoCalls.length === 0);

const failed = results.filter((result) => !result.pass);
console.log(
  `\n${results.length - failed.length}/${results.length} checks passed` +
    (failed.length
      ? `; FAILURES: ${failed.map((f) => f.name).join("; ")}`
      : ""),
);
if (failed.length) process.exit(1);
