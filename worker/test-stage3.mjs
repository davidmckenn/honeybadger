/**
 * HONEYBADGER HB2 Worker — Stage 3 local test harness.
 *
 * Mocks env bindings and global fetch to simulate PostgREST (filters,
 * or-groups, ilike, in-lists, ordering, pagination, delete), the auth
 * RPCs and Brevo entirely in memory. No network, no live database,
 * synthetic data only.
 *
 * Run: node test-stage3.mjs
 */

import worker from "./worker.js";

// ---------------------------------------------------------------------------
// In-memory database + fetch mock
// ---------------------------------------------------------------------------

const db = {
  hb2_applicants: [],
  hb2_consents: [],
  hb2_login_tokens: [],
  hb2_applicant_sessions: [],
  hb2_rate_limits: [],
  hb2_audit_logs: [],
  hb2_opportunities: [],
  hb2_saved_opportunities: [],
};

const sentEmails = [];
let failDatabase = false;

function nowIso() {
  return new Date().toISOString();
}

function daysFromNow(days) {
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
}

function applyDefaults(table, row) {
  const out = { ...row };
  if (table !== "hb2_saved_opportunities") {
    out.id = out.id ?? crypto.randomUUID();
  }
  out.created_at = out.created_at ?? nowIso();
  if (table === "hb2_applicants") {
    out.phone = out.phone ?? null;
    out.country_code = out.country_code ?? null;
    out.email_verified_at = out.email_verified_at ?? null;
    out.is_paused = out.is_paused ?? false;
    out.application_mode = out.application_mode ?? "review_first";
    out.daily_send_limit = out.daily_send_limit ?? 3;
    out.deleted_at = out.deleted_at ?? null;
  }
  if (table === "hb2_login_tokens") {
    out.purpose = out.purpose ?? "set_password";
    out.expires_at =
      out.expires_at ?? new Date(Date.now() + 10 * 60 * 1000).toISOString();
    out.consumed_at = out.consumed_at ?? null;
    out.invalidated_at = out.invalidated_at ?? null;
    out.requested_ip_hash = out.requested_ip_hash ?? null;
  }
  if (table === "hb2_applicant_sessions") {
    out.last_seen_at = out.last_seen_at ?? nowIso();
    out.revoked_at = out.revoked_at ?? null;
    out.ip_hash = out.ip_hash ?? null;
  }
  return out;
}

function uniqueViolation(table, candidate) {
  const rows = db[table];
  if (table === "hb2_applicants") {
    return rows.some((r) => r.email_normalized === candidate.email_normalized);
  }
  if (table === "hb2_saved_opportunities") {
    return rows.some(
      (r) =>
        r.applicant_id === candidate.applicant_id &&
        r.opportunity_id === candidate.opportunity_id,
    );
  }
  return false;
}

