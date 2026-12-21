/**
 * HONEYBADGER HB2 Worker — Stage 5 local test harness.
 *
 * Mocks env bindings and global fetch to simulate PostgREST (filters,
 * ordering, unique constraints), the rate-limit and admin-token-consume
 * RPCs, OpenRouter and Brevo entirely in memory. No network, no live
 * database, synthetic data only.
 * The send cap is exercised only against the mock settings row and is
 * returned to 0; production stays at 0.
 *
 * Run: node test-stage5.mjs
 */

import worker from "./worker.js";

// ---------------------------------------------------------------------------
// In-memory database + fetch mock
// ---------------------------------------------------------------------------

const db = {
  hb2_applicants: [],
  hb2_applicant_sessions: [],
  hb2_rate_limits: [],
  hb2_audit_logs: [],
  hb2_sources: [],
  hb2_opportunities: [],
  hb2_applications: [],
  hb2_application_events: [],
  hb2_outbox: [],
  hb2_admin_allowlist: [],
  hb2_admin_sessions: [],
  hb2_admin_login_tokens: [],
  hb2_settings: [],
};

const sentEmails = [];
const openRouterCalls = [];
let openRouterFails = false;

function nowIso() {
  return new Date().toISOString();
}

function daysFromNow(days) {
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
}

function applyDefaults(table, row) {
  const out = { ...row };
  if (table !== "hb2_settings") out.id = out.id ?? crypto.randomUUID();
  out.created_at = out.created_at ?? nowIso();
  out.updated_at = out.updated_at ?? out.created_at;
  if (table === "hb2_sources") {
    out.base_url = out.base_url ?? null;
    out.is_active = out.is_active ?? false;
    out.terms_reviewed_at = out.terms_reviewed_at ?? null;
    out.robots_reviewed_at = out.robots_reviewed_at ?? null;
    out.config = out.config ?? {};
    out.last_checked_at = out.last_checked_at ?? null;
  }
  if (table === "hb2_opportunities") {
    out.country_code = out.country_code ?? null;
    out.location_text = out.location_text ?? null;
    out.is_remote = out.is_remote ?? false;
    out.application_url = out.application_url ?? null;
    out.application_email = out.application_email ?? null;
    out.rewritten_summary = out.rewritten_summary ?? null;
    out.source_content_hash = out.source_content_hash ?? null;
    out.deadline_at = out.deadline_at ?? null;
    out.status = out.status ?? "draft";
    out.published_at = out.published_at ?? null;
    out.discovered_at = out.discovered_at ?? nowIso();
  }
  if (table === "hb2_admin_allowlist") {
    out.is_active = out.is_active ?? true;
    out.created_by = out.created_by ?? null;
  }
  if (table === "hb2_admin_sessions" || table === "hb2_applicant_sessions") {
    out.last_seen_at = out.last_seen_at ?? nowIso();
    out.revoked_at = out.revoked_at ?? null;
    out.ip_hash = out.ip_hash ?? null;
  }
  if (table === "hb2_admin_login_tokens") {
    out.purpose = out.purpose ?? "admin_sign_in";
    out.expires_at =
      out.expires_at ?? new Date(Date.now() + 10 * 60 * 1000).toISOString();
    out.consumed_at = out.consumed_at ?? null;
    out.invalidated_at = out.invalidated_at ?? null;
    out.requested_ip_hash = out.requested_ip_hash ?? null;
  }
  if (table === "hb2_applications") {
    out.status = out.status ?? "draft";
    out.approval_status = out.approval_status ?? "pending";
    out.approved_at = out.approved_at ?? null;
    out.queued_at = out.queued_at ?? null;
    out.sent_at = out.sent_at ?? null;
  }
  if (table === "hb2_outbox") {
    out.status = out.status ?? "pending";
    out.attempts = out.attempts ?? 0;
    out.max_attempts = out.max_attempts ?? 5;
    out.claimed_at = out.claimed_at ?? null;
    out.sent_at = out.sent_at ?? null;
  }
  if (table === "hb2_audit_logs") {
    out.actor_id_hash = out.actor_id_hash ?? null;
    out.target_type = out.target_type ?? null;
    out.target_id_hash = out.target_id_hash ?? null;
    out.details = out.details ?? {};
    out.ip_hash = out.ip_hash ?? null;
  }
  return out;
}

function uniqueViolation(table, candidate) {
  const rows = db[table];
  if (table === "hb2_sources") {
    return rows.some((r) => r.name === candidate.name);
  }
  if (table === "hb2_opportunities") {
    return rows.some((r) => r.source_url === candidate.source_url);
  }
  if (table === "hb2_admin_allowlist") {
    return rows.some(
      (r) => r.email_normalized === candidate.email_normalized,
    );
  }
  if (table === "hb2_admin_sessions" || table === "hb2_applicant_sessions") {
    return rows.some((r) => r.session_hash === candidate.session_hash);
  }
  if (table === "hb2_admin_login_tokens") {
    return rows.some((r) => r.token_hash === candidate.token_hash);
  }
  if (table === "hb2_settings") {
    return rows.some((r) => r.key === candidate.key);
  }
  if (table === "hb2_applicants") {
    return rows.some((r) => r.email_normalized === candidate.email_normalized);
  }
  return false;
}

function matchesOne(row, filter) {
  const firstDot = filter.indexOf(".");
  const secondDot = filter.indexOf(".", firstDot + 1);
  const column = filter.slice(0, firstDot);
  const op = filter.slice(firstDot + 1, secondDot);
  const operand = filter.slice(secondDot + 1);
  const cell = row[column];
  if (op === "eq") return String(cell) === operand;
  if (op === "is" && operand === "null") {
    return cell === null || cell === undefined;
  }
  if (op === "gt") return cell !== null && String(cell) > operand;
  if (op === "gte") return cell !== null && String(cell) >= operand;
  if (op === "lt") return cell !== null && String(cell) < operand;
  if (op === "lte") return cell !== null && String(cell) <= operand;
  if (op === "ilike") {
    if (cell === null || cell === undefined) return false;
    const pattern = operand
      .replace(/[.*+?^${}()|[\]\\]/g, (ch) => (ch === "*" ? ".*" : `\\${ch}`))
      .replace(/%/g, ".*")
      .replace(/_/g, ".");
    return new RegExp(`^${pattern}$`, "i").test(String(cell));
  }
  if (op === "in") {
    const list = operand.replace(/^\(|\)$/g, "").split(",");
    return list.includes(String(cell));
  }
  return false;
}

