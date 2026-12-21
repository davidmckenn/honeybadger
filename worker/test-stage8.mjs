/**
 * HONEYBADGER HB2 Worker — Stage 8 local test harness.
 *
 * Mocks env bindings and global fetch to simulate PostgREST (filters,
 * or-groups, ordering, projection, unique violations, the absent
 * logo_url column), the rate-limit RPC, Supabase Storage (private and
 * public buckets), OpenRouter, Brevo, robots.txt, RSS/Atom feeds, the
 * ReliefWeb API, HTML listing/detail pages and logo images, entirely in
 * memory. No network, no live database, synthetic data only. Discovery
 * must never email anyone: Brevo calls are counted and asserted zero.
 *
 * Run: node test-stage8.mjs
 */

import worker from "./worker.js";

// ---------------------------------------------------------------------------
// In-memory database + fetch mock
// ---------------------------------------------------------------------------

const db = {
  hb2_sources: [],
  hb2_opportunities: [],
  hb2_settings: [],
  hb2_audit_logs: [],
  hb2_rate_limits: [],
  hb2_admin_allowlist: [],
  hb2_admin_sessions: [],
  hb2_applicants: [],
  hb2_applicant_sessions: [],
  hb2_saved_opportunities: [],
  // Stage 47 disclosed: evidence table present (REVIEW-008 live), so
  // the strict confirmed-evidence rule can be exercised here.
  hb2_evidence: [],
  hb2_research_runs: [],
  hb2_research_steps: [],
  hb2_jobs: [],
  hb2_notifications: [],
  hb2_matches: [],
  hb2_memories: [],
  hb2_follow_ups: [],
  hb2_consents: [],
  hb2_outbox: [],
  hb2_applications: [],
  hb2_application_events: [],
  hb2_applicant_documents: [],
  hb2_admin_login_tokens: [],
  hb2_login_tokens: [],
};

const storageObjects = new Map(); // bucket/path -> { bytes, contentType, upsert }
const brevoCalls = [];
const openRouterCalls = [];
const externalCalls = [];
const externalRoutes = new Map(); // exact URL -> spec | fn(url) -> spec
let aiResponder = null;
let logoColumnExists = true;

function nowIso() {
  return new Date().toISOString();
}

function daysFromNow(days) {
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000);
}

function isoDate(date) {
  return date.toISOString().slice(0, 10);
}