// One PostgREST filter: column.operator.operand (operand may contain dots).
function matchesOne(row, filter) {
  const firstDot = filter.indexOf(".");
  const secondDot = filter.indexOf(".", firstDot + 1);
  const column = filter.slice(0, firstDot);
  const op = filter.slice(firstDot + 1, secondDot);
  const operand = filter.slice(secondDot + 1);
  const cell = row[column];
  if (op === "eq") return String(cell) === operand;
  if (op === "is" && operand === "null") return cell === null || cell === undefined;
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
  if (url.hostname !== "example.supabase.co") {
    throw new Error(`unexpected fetch host in tests: ${url.hostname}`);
  }
  if (failDatabase) return jsonResponseMock({ code: "XX000" }, 500);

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
    if (fn === "hb2_consume_login_token") {
      const token = db.hb2_login_tokens.find(
        (r) => r.token_hash === args.p_token_hash,
      );
      if (
        !token ||
        token.purpose !== "set_password" ||
        token.consumed_at !== null ||
        token.invalidated_at !== null ||
        !(token.expires_at > nowIso())
      ) {
        return jsonResponseMock(null);
      }
      token.consumed_at = nowIso();
      return jsonResponseMock(token.applicant_id);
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
    for (const row of db[table]) {
      if (matchesFilters(row, params)) Object.assign(row, patch);
    }
    return new Response(null, { status: 204 });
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
    body = new URLSearchParams(options.form);
    headers["Content-Type"] = "application/x-www-form-urlencoded";
  }
  const request = new Request(`https://honeybadger.test${path}`, {
    method: options.method ?? (options.form ? "POST" : "GET"),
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

const SOURCE_ID = crypto.randomUUID();
const SECRET_HASH = "a".repeat(64);

function opportunity(overrides) {
  return {
    id: crypto.randomUUID(),
    source_id: SOURCE_ID,
    title: "Untitled",
    organization: "Example Org",
    category: "scholarship",
    country_code: "SL",
    location_text: null,
    is_remote: false,
    source_url: "https://example.invalid/posting",
    application_url: null,
    application_email: null,
    rewritten_summary: "A synthetic opportunity summary.",
    source_content_hash: SECRET_HASH,
    deadline_at: daysFromNow(10),
    status: "published",
    published_at: daysFromNow(-1),
    discovered_at: daysFromNow(-2),
    created_at: daysFromNow(-2),
    updated_at: daysFromNow(-1),
    ...overrides,
  };
}

const oppNurse = opportunity({
  title: "Nurse Officer",
  organization: "Health Org",
  deadline_at: daysFromNow(6),
});
const oppDriver = opportunity({
  title: "Driver",
  organization: "Transport Org",
  deadline_at: daysFromNow(2),
});
const oppClerk = opportunity({
  title: "Clerk",
  organization: "Admin Org",
  deadline_at: null,
});
const oppDraft = opportunity({
  title: "Draft Scholarship",
  status: "draft",
  published_at: null,
  deadline_at: daysFromNow(3),
});
const oppExpired = opportunity({
  title: "Expired Scholarship",
  deadline_at: daysFromNow(-1),
});
const oppScholarship = opportunity({
  title: "Masters Scholarship",
  organization: "University Example",
  category: "scholarship",
  country_code: "GH",
  deadline_at: daysFromNow(40),
  published_at: nowIso(),
  rewritten_summary:
    "First paragraph with <script>alert(1)</script> inside.\n\nSecond paragraph.",
  application_url: "https://example.invalid/apply",
  application_email: "apply@example.invalid",
});
const oppWithdrawn = opportunity({
  title: "Withdrawn Grant",
  category: "grant",
  status: "withdrawn",
});
const trainingRows = Array.from({ length: 23 }, (_, i) =>
  opportunity({
    title: `Bulk Scholarship ${String(i + 1).padStart(2, "0")}`,
    category: "training",
    deadline_at: daysFromNow(10 + i),
  }),
);

db.hb2_opportunities.push(
  oppNurse,
  oppDriver,
  oppClerk,
  oppDraft,
  oppExpired,
  oppScholarship,
  oppWithdrawn,
  ...trainingRows,
);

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
  created_at: daysFromNow(-5),
  updated_at: daysFromNow(-5),
};
db.hb2_applicants.push(applicant);

const RAW_SESSION = "synthetic-session-token-stage3";

// ---------------------------------------------------------------------------
// Cases
// ---------------------------------------------------------------------------

async function main() {
  const env = { ...BASE_ENV };
  db.hb2_applicant_sessions.push({
    id: crypto.randomUUID(),
    applicant_id: applicant.id,
    session_hash: await sha256Hex(RAW_SESSION),
    expires_at: daysFromNow(30),
    last_seen_at: nowIso(),
    revoked_at: null,
    ip_hash: null,
    created_at: nowIso(),
  });
  const AUTH = { Cookie: `hb_session=${RAW_SESSION}` };

  // 1. Category browse: published + unexpired only, deadline order.
  let r = await call(env, "/opportunities/scholarships", { headers: IP(1) });
  check("browse scholarships: 200", r.response.status === 200);
  check(
    "browse scholarships: order driver, nurse, clerk (null deadline last)",
    r.text.indexOf("Driver") < r.text.indexOf("Nurse Officer") &&
      r.text.indexOf("Nurse Officer") < r.text.indexOf("Clerk"),
  );
  check(
    "browse scholarships: draft, expired, withdrawn excluded",
    !r.text.includes("Draft Scholarship") &&
      !r.text.includes("Expired Scholarship") &&
      !r.text.includes("Withdrawn Grant"),
  );
  check(
    "browse scholarships: countdown wording",
    r.text.includes("Closes in 2 days") &&
      r.text.includes("Closes in 6 days") &&
      r.text.includes("Deadline not stated"),
  );
  check("browse scholarships: internal hash never rendered", !r.text.includes(SECRET_HASH));

  // Isolate the 23-row pagination fixture from the browse-order fixtures.
  const browseRows = [oppNurse, oppDriver, oppClerk, oppDraft, oppExpired, oppScholarship, oppWithdrawn];
  const browseCategories = browseRows.map((row) => row.category);
  for (const row of browseRows) row.category = "training";
  for (const row of trainingRows) row.category = "scholarship";

  // 2. Pagination on a 23-row scholarship category.
  r = await call(env, "/opportunities/scholarships", { headers: IP(1) });
  const rowCount1 = (r.text.match(/result-row/g) ?? []).length;
  check("pagination: page 1 has 20 rows + Next", rowCount1 === 20 && r.text.includes("Next"));
  r = await call(env, "/opportunities/scholarships?page=2", { headers: IP(1) });
  const rowCount2 = (r.text.match(/result-row/g) ?? []).length;
  check("pagination: page 2 has 3 rows + Previous, no Next",
    rowCount2 === 3 && r.text.includes("Previous") && !r.text.includes(">Next<"));
  r = await call(env, "/opportunities/scholarships?page=abc", { headers: IP(1) });
  check("pagination: invalid page falls back to page 1",
    (r.text.match(/result-row/g) ?? []).length === 20);
  r = await call(env, "/opportunities/scholarships?page=999", { headers: IP(1) });
  check("pagination: far page is a 200 empty state",
    r.response.status === 200 && r.text.includes("No scholarships opportunities to show yet."));
  browseRows.forEach((row, index) => { row.category = browseCategories[index]; });
  for (const row of trainingRows) row.category = "training";
  r = await call(env, "/opportunities/unknown", { headers: IP(1) });
  check("browse: unknown category 404", r.response.status === 404);

  // 3. Search.
  r = await call(env, "/search?q=nurse", { headers: IP(1) });
  check("search: title term matches",
    r.text.includes("Nurse Officer") && !r.text.includes(">Driver<"));
  r = await call(env, "/search?q=health", { headers: IP(1) });
  check("search: organization term matches", r.text.includes("Nurse Officer"));
  r = await call(env, "/search?q=nurse+officer", { headers: IP(1) });
  check("search: all terms must match (hit)", r.text.includes("Nurse Officer"));
  r = await call(env, "/search?q=nurse+driver", { headers: IP(1) });
  check("search: all terms must match (miss)",
    r.text.includes("No published opportunities match"));
  r = await call(env, "/search?q=draft", { headers: IP(1) });
  check("search: draft excluded", !r.text.includes("Draft Scholarship"));
  r = await call(env, "/search?q=masters&category=scholarships", { headers: IP(1) });
  check("search: category filter hit", r.text.includes("Masters Scholarship"));
  r = await call(env, "/search?q=masters&category=jobs", { headers: IP(1) });
  check("search: legacy jobs category is not exposed",
    r.text.includes("Masters Scholarship") && !r.text.includes(">Driver<"));
  r = await call(env, "/search?q=nurse&country=SL", { headers: IP(1) });
  check("search: country filter hit", r.text.includes("Nurse Officer"));
  r = await call(env, "/search?q=nurse&country=GH", { headers: IP(1) });
  check("search: country filter miss", !r.text.includes("Nurse Officer"));
  r = await call(env, "/search?q=nurse&country=SLE", { headers: IP(1) });
  check("search: invalid country ignored with note",
    r.text.includes("Nurse Officer") && r.text.includes("Country filter ignored"));
  r = await call(env, "/search", { headers: IP(1) });
  check("search: empty query shows guidance", r.text.includes("Type a keyword"));
  r = await call(env, "/search?q=%25", { headers: IP(1) });
  check("search: wildcard-only query matches nothing",
    !r.text.includes("Nurse Officer") && !r.text.includes("Bulk Scholarship"));
  r = await call(env, "/search?q=%3Cscript%3Ealert(1)%3C/script%3E", { headers: IP(1) });
  check("search: query echoed escaped",
    !r.text.includes("<script>alert(1)</script>") &&
      r.text.includes("&lt;script&gt;"));

  // 4. Home latest + graceful DB failure.
  r = await call(env, "/", { headers: IP(1) });
  check("home: latest section lists published",
    r.text.includes("Latest opportunities") && r.text.includes("Masters Scholarship"));
  check("home: draft and expired excluded",
    !r.text.includes("Draft Scholarship") && !r.text.includes("Expired Scholarship"));
  failDatabase = true;
  r = await call(env, "/", { headers: IP(1) });
  check("home: DB failure degrades to empty state",
    r.response.status === 200 &&
      r.text.includes("Opportunities will appear here as they are published."));
  r = await call(env, "/opportunities/scholarships", { headers: IP(1) });
  check("browse: DB failure is a generic 500 page",
    r.response.status === 500 && r.text.includes("Something went wrong"));
  failDatabase = false;

  // 5. Detail page.
  r = await call(env, `/opportunity/${oppScholarship.id}`, { headers: IP(1) });
  check("detail: 200 with title and meta",
    r.response.status === 200 &&
      r.text.includes("Masters Scholarship") &&
      r.text.includes("University Example") &&
      r.text.includes("Scholarship"));
  check("detail: summary escaped, paragraphs split",
    !r.text.includes("<script>alert(1)</script>") &&
      r.text.includes("&lt;script&gt;") &&
      r.text.includes("Second paragraph."));
  check("detail: source + application links safe attributes",
    r.text.includes('href="https://example.invalid/posting" target="_blank" rel="noopener noreferrer"') &&
      r.text.includes('href="https://example.invalid/apply" target="_blank" rel="noopener noreferrer"'));
  check("detail: application email shown",
    r.text.includes("apply@example.invalid"));
  check("detail: signed-out apply prompt preserves return path",
    r.text.includes(`/sign-in?next=%2Fopportunity%2F${oppScholarship.id}`));
  check("detail: internal hash never rendered", !r.text.includes(SECRET_HASH));
  check("detail: no inline handlers, CSP strict",
    !/\son(click|submit|load|error|change|input)=/.test(r.text) &&
      !(r.response.headers.get("content-security-policy") ?? "").includes("unsafe-inline"));
  r = await call(env, `/opportunity/${oppDraft.id}`, { headers: IP(1) });
  check("detail: draft is 404", r.response.status === 404);
  r = await call(env, `/opportunity/${crypto.randomUUID()}`, { headers: IP(1) });
  check("detail: unknown id is 404", r.response.status === 404);
  r = await call(env, "/opportunity/not-a-uuid", { headers: IP(1) });
  check("detail: malformed id is 404", r.response.status === 404);
  r = await call(env, `/opportunity/${oppExpired.id}`, { headers: IP(1) });
  check("detail: expired shows closed, no apply button",
    r.response.status === 200 &&
      r.text.includes("This opportunity has closed.") &&
      !r.text.includes("Sign in to apply"));

  // 6. Apply route (Stage 4 draft page replaces the shell).
  r = await call(env, `/apply/${oppNurse.id}`, { headers: IP(1) });
  check("apply: signed-out redirects to sign-in with return path",
    r.response.status === 302 &&
      (r.response.headers.get("location") ?? "").includes("next=%2Fapply%2F"));
  r = await call(env, `/apply/${oppNurse.id}`, { headers: { ...IP(1), ...AUTH } });
  check("apply: signed-in reaches Stage 4 draft flow, shell gone",
    !r.text.includes("next build stage"));
  r = await call(env, `/apply/${oppDraft.id}`, { headers: { ...IP(1), ...AUTH } });
  check("apply: draft is 404", r.response.status === 404);

  // 7. Saved toggle + list.
  r = await call(env, `/saved/${oppNurse.id}`, {
    headers: IP(1),
    form: { csrf_token: "whatever" },
  });
  check("saved toggle: signed-out redirects to sign-in",
    r.response.status === 303 &&
      (r.response.headers.get("location") ?? "").startsWith("/sign-in?next="));

  r = await call(env, `/opportunity/${oppNurse.id}`, { headers: { ...IP(1), ...AUTH } });
  const csrf = r.text.match(/name="csrf_token" value="([0-9a-f]{64})"/)?.[1];
  check("detail authed: save form with CSRF rendered",
    Boolean(csrf) && r.text.includes(">Save</button>") &&
      r.text.includes(`/apply/${oppNurse.id}`));

  r = await call(env, `/saved/${oppNurse.id}`, {
    headers: { ...IP(1), ...AUTH },
    form: { csrf_token: "0".repeat(64) },
  });
  check("saved toggle: wrong CSRF is 403", r.response.status === 403);

  r = await call(env, `/saved/${oppNurse.id}`, {
    headers: {
      ...IP(1),
      ...AUTH,
      Referer: `https://honeybadger.test/opportunity/${oppNurse.id}`,
    },
    form: { csrf_token: csrf },
  });
  check("saved toggle: save redirects back to referer",
    r.response.status === 303 &&
      r.response.headers.get("location") === `/opportunity/${oppNurse.id}`);
  check("saved toggle: row created",
    db.hb2_saved_opportunities.some(
      (row) => row.applicant_id === applicant.id && row.opportunity_id === oppNurse.id,
    ));

  r = await call(env, `/opportunity/${oppNurse.id}`, { headers: { ...IP(1), ...AUTH } });
  check("detail authed: saved state shown", r.text.includes("Saved — remove"));

  // Save scholarship second; seed saved rows for draft + expired directly.
  await call(env, `/saved/${oppScholarship.id}`, {
    headers: { ...IP(1), ...AUTH },
    form: { csrf_token: csrf },
  });
  db.hb2_saved_opportunities.push(
    { applicant_id: applicant.id, opportunity_id: oppDraft.id, created_at: daysFromNow(-3) },
    { applicant_id: applicant.id, opportunity_id: oppExpired.id, created_at: daysFromNow(-2) },
  );
  // Make saved order deterministic: nurse older than scholarship.
  const nurseSaved = db.hb2_saved_opportunities.find(
    (row) => row.opportunity_id === oppNurse.id,
  );
  nurseSaved.created_at = daysFromNow(-1);

  r = await call(env, "/saved", { headers: { ...IP(1), ...AUTH } });
  check("saved list: most recent first",
    r.text.indexOf("Masters Scholarship") < r.text.indexOf("Nurse Officer"));
  check("saved list: unpublished hidden, expired marked closed",
    !r.text.includes("Draft Scholarship") &&
      r.text.includes("Expired Scholarship") &&
      r.text.includes("Closed"));
  check("saved list: unsave forms present", r.text.includes("Saved — remove"));

  r = await call(env, `/saved/${oppNurse.id}`, {
    headers: { ...IP(1), ...AUTH, Referer: "https://honeybadger.test/saved" },
    form: { csrf_token: csrf },
  });
  check("saved toggle: second toggle removes + redirects to /saved",
    r.response.status === 303 &&
      r.response.headers.get("location") === "/saved" &&
      !db.hb2_saved_opportunities.some(
        (row) => row.applicant_id === applicant.id && row.opportunity_id === oppNurse.id,
      ));

  r = await call(env, `/saved/${oppDraft.id}`, {
    headers: { ...IP(1), ...AUTH },
    form: { csrf_token: csrf },
  });
  check("saved toggle: draft opportunity is 404", r.response.status === 404);

  r = await call(env, "/saved", { headers: IP(1) });
  check("saved list: signed-out redirects", r.response.status === 302);

  const savedAudit = db.hb2_audit_logs.filter(
    (row) => row.action === "opportunity_saved",
  );
  check("audit: save recorded with hashed identifiers only",
    savedAudit.length >= 2 &&
      !JSON.stringify(db.hb2_audit_logs).includes("seeker@example.invalid") &&
      !JSON.stringify(db.hb2_audit_logs).includes("Nurse Officer"));

  // 8. Return path through the set-password link (Stage 53).
  const emailsBefore = sentEmails.length;
  r = await call(env, "/forgot-password", {
    headers: IP(7),
    form: {
      email: "seeker@example.invalid",
      next: `/opportunity/${oppScholarship.id}`,
    },
  });
  check("next: forgot-password generic page", r.text.includes("Check your email"));
  const linkEmail = sentEmails[emailsBefore];
  check("next: email carries 6-digit code, no link",
    Boolean(linkEmail) && /password code is:\s*\d{6}/.test(linkEmail.textContent) && !linkEmail.textContent.includes("#token="));
  const rawToken = linkEmail.textContent.match(/password code is:\s*(\d{6})/)?.[1];
  r = await call(env, "/auth/confirm", {
    headers: IP(7),
    form: { email: "seeker@example.invalid", code: rawToken, next: `/opportunity/${oppScholarship.id}`, password: "Synthetic-Password-53", confirm_password: "Synthetic-Password-53", },
  });
  check("next: confirm redirects to return path",
    r.response.status === 303 &&
      r.response.headers.get("location") === `/opportunity/${oppScholarship.id}`);

  // Evil return paths are dropped at issue and at confirm.
  const emailsBefore2 = sentEmails.length;
  await call(env, "/forgot-password", {
    headers: IP(8),
    form: { email: "seeker@example.invalid", next: "https://evil.example/phish" },
  });
  const evilEmail = sentEmails[emailsBefore2];
  check("next: external URL never embedded in email link",
    Boolean(evilEmail) && !evilEmail.textContent.includes("evil.example"));
  const rawToken2 = evilEmail.textContent.match(/password code is:\s*(\d{6})/)?.[1];
  r = await call(env, "/auth/confirm", {
    headers: IP(8),
    form: { email: "seeker@example.invalid", code: rawToken2, next: "//evil.example/phish", password: "Synthetic-Password-53", confirm_password: "Synthetic-Password-53", },
  });
  check("next: protocol-relative path rejected, falls back to /account",
    r.response.status === 303 &&
      r.response.headers.get("location") === "/account");

  // 9. Health.
  r = await call(env, "/health", { headers: IP(9) });
  check("health: stage 71", r.text.includes('"stage":71'));

  const failed = results.filter((entry) => !entry.pass);
  console.log(
    `\n${results.length - failed.length}/${results.length} checks passed` +
      (failed.length ? `; FAILURES: ${failed.map((f) => f.name).join("; ")}` : ""),
  );
  process.exitCode = failed.length ? 1 : 0;
}

main().catch((error) => {
  console.error("harness error", error);
  process.exitCode = 1;
});