function matchesFilters(row, params) {
  for (const [key, value] of params.entries()) {
    if (["select", "limit", "offset", "order"].includes(key)) continue;
    if (key === "or") {
      const inner = value.replace(/^\(|\)$/g, "");
      const parts = inner.split(",");
      if (!parts.some((part) => matchesOne(row, part))) return false;
    } else if (!matchesOne(row, `${key}.${value}`)) {
      return false;
    }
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
      if (av === null || av === undefined || bv === null || bv === undefined) {
        if ((av ?? null) === (bv ?? null)) continue;
        const aIsNull = av === null || av === undefined;
        if (nullsLast) return aIsNull ? 1 : -1;
        return aIsNull ? -1 : 1;
      }
      if (av < bv) return desc ? 1 : -1;
      if (av > bv) return desc ? -1 : 1;
    }
    return 0;
  });
}

function jsonResponseMock(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

async function mockFetch(input, init = {}) {
  const url = new URL(String(input));
  const method = (init.method ?? "GET").toUpperCase();

  if (url.hostname === "api.brevo.com") {
    sentEmails.push(JSON.parse(init.body));
    return jsonResponseMock({ messageId: "mock-1" }, 201);
  }
  if (url.hostname === "openrouter.ai") {
    openRouterCalls.push(JSON.parse(init.body));
    if (openRouterFails) return jsonResponseMock({ error: "mock" }, 500);
    return jsonResponseMock({
      choices: [
        {
          message: {
            content:
              "Rewritten synthetic summary for applicants, in our own words.",
          },
        },
      ],
    });
  }
  if (url.hostname !== "example.supabase.co") {
    throw new Error(`unexpected fetch host in tests: ${url.hostname}`);
  }

  const path = url.pathname.replace(/^\/rest\/v1/, "");

  if (path.startsWith("/rpc/")) {
    const fn = path.slice("/rpc/".length);
    const args = JSON.parse(init.body);
    if (fn === "hb2_increment_rate_limit") {
      let row = db.hb2_rate_limits.find(
        (r) =>
          r.scope === args.p_scope &&
          r.key_hash === args.p_key_hash &&
          r.window_start === args.p_window_start,
      );
      if (!row) {
        row = {
          scope: args.p_scope,
          key_hash: args.p_key_hash,
          window_start: args.p_window_start,
          count: 0,
        };
        db.hb2_rate_limits.push(row);
      }
      row.count += 1;
      return jsonResponseMock(row.count);
    }
    if (fn === "hb2_consume_admin_login_token") {
      // Mirror REVIEW-003 SQL semantics: atomic single-use consume,
      // allowlist-active checked inside, token not burned when the
      // admin is inactive or unknown.
      const row = db.hb2_admin_login_tokens.find(
        (r) =>
          r.token_hash === args.p_token_hash &&
          r.purpose === "admin_set_password" &&
          r.consumed_at === null &&
          r.invalidated_at === null &&
          r.expires_at > nowIso() &&
          db.hb2_admin_allowlist.some(
            (a) => a.email_normalized === r.email_normalized && a.is_active,
          ),
      );
      if (!row) return jsonResponseMock(null);
      row.consumed_at = nowIso();
      return jsonResponseMock(row.email_normalized);
    }
    return jsonResponseMock({ code: "PGRST202" }, 404);
  }

  const table = path.slice(1);
  if (!(table in db)) return jsonResponseMock({ code: "42P01" }, 404);
  const params = url.searchParams;

  if (method === "GET") {
    let rows = db[table].filter((row) => matchesFilters(row, params));
    rows = applyOrder(rows, params.get("order"));
    const offset = Number(params.get("offset") ?? 0);
    const limit = params.get("limit");
    if (offset) rows = rows.slice(offset);
    if (limit) rows = rows.slice(0, Number(limit));
    return jsonResponseMock(rows.map((row) => ({ ...row })));
  }

  if (method === "POST") {
    const incoming = JSON.parse(init.body);
    const list = Array.isArray(incoming) ? incoming : [incoming];
    const inserted = [];
    for (const raw of list) {
      const row = applyDefaults(table, raw);
      if (uniqueViolation(table, row)) {
        return jsonResponseMock(
          { code: "23505", message: "duplicate key value" },
          409,
        );
      }
      db[table].push(row);
      inserted.push({ ...row });
    }
    return jsonResponseMock(inserted, 201);
  }

  if (method === "PATCH") {
    const patch = JSON.parse(init.body);
    const updated = [];
    for (const row of db[table]) {
      if (matchesFilters(row, params)) {
        Object.assign(row, patch);
        updated.push({ ...row });
      }
    }
    return jsonResponseMock(updated, 200);
  }

  if (method === "DELETE") {
    db[table] = db[table].filter((row) => !matchesFilters(row, params));
    return new Response(null, { status: 204 });
  }

  return jsonResponseMock({ code: "mock" }, 405);
}

globalThis.fetch = mockFetch;

// ---------------------------------------------------------------------------
// Test plumbing
// ---------------------------------------------------------------------------

const BASE_ENV = {
  SUPABASE_URL: "https://example.supabase.co",
  ADMIN_EMAIL: "admin@example.invalid",
  SUPABASE_SECRET_KEY: "TEST_SUPABASE_SECRET",
  BREVO_API_KEY: "TEST_BREVO_KEY",
  BREVO_SENDER_EMAIL: "sender@example.invalid",
  OPENROUTER_API_KEY: "TEST_OPENROUTER_KEY",
  OPENROUTER_MODEL: "test/model",
  HB_RATE_LIMIT_HMAC_KEY: "TEST_HMAC_KEY",
  HB_TOKEN_ENCRYPTION_KEY: "TEST_TOKEN_ENCRYPTION_KEY",
};

const results = [];
function check(name, condition, extra = "") {
  results.push({ name, pass: Boolean(condition), extra });
  console.log(`${condition ? "PASS" : "FAIL"}  ${name}${extra ? ` — ${extra}` : ""}`);
}

async function call(env, path, options = {}) {
  const pending = [];
  const ctx = { waitUntil: (promise) => pending.push(promise) };
  const headers = { Origin: "https://honeybadger.test", ...(options.headers ?? {}) };
  let body;
  if (options.form) {
    const params = new URLSearchParams();
    const entries = Array.isArray(options.form)
      ? options.form
      : Object.entries(options.form);
    for (const [key, value] of entries) params.append(key, value);
    body = params;
    headers["Content-Type"] = "application/x-www-form-urlencoded";
  }
  const request = new Request(`https://honeybadger.test${path}`, {
    method: options.method ?? (body ? "POST" : "GET"),
    headers,
    body,
    redirect: "manual",
  });
  const response = await worker.fetch(request, env, ctx);
  await Promise.allSettled(pending);
  const text = await response.text();
  return { response, text };
}

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(text),
  );
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