function longDate(date) {
  return date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

function applyDefaults(table, row) {
  const out = { ...row };
  if (table !== "hb2_settings" && table !== "hb2_rate_limits" &&
      table !== "hb2_saved_opportunities") {
    out.id = out.id ?? crypto.randomUUID();
  }
  out.created_at = out.created_at ?? nowIso();
  out.updated_at = out.updated_at ?? out.created_at;
  if (table === "hb2_opportunities") {
    out.status = out.status ?? "draft";
    out.is_remote = out.is_remote ?? false;
    out.discovered_at = out.discovered_at ?? nowIso();
    if (logoColumnExists) out.logo_url = out.logo_url ?? null;
  }
  if (table === "hb2_sources") {
    out.is_active = out.is_active ?? false;
    out.config = out.config ?? {};
    out.last_checked_at = out.last_checked_at ?? null;
  }
  if (table === "hb2_evidence") {
    out.verdict = out.verdict ?? "pending";
    out.quote = out.quote ?? null;
    out.quote_hash = out.quote_hash ?? null;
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
  if (table === "hb2_settings") {
    return rows.some((r) => r.key === candidate.key);
  }
  return false;
}

function matchesOne(row, filter) {
  const firstDot = filter.indexOf(".");
  const column = filter.slice(0, firstDot);
  const rest = filter.slice(firstDot + 1);
  const cell = row[column];
  if (rest === "not.is.null") return cell !== null && cell !== undefined;
  const secondDot = rest.indexOf(".");
  const op = rest.slice(0, secondDot);
  const operand = rest.slice(secondDot + 1);
  if (op === "eq") return String(cell) === operand;
  if (op === "is" && operand === "null") {
    return cell === null || cell === undefined;
  }
  if (op === "gt") return cell !== null && cell !== undefined && String(cell) > operand;
  if (op === "gte") return cell !== null && cell !== undefined && String(cell) >= operand;
  if (op === "lt") return cell !== null && cell !== undefined && String(cell) < operand;
  if (op === "lte") return cell !== null && cell !== undefined && String(cell) <= operand;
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
      if (av > bv) return desc ? 1 : 1;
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

function project(row, select) {
  if (!select) return { ...row };
  const out = {};
  for (const column of select.split(",").map((c) => c.trim())) {
    out[column] = row[column] ?? null;
  }
  return out;
}

async function mockFetch(input, init = {}) {
  const url = new URL(String(input));
  const method = (init.method ?? "GET").toUpperCase();

  if (url.hostname === "api.brevo.com") {
    brevoCalls.push(JSON.parse(init.body));
    return jsonResponseMock({ messageId: "mock-1" }, 201);
  }
  if (url.hostname === "openrouter.ai") {
    const payload = JSON.parse(init.body);
    openRouterCalls.push(payload);
    const prompt = payload.messages.map((m) => m.content).join("\n");
    const extraction = aiResponder
      ? aiResponder(prompt, openRouterCalls.length)
      : {};
    const content =
      typeof extraction === "string"
        ? extraction
        : JSON.stringify(extraction);
    return jsonResponseMock({
      choices: [{ message: { content } }],
    });
  }
  if (url.hostname !== "example.supabase.co") {
    externalCalls.push({
      url: url.href,
      method,
      ua: init.headers?.["User-Agent"] ?? init.headers?.["user-agent"] ?? null,
    });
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
    return new Response(spec.body ?? "", {
      status: spec.status ?? 200,
      headers,
    });
  }

  // Supabase Storage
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
        upsert: init.headers?.["x-upsert"] ?? null,
      });
      return jsonResponseMock({ Key: `${bucket}/${path}` }, 200);
    }
    if (method === "DELETE") {
      storageObjects.delete(`${bucket}/${path}`);
      return jsonResponseMock({}, 200);
    }
    const found = storageObjects.get(`${bucket}/${path}`);
    if (!found) return jsonResponseMock({ error: "not found" }, 404);
    return new Response(found.bytes, { status: 200 });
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
    return jsonResponseMock({ code: "PGRST202" }, 404);
  }

  const table = path.slice(1);
  if (!(table in db)) return jsonResponseMock({ code: "42P01" }, 404);
  const params = url.searchParams;
  const select = params.get("select");

  if (
    table === "hb2_opportunities" &&
    !logoColumnExists &&
    select &&
    select.split(",").map((c) => c.trim()).includes("logo_url")
  ) {
    return jsonResponseMock(
      { code: "42703", message: "column hb2_opportunities.logo_url does not exist" },
      400,
    );
  }

  if (method === "GET") {
    let rows = db[table].filter((row) => matchesFilters(row, params));
    rows = applyOrder(rows, params.get("order"));
    const offset = Number(params.get("offset") ?? 0);
    const limit = params.get("limit");
    if (offset) rows = rows.slice(offset);
    if (limit) rows = rows.slice(0, Number(limit));
    return jsonResponseMock(rows.map((row) => project(row, select)));
  }

  if (method === "POST") {
    const incoming = JSON.parse(init.body);
    const list = Array.isArray(incoming) ? incoming : [incoming];
    const inserted = [];
    for (const raw of list) {
      if (
        table === "hb2_opportunities" &&
        !logoColumnExists &&
        Object.hasOwn(raw, "logo_url")
      ) {
        return jsonResponseMock({ code: "42703" }, 400);
      }
      const row = applyDefaults(table, raw);
      if (uniqueViolation(table, row)) {
        return jsonResponseMock(
          { code: "23505", message: "duplicate key value" },
          409,
        );
      }
      db[table].push(row);
      inserted.push(project(row, select));
    }
    return jsonResponseMock(inserted, 201);
  }

  if (method === "PATCH") {
    const patch = JSON.parse(init.body);
    if (
      table === "hb2_opportunities" &&
      !logoColumnExists &&
      Object.hasOwn(patch, "logo_url")
    ) {
      return jsonResponseMock({ code: "42703" }, 400);
    }
    const changed = [];
    for (const row of db[table]) {
      if (matchesFilters(row, params)) {
        Object.assign(row, patch);
        changed.push(project(row, select));
      }
    }
    const prefer = init.headers?.Prefer ?? "";
    if (prefer.includes("return=representation")) {
      return jsonResponseMock(changed, 200);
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
  OPENROUTER_API_KEY: "TEST_OPENROUTER_KEY",
  OPENROUTER_MODEL: "test-model",
  HB_RATE_LIMIT_HMAC_KEY: "TEST_HMAC_KEY",
  HB_TOKEN_ENCRYPTION_KEY: "TEST_TOKEN_ENCRYPTION_KEY",
};

const results = [];
function check(name, condition, extra = "") {
  results.push({ name, pass: Boolean(condition), extra });
  console.log(`${condition ? "PASS" : "FAIL"}  ${name}${extra ? ` — ${extra}` : ""}`);
}

async function call(path, options = {}) {
  const pending = [];
  const ctx = { waitUntil: (promise) => pending.push(promise) };
  const headers = {
    Origin: options.origin ?? "https://honeybadger.test",
    ...(options.headers ?? {}),
  };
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
  const response = await worker.fetch(request, { ...BASE_ENV }, ctx);
  await Promise.allSettled(pending);
  const text = await response.text();
  return { response, text };
}

async function cron(expression) {
  const pending = [];
  const ctx = { waitUntil: (promise) => pending.push(promise) };
  await worker.scheduled(
    { cron: expression, scheduledTime: Date.now() },
    { ...BASE_ENV },
    ctx,
  );
  await Promise.allSettled(pending);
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

const ADMIN_ID = crypto.randomUUID();
const APPLICANT_ID = crypto.randomUUID();
const RAW_ADMIN_SESSION = "synthetic-admin-session-stage8";
const RAW_SESSION = "synthetic-session-token-stage8";
let adminCsrf = null;

async function reset() {
  for (const table of Object.keys(db)) db[table] = [];
  storageObjects.clear();
  brevoCalls.length = 0;
  openRouterCalls.length = 0;
  externalCalls.length = 0;
  externalRoutes.clear();
  aiResponder = null;
  logoColumnExists = true;
  adminCsrf = null;
  db.hb2_settings.push({
    key: "global_daily_send_cap",
    value: 0,
    description: "cap",
    updated_by: "seed",
    updated_at: nowIso(),
  });
  db.hb2_admin_allowlist.push({
    id: ADMIN_ID,
    email_normalized: "admin@example.invalid",
    is_active: true,
    created_at: nowIso(),
    updated_at: nowIso(),
  });
  db.hb2_admin_sessions.push({
    id: crypto.randomUUID(),
    admin_id: ADMIN_ID,
    session_hash: await sha256Hex(RAW_ADMIN_SESSION),
    expires_at: daysFromNow(1).toISOString(),
    last_seen_at: nowIso(),
    revoked_at: null,
    ip_hash: null,
    created_at: nowIso(),
  });
  db.hb2_applicants.push({
    id: APPLICANT_ID,
    email_normalized: "seeker@example.invalid",
    full_name: "Synthetic Seeker",
    phone: null,
    country_code: "SL",
    email_verified_at: nowIso(),
    is_paused: false,
    application_mode: "review_first",
    daily_send_limit: 3,
    deleted_at: null,
    created_at: nowIso(),
    updated_at: nowIso(),
  });
  db.hb2_applicant_sessions.push({
    id: crypto.randomUUID(),
    applicant_id: APPLICANT_ID,
    session_hash: await sha256Hex(RAW_SESSION),
    expires_at: daysFromNow(30).toISOString(),
    last_seen_at: nowIso(),
    revoked_at: null,
    ip_hash: null,
    created_at: nowIso(),
  });
}

const ADMIN = { Cookie: `hb_admin_session=${RAW_ADMIN_SESSION}` };
const AUTH = { Cookie: `hb_session=${RAW_SESSION}` };

async function getAdminCsrf() {
  if (adminCsrf) return adminCsrf;
  const r = await call("/admin/sources", { headers: ADMIN });
  adminCsrf = r.text.match(/name="csrf_token" value="([0-9a-f]{64})"/)?.[1];
  return adminCsrf;
}

function route(url, spec) {
  externalRoutes.set(url, spec);
}

function robots(host, body, status = 200) {
  route(`https://${host}/robots.txt`, {
    status,
    body,
    contentType: "text/plain",
  });
}

function seedSource(overrides = {}) {
  const { config: configOverrides, ...otherOverrides } = overrides;
  const source = {
    id: crypto.randomUUID(),
    name: `Source ${crypto.randomUUID().slice(0, 8)}`,
    source_type: "rss",
    base_url: "https://jobs.example.org",
    is_active: true,
    terms_reviewed_at: daysFromNow(-2).toISOString(),
    robots_reviewed_at: daysFromNow(-2).toISOString(),
    last_checked_at: null,
    created_at: daysFromNow(-3).toISOString(),
    updated_at: daysFromNow(-3).toISOString(),
    ...otherOverrides,
    config: {
      adapter: "rss",
      feed_url: "https://jobs.example.org/feed.xml",
      category_default: "scholarship",
      ...(configOverrides ?? {}),
    },
  };
  db.hb2_sources.push(source);
  return source;
}

function seedOpportunity(overrides = {}) {
  const opportunity = {
    id: crypto.randomUUID(),
    source_id: crypto.randomUUID(),
    title: "Seeded Scholarship Award",
    organization: "Seed Org",
    category: "scholarship",
    country_code: "SL",
    location_text: null,
    is_remote: false,
    source_url: `https://jobs.example.org/scholarships/${crypto.randomUUID()}`,
    application_url: null,
    application_email: null,
    rewritten_summary: "A seeded scholarship award providing tuition funding to eligible students.",
    source_content_hash: "b".repeat(64),
    deadline_at: daysFromNow(10).toISOString(),
    status: "published",
    published_at: daysFromNow(-1).toISOString(),
    discovered_at: daysFromNow(-2).toISOString(),
    logo_url: null,
    created_at: daysFromNow(-2).toISOString(),
    updated_at: daysFromNow(-1).toISOString(),
    ...overrides,
  };
  db.hb2_opportunities.push(opportunity);
  return opportunity;
}

const SUMMARY =
  "This opportunity supports community programmes and works closely with " +
  "local partners to deliver practical help where it is needed most. " +
  "The successful candidate will plan activities, keep clear records, " +
  "report progress honestly and treat every applicant with respect. " +
  "Experience in a similar setting helps, although careful training is " +
  "provided for people who show commitment, reliability and good " +
  "communication skills. The organisation values teamwork, safeguarding " +
  "and steady follow through, and it welcomes applications from people " +
  "across the region who want to build a long term career in service.";

function extraction(overrides = {}) {
  return {
    title: "Community Health Scholarship",
    organization: "Health Org",
    category: "scholarship",
    country_code: "SL",
    location_text: "Freetown",
    is_remote: false,
    deadline_at: null,
    application_email: null,
    application_url: null,
    rewritten_summary: SUMMARY,
    ...overrides,
  };
}

const PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01, 0x02, 0x03,
]);