const IP = (n) => ({ "cf-connecting-ip": `203.0.113.${n}` });

// ---------------------------------------------------------------------------
// Seed data (synthetic)
// ---------------------------------------------------------------------------

const ADMIN_EMAIL = "admin@example.invalid";
const ADMIN2_EMAIL = "second-admin@example.invalid";
const INACTIVE_ADMIN_EMAIL = "inactive-admin@example.invalid";

const adminRow = {
  id: crypto.randomUUID(),
  email_normalized: ADMIN_EMAIL,
  is_active: true,
  created_by: "seed",
  created_at: daysFromNow(-5),
  updated_at: daysFromNow(-5),
};
const admin2Row = {
  id: crypto.randomUUID(),
  email_normalized: ADMIN2_EMAIL,
  is_active: true,
  created_by: "seed",
  created_at: daysFromNow(-5),
  updated_at: daysFromNow(-5),
};
const inactiveAdminRow = {
  id: crypto.randomUUID(),
  email_normalized: INACTIVE_ADMIN_EMAIL,
  is_active: false,
  created_by: "seed",
  created_at: daysFromNow(-5),
  updated_at: daysFromNow(-5),
};
db.hb2_admin_allowlist.push(adminRow, admin2Row, inactiveAdminRow);

db.hb2_settings.push({
  key: "global_daily_send_cap",
  value: 0,
  description: "Maximum application emails sent per UTC day.",
  updated_by: "seed",
  updated_at: daysFromNow(-5),
});

const applicant = {
  id: crypto.randomUUID(),
  email_normalized: "seeker@example.invalid",
  full_name: "Synthetic Seeker",
  phone: null,
  country_code: "SL",
  email_verified_at: nowIso(),
  is_paused: false,
  application_mode: "review_first",
  daily_send_limit: 3,
  deleted_at: null,
  created_at: daysFromNow(-3),
  updated_at: daysFromNow(-3),
};
db.hb2_applicants.push(applicant);

const RAW_APPLICANT_SESSION = "synthetic-applicant-session-stage5";
db.hb2_applicant_sessions.push({
  id: crypto.randomUUID(),
  applicant_id: applicant.id,
  session_hash: await sha256Hex(RAW_APPLICANT_SESSION),
  created_at: nowIso(),
  expires_at: daysFromNow(30),
  last_seen_at: nowIso(),
  revoked_at: null,
  ip_hash: null,
});
const APPLICANT_AUTH = { Cookie: `hb_session=${RAW_APPLICANT_SESSION}` };

const seedSource = {
  id: crypto.randomUUID(),
  name: "Seed Source",
  source_type: "manual",
  base_url: null,
  is_active: false,
  terms_reviewed_at: null,
  robots_reviewed_at: null,
  config: {},
  last_checked_at: null,
  created_at: daysFromNow(-4),
  updated_at: daysFromNow(-4),
};
db.hb2_sources.push(seedSource);

function opportunityRow(overrides) {
  return {
    id: crypto.randomUUID(),
    source_id: seedSource.id,
    title: "Untitled",
    organization: "Example Org",
    category: "scholarship",
    country_code: "SL",
    location_text: "Freetown",
    is_remote: false,
    source_url: `https://example.invalid/posting-${crypto.randomUUID()}`,
    application_url: null,
    application_email: null,
    rewritten_summary: null,
    source_content_hash: null,
    deadline_at: daysFromNow(10),
    status: "draft",
    published_at: null,
    discovered_at: daysFromNow(-2),
    created_at: daysFromNow(-2),
    updated_at: daysFromNow(-1),
    ...overrides,
  };
}

const oppIncomplete = opportunityRow({ title: "Incomplete Draft Role" });
const oppPublished = opportunityRow({
  title: "Published Nurse Role",
  application_email: "jobs@example.invalid",
  rewritten_summary: "A published synthetic summary.",
  status: "published",
  published_at: daysFromNow(-1),
});
db.hb2_opportunities.push(oppIncomplete, oppPublished);

const LETTER_MARKER = "SECRET-LETTER-MARKER-STAGE5";
const SUBJECT_MARKER = "SECRET-SUBJECT-MARKER-STAGE5";
const application = {
  id: crypto.randomUUID(),
  applicant_id: applicant.id,
  opportunity_id: oppPublished.id,
  mode: "review_first",
  status: "queued",
  cover_letter_text: `Dear team, ${LETTER_MARKER}`,
  application_content: {
    recipient_email: "jobs@example.invalid",
    subject: SUBJECT_MARKER,
  },
  content_hash: "a".repeat(64),
  approval_status: "approved",
  approved_at: nowIso(),
  queued_at: nowIso(),
  sent_at: null,
  created_at: daysFromNow(-1),
  updated_at: nowIso(),
};
db.hb2_applications.push(application);
db.hb2_application_events.push({
  id: crypto.randomUUID(),
  application_id: application.id,
  event_type: "queued",
  actor: "applicant",
  details: {},
  created_at: nowIso(),
});
db.hb2_outbox.push({
  id: crypto.randomUUID(),
  application_id: application.id,
  idempotency_key: `hb2-${application.id}`,
  recipient_email: "jobs@example.invalid",
  subject: SUBJECT_MARKER,
  body_text: LETTER_MARKER,
  status: "pending",
  attempts: 0,
  max_attempts: 5,
  created_at: nowIso(),
  updated_at: nowIso(),
});
db.hb2_audit_logs.push({
  id: crypto.randomUUID(),
  created_at: daysFromNow(-1),
  actor_type: "system",
  actor_id_hash: null,
  action: "seed_event",
  target_type: null,
  target_id_hash: null,
  details: { note: "<script>alert(1)</script>" },
  ip_hash: null,
});

// ---------------------------------------------------------------------------
// Cases
// ---------------------------------------------------------------------------

const env = { ...BASE_ENV };
let r;

function lastEmailToken() {
  const email = sentEmails[sentEmails.length - 1];
  const match = email.textContent.match(/password code is:\s*(\d{6})/);
  return match ? match[1] : null;
}

async function signInAdmin(ipNumber) {
  // Stage 53: set-password link, then password is set on confirm.
  await call(env, "/admin/forgot-password", {
    headers: IP(ipNumber),
    form: { email: ADMIN_EMAIL },
  });
  const token = lastEmailToken();
  const confirm = await call(env, "/admin/auth/confirm", {
    headers: IP(ipNumber),
    form: { email: ADMIN_EMAIL, code: token, password: "Synthetic-Admin-Password-53", confirm_password: "Synthetic-Admin-Password-53" },
  });
  const setCookie = confirm.response.headers.get("set-cookie") ?? "";
  const cookieMatch = setCookie.match(/hb_admin_session=([^;]+)/);
  return {
    confirm,
    setCookie,
    rawSession: cookieMatch ? cookieMatch[1] : "",
    headers: { Cookie: `hb_admin_session=${cookieMatch ? cookieMatch[1] : ""}` },
  };
}

async function adminCsrf(headers, ipNumber) {
  const page = await call(env, "/admin/account", { headers: { ...IP(ipNumber), ...headers } });
  const match = page.text.match(/name="csrf_token" value="([0-9a-f]+)"/);
  return match ? match[1] : "";
}

const auditActions = () => db.hb2_audit_logs.map((row) => row.action);

// --- Unauthenticated + sign-in generic responses ---------------------------

r = await call(env, "/admin", { headers: IP(1) });
check(
  "admin: unauthenticated /admin is login page with noindex",
  r.response.status === 200 && r.text.includes("HONEYBADGER Admin") &&
    (r.response.headers.get("x-robots-tag") ?? "").includes("noindex"),
);

r = await call(env, "/admin/sign-in", { headers: IP(1) });
check(
  "admin: sign-in page 200 with noindex and no-store",
  r.response.status === 200 &&
    r.text.includes("Admin sign in") &&
    (r.response.headers.get("x-robots-tag") ?? "").includes("noindex") &&
    (r.response.headers.get("cache-control") ?? "").includes("no-store") &&
    r.text.includes('name="robots" content="noindex, nofollow"'),
);

const emailsBefore = sentEmails.length;
const unknownResponse = await call(env, "/admin/forgot-password", {
  headers: IP(2),
  form: { email: "nobody@example.invalid" },
});
const inactiveResponse = await call(env, "/admin/forgot-password", {
  headers: IP(3),
  form: { email: INACTIVE_ADMIN_EMAIL },
});
check(
  "admin set-password: unknown and inactive emails get identical generic page, no email",
  unknownResponse.response.status === 200 &&
    unknownResponse.text.replaceAll("nobody@example.invalid", "E") === inactiveResponse.text.replaceAll(INACTIVE_ADMIN_EMAIL, "E") &&
    unknownResponse.text.includes("Check your email") &&
    sentEmails.length === emailsBefore,
);

const activeResponse = await call(env, "/admin/forgot-password", {
  headers: IP(4),
  form: { email: ADMIN_EMAIL },
});
check(
  "admin set-password: allowlisted email gets same generic page and one link email",
  activeResponse.text.replaceAll(ADMIN_EMAIL, "E") === unknownResponse.text.replaceAll("nobody@example.invalid", "E") &&
    sentEmails.length === emailsBefore + 1 &&
    sentEmails[sentEmails.length - 1].to[0].email === ADMIN_EMAIL &&
    /password code is:\s*\d{6}/.test(sentEmails[sentEmails.length - 1].textContent) && !sentEmails[sentEmails.length - 1].textContent.includes(
      "#token=",
    ) &&
    sentEmails[sentEmails.length - 1].textContent.includes(
      "expires in 30 minutes and can be used once",
    ),
);
const validToken = lastEmailToken();

r = await call(env, "/admin/auth/confirm", { headers: IP(4) });
check(
  "admin confirm: GET renders button page and creates no session",
  r.response.status === 200 &&
    r.text.includes('name="code"') &&
    db.hb2_admin_sessions.length === 0,
);

// Tampered token before the valid confirm: unknown hash, and the real
// link must not be burned by the attempt.
const tampered =
  validToken.slice(0, -1) + (validToken.endsWith("0") ? "1" : "0");
r = await call(env, "/admin/auth/confirm", {
  headers: IP(5),
  form: { email: ADMIN_EMAIL, code: tampered, password: "Synthetic-Admin-Password-53", confirm_password: "Synthetic-Admin-Password-53" },
});
check(
  "admin confirm: tampered token rejected, no session, real link unburned",
  r.response.status === 400 &&
    r.text.includes("That code is wrong") &&
    db.hb2_admin_sessions.length === 0 &&
    db.hb2_admin_login_tokens.every((row) => row.consumed_at === null),
);

// Inactive at consume: issue for admin2, deactivate, confirm fails.
await call(env, "/admin/forgot-password", {
  headers: IP(6),
  form: { email: ADMIN2_EMAIL },
});
const admin2Token = lastEmailToken();
admin2Row.is_active = false;
r = await call(env, "/admin/auth/confirm", {
  headers: IP(6),
  form: { email: ADMIN2_EMAIL, code: admin2Token, password: "Synthetic-Admin-Password-53", confirm_password: "Synthetic-Admin-Password-53" },
});
check(
  "admin confirm: deactivated after issue is rejected at consume, token unburned",
  r.response.status === 400 &&
    db.hb2_admin_sessions.length === 0 &&
    db.hb2_admin_login_tokens
      .filter((row) => row.email_normalized === ADMIN2_EMAIL)
      .every((row) => row.consumed_at === null),
);
admin2Row.is_active = true;