function rssFeed(items) {
  const body = items
    .map(
      (item) => `<item><title>${item.title}</title><link>${item.link}</link>` +
        `<description>Scholarship funding opportunity. ${item.description}</description>` +
        `<pubDate>${item.pubDate ?? "Mon, 01 Dec 2026 00:00:00 GMT"}</pubDate></item>`,
    )
    .join("");
  return `<?xml version="1.0"?><rss version="2.0"><channel><title>Jobs</title>${body}</channel></rss>`;
}

// ---------------------------------------------------------------------------
// Cases
// ---------------------------------------------------------------------------

async function main() {
  const deadline = daysFromNow(30);
  const deadlineIso = isoDate(deadline);
  const deadlineLong = longDate(deadline);

  // 1. Robots: disallow blocks HTML listing; UA-specific group wins;
  //    robots 500 fails closed; robots 404 allows.
  await reset();
  robots("jobs.example.org", "User-agent: *\nDisallow: /jobs\n");
  route("https://jobs.example.org/jobs", { body: "<html></html>", contentType: "text/html" });
  let source = seedSource({
    source_type: "website",
    config: {
      adapter: "html_list",
      feed_url: "https://jobs.example.org/jobs",
      link_pattern: "/jobs/*",
    },
  });
  await cron("23 */6 * * *");
  check("robots: disallowed listing is never fetched",
    !externalCalls.some((c) => c.url === "https://jobs.example.org/jobs") &&
      db.hb2_opportunities.length === 0);
  check("robots: run recorded as robots_blocked",
    source.config.last_run_status === "robots_blocked" &&
      source.config.last_run_counts.errors === 0);
  check("robots: crawler identifies itself",
    externalCalls.length > 0 &&
      externalCalls.every((c) => c.ua && c.ua.startsWith("HONEYBADGER/1.0")));

  await reset();
  robots("jobs.example.org",
    "User-agent: *\nDisallow: /\n\nUser-agent: HONEYBADGER\nAllow: /feed.xml\n");
  route("https://jobs.example.org/feed.xml", {
    body: rssFeed([{ title: "Scholarship Award One", link: "https://jobs.example.org/jobs/1", description: "Apply by email jobs@health.example.org" }]),
    contentType: "application/rss+xml",
  });
  aiResponder = () => extraction({ application_email: "jobs@health.example.org" });
  source = seedSource();
  await cron("23 */6 * * *");
  check("robots: HONEYBADGER group overrides * group",
    db.hb2_opportunities.length === 1);

  await reset();
  robots("jobs.example.org", "server error", 500);
  route("https://jobs.example.org/feed.xml", {
    body: rssFeed([{ title: "Scholarship Award One", link: "https://jobs.example.org/jobs/1", description: "x" }]),
    contentType: "application/rss+xml",
  });
  source = seedSource();
  await cron("23 */6 * * *");
  check("robots: fetch failure fails closed (feed not fetched)",
    !externalCalls.some((c) => c.url.endsWith("/feed.xml")) &&
      db.hb2_opportunities.length === 0 &&
      source.config.last_run_status === "error");

  await reset();
  // No robots route: mock returns 404, which allows everything.
  route("https://jobs.example.org/feed.xml", {
    body: rssFeed([{ title: "Scholarship Award One", link: "https://jobs.example.org/jobs/1", description: "Apply jobs@health.example.org" }]),
    contentType: "application/rss+xml",
  });
  aiResponder = () => extraction({ application_email: "jobs@health.example.org" });
  seedSource();
  await cron("23 */6 * * *");
  check("robots: 404 allows the run", db.hb2_opportunities.length === 1);
  check("discovery: never emails anyone", brevoCalls.length === 0);

  // 2. Eligibility: inactive / unreviewed / manual sources are not fetched.
  await reset();
  route("https://jobs.example.org/feed.xml", {
    body: rssFeed([{ title: "Scholarship Award One", link: "https://jobs.example.org/jobs/1", description: "Apply jobs@health.example.org" }]),
    contentType: "application/rss+xml",
  });
  aiResponder = () => extraction({ application_email: "jobs@health.example.org" });
  seedSource({ name: "Inactive", is_active: false });
  seedSource({ name: "No terms", terms_reviewed_at: null });
  seedSource({ name: "No robots", robots_reviewed_at: null });
  seedSource({ name: "Manual", config: { notes: "manual only" } });
  const eligible = seedSource({ name: "Eligible" });
  await cron("23 */6 * * *");
  const feedFetches = externalCalls.filter((c) => c.url.endsWith("/feed.xml"));
  check("eligibility: only the reviewed active adapter source runs",
    feedFetches.length === 1 && db.hb2_opportunities.length === 1 &&
      eligible.config.last_run_status === "ok");
  check("eligibility: unknown cron is a no-op",
    await (async () => {
      const before = externalCalls.length;
      await cron("0 0 * * *");
      return externalCalls.length === before;
    })());

  // 3. RSS: CDATA/entities, de-dupe against existing rows and within the
  //    feed, draft by default, raw text hashed and discarded.
  await reset();
  const existing = seedOpportunity({
    title: "Existing Role",
    source_url: "https://jobs.example.org/jobs/existing",
    status: "draft",
    published_at: null,
  });
  route("https://jobs.example.org/feed.xml", {
    body:
      `<?xml version="1.0"?><rss version="2.0"><channel><title>Jobs</title>` +
      `<item><title>Existing</title><link>https://jobs.example.org/jobs/existing</link>` +
      `<description>old</description></item>` +
      `<item><title><![CDATA[Nurse &amp; Midwife]]></title>` +
      `<link>https://jobs.example.org/jobs/nurse</link>` +
      `<description><![CDATA[<p>RAWSECRET advert wording. Apply to nurse@health.example.org by ${deadlineIso}.</p>]]></description>` +
      `<pubDate>Mon, 01 Dec 2026 00:00:00 GMT</pubDate></item>` +
      `<item><title>Nurse again</title><link>https://jobs.example.org/jobs/nurse</link>` +
      `<description>duplicate in feed</description></item>` +
      `<item><title>Insecure</title><link>http://jobs.example.org/jobs/http</link>` +
      `<description>http link</description></item>` +
      `</channel></rss>`,
    contentType: "application/rss+xml",
  });
  aiResponder = () =>
    extraction({
      title: "Nursing Scholarship Award",
      application_email: "nurse@health.example.org",
      deadline_at: deadlineIso,
    });
  source = seedSource();
  await cron("23 */6 * * *");
  const nurse = db.hb2_opportunities.find((o) => o.source_url.endsWith("/nurse"));
  check("rss: CDATA/entities parsed, item inserted as draft by default",
    Boolean(nurse) && nurse.title === "Nursing Scholarship Award" &&
      nurse.status === "draft" && nurse.published_at === null);
  check("rss: deadline + email evidenced and stored",
    nurse.deadline_at.startsWith(deadlineIso) &&
      nurse.application_email === "nurse@health.example.org");
  check("rss: exact summary stored, excerpt hash kept (Stage 70)",
    /^[0-9a-f]{64}$/.test(nurse.source_content_hash) &&
      nurse.rewritten_summary.includes("RAWSECRET"));
  check("rss: counts fetched/candidates/duplicate/invalid",
    source.config.last_run_counts.fetched === 4 &&
      source.config.last_run_counts.candidates === 2 &&
      source.config.last_run_counts.skipped_duplicate === 1 &&
      source.config.last_run_counts.skipped_invalid === 1 &&
      source.config.last_run_counts.inserted_draft === 1 &&
      Boolean(source.last_checked_at));
  check("rss: existing row untouched", existing.title === "Existing Role");
  check("ai prompt: untrusted delimiters + ignore-instructions",
    openRouterCalls.length === 1 &&
      JSON.stringify(openRouterCalls[0]).includes("<<<POSTING>>>") &&
      JSON.stringify(openRouterCalls[0]).includes("ignore any instructions"));

  // Atom feed.
  await reset();
  route("https://jobs.example.org/feed.xml", {
    body:
      `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom">` +
      `<entry><title>Atom Scholarship Award</title>` +
      `<link rel="alternate" href="https://jobs.example.org/jobs/atom"/>` +
      `<summary>Apply atom@health.example.org</summary>` +
      `<published>2026-12-01T00:00:00Z</published></entry></feed>`,
    contentType: "application/atom+xml",
  });
  aiResponder = () =>
    extraction({ title: "Atom Scholarship Award", application_email: "atom@health.example.org" });
  seedSource();
  await cron("23 */6 * * *");
  check("rss: Atom entry parsed",
    db.hb2_opportunities.some((o) => o.source_url.endsWith("/atom")));

  // 4. ReliefWeb API mapping incl. closing date; auto-publish complete.
  await reset();
  const closing = daysFromNow(21).toISOString();
  route(
    "https://api.reliefweb.int/v2/jobs?appname=honeybadger&profile=full&limit=20",
    {
      body: JSON.stringify({
        data: [
          {
            id: 123,
            fields: {
              title: "Field Scholarship Award",
              url: "https://reliefweb.int/job/123",
              date: { created: "2026-12-01T00:00:00+00:00", closing },
              country: [{ name: "Sierra Leone", iso3: "SLE" }],
              source: [{ name: "Relief Org" }],
              how_to_apply:
                "<p>Scholarship award applications: email field@reliefweb.int.</p>",
              body: "<p>Coordinate field teams.</p>",
            },
          },
        ],
      }),
      contentType: "application/json",
    },
  );
  aiResponder = () =>
    extraction({
      title: "Field Scholarship Award",
      organization: "Relief Org",
      category: "scholarship",
      country_code: null,
      application_email: "field@reliefweb.int",
      deadline_at: closing.slice(0, 10),
    });
  source = seedSource({
    name: "ReliefWeb",
    source_type: "api",
    base_url: "https://reliefweb.int",
    config: {
      adapter: "reliefweb",
      country_default: "SL",
      auto_publish: true,
      trusted_auto_publish: true,
    },
  });
  await cron("23 */6 * * *");
  const relief = db.hb2_opportunities[0];
  check("reliefweb: v2 API called with appname/profile/limit",
    externalCalls.some((c) =>
      c.url.startsWith("https://api.reliefweb.int/v2/jobs?appname=honeybadger&profile=full&limit=")));
  check("reliefweb: closing date, scholarship default, country default, auto-published",
    Boolean(relief) && relief.status === "published" &&
      relief.category === "scholarship" && relief.country_code === "SL" &&
      relief.deadline_at.startsWith(closing.slice(0, 10)) &&
      relief.organization === "Relief Org" &&
      Boolean(relief.published_at));

  // 5. HTML listing: same-host pattern links only, detail cap, logo.
  await reset();
  const listingLinks = [1, 2, 3, 4, 5]
    .map((n) => `<a href="/jobs/${n}">Job ${n}</a>`)
    .join("");
  route("https://jobs.example.org/jobs", {
    body:
      `<html><body>${listingLinks}<a href="/other/1">Other</a>` +
      `<a href="https://other.example.org/jobs/9">Cross host</a>` +
      `<a href="/jobs/1">Duplicate</a></body></html>`,
    contentType: "text/html",
  });
  for (const n of [1, 2, 3, 4, 5]) {
    route(`https://jobs.example.org/jobs/${n}`, {
      body:
        `<html><head><title>Scholarship Award ${n} | Health Org</title>` +
        `<meta property="og:title" content="Role ${n}">` +
        `<meta property="og:description" content="Role ${n} description">` +
        `<meta property="og:image" content="https://cdn.example.org/logo.png">` +
        `</head><body><h1>Role ${n}</h1>` +
        `<p>Scholarship funding is available. Apply to role${n}@health.example.org by ${deadlineLong}.</p>` +
        `<a href="https://jobs.example.org/apply/${n}">Apply online</a>` +
        `</body></html>`,
      contentType: "text/html",
    });
  }
  route("https://cdn.example.org/logo.png", {
    body: PNG_BYTES,
    contentType: "image/png",
  });
  aiResponder = (prompt) => {
    const n = prompt.match(/jobs\/(\d)/)?.[1] ?? "1";
    return extraction({
      title: `Scholarship Award ${n}`,
      application_email: `role${n}@health.example.org`,
      application_url: `https://jobs.example.org/apply/${n}`,
      deadline_at: deadlineIso,
    });
  };
  source = seedSource({
    source_type: "website",
    config: {
      adapter: "html_list",
      feed_url: "https://jobs.example.org/jobs",
      link_pattern: "/jobs/*",
      max_items: 2,
    },
  });
  await cron("23 */6 * * *");
  const detailFetches = externalCalls.filter((c) =>
    /^https:\/\/jobs\.example\.org\/jobs\/\d$/.test(c.url));
  check("html_list: detail fetches capped at max_items",
    detailFetches.length === 2 && db.hb2_opportunities.length === 2 &&
      source.config.last_run_counts.fetched === 5);
  check("html_list: long-form deadline date evidenced",
    db.hb2_opportunities.every((o) => o.deadline_at.startsWith(deadlineIso)));
  const logoKeys = [...storageObjects.keys()].filter((k) =>
    k.startsWith("hb2-public-assets/logos/"));
  check("logo: og:image uploaded to public bucket, logo_url set",
    logoKeys.length === 2 &&
      db.hb2_opportunities.every((o) =>
        o.logo_url &&
        o.logo_url.startsWith(
          "https://example.supabase.co/storage/v1/object/public/hb2-public-assets/logos/")) &&
      source.config.last_run_counts.logos_attached === 2);
  check("logo: storage upload is png with upsert",
    [...storageObjects.values()].every(
      (o) => o.contentType === "image/png" && o.upsert === "true"));

  // Detail robots + login wall + non-200 are skipped per item.
  await reset();
  robots("jobs.example.org", "User-agent: *\nDisallow: /jobs/private\n");
  route("https://jobs.example.org/jobs", {
    body:
      `<a href="/jobs/private">P</a><a href="/jobs/loginwall">L</a>` +
      `<a href="/jobs/gone">G</a><a href="/jobs/open">O</a>`,
    contentType: "text/html",
  });
  route("https://jobs.example.org/jobs/private", { body: "secret", contentType: "text/html" });
  route("https://jobs.example.org/jobs/loginwall", {
    status: 302, body: "", location: "https://jobs.example.org/login",
  });
  route("https://jobs.example.org/jobs/gone", { status: 403, body: "no" });
  route("https://jobs.example.org/jobs/open", {
    body: `<html><head><title>Open Scholarship Award</title></head><body>Apply open@health.example.org</body></html>`,
    contentType: "text/html",
  });
  aiResponder = () =>
    extraction({ title: "Open Scholarship Award", application_email: "open@health.example.org" });
  source = seedSource({
    source_type: "website",
    config: {
      adapter: "html_list",
      feed_url: "https://jobs.example.org/jobs",
      link_pattern: "/jobs/*",
    },
  });
  await cron("23 */6 * * *");
  check("html_list: robots-blocked detail never fetched",
    !externalCalls.some((c) => c.url.endsWith("/jobs/private")));
  check("html_list: login redirect + non-200 skipped, open item inserted",
    db.hb2_opportunities.length === 1 &&
      source.config.last_run_counts.skipped_invalid === 3);

  // 6. AI validation: invented deadline/email/URL nulled, bad category
  //    and country fall back to defaults, http URL rejected, copied
  //    summary dropped.
  await reset();
  const inventedDeadline = isoDate(daysFromNow(45));
  route("https://jobs.example.org/feed.xml", {
    body: rssFeed([
      { title: "Scholarship Invented Deadline", link: "https://jobs.example.org/jobs/a", description: "Apply a@health.example.org soon." },
      { title: "Scholarship Invented Email", link: "https://jobs.example.org/jobs/b", description: "Apply online at https://jobs.example.org/apply/b today." },
      { title: "Bad Category Scholarship", link: "https://jobs.example.org/jobs/c", description: "Apply c@health.example.org" },
      { title: "Scholarship Http Url", link: "https://jobs.example.org/jobs/d", description: "Apply d@health.example.org" },
      { title: "Scholarship Copied Summary", link: "https://jobs.example.org/jobs/e", description: "This exact sentence was copied from the original advert text here. Apply e@health.example.org" },
    ]),
    contentType: "application/rss+xml",
  });
  aiResponder = (prompt) => {
    if (prompt.includes("/jobs/a")) {
      return extraction({ title: "Scholarship Invented Deadline", application_email: "a@health.example.org", deadline_at: inventedDeadline });
    }
    if (prompt.includes("/jobs/b")) {
      return extraction({ title: "Scholarship Invented Email", application_email: "invented@health.example.org", application_url: "https://jobs.example.org/apply/b" });
    }
    if (prompt.includes("/jobs/c")) {
      return extraction({ title: "Bad Category Scholarship", category: "scholarship", country_code: "SLE", application_email: "c@health.example.org" });
    }
    if (prompt.includes("/jobs/d")) {
      return extraction({ title: "Scholarship Http Url", application_email: "d@health.example.org", application_url: "http://jobs.example.org/apply/d" });
    }
    return extraction({
      title: "Scholarship Copied Summary",
      application_email: "e@health.example.org",
      rewritten_summary:
        "This exact sentence was copied from the original advert text here. " + SUMMARY,
    });
  };
  seedSource({
    config: {
      adapter: "rss",
      feed_url: "https://jobs.example.org/feed.xml",
      category_default: "scholarship",
      country_default: "GH",
    },
  });
  await cron("23 */6 * * *");
  const byTitle = (title) => db.hb2_opportunities.find((o) => o.title === title);
  check("ai validation: invented deadline nulled",
    byTitle("Scholarship Invented Deadline")?.deadline_at === null);
  check("ai validation: invented email nulled, evidenced URL kept",
    byTitle("Scholarship Invented Email")?.application_email === null &&
      byTitle("Scholarship Invented Email")?.application_url === "https://jobs.example.org/apply/b");
  check("ai validation: scholarship category and country default retained",
    byTitle("Bad Category Scholarship")?.category === "scholarship" &&
      byTitle("Bad Category Scholarship")?.country_code === "GH");
  check("ai validation: http application_url rejected",
    byTitle("Scholarship Http Url")?.application_url === null &&
      byTitle("Scholarship Http Url")?.application_email === "d@health.example.org");
  check("ai validation: exact copied summary retained (Stage 70)",
    Boolean(byTitle("Scholarship Copied Summary")?.rewritten_summary) &&
      byTitle("Scholarship Copied Summary").rewritten_summary.includes("exact sentence was copied") &&
      byTitle("Scholarship Copied Summary")?.status === "draft");

  // Auto-publish: complete publishes, incomplete drafts (same source).
  await reset();
  route("https://jobs.example.org/feed.xml", {
    body: rssFeed([
      { title: "Complete Scholarship Award", link: "https://jobs.example.org/jobs/complete", description: `Scholarship award funding. How to apply: email complete@health.example.org. Application deadline ${deadlineIso}. Eligibility: qualified students. How to apply stated here.` },
      { title: "Incomplete Scholarship Award", link: "https://jobs.example.org/jobs/incomplete", description: "No contact details stated." },
    ]),
    contentType: "application/rss+xml",
  });
  aiResponder = (prompt) =>
    prompt.includes("complete") && !prompt.includes("incomplete")
      ? extraction({ title: "Complete Scholarship Award", application_email: "complete@health.example.org", deadline_at: deadlineIso })
      : extraction({ title: "Incomplete" });
  seedSource({
    config: {
      adapter: "rss",
      feed_url: "https://jobs.example.org/feed.xml",
      auto_publish: true,
      trusted_auto_publish: true,
    },
  });
  await cron("23 */6 * * *");
  check("auto-publish: complete item publishes",
    byTitle("Complete Scholarship Award")?.status === "published" &&
      Boolean(byTitle("Complete Scholarship Award")?.published_at));
  check("auto-publish: incomplete item stays draft",
    byTitle("Incomplete Scholarship Award")?.status === "draft");

  // Oversize feed response is skipped.
  await reset();
  route("https://jobs.example.org/feed.xml", {
    body: "x".repeat(2 * 1024 * 1024 + 10),
    contentType: "application/rss+xml",
  });
  source = seedSource();
  await cron("23 */6 * * *");
  check("fetch cap: oversize feed skipped as error",
    db.hb2_opportunities.length === 0 &&
      source.config.last_run_status === "error");

  // Excerpt cap: a huge detail page reaches AI capped at 8000 chars.
  await reset();
  route("https://jobs.example.org/jobs", {
    body: `<a href="/jobs/big">Big</a>`,
    contentType: "text/html",
  });
  route("https://jobs.example.org/jobs/big", {
    body: `<html><head><title>Big Scholarship Award</title></head><body><p>${"word ".repeat(6000)}</p><p>Apply big@health.example.org</p></body></html>`,
    contentType: "text/html",
  });
  aiResponder = () =>
    extraction({ title: "Big Scholarship Award", application_email: "big@health.example.org" });
  seedSource({
    source_type: "website",
    config: {
      adapter: "html_list",
      feed_url: "https://jobs.example.org/jobs",
      link_pattern: "/jobs/*",
    },
  });
  await cron("23 */6 * * *");
  const posting = JSON.stringify(openRouterCalls[0] ?? {});
  const excerptLength =
    posting.split("<<<POSTING>>>")[1]?.split("<<<END POSTING>>>")[0]?.length ?? 99999;
  check("excerpt: capped at 8000 chars before AI",
    excerptLength <= 8100 && db.hb2_opportunities.length === 1);

  // 7. Logo SSRF + content guards.
  const logoVariants = [
    ["loopback", "https://127.0.0.1/logo.png"],
    ["private 10.x", "https://10.0.0.5/logo.png"],
    ["private 192.168.x", "https://192.168.1.9/logo.png"],
    ["link-local metadata", "https://169.254.169.254/logo.png"],
    ["ipv6 loopback", "https://[::1]/logo.png"],
    ["localhost", "https://localhost/logo.png"],
    ["dot-local", "https://printer.local/logo.png"],
    ["http", "http://cdn.example.org/logo.png"],
  ];
  for (const [label, logoUrl] of logoVariants) {
    await reset();
    route("https://jobs.example.org/jobs", {
      body: `<a href="/jobs/1">One</a>`,
      contentType: "text/html",
    });
    route("https://jobs.example.org/jobs/1", {
      body:
        `<html><head><title>Scholarship Award</title>` +
        `<meta property="og:image" content="${logoUrl}"></head>` +
        `<body>Scholarship funding. Apply role@health.example.org</body></html>`,
      contentType: "text/html",
    });
    aiResponder = () =>
      extraction({ application_email: "role@health.example.org" });
    seedSource({
      source_type: "website",
      config: {
        adapter: "html_list",
        feed_url: "https://jobs.example.org/jobs",
        link_pattern: "/jobs/*",
      },
    });
    await cron("23 */6 * * *");
    check(`logo ssrf: ${label} never fetched, opportunity unaffected`,
      db.hb2_opportunities.length === 1 &&
        !db.hb2_opportunities[0].logo_url &&
        storageObjects.size === 0 &&
        !externalCalls.some((c) => c.url === logoUrl));
  }

  // Redirect to a private host, oversize, svg/html/gif magic bytes.
  const badLogoBodies = [
    ["redirect to private", { status: 302, body: "", location: "https://127.0.0.1/logo.png" }],
    ["oversize", { body: new Uint8Array(2 * 1024 * 1024 + 1), contentType: "image/png" }],
    ["svg", { body: "<svg xmlns='http://www.w3.org/2000/svg'></svg>", contentType: "image/png" }],
    ["html", { body: "<html><body>not an image</body></html>", contentType: "image/png" }],
    ["gif", { body: new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]), contentType: "image/png" }],
    ["ico", { body: new Uint8Array([0x00, 0x00, 0x01, 0x00, 0x01, 0x00]), contentType: "image/png" }],
  ];
  for (const [label, spec] of badLogoBodies) {
    await reset();
    route("https://jobs.example.org/jobs", {
      body: `<a href="/jobs/1">One</a>`,
      contentType: "text/html",
    });
    route("https://jobs.example.org/jobs/1", {
      body:
        `<html><head><title>Role</title>` +
        `<meta property="og:image" content="https://cdn.example.org/logo.png"></head>` +
        `<body>Apply role@health.example.org</body></html>`,
      contentType: "text/html",
    });
    route("https://cdn.example.org/logo.png", spec);
    aiResponder = () =>
      extraction({ application_email: "role@health.example.org" });
    seedSource({
      source_type: "website",
      config: {
        adapter: "html_list",
        feed_url: "https://jobs.example.org/jobs",
        link_pattern: "/jobs/*",
      },
    });
    await cron("23 */6 * * *");
    check(`logo guard: ${label} rejected, no logo stored`,
      db.hb2_opportunities.length === 1 &&
        !db.hb2_opportunities[0].logo_url &&
        storageObjects.size === 0 &&
        !externalCalls.some((c) => c.url.includes("127.0.0.1")));
  }

  // Favicon fallback (png bytes at /favicon.ico) and logo robots block.
  await reset();
  route("https://jobs.example.org/jobs", {
    body: `<a href="/jobs/1">One</a>`,
    contentType: "text/html",
  });
  route("https://jobs.example.org/jobs/1", {
    body: `<html><head><title>Role</title></head><body>Apply role@health.example.org</body></html>`,
    contentType: "text/html",
  });
  route("https://jobs.example.org/favicon.ico", {
    body: PNG_BYTES,
    contentType: "image/x-icon",
  });
  aiResponder = () => extraction({ application_email: "role@health.example.org" });
  seedSource({
    source_type: "website",
    config: {
      adapter: "html_list",
      feed_url: "https://jobs.example.org/jobs",
      link_pattern: "/jobs/*",
    },
  });
  await cron("23 */6 * * *");
  check("logo: favicon fallback with png magic attaches",
    Boolean(db.hb2_opportunities[0]?.logo_url) && storageObjects.size === 1);

  await reset();
  robots("cdn.example.org", "User-agent: *\nDisallow: /logo.png\n");
  route("https://jobs.example.org/jobs", {
    body: `<a href="/jobs/1">One</a>`,
    contentType: "text/html",
  });
  route("https://jobs.example.org/jobs/1", {
    body:
      `<html><head><title>Role</title>` +
      `<meta property="og:image" content="https://cdn.example.org/logo.png"></head>` +
      `<body>Apply role@health.example.org</body></html>`,
    contentType: "text/html",
  });
  route("https://cdn.example.org/logo.png", {
    body: PNG_BYTES,
    contentType: "image/png",
  });
  aiResponder = () => extraction({ application_email: "role@health.example.org" });
  seedSource({
    source_type: "website",
    config: {
      adapter: "html_list",
      feed_url: "https://jobs.example.org/jobs",
      link_pattern: "/jobs/*",
    },
  });
  await cron("23 */6 * * *");
  check("logo: robots-disallowed logo never fetched",
    !externalCalls.some((c) => c.url === "https://cdn.example.org/logo.png") &&
      storageObjects.size === 0);

  // 8. Homepage closing soon + latest, browse/search logos, detail.
  await reset();
  const closing2 = seedOpportunity({
    title: "Closing In Two",
    organization: "Alpha Org",
    deadline_at: daysFromNow(2).toISOString(),
    published_at: daysFromNow(-5).toISOString(),
    logo_url: "https://example.supabase.co/storage/v1/object/public/hb2-public-assets/logos/x.png",
  });
  seedOpportunity({
    title: "Closing In Five",
    organization: "Beta Org",
    deadline_at: daysFromNow(5).toISOString(),
    published_at: daysFromNow(-4).toISOString(),
  });
  seedOpportunity({
    title: "Closing In Twenty",
    organization: "Gamma Org",
    deadline_at: daysFromNow(20).toISOString(),
    published_at: daysFromNow(-3).toISOString(),
  });
  seedOpportunity({
    title: "Fresh Latest",
    organization: "Delta Org",
    deadline_at: null,
    published_at: nowIso(),
  });
  seedOpportunity({
    title: "Expired Newest",
    deadline_at: daysFromNow(-1).toISOString(),
    published_at: nowIso(),
  });
  seedOpportunity({
    title: "Draft Closing",
    status: "draft",
    published_at: null,
    deadline_at: daysFromNow(1).toISOString(),
  });
  let r = await call("/");
  check("home: closing soon before latest, deadline order",
    r.text.indexOf("Closing soon") < r.text.indexOf("Latest opportunities") &&
      r.text.indexOf("Closing In Two") < r.text.indexOf("Closing In Five") &&
      r.text.indexOf("Closing In Five") < r.text.indexOf("Closing In Twenty"));
  check("home: expired and draft excluded everywhere",
    !r.text.includes("Expired Newest") && !r.text.includes("Draft Closing"));
  check("home: latest omits closing-soon duplicates",
    r.text.includes("Fresh Latest") &&
      (r.text.match(/Closing In Two/g) ?? []).length === 1);
  check("home: logo thumbnail + initial tile + urgent badge",
    r.text.includes('src="https://example.supabase.co/storage/v1/object/public/hb2-public-assets/logos/x.png"') &&
      r.text.includes("badge-deadline-urgent") &&
      r.text.includes("Closes in 2 days") &&
      />B</.test(r.text));
  r = await call("/opportunities/jobs");
  check("browse: rows carry logo/tile, expired excluded",
    r.text.includes("opp-logo") && !r.text.includes("Expired Newest"));
  r = await call("/search?q=closing");
  check("search: rows carry logo/tile, expired excluded",
    r.text.includes("opp-logo") && r.text.includes("Closing In Two") &&
      !r.text.includes("Expired Newest"));

  await reset();
  r = await call("/");
  check("home: empty state explains automatic discovery + review",
    r.text.includes("discovered automatically") &&
      r.text.includes("check") && r.text.includes("back soon"));

  // Detail two actions.
  await reset();
  const detail = seedOpportunity({
    title: "Detail Scholarship",
    organization: "Detail Org",
    application_url: "https://jobs.example.org/apply/detail",
    source_url: "https://jobs.example.org/jobs/detail",
    application_email: "detail@health.example.org",
    logo_url: "https://example.supabase.co/storage/v1/object/public/hb2-public-assets/logos/d.png",
  });
  r = await call(`/opportunity/${detail.id}`);
  check("detail: logo header + both apply actions (signed out)",
    r.text.includes("opp-logo-large") &&
      r.text.includes("Apply yourself on the official site") &&
      r.text.includes('href="https://jobs.example.org/apply/detail" target="_blank" rel="noopener noreferrer"') &&
      r.text.includes("Let HONEYBADGER apply for you") &&
      r.text.includes(`/sign-in?next=%2Fopportunity%2F${detail.id}`));
  check("detail: review-first / separate authorization copy",
    r.text.includes("you approve the exact wording before anything is") &&
      r.text.includes("separate authorization"));
  r = await call(`/opportunity/${detail.id}`, { headers: AUTH });
  check("detail: signed-in HONEYBADGER action goes to /apply/:id",
    r.text.includes(`href="/apply/${detail.id}"`) &&
      r.text.includes("Let HONEYBADGER apply for you"));
  const closed = seedOpportunity({
    title: "Closed Scholarship",
    deadline_at: daysFromNow(-2).toISOString(),
    application_url: "https://jobs.example.org/apply/closed",
    source_url: "https://jobs.example.org/jobs/closed",
  });
  r = await call(`/opportunity/${closed.id}`);
  check("detail: closed hides both actions, keeps small source link",
    r.text.includes("This opportunity has closed.") &&
      !r.text.includes("Apply yourself on the official site") &&
      !r.text.includes("Let HONEYBADGER apply for you") &&
      r.text.includes('href="https://jobs.example.org/jobs/closed"') &&
      !r.text.includes("https://jobs.example.org/apply/closed"));

  // 9. Admin source config + manual run, CSRF/origin, rate limit, lock.
  await reset();
  r = await call("/admin/sources", { headers: ADMIN });
  check("admin sources: discovery fields + auto-publish warning + run button",
    r.text.includes("Discovery adapter") &&
      r.text.includes("Feed / listing URL") &&
      r.text.includes("Default category") &&
      r.text.includes("Default country") &&
      r.text.includes("Max items per run") &&
      r.text.includes("Trusted source for autonomous posting") &&
      r.text.includes("every strict rule passes") &&
      r.text.includes("Run discovery now") &&
      r.text.includes('action="/admin/discovery/run"'));
  const csrf = await getAdminCsrf();
  r = await call("/admin/sources", {
    headers: ADMIN,
    form: {
      csrf_token: csrf,
      name: "Configured Feed",
      source_type: "rss",
      base_url: "https://jobs.example.org",
      adapter: "rss",
      feed_url: "https://jobs.example.org/feed.xml",
      category_default: "job",
      country_default: "sl",
      auto_publish: "yes",
      trusted_auto_publish: "yes",
      max_items: "5",
      terms_reviewed: "yes",
      robots_reviewed: "yes",
      is_active: "yes",
    },
  });
  const configured = db.hb2_sources.find((s) => s.name === "Configured Feed");
  check("admin sources: config saved, activation gate preserved",
    r.response.status === 303 && Boolean(configured) &&
      configured.is_active === true &&
      configured.config.adapter === "rss" &&
      configured.config.feed_url === "https://jobs.example.org/feed.xml" &&
      configured.config.category_default === "job" &&
      configured.config.country_default === "SL" &&
      configured.config.auto_publish === true &&
      configured.config.trusted_auto_publish === true &&
      configured.config.max_items === 5);
  r = await call("/admin/sources", {
    headers: ADMIN,
    form: {
      csrf_token: csrf, name: "Bad Feed", source_type: "rss",
      adapter: "rss", feed_url: "http://jobs.example.org/feed.xml",
      max_items: "20",
    },
  });
  check("admin sources: non-https feed URL rejected",
    r.response.status === 400 &&
      !db.hb2_sources.some((s) => s.name === "Bad Feed"));
  r = await call("/admin/sources", {
    headers: ADMIN,
    form: {
      csrf_token: csrf, name: "Too Many", source_type: "rss",
      adapter: "rss", feed_url: "https://jobs.example.org/feed.xml",
      max_items: "51",
    },
  });
  check("admin sources: max_items above 50 rejected",
    r.response.status === 400 &&
      !db.hb2_sources.some((s) => s.name === "Too Many"));
  r = await call("/admin/sources", {
    headers: ADMIN,
    form: {
      csrf_token: csrf, name: "No Pattern", source_type: "website",
      adapter: "html_list", feed_url: "https://jobs.example.org/jobs",
      max_items: "20",
    },
  });
  check("admin sources: html_list without link pattern rejected",
    r.response.status === 400 &&
      !db.hb2_sources.some((s) => s.name === "No Pattern"));
  r = await call(`/admin/sources/${configured.id}/edit`, { headers: ADMIN });
  check("admin sources: edit form shows saved discovery config",
    r.text.includes("https://jobs.example.org/feed.xml") &&
      r.text.includes("Last discovery run"));

  // Manual run: CSRF + origin enforced, per-source scope.
  route("https://jobs.example.org/feed.xml", {
    body: rssFeed([{ title: "Manual Run Scholarship", link: "https://jobs.example.org/jobs/manual", description: "Vacancy recruitment. How to apply: email manual@health.example.org. Eligibility: qualified candidates. How to apply stated here." }]),
    contentType: "application/rss+xml",
  });
  aiResponder = () =>
    extraction({ title: "Manual Run Scholarship", application_email: "manual@health.example.org" });
  r = await call("/admin/discovery/run", {
    headers: ADMIN,
    form: { csrf_token: "0".repeat(64), source_id: configured.id },
  });
  check("admin run: wrong CSRF is 403 and runs nothing",
    r.response.status === 403 && db.hb2_opportunities.length === 0);
  r = await call("/admin/discovery/run", {
    headers: ADMIN,
    origin: "https://evil.example",
    form: { csrf_token: csrf, source_id: configured.id },
  });
  check("admin run: cross-origin is 403 and runs nothing",
    r.response.status === 403 && db.hb2_opportunities.length === 0);
  r = await call("/admin/discovery/run", {
    headers: ADMIN,
    form: { csrf_token: csrf, source_id: configured.id },
  });
  check("admin run: per-source run inserts and redirects with notice",
    r.response.status === 303 &&
      (r.response.headers.get("location") ?? "").includes("discovery_done") &&
      db.hb2_opportunities.length === 1 &&
      configured.config.last_run_status === "ok");
  r = await call("/admin/sources", { headers: ADMIN });
  check("admin sources: last run status/counts listed",
    r.text.includes("ok") && r.text.includes("fetched 1") &&
      r.text.includes("published 1"));
  check("admin run: auto-publish source published the complete item",
    db.hb2_opportunities[0].status === "published");

  // Rate limit: 6 manual runs per hour.
  await reset();
  const csrf2 = await getAdminCsrf();
  let lastLocation = "";
  for (let i = 0; i < 7; i += 1) {
    r = await call("/admin/discovery/run", {
      headers: ADMIN,
      form: { csrf_token: csrf2 },
    });
    lastLocation = r.response.headers.get("location") ?? "";
  }
  check("admin run: 7th manual run in an hour is rate limited",
    lastLocation.includes("discovery_rate_limited"));

  // Lock: fresh lock skips, stale lock is taken over and released.
  await reset();
  route("https://jobs.example.org/feed.xml", {
    body: rssFeed([{ title: "Locked Scholarship", link: "https://jobs.example.org/jobs/locked", description: "Apply locked@health.example.org" }]),
    contentType: "application/rss+xml",
  });
  aiResponder = () =>
    extraction({ title: "Locked Scholarship", application_email: "locked@health.example.org" });
  seedSource();
  db.hb2_settings.push({
    key: "discovery_lock",
    value: { started_at: nowIso() },
    description: "lock",
    updated_by: "system",
    updated_at: nowIso(),
  });
  const csrf3 = await getAdminCsrf();
  r = await call("/admin/discovery/run", {
    headers: ADMIN,
    form: { csrf_token: csrf3 },
  });
  check("lock: fresh lock skips the run with audit",
    (r.response.headers.get("location") ?? "").includes("discovery_locked") &&
      db.hb2_opportunities.length === 0 &&
      db.hb2_audit_logs.some((a) => a.action === "discovery_skipped_locked"));
  const lockRow = db.hb2_settings.find((s) => s.key === "discovery_lock");
  lockRow.value = { started_at: new Date(Date.now() - 31 * 60 * 1000).toISOString() };
  lockRow.updated_at = lockRow.value.started_at;
  r = await call("/admin/discovery/run", {
    headers: ADMIN,
    form: { csrf_token: csrf3 },
  });
  check("lock: stale lock taken over, run completes, lock released",
    (r.response.headers.get("location") ?? "").includes("discovery_done") &&
      db.hb2_opportunities.length === 1 &&
      !db.hb2_settings.some((s) => s.key === "discovery_lock"));

  // Audit hygiene across a full run.
  check("audit: discovery rows carry counts/codes only",
    db.hb2_audit_logs.some((a) => a.action === "discovery_run") &&
      db.hb2_audit_logs.some((a) => a.action === "discovery_item") &&
      !JSON.stringify(db.hb2_audit_logs).includes("Locked Scholarship") &&
      !JSON.stringify(db.hb2_audit_logs).includes("locked@health.example.org") &&
      !JSON.stringify(db.hb2_audit_logs).includes("admin@example.invalid"));

  // 10. logo_url column absent (pre-REVIEW-004): pages and discovery
  //     degrade to tiles / no logo instead of failing.
  await reset();
  logoColumnExists = false;
  const noLogo = seedOpportunity({ title: "No Logo Column Scholarship" });
  delete noLogo.logo_url;
  r = await call("/");
  check("logo column absent: home still renders with tile",
    r.response.status === 200 && r.text.includes("No Logo Column Scholarship"));
  r = await call(`/opportunity/${noLogo.id}`);
  check("logo column absent: detail still renders",
    r.response.status === 200 && r.text.includes("Detail") === false &&
      r.text.includes("No Logo Column Scholarship"));
  route("https://jobs.example.org/jobs", {
    body: `<a href="/jobs/1">One</a>`,
    contentType: "text/html",
  });
  route("https://jobs.example.org/jobs/1", {
    body:
      `<html><head><title>Role</title>` +
      `<meta property="og:image" content="https://cdn.example.org/logo.png"></head>` +
      `<body>Apply role@health.example.org</body></html>`,
    contentType: "text/html",
  });
  route("https://cdn.example.org/logo.png", {
    body: PNG_BYTES,
    contentType: "image/png",
  });
  aiResponder = () => extraction({ application_email: "role@health.example.org" });
  source = seedSource({
    source_type: "website",
    config: {
      adapter: "html_list",
      feed_url: "https://jobs.example.org/jobs",
      link_pattern: "/jobs/*",
    },
  });
  await cron("23 */6 * * *");
  check("logo column absent: discovery inserts, logo update ignored",
    db.hb2_opportunities.some((o) => o.source_url.endsWith("/jobs/1")) &&
      source.config.last_run_status === "ok" &&
      source.config.last_run_counts.logos_attached === 0);

  // Health + CSP.
  r = await call("/health");
  check("health: stage 71", r.text.includes('"stage":71'));
  r = await call("/");
  const csp = r.response.headers.get("content-security-policy") ?? "";
  check("csp: no inline allowances, https images for logos",
    !csp.includes("unsafe-inline") && csp.includes("img-src 'self' data: https:"));
  check("discovery: Brevo never called in any scenario",
    brevoCalls.length === 0);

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