r = await call(env, "/admin/auth/confirm", {
  headers: IP(4),
  form: { email: ADMIN_EMAIL, code: validToken, password: "Synthetic-Admin-Password-53", confirm_password: "Synthetic-Admin-Password-53" },
});
const setCookie = r.response.headers.get("set-cookie") ?? "";
const rawAdminSession = (setCookie.match(/hb_admin_session=([^;]+)/) ?? [])[1] ?? "";
const ADMIN_AUTH = { Cookie: `hb_admin_session=${rawAdminSession}` };
check(
  "admin confirm: valid link creates 30-day /admin-scoped session cookie",
  r.response.status === 303 &&
    r.response.headers.get("location") === "/admin" &&
    setCookie.includes("HttpOnly") &&
    setCookie.includes("Secure") &&
    setCookie.includes("SameSite=Lax") &&
    setCookie.includes("Path=/admin") &&
    setCookie.includes("Max-Age=2592000") &&
    db.hb2_admin_sessions.length === 1 &&
    db.hb2_admin_sessions[0].session_hash ===
      (await sha256Hex(rawAdminSession)) &&
    !JSON.stringify(db.hb2_admin_sessions).includes(rawAdminSession),
);

// Single-use: the same link again creates no second session.
r = await call(env, "/admin/auth/confirm", {
  headers: IP(40),
  form: { email: ADMIN_EMAIL, code: validToken, password: "Synthetic-Admin-Password-53", confirm_password: "Synthetic-Admin-Password-53" },
});
check(
  "admin confirm: reused link rejected, no second session",
  r.response.status === 400 &&
    r.text.includes("expired or was already used") &&
    db.hb2_admin_sessions.length === 1,
);

// Stage 62: reissue keeps the older code valid for 30 minutes;
// only digests are stored. Mismatched passwords do not burn it.
await call(env, "/admin/forgot-password", {
  headers: IP(41),
  form: { email: ADMIN_EMAIL },
});
const olderToken = lastEmailToken();
await call(env, "/admin/forgot-password", {
  headers: IP(42),
  form: { email: ADMIN_EMAIL },
});
const newestToken = lastEmailToken();
r = await call(env, "/admin/auth/confirm", {
  headers: IP(43),
  form: { email: ADMIN_EMAIL, code: olderToken, password: "Synthetic-Admin-Password-53", confirm_password: "Synthetic-Admin-Password-53x" },
});
check(
  "admin confirm: older code stays valid after reissue, digests only stored",
  r.response.status === 400 &&
    db.hb2_admin_sessions.length === 1 &&
    db.hb2_admin_login_tokens
      .filter((row) => row.email_normalized === ADMIN_EMAIL)
      .slice(-2)
      .every((row) => row.invalidated_at === null && row.consumed_at === null) &&
    db.hb2_admin_login_tokens.every((row) => /^[0-9a-f]{64}$/.test(row.token_hash)),
);

// Expired link rejected: backdate the newest token past its expiry.
const newestHash = await sha256Hex(`password-code:admin:${ADMIN_EMAIL}:${newestToken}`);
const expiringRow = db.hb2_admin_login_tokens.find(
  (row) => row.token_hash === newestHash,
);
expiringRow.expires_at = new Date(Date.now() - 60 * 1000).toISOString();
r = await call(env, "/admin/auth/confirm", {
  headers: IP(44),
  form: { email: ADMIN_EMAIL, code: newestToken, password: "Synthetic-Admin-Password-53", confirm_password: "Synthetic-Admin-Password-53" },
});
check(
  "admin confirm: expired link rejected, no session, token unburned",
  r.response.status === 400 &&
    db.hb2_admin_sessions.length === 1 &&
    expiringRow.consumed_at === null,
);

r = await call(env, "/admin", { headers: { ...IP(7), ...APPLICANT_AUTH } });
check(
  "sessions: applicant session cannot open admin",
  r.response.status === 200 && r.text.includes("Admin login"),
);

r = await call(env, "/account", { headers: { ...IP(7), ...ADMIN_AUTH } });
check(
  "sessions: admin session cannot act as applicant",
  r.response.status === 302 &&
    (r.response.headers.get("location") ?? "").startsWith("/sign-in"),
);

r = await call(env, "/admin", { headers: { ...IP(8), ...ADMIN_AUTH } });
check(
  "overview: counts, prominent cap 0, recent audit, noindex",
  r.response.status === 200 &&
    r.text.includes("Admin overview") &&
    r.text.includes("Global daily send cap") &&
    r.text.includes("Sending is disabled") &&
    r.text.includes("Applicants") &&
    r.text.includes("Opportunities published") &&
    r.text.includes("seed_event") &&
    (r.response.headers.get("x-robots-tag") ?? "").includes("noindex") &&
    !(r.response.headers.get("content-security-policy") ?? "").includes(
      "unsafe-inline",
    ) &&
    !r.text.includes("onclick="),
);

let csrf = await adminCsrf(ADMIN_AUTH, 8);
check("setup: admin csrf token issued", csrf.length === 64);

// --- Sources ---------------------------------------------------------------

r = await call(env, "/admin/sources", {
  headers: { ...IP(9), ...ADMIN_AUTH },
  form: {
    csrf_token: csrf,
    name: "Relief Jobs Board",
    source_type: "website",
    base_url: "https://relief.example.invalid",
    notes: "Synthetic source",
  },
});
const createdSource = db.hb2_sources.find((s) => s.name === "Relief Jobs Board");
check(
  "sources: create starts inactive, notes in config, audited",
  r.response.status === 303 &&
    createdSource &&
    createdSource.is_active === false &&
    createdSource.config.notes === "Synthetic source" &&
    auditActions().includes("source_created"),
);

r = await call(env, "/admin/sources", {
  headers: { ...IP(9), ...ADMIN_AUTH },
  form: {
    csrf_token: csrf,
    name: "Relief Jobs Board",
    source_type: "manual",
  },
});
check(
  "sources: duplicate name gets friendly 400",
  r.response.status === 400 && r.text.includes("already exists"),
);

r = await call(env, "/admin/sources", {
  headers: { ...IP(9), ...ADMIN_AUTH },
  form: {
    csrf_token: csrf,
    name: "Premature Active",
    source_type: "manual",
    is_active: "yes",
  },
});
check(
  "sources: activation without terms+robots review rejected",
  r.response.status === 400 &&
    r.text.includes("terms and robots") &&
    !db.hb2_sources.some((s) => s.name === "Premature Active"),
);

r = await call(env, "/admin/sources", {
  headers: { ...IP(9), ...ADMIN_AUTH },
  form: {
    csrf_token: csrf,
    name: "Insecure Source",
    source_type: "website",
    base_url: "http://insecure.example.invalid",
  },
});
check(
  "sources: non-https base URL rejected",
  r.response.status === 400 && r.text.includes("https"),
);

r = await call(env, "/admin/sources", {
  headers: { ...IP(9), ...ADMIN_AUTH },
  form: { csrf_token: "0".repeat(64), name: "CSRF Source", source_type: "manual" },
});
check(
  "sources: CSRF failure rejected with 403",
  r.response.status === 403 &&
    !db.hb2_sources.some((s) => s.name === "CSRF Source"),
);

r = await call(env, `/admin/sources/${createdSource.id}`, {
  headers: { ...IP(10), ...ADMIN_AUTH },
  form: {
    csrf_token: csrf,
    name: "Relief Jobs Board",
    source_type: "website",
    base_url: "https://relief.example.invalid",
    notes: "Synthetic source",
    terms_reviewed: "yes",
    robots_reviewed: "yes",
    is_active: "yes",
  },
});
check(
  "sources: edit records reviews and activates, audited",
  r.response.status === 303 &&
    createdSource.is_active === true &&
    Boolean(createdSource.terms_reviewed_at) &&
    Boolean(createdSource.robots_reviewed_at) &&
    auditActions().includes("source_updated"),
);

const termsDate = createdSource.terms_reviewed_at;
r = await call(env, `/admin/sources/${createdSource.id}`, {
  headers: { ...IP(10), ...ADMIN_AUTH },
  form: {
    csrf_token: csrf,
    name: "Relief Jobs Board",
    source_type: "website",
    base_url: "https://relief.example.invalid",
    notes: "Synthetic source",
    terms_reviewed: "yes",
    robots_reviewed: "yes",
  },
});
check(
  "sources: deactivate via edit, review dates preserved",
  r.response.status === 303 &&
    createdSource.is_active === false &&
    createdSource.terms_reviewed_at === termsDate,
);

// --- Opportunities -----------------------------------------------------------

const ORIGINAL_MARKER = "ORIGINAL-ONLY-MARKER-STAGE5";
r = await call(env, "/admin/opportunities", {
  headers: { ...IP(11), ...ADMIN_AUTH },
  form: {
    csrf_token: csrf,
    title: "Field Scholarship Award",
    organization: "Relief Org",
    category: "scholarship",
    source_id: createdSource.id,
    source_url: "https://relief.example.invalid/scholarships/field-award",
    application_email: "awards@relief.example.invalid",
    country_code: "sl",
    location_text: "Freetown",
    deadline_at: daysFromNow(14).slice(0, 16),
    original_summary: `Original posting text. ${ORIGINAL_MARKER}`,
    rewritten_summary: "",
  },
});
const createdOpp = db.hb2_opportunities.find(
  (o) => o.title === "Field Scholarship Award",
);
check(
  "opportunities: create draft, original hashed and never stored, audited",
  r.response.status === 303 &&
    createdOpp &&
    createdOpp.status === "draft" &&
    createdOpp.country_code === "SL" &&
    createdOpp.source_content_hash ===
      (await sha256Hex(`Original posting text. ${ORIGINAL_MARKER}`)) &&
    !JSON.stringify(db).includes(ORIGINAL_MARKER) &&
    auditActions().includes("opportunity_created"),
);

r = await call(env, "/admin/opportunities", {
  headers: { ...IP(11), ...ADMIN_AUTH },
  form: {
    csrf_token: csrf,
    title: "Duplicate Scholarship",
    organization: "Relief Org",
    category: "scholarship",
    source_id: createdSource.id,
    source_url: "https://relief.example.invalid/scholarships/field-award",
  },
});
check(
  "opportunities: duplicate source_url gets friendly 400",
  r.response.status === 400 &&
    r.text.includes("already exists") &&
    !db.hb2_opportunities.some((o) => o.title === "Duplicate Scholarship"),
);

r = await call(env, `/admin/opportunities/${oppIncomplete.id}/publish`, {
  headers: { ...IP(12), ...ADMIN_AUTH },
  form: { csrf_token: csrf },
});
check(
  "publish: incomplete draft blocked with validation errors",
  r.response.status === 400 &&
    r.text.includes("application email or application URL") &&
    r.text.includes("rewritten summary") &&
    oppIncomplete.status === "draft",
);

r = await call(env, `/admin/opportunities/${createdOpp.id}/publish`, {
  headers: { ...IP(12), ...ADMIN_AUTH },
  form: { csrf_token: "f".repeat(64) },
});
check(
  "publish: CSRF failure rejected, status unchanged",
  r.response.status === 403 && createdOpp.status === "draft",
);

const REWRITE_ORIGINAL = `Paste this original. ${ORIGINAL_MARKER}-2`;
r = await call(env, `/admin/opportunities/${createdOpp.id}/rewrite-summary`, {
  headers: { ...IP(13), ...ADMIN_AUTH },
  form: { csrf_token: csrf, original_summary: REWRITE_ORIGINAL },
});
check(
  "rewrite: AI summary stored, original hashed/discarded, audited",
  r.response.status === 303 &&
    createdOpp.rewritten_summary ===
      "Rewritten synthetic summary for applicants, in our own words." &&
    createdOpp.source_content_hash === (await sha256Hex(REWRITE_ORIGINAL)) &&
    !JSON.stringify(db).includes(ORIGINAL_MARKER) &&
    openRouterCalls.length === 1 &&
    openRouterCalls[0].messages[1].content.includes("<<<ORIGINAL>>>") &&
    auditActions().includes("opportunity_rewritten"),
);

openRouterFails = true;
r = await call(env, `/admin/opportunities/${createdOpp.id}/rewrite-summary`, {
  headers: { ...IP(13), ...ADMIN_AUTH },
  form: { csrf_token: csrf, original_summary: "Another original." },
});
openRouterFails = false;
check(
  "rewrite: AI failure keeps existing summary and pasted text",
  r.response.status === 400 &&
    r.text.includes("AI rewrite failed") &&
    r.text.includes("Another original.") &&
    createdOpp.rewritten_summary.startsWith("Rewritten synthetic"),
);

r = await call(env, `/admin/opportunities/${createdOpp.id}/publish`, {
  headers: { ...IP(14), ...ADMIN_AUTH },
  form: { csrf_token: csrf },
});
check(
  "publish: complete draft publishes with timestamp, audited",
  r.response.status === 303 &&
    createdOpp.status === "published" &&
    Boolean(createdOpp.published_at) &&
    auditActions().includes("opportunity_published"),
);

r = await call(env, `/admin/opportunities/${createdOpp.id}/unpublish`, {
  headers: { ...IP(14), ...ADMIN_AUTH },
  form: { csrf_token: csrf },
});
check(
  "unpublish: back to draft, published_at cleared, audited",
  r.response.status === 303 &&
    createdOpp.status === "draft" &&
    createdOpp.published_at === null &&
    auditActions().includes("opportunity_unpublished"),
);

await call(env, `/admin/opportunities/${createdOpp.id}/publish`, {
  headers: { ...IP(14), ...ADMIN_AUTH },
  form: { csrf_token: csrf },
});
r = await call(env, `/admin/opportunities/${createdOpp.id}/archive`, {
  headers: { ...IP(14), ...ADMIN_AUTH },
  form: { csrf_token: csrf },
});
check(
  "archive: withdrawn, audited",
  r.response.status === 303 &&
    createdOpp.status === "withdrawn" &&
    auditActions().includes("opportunity_archived"),
);

// Past-deadline publish blocked.
const oppPast = opportunityRow({
  title: "Past Deadline Role",
  application_email: "old@example.invalid",
  rewritten_summary: "Summary present.",
  deadline_at: daysFromNow(-1),
});
db.hb2_opportunities.push(oppPast);
r = await call(env, `/admin/opportunities/${oppPast.id}/publish`, {
  headers: { ...IP(15), ...ADMIN_AUTH },
  form: { csrf_token: csrf },
});
check(
  "publish: past deadline blocked",
  r.response.status === 400 &&
    r.text.includes("deadline has already passed") &&
    oppPast.status === "draft",
);

r = await call(env, "/admin/opportunities?status=draft&q=Incomplete", {
  headers: { ...IP(16), ...ADMIN_AUTH },
});
check(
  "opportunities list: status filter + title search",
  r.response.status === 200 &&
    r.text.includes("Incomplete Draft Role") &&
    !r.text.includes("Published Nurse Role"),
);

// --- Settings / send cap -----------------------------------------------------

r = await call(env, "/admin/settings", { headers: { ...IP(17), ...ADMIN_AUTH } });
check(
  "settings: cap 0 shown with standing concurrency warning",
  r.response.status === 200 &&
    r.text.includes("Global daily send cap") &&
    r.text.includes("two-session concurrency tests") &&
    r.text.includes("separately authorized"),
);

const capRow = () =>
  db.hb2_settings.find((row) => row.key === "global_daily_send_cap");

r = await call(env, "/admin/settings", {
  headers: { ...IP(17), ...ADMIN_AUTH },
  form: { csrf_token: csrf, cap_value: "5", cap_confirm: "6" },
});
check(
  "cap: mismatched confirmation rejected, cap unchanged",
  r.response.status === 400 &&
    r.text.includes("Confirmation does not match") &&
    capRow().value === 0,
);

let capInvalidOk = true;
for (const bad of ["1001", "abc", "1.5", "-1"]) {
  const attempt = await call(env, "/admin/settings", {
    headers: { ...IP(17), ...ADMIN_AUTH },
    form: { csrf_token: csrf, cap_value: bad, cap_confirm: bad },
  });
  if (attempt.response.status !== 400 || capRow().value !== 0) {
    capInvalidOk = false;
  }
}
check("cap: invalid values rejected, cap unchanged", capInvalidOk);

r = await call(env, "/admin/settings", {
  headers: { ...IP(17), ...ADMIN_AUTH },
  form: { csrf_token: "a".repeat(64), cap_value: "5", cap_confirm: "5" },
});
check(
  "cap: CSRF failure rejected, cap unchanged",
  r.response.status === 403 && capRow().value === 0,
);

r = await call(env, "/admin/settings", {
  headers: { ...IP(18), ...ADMIN_AUTH },
  form: { csrf_token: csrf, cap_value: "5", cap_confirm: "5" },
});
const capAudit = db.hb2_audit_logs.filter((row) => row.action === "cap_changed");
check(
  "cap: matching typed confirmation updates mock cap and audits old/new",
  r.response.status === 303 &&
    capRow().value === 5 &&
    capAudit.length === 1 &&
    capAudit[0].details.old_value === 0 &&
    capAudit[0].details.new_value === 5,
);

r = await call(env, "/admin/settings", {
  headers: { ...IP(18), ...ADMIN_AUTH },
  form: { csrf_token: csrf, cap_value: "0", cap_confirm: "0" },
});
check(
  "cap: returned to 0 in mock, second audit row old 5 new 0",
  r.response.status === 303 &&
    capRow().value === 0 &&
    db.hb2_audit_logs.filter((row) => row.action === "cap_changed").length ===
      2,
);

// --- Read-only oversight -------------------------------------------------------

r = await call(env, "/admin/applicants", {
  headers: { ...IP(19), ...ADMIN_AUTH },
});
check(
  "applicants: read-only list shows applicant, email hidden",
  r.response.status === 200 &&
    r.text.includes("Synthetic Seeker") &&
    !r.text.includes("seeker@example.invalid"),
);
r = await call(env, "/admin/applicants", {
  headers: { ...IP(19), ...ADMIN_AUTH },
  method: "POST",
  form: { csrf_token: csrf },
});
check("applicants: POST is 405 (read-only)", r.response.status === 405);

r = await call(env, "/admin/applications", {
  headers: { ...IP(20), ...ADMIN_AUTH },
});
check(
  "applications: list shows status, mode and queue state",
  r.response.status === 200 &&
    r.text.includes("Published Nurse Role") &&
    r.text.includes("Queued") &&
    r.text.includes("pending"),
);
r = await call(env, "/admin/applications", {
  headers: { ...IP(20), ...ADMIN_AUTH },
  method: "POST",
  form: { csrf_token: csrf },
});
check("applications: POST list is 405 (read-only)", r.response.status === 405);

r = await call(env, `/admin/applications/${application.id}`, {
  headers: { ...IP(20), ...ADMIN_AUTH },
  method: "POST",
  form: { csrf_token: csrf, action: "approve" },
});
check(
  "applications: POST detail is 405, admin cannot approve/send",
  r.response.status === 405 && application.status === "queued",
);

r = await call(env, `/admin/applications/${application.id}`, {
  headers: { ...IP(21), ...ADMIN_AUTH },
});
check(
  "application detail: metadata + events, no letter/subject/recipient",
  r.response.status === 200 &&
    r.text.includes("Queued") &&
    r.text.includes("History") &&
    !r.text.includes(LETTER_MARKER) &&
    !r.text.includes(SUBJECT_MARKER) &&
    !r.text.includes("jobs@example.invalid"),
);

r = await call(env, "/admin/audit?action=cap_changed", {
  headers: { ...IP(22), ...ADMIN_AUTH },
});
check(
  "audit: action filter shows only matching rows",
  r.response.status === 200 &&
    r.text.includes("cap_changed") &&
    !r.text.includes("seed_event"),
);

r = await call(env, "/admin/audit", { headers: { ...IP(22), ...ADMIN_AUTH } });
check(
  "audit: details rendered escaped, hashed identifiers only",
  r.response.status === 200 &&
    r.text.includes("&lt;script&gt;") &&
    !r.text.includes("<script>alert(1)</script>"),
);

const auditJson = JSON.stringify(db.hb2_audit_logs);
check(
  "audit: no raw admin or applicant emails in any audit row",
  !auditJson.includes(ADMIN_EMAIL) &&
    !auditJson.includes(ADMIN2_EMAIL) &&
    !auditJson.includes("seeker@example.invalid") &&
    !auditJson.includes(LETTER_MARKER),
);

r = await call(env, "/admin/no-such-page", {
  headers: { ...IP(23), ...ADMIN_AUTH },
});
check(
  "admin: unknown path is admin 404 with noindex",
  r.response.status === 404 &&
    (r.response.headers.get("x-robots-tag") ?? "").includes("noindex"),
);

// --- Rate limit + Turnstile ----------------------------------------------------

const emailsBeforeRate = sentEmails.length;
let rateResponse;
for (let i = 0; i < 6; i += 1) {
  rateResponse = await call(env, "/admin/forgot-password", {
    headers: IP(30),
    form: { email: "rate-limited@example.invalid" },
  });
}
const lastRequested = db.hb2_audit_logs
  .filter((row) => row.action === "admin_set_password_requested")
  .at(-1);
check(
  "admin set-password: 6th request in an hour is rate-limited, still generic",
  rateResponse.response.status === 200 &&
    rateResponse.text.includes("Check your email") &&
    sentEmails.length === emailsBeforeRate &&
    lastRequested.details.result === "rate_limited",
);

const turnstileEnv = {
  ...BASE_ENV,
  TURNSTILE_SECRET: "TEST_TURNSTILE_SECRET",
  TURNSTILE_SITE_KEY: "TEST_TURNSTILE_SITE_KEY",
};
r = await call(turnstileEnv, "/admin/sign-in", {
  headers: IP(31),
  form: { email: ADMIN_EMAIL },
});
check(
  "admin sign-in: Turnstile enforced fail-closed when secret + site key set",
  r.response.status === 400 && r.text.includes("verification check failed"),
);

// A partial Turnstile configuration must fail closed. A secret without
// the public site key cannot render a challenge and must not silently bypass it.
const halfConfiguredEnv = { ...BASE_ENV, TURNSTILE_SECRET: "TEST_TURNSTILE_SECRET" };
const emailsBeforeHalfConfig = sentEmails.length;
r = await call(halfConfiguredEnv, "/admin/forgot-password", {
  headers: IP(32),
  form: { email: ADMIN_EMAIL },
});
check(
  "admin sign-in: secret without site key fails closed and sends no email",
  r.response.status === 400 &&
    r.text.includes("verification check failed") &&
    sentEmails.length === emailsBeforeHalfConfig,
);

// --- Logout ----------------------------------------------------------------------

r = await call(env, "/admin/logout", {
  headers: { ...IP(32), ...ADMIN_AUTH },
  form: { csrf_token: "b".repeat(64) },
});
check(
  "logout: wrong CSRF rejected, session still valid",
  r.response.status === 403 &&
    db.hb2_admin_sessions[0].revoked_at === null,
);

r = await call(env, "/admin/logout", {
  headers: { ...IP(32), ...ADMIN_AUTH },
  form: { csrf_token: csrf },
});
check(
  "logout: revokes session, clears cookie, audited",
  r.response.status === 303 &&
    r.response.headers.get("location") === "/admin/sign-in" &&
    (r.response.headers.get("set-cookie") ?? "").includes("Max-Age=0") &&
    Boolean(db.hb2_admin_sessions[0].revoked_at) &&
    auditActions().includes("admin_logout"),
);

r = await call(env, "/admin", { headers: { ...IP(33), ...ADMIN_AUTH } });
check(
  "logout: revoked session no longer opens admin",
  r.response.status === 200 && r.text.includes("Admin login"),
);

r = await call(env, "/health", { headers: IP(34) });
check("health: stage 71", r.text.includes('"stage":71'));

// ---------------------------------------------------------------------------

const failed = results.filter((result) => !result.pass);
console.log(
  `\n${results.length - failed.length}/${results.length} checks passed`,
);
if (failed.length) {
  console.log(`Failed: ${failed.map((f) => f.name).join("; ")}`);
  process.exit(1);
}
