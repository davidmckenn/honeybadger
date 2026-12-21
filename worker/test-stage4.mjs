/**
 * HONEYBADGER HB2 Worker — Stage 4 local test harness.
 *
 * Mocks env bindings and global fetch to simulate PostgREST (filters,
 * ordering, unique constraints incl. partial uniques), the rate-limit RPC,
 * Supabase Storage, OpenRouter and Brevo entirely in memory. No network,
 * no live database, synthetic data only. Brevo must receive zero calls:
 * Stage 4 queues into the outbox and sends nothing.
 *
 * Run: node test-stage4.mjs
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
  hb2_applicant_documents: [],
  hb2_applications: [],
  hb2_application_events: [],
  hb2_outbox: [],
};

const storageObjects = new Map(); // path -> { bytes, contentType }
const sentEmails = [];
const openRouterCalls = [];
let openRouterFails = false;
let failDocumentInsert = false;

function nowIso() {
  return new Date().toISOString();
}

function daysFromNow(days) {
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
}

const ACTIVE_APPLICATION_STATUSES = [
  "draft",
  "awaiting_approval",
  "approved",
  "queued",
  "sending",
];

function applyDefaults(table, row) {
  const out = { ...row };
  if (table !== "hb2_saved_opportunities") {
    out.id = out.id ?? crypto.randomUUID();
  }
  out.created_at = out.created_at ?? nowIso();
  out.updated_at = out.updated_at ?? out.created_at;
  if (table === "hb2_applicants") {
    out.phone = out.phone ?? null;
    out.country_code = out.country_code ?? null;
    out.email_verified_at = out.email_verified_at ?? null;
    out.is_paused = out.is_paused ?? false;
    out.paused_at = out.paused_at ?? null;
    out.application_mode = out.application_mode ?? "review_first";
    out.daily_send_limit = out.daily_send_limit ?? 3;
    out.ai_consent_at = out.ai_consent_at ?? null;
    out.ai_consent_version = out.ai_consent_version ?? null;
    out.full_automation_authorized_at =
      out.full_automation_authorized_at ?? null;
    out.deleted_at = out.deleted_at ?? null;
  }
  if (table === "hb2_consents") {
    out.granted_at = out.granted_at ?? nowIso();
    out.revoked_at = out.revoked_at ?? null;
    out.ip_hash = out.ip_hash ?? null;
  }
  if (table === "hb2_applicant_sessions") {
    out.last_seen_at = out.last_seen_at ?? nowIso();
    out.revoked_at = out.revoked_at ?? null;
    out.ip_hash = out.ip_hash ?? null;
  }
  if (table === "hb2_applicant_documents") {
    out.application_id = out.application_id ?? null;
    out.storage_bucket = out.storage_bucket ?? "hb2-private-documents";
    out.upload_status = out.upload_status ?? "stored";
    out.content_hash = out.content_hash ?? null;
  }
  if (table === "hb2_applications") {
    out.status = out.status ?? "draft";
    out.cover_letter_text = out.cover_letter_text ?? null;
    out.application_content = out.application_content ?? {};
    out.content_hash = out.content_hash ?? null;
    out.approval_status = out.approval_status ?? "pending";
    out.approved_at = out.approved_at ?? null;
    out.approved_content_hash = out.approved_content_hash ?? null;
    out.queued_at = out.queued_at ?? null;
    out.sent_at = out.sent_at ?? null;
  }
  if (table === "hb2_outbox") {
    out.body_html = out.body_html ?? null;
    out.content_snapshot = out.content_snapshot ?? {};
    out.provider = out.provider ?? "brevo";
    out.status = out.status ?? "pending";
    out.attempts = out.attempts ?? 0;
    out.max_attempts = out.max_attempts ?? 5;
    out.next_attempt_at = out.next_attempt_at ?? nowIso();
    out.claimed_at = out.claimed_at ?? null;
    out.sent_at = out.sent_at ?? null;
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
  if (table === "hb2_consents") {
    return rows.some(
      (r) =>
        r.applicant_id === candidate.applicant_id &&
        r.consent_type === candidate.consent_type &&
        r.revoked_at === null &&
        candidate.revoked_at === null,
    );
  }
  if (table === "hb2_applicant_documents") {
    return rows.some(
      (r) =>
        r.storage_path === candidate.storage_path ||
        (candidate.content_hash !== null &&
          r.applicant_id === candidate.applicant_id &&
          r.content_hash === candidate.content_hash),
    );
  }
  if (table === "hb2_applications") {
    return rows.some(
      (r) =>
        r.applicant_id === candidate.applicant_id &&
        r.opportunity_id === candidate.opportunity_id &&
        ACTIVE_APPLICATION_STATUSES.includes(r.status) &&
        ACTIVE_APPLICATION_STATUSES.includes(candidate.status),
    );
  }
  if (table === "hb2_outbox") {
    return rows.some(
      (r) =>
        r.application_id === candidate.application_id ||
        r.idempotency_key === candidate.idempotency_key,
    );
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
  if (url.hostname === "openrouter.ai") {
    openRouterCalls.push(JSON.parse(init.body));
    if (openRouterFails) return jsonResponseMock({ error: "mock" }, 500);
    return jsonResponseMock({
      choices: [
        {
          message: {
            content:
              "Dear Hiring Team,\n\nI am writing to apply for this role. [Add your experience here.]\n\nKind regards,\nSynthetic Seeker",
          },
        },
      ],
    });
  }
  if (url.hostname !== "example.supabase.co") {
    throw new Error(`unexpected fetch host in tests: ${url.hostname}`);
  }

  // Supabase Storage API.
  if (url.pathname.startsWith("/storage/v1/object/")) {
    const rest = url.pathname.slice("/storage/v1/object/".length);
    const slash = rest.indexOf("/");
    const bucket = rest.slice(0, slash);
    const objectPath = rest
      .slice(slash + 1)
      .split("/")
      .map((segment) => decodeURIComponent(segment))
      .join("/");
    if (bucket !== "hb2-private-documents") {
      return jsonResponseMock({ error: "bucket not found" }, 404);
    }
    if (method === "POST") {
      if (storageObjects.has(objectPath)) {
        return jsonResponseMock({ error: "already exists" }, 409);
      }
      const bytes = new Uint8Array(await new Response(init.body).arrayBuffer());
      storageObjects.set(objectPath, {
        bytes,
        contentType: init.headers["Content-Type"],
      });
      return jsonResponseMock({ Key: objectPath }, 200);
    }
    if (method === "GET") {
      const object = storageObjects.get(objectPath);
      if (!object) return jsonResponseMock({ error: "not found" }, 404);
      return new Response(object.bytes, {
        status: 200,
        headers: { "Content-Type": object.contentType },
      });
    }
    if (method === "DELETE") {
      if (!storageObjects.has(objectPath)) {
        return jsonResponseMock({ error: "not found" }, 404);
      }
      storageObjects.delete(objectPath);
      return jsonResponseMock({ message: "deleted" }, 200);
    }
    return jsonResponseMock({ error: "mock" }, 405);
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
    if (table === "hb2_applicant_documents" && failDocumentInsert) {
      return jsonResponseMock({ code: "XX000" }, 500);
    }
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
  if (options.formData) {
    body = options.formData;
  } else if (options.form) {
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

async function hmacHex(key, text) {
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(key),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    cryptoKey,
    new TextEncoder().encode(text),
  );
  return [...new Uint8Array(signature)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

const IP = (n) => ({ "cf-connecting-ip": `203.0.113.${n}` });

// ---------------------------------------------------------------------------
// Seed data (synthetic)
// ---------------------------------------------------------------------------

const SOURCE_ID = crypto.randomUUID();
const CONSENT_VERSION = "2026-12-13.1";

function opportunity(overrides) {
  return {
    id: crypto.randomUUID(),
    source_id: SOURCE_ID,
    title: "Untitled",
    organization: "Example Org",
    category: "scholarship",
    country_code: "SL",
    location_text: "Freetown",
    is_remote: false,
    source_url: "https://example.invalid/posting",
    application_url: null,
    application_email: null,
    rewritten_summary: "A synthetic opportunity summary.",
    source_content_hash: "b".repeat(64),
    deadline_at: daysFromNow(10),
    status: "published",
    published_at: daysFromNow(-1),
    discovered_at: daysFromNow(-2),
    created_at: daysFromNow(-2),
    updated_at: daysFromNow(-1),
    ...overrides,
  };
}

const oppEmail = opportunity({
  title: "Nurse Officer",
  organization: "Health Org",
  application_email: "jobs@health.example.invalid",
});
const oppEmail2 = opportunity({
  title: "Finance Officer",
  organization: "Finance Org",
  application_email: "hr@finance.example.invalid",
});
const oppEmail3 = opportunity({
  title: "Field Officer",
  organization: "Relief Org",
  application_email: "apply@relief.example.invalid",
});
const oppUrl = opportunity({
  title: "Portal Scholarship",
  organization: "University Example",
  category: "scholarship",
  application_url: "https://example.invalid/apply-portal",
});
const oppExpired = opportunity({
  title: "Expired Scholarship",
  application_email: "old@example.invalid",
  deadline_at: daysFromNow(-1),
});
const oppDraft = opportunity({ title: "Draft Job", status: "draft" });
db.hb2_opportunities.push(oppEmail, oppEmail2, oppEmail3, oppUrl, oppExpired, oppDraft);

function applicantRow(overrides) {
  return {
    id: crypto.randomUUID(),
    email_normalized: "seeker@example.invalid",
    full_name: "Synthetic Seeker",
    phone: "+232 00 000000",
    country_code: "SL",
    email_verified_at: nowIso(),
    is_paused: false,
    paused_at: null,
    application_mode: "review_first",
    daily_send_limit: 3,
    ai_consent_at: nowIso(),
    ai_consent_version: CONSENT_VERSION,
    full_automation_authorized_at: null,
    deleted_at: null,
    created_at: daysFromNow(-5),
    updated_at: daysFromNow(-5),
    ...overrides,
  };
}

const applicantA = applicantRow({});
const applicantB = applicantRow({
  email_normalized: "other@example.invalid",
  full_name: "Other Person",
  ai_consent_at: null,
  ai_consent_version: null,
});
db.hb2_applicants.push(applicantA, applicantB);
db.hb2_consents.push({
  id: crypto.randomUUID(),
  applicant_id: applicantA.id,
  consent_type: "ai_processing",
  consent_version: CONSENT_VERSION,
  granted_at: nowIso(),
  revoked_at: null,
  ip_hash: null,
});

const RAW_SESSION_A = "synthetic-session-token-stage4-a";
const RAW_SESSION_B = "synthetic-session-token-stage4-b";
for (const [raw, applicant] of [
  [RAW_SESSION_A, applicantA],
  [RAW_SESSION_B, applicantB],
]) {
  db.hb2_applicant_sessions.push({
    id: crypto.randomUUID(),
    applicant_id: applicant.id,
    session_hash: await sha256Hex(raw),
    created_at: nowIso(),
    expires_at: daysFromNow(30),
    last_seen_at: nowIso(),
    revoked_at: null,
    ip_hash: null,
  });
}
const AUTH_A = { Cookie: `hb_session=${RAW_SESSION_A}` };
const AUTH_B = { Cookie: `hb_session=${RAW_SESSION_B}` };

async function csrfFor(env, authHeaders) {
  const r = await call(env, "/documents", { headers: { ...IP(1), ...authHeaders } });
  const match = r.text.match(/name="csrf_token" value="([0-9a-f]+)"/);
  return match ? match[1] : "";
}

const PDF_BYTES = new TextEncoder().encode("%PDF-1.4 synthetic cv content");
const PDF_BYTES_2 = new TextEncoder().encode("%PDF-1.4 synthetic certificate");
const PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4,
]);

function uploadForm(csrf, bytes, name, type, documentType = "cv") {
  const form = new FormData();
  form.set("csrf_token", csrf);
  form.set("document_type", documentType);
  form.set("document", new File([bytes], name, { type }));
  return form;
}

// ---------------------------------------------------------------------------
// Cases
// ---------------------------------------------------------------------------

const env = { ...BASE_ENV };
let r;

const csrfA = await csrfFor(env, AUTH_A);
const csrfB = await csrfFor(env, AUTH_B);
check("setup: csrf tokens issued", csrfA.length === 64 && csrfB.length === 64);

// --- Documents -------------------------------------------------------------

r = await call(env, "/documents", { headers: { ...IP(1), ...AUTH_A } });
check(
  "documents: page states private storage and no antivirus scanning",
  r.response.status === 200 &&
    r.text.includes("stored privately") &&
    r.text.includes("antivirus-scanned") &&
    !r.text.includes("virus-free"),
);
check(
  "documents: CSP has no unsafe-inline, no inline handlers",
  !(r.response.headers.get("content-security-policy") ?? "").includes(
    "unsafe-inline",
  ) && !r.text.includes("onclick="),
);

r = await call(env, "/documents/upload", {
  headers: { ...IP(1), ...AUTH_A },
  formData: uploadForm(csrfA, PDF_BYTES, "My CV.pdf", "application/pdf"),
});
const docA = db.hb2_applicant_documents.find(
  (d) => d.applicant_id === applicantA.id,
);
check(
  "upload: valid PDF stored with row, object and hash",
  r.response.status === 303 &&
    docA &&
    docA.original_filename === "My-CV.pdf" &&
    docA.mime_type === "application/pdf" &&
    docA.size_bytes === PDF_BYTES.length &&
    storageObjects.has(docA.storage_path) &&
    docA.storage_path.startsWith(`applicants/${applicantA.id}/`),
);
const expectedHash = [...new Uint8Array(
  await crypto.subtle.digest("SHA-256", PDF_BYTES),
)]
  .map((b) => b.toString(16).padStart(2, "0"))
  .join("");
check("upload: content hash is SHA-256 of bytes", docA.content_hash === expectedHash);

r = await call(env, "/documents/upload", {
  headers: { ...IP(1), ...AUTH_A },
  formData: uploadForm(csrfA, PDF_BYTES, "copy.pdf", "application/pdf"),
});
check(
  "upload: identical content returns existing document, no second copy",
  r.response.status === 303 &&
    (r.response.headers.get("location") ?? "").includes("existing_document") &&
    db.hb2_applicant_documents.filter((d) => d.applicant_id === applicantA.id)
      .length === 1 &&
    storageObjects.size === 1,
);

r = await call(env, "/documents/upload", {
  headers: { ...IP(1), ...AUTH_A },
  formData: uploadForm(
    csrfA,
    new TextEncoder().encode("not a pdf at all"),
    "fake.pdf",
    "application/pdf",
  ),
});
check(
  "upload: magic-byte mismatch rejected, nothing stored",
  r.response.status === 400 &&
    db.hb2_applicant_documents.length === 1 &&
    storageObjects.size === 1,
);

r = await call(env, "/documents/upload", {
  headers: { ...IP(1), ...AUTH_A },
  formData: uploadForm(csrfA, PDF_BYTES_2, "notes.txt", "text/plain"),
});
check("upload: disallowed extension rejected", r.response.status === 400);

r = await call(env, "/documents/upload", {
  headers: { ...IP(1), ...AUTH_A },
  formData: uploadForm(csrfA, PDF_BYTES_2, "cert.pdf", "image/png"),
});
check(
  "upload: declared MIME disagreeing with extension rejected",
  r.response.status === 400 && db.hb2_applicant_documents.length === 1,
);

const oversize = new Uint8Array(20971521);
oversize.set(new TextEncoder().encode("%PDF-"));
r = await call(env, "/documents/upload", {
  headers: { ...IP(1), ...AUTH_A },
  formData: uploadForm(csrfA, oversize, "big.pdf", "application/pdf"),
});
check("upload: oversize file rejected", r.response.status === 400);

r = await call(env, "/documents/upload", {
  headers: { ...IP(1), ...AUTH_A },
  formData: uploadForm("0".repeat(64), PDF_BYTES_2, "cert.pdf", "application/pdf"),
});
check("upload: wrong CSRF rejected", r.response.status === 403);

r = await call(env, "/documents/upload", {
  headers: { ...IP(1) },
  formData: uploadForm(csrfA, PDF_BYTES_2, "cert.pdf", "application/pdf"),
});
check(
  "upload: signed-out redirects to sign-in",
  r.response.status === 302 &&
    (r.response.headers.get("location") ?? "").includes("/sign-in"),
);

// Orphan cleanup: storage succeeds, row insert fails -> object removed.
failDocumentInsert = true;
r = await call(env, "/documents/upload", {
  headers: { ...IP(1), ...AUTH_A },
  formData: uploadForm(csrfA, PDF_BYTES_2, "cert.pdf", "application/pdf", "certificate"),
});
failDocumentInsert = false;
check(
  "upload: row failure removes stored object (no orphan)",
  r.response.status === 500 &&
    storageObjects.size === 1 &&
    db.hb2_applicant_documents.length === 1,
);

r = await call(env, `/documents/${docA.id}/download`, {
  headers: { ...IP(1), ...AUTH_A },
});
check(
  "download: owner gets exact bytes as attachment",
  r.response.status === 200 &&
    r.text.includes("synthetic cv content") &&
    (r.response.headers.get("content-disposition") ?? "").includes(
      'attachment; filename="My-CV.pdf"',
    ),
);
r = await call(env, `/documents/${docA.id}/download`, {
  headers: { ...IP(1), ...AUTH_B },
});
check("download: other applicant gets 404", r.response.status === 404);
r = await call(env, `/documents/${docA.id}/delete`, {
  headers: { ...IP(1), ...AUTH_B },
  form: { csrf_token: csrfB },
});
check(
  "delete: other applicant gets 404, document remains",
  r.response.status === 404 &&
    db.hb2_applicant_documents.some((d) => d.id === docA.id),
);

// Count limit: applicant B already holds 20 documents.
for (let i = 0; i < 20; i += 1) {
  const id = crypto.randomUUID();
  const path = `applicants/${applicantB.id}/${id}-doc${i}.pdf`;
  storageObjects.set(path, { bytes: PDF_BYTES, contentType: "application/pdf" });
  db.hb2_applicant_documents.push({
    id,
    applicant_id: applicantB.id,
    application_id: null,
    document_type: "other",
    original_filename: `doc${i}.pdf`,
    storage_bucket: "hb2-private-documents",
    storage_path: path,
    mime_type: "application/pdf",
    size_bytes: PDF_BYTES.length,
    content_hash: String(i).padStart(64, "0"),
    upload_status: "stored",
    created_at: nowIso(),
    updated_at: nowIso(),
  });
}
r = await call(env, "/documents/upload", {
  headers: { ...IP(1), ...AUTH_B },
  formData: uploadForm(csrfB, PNG_BYTES, "photo.png", "image/png", "id_document"),
});
check(
  "upload: 20-document limit enforced",
  r.response.status === 400 && r.text.includes("20 documents"),
);

// --- Draft, approval, queue (review-first) ---------------------------------

r = await call(env, `/apply/${oppEmail.id}`, { headers: { ...IP(1), ...AUTH_A } });
const appMain = db.hb2_applications.find(
  (a) => a.applicant_id === applicantA.id && a.opportunity_id === oppEmail.id,
);
check(
  "draft: apply page creates draft with prefilled recipient",
  r.response.status === 200 &&
    appMain &&
    appMain.status === "draft" &&
    appMain.mode === "review_first" &&
    r.text.includes("jobs@health.example.invalid") &&
    r.text.includes("Review first"),
);
r = await call(env, `/apply/${oppEmail.id}`, { headers: { ...IP(1), ...AUTH_A } });
check(
  "draft: revisiting resumes the same draft",
  db.hb2_applications.filter((a) => a.opportunity_id === oppEmail.id).length === 1,
);
r = await call(env, `/apply/${oppDraft.id}`, { headers: { ...IP(1), ...AUTH_A } });
check("draft: unpublished opportunity is 404", r.response.status === 404);
r = await call(env, `/apply/${oppExpired.id}`, { headers: { ...IP(1), ...AUTH_A } });
check(
  "draft: expired opportunity shows closed, creates nothing",
  r.response.status === 200 &&
    r.text.includes("has closed") &&
    !db.hb2_applications.some((a) => a.opportunity_id === oppExpired.id),
);

const letterV1 = "Dear Health Org,\n\nI apply for the Nurse Officer role.";
r = await call(env, `/applications/${appMain.id}/save`, {
  headers: { ...IP(1), ...AUTH_A },
  form: [
    ["csrf_token", csrfA],
    ["recipient", "jobs@health.example.invalid"],
    ["subject", "Application for Nurse Officer"],
    ["body", letterV1],
    ["attachment", docA.id],
    ["intent", "save"],
  ],
});
check(
  "save: draft content, hash and attachment recorded",
  r.response.status === 303 &&
    appMain.cover_letter_text === letterV1 &&
    /^[0-9a-f]{64}$/.test(appMain.content_hash) &&
    appMain.application_content.attachment_document_ids.includes(docA.id) &&
    db.hb2_application_events.some(
      (e) => e.application_id === appMain.id && e.event_type === "content_updated",
    ),
);

r = await call(env, `/applications/${appMain.id}/queue`, {
  headers: { ...IP(1), ...AUTH_A },
  form: { csrf_token: csrfA },
});
check(
  "queue: blocked without approval in review-first",
  r.response.status === 400 &&
    r.text.includes("Approve the exact current content") &&
    db.hb2_outbox.length === 0,
);

r = await call(env, `/applications/${appMain.id}/review`, {
  headers: { ...IP(1), ...AUTH_A },
});
check(
  "review: shows exact recipient, subject, letter and attachment",
  r.response.status === 200 &&
    r.text.includes("jobs@health.example.invalid") &&
    r.text.includes("Application for Nurse Officer") &&
    r.text.includes("I apply for the Nurse Officer role") &&
    r.text.includes("My-CV.pdf"),
);

r = await call(env, `/applications/${appMain.id}/approve`, {
  headers: { ...IP(1), ...AUTH_A },
  form: { csrf_token: csrfA },
});
check(
  "approve: approval binds to current content hash",
  r.response.status === 303 &&
    appMain.approval_status === "approved" &&
    appMain.approved_content_hash === appMain.content_hash &&
    appMain.status === "approved",
);

const letterV2 = "Dear Health Org,\n\nEdited letter after approval.";
r = await call(env, `/applications/${appMain.id}/save`, {
  headers: { ...IP(1), ...AUTH_A },
  form: [
    ["csrf_token", csrfA],
    ["recipient", "jobs@health.example.invalid"],
    ["subject", "Application for Nurse Officer"],
    ["body", letterV2],
    ["attachment", docA.id],
    ["intent", "save"],
  ],
});
check(
  "edit after approval: approval reset, status back to draft",
  r.response.status === 303 &&
    appMain.approval_status === "pending" &&
    appMain.approved_at === null &&
    appMain.approved_content_hash === null &&
    appMain.status === "draft",
);
r = await call(env, `/applications/${appMain.id}/queue`, {
  headers: { ...IP(1), ...AUTH_A },
  form: { csrf_token: csrfA },
});
check(
  "queue: still blocked after edit until re-approved",
  r.response.status === 400 && db.hb2_outbox.length === 0,
);

await call(env, `/applications/${appMain.id}/approve`, {
  headers: { ...IP(1), ...AUTH_A },
  form: { csrf_token: csrfA },
});
r = await call(env, `/applications/${appMain.id}/queue`, {
  headers: { ...IP(1), ...AUTH_A },
  form: { csrf_token: csrfA },
});
const outboxMain = db.hb2_outbox.find((o) => o.application_id === appMain.id);
check(
  "queue: approved application queued with outbox snapshot",
  r.response.status === 303 &&
    appMain.status === "queued" &&
    outboxMain &&
    outboxMain.status === "pending" &&
    outboxMain.recipient_email === "jobs@health.example.invalid" &&
    outboxMain.body_text ===
      letterV2 +
        "\n\n—\nReference: HB-" +
        appMain.id.replaceAll("-", "").slice(0, 12).toUpperCase() +
        " (please keep this reference in your reply)" &&
    outboxMain.idempotency_key === `hb2-${appMain.id}`,
);
const snapshot = outboxMain.content_snapshot;
check(
  "queue: snapshot carries approval reference and attachment manifest",
  snapshot.application_id === appMain.id &&
    snapshot.opportunity_id === oppEmail.id &&
    snapshot.mode === "review_first" &&
    snapshot.approval.approved_content_hash === appMain.content_hash &&
    snapshot.content_hash === appMain.content_hash &&
    snapshot.body_text_sha256 ===
      (await sha256Hex(outboxMain.body_text)) &&
    snapshot.reference ===
      "HB-" + appMain.id.replaceAll("-", "").slice(0, 12).toUpperCase() &&
    snapshot.attachments.length === 1 &&
    snapshot.attachments[0].document_id === docA.id &&
    snapshot.attachments[0].storage_path === docA.storage_path &&
    snapshot.attachments[0].content_hash === docA.content_hash &&
    docA.application_id === appMain.id,
);

r = await call(env, `/applications/${appMain.id}/queue`, {
  headers: { ...IP(1), ...AUTH_A },
  form: { csrf_token: csrfA },
});
check(
  "queue: duplicate attempt is idempotent, one outbox row",
  r.response.status === 303 &&
    (r.response.headers.get("location") ?? "").includes("already_queued") &&
    db.hb2_outbox.filter((o) => o.application_id === appMain.id).length === 1,
);

r = await call(env, `/documents/${docA.id}/delete`, {
  headers: { ...IP(1), ...AUTH_A },
  form: { csrf_token: csrfA },
});
check(
  "delete: document attached to queued application is locked",
  r.response.status === 400 &&
    db.hb2_applicant_documents.some((d) => d.id === docA.id),
);

r = await call(env, `/applications/${appMain.id}/cancel`, {
  headers: { ...IP(1), ...AUTH_A },
  form: { csrf_token: csrfA },
});
check(
  "cancel: queued application and outbox cancelled, document unlinked",
  r.response.status === 303 &&
    appMain.status === "withdrawn" &&
    outboxMain.status === "cancelled" &&
    docA.application_id === null,
);
r = await call(env, `/documents/${docA.id}/delete`, {
  headers: { ...IP(1), ...AUTH_A },
  form: { csrf_token: csrfA },
});
check(
  "delete: owner deletes after cancel, object and row gone",
  r.response.status === 303 &&
    !db.hb2_applicant_documents.some((d) => d.id === docA.id) &&
    !storageObjects.has(docA.storage_path),
);

// Cancel refused once sending finished (seeded sent application).
const sentApp = {
  id: crypto.randomUUID(),
  applicant_id: applicantA.id,
  opportunity_id: oppExpired.id,
  mode: "review_first",
  status: "sent",
  cover_letter_text: "Already sent letter.",
  application_content: {
    version: 1,
    recipient_email: "old@example.invalid",
    subject: "Old application",
    attachment_document_ids: [],
    ai_drafted: false,
    application_method: "email",
  },
  content_hash: "c".repeat(64),
  approval_status: "approved",
  approved_at: nowIso(),
  approved_content_hash: "c".repeat(64),
  queued_at: nowIso(),
  sent_at: nowIso(),
  created_at: nowIso(),
  updated_at: nowIso(),
};
db.hb2_applications.push(sentApp);
db.hb2_outbox.push({
  id: crypto.randomUUID(),
  application_id: sentApp.id,
  idempotency_key: `hb2-${sentApp.id}`,
  recipient_email: "old@example.invalid",
  subject: "Old application",
  body_text: "Already sent letter.",
  body_html: "<p>Already sent letter.</p>",
  content_snapshot: {},
  provider: "brevo",
  status: "sent",
  attempts: 1,
  max_attempts: 5,
  next_attempt_at: nowIso(),
  claimed_at: nowIso(),
  sent_at: nowIso(),
  created_at: nowIso(),
  updated_at: nowIso(),
});
r = await call(env, `/applications/${sentApp.id}/cancel`, {
  headers: { ...IP(1), ...AUTH_A },
  form: { csrf_token: csrfA },
});
check(
  "cancel: sent application refused",
  r.response.status === 409 && sentApp.status === "sent",
);

// --- AI drafting -------------------------------------------------------------

r = await call(env, `/apply/${oppEmail.id}`, { headers: { ...IP(1), ...AUTH_B } });
const appB = db.hb2_applications.find(
  (a) => a.applicant_id === applicantB.id && a.opportunity_id === oppEmail.id,
);
const aiCallsBefore = openRouterCalls.length;
r = await call(env, `/applications/${appB.id}/draft-ai`, {
  headers: { ...IP(1), ...AUTH_B },
  form: { csrf_token: csrfB },
});
check(
  "ai draft: blocked without ai_processing consent, no AI call",
  r.response.status === 403 &&
    r.text.includes("AI consent needed") &&
    openRouterCalls.length === aiCallsBefore,
);

r = await call(env, `/apply/${oppEmail3.id}`, { headers: { ...IP(1), ...AUTH_A } });
const appField = db.hb2_applications.find(
  (a) => a.applicant_id === applicantA.id && a.opportunity_id === oppEmail3.id,
);
await call(env, `/applications/${appField.id}/save`, {
  headers: { ...IP(1), ...AUTH_A },
  form: [
    ["csrf_token", csrfA],
    ["recipient", "apply@relief.example.invalid"],
    ["subject", "Application for Field Officer"],
    ["body", "My own letter."],
    ["intent", "save"],
  ],
});
await call(env, `/applications/${appField.id}/approve`, {
  headers: { ...IP(1), ...AUTH_A },
  form: { csrf_token: csrfA },
});
r = await call(env, `/applications/${appField.id}/draft-ai`, {
  headers: { ...IP(1), ...AUTH_A },
  form: { csrf_token: csrfA },
});
const aiRequest = openRouterCalls[openRouterCalls.length - 1];
const aiPrompt = JSON.stringify(aiRequest);
check(
  "ai draft: fills draft, labels it, resets approval",
  r.response.status === 303 &&
    appField.cover_letter_text.includes("Dear Hiring Team") &&
    appField.application_content.ai_drafted === true &&
    appField.approval_status === "pending" &&
    appField.status === "draft",
);
check(
  "ai draft: prompt has own profile + opportunity, no other applicant data",
  aiPrompt.includes("Synthetic Seeker") &&
    aiPrompt.includes("Field Officer") &&
    aiPrompt.includes("untrusted") &&
    !aiPrompt.includes("other@example.invalid") &&
    !aiPrompt.includes("Other Person") &&
    !aiPrompt.includes("TEST_OPENROUTER_KEY"),
);

openRouterFails = true;
const bodyBeforeFailure = appField.cover_letter_text;
r = await call(env, `/applications/${appField.id}/draft-ai`, {
  headers: { ...IP(1), ...AUTH_A },
  form: { csrf_token: csrfA },
});
openRouterFails = false;
check(
  "ai draft: provider failure is graceful, draft unchanged",
  r.response.status === 502 &&
    appField.cover_letter_text === bodyBeforeFailure,
);

// Daily AI limit: seed today's counter at the limit.
const dayStart = new Date();
dayStart.setUTCHours(0, 0, 0, 0);
const aiLimitKey = await hmacHex(BASE_ENV.HB_RATE_LIMIT_HMAC_KEY, applicantA.id);
const aiLimitRow = db.hb2_rate_limits.find(
  (row) =>
    row.scope === "ai_draft" &&
    row.key_hash === aiLimitKey &&
    row.window_start === dayStart.toISOString(),
);
if (aiLimitRow) {
  aiLimitRow.count = 20;
} else {
  db.hb2_rate_limits.push({
    scope: "ai_draft",
    key_hash: aiLimitKey,
    window_start: dayStart.toISOString(),
    count: 20,
  });
}
r = await call(env, `/applications/${appField.id}/draft-ai`, {
  headers: { ...IP(1), ...AUTH_A },
  form: { csrf_token: csrfA },
});
check("ai draft: daily limit enforced", r.response.status === 429);

// --- Settings, pause, consent gates on queue --------------------------------

r = await call(env, "/settings", { headers: { ...IP(1), ...AUTH_A } });
check(
  "settings: mode, consents, theme and deletion note present",
  r.response.status === 200 &&
    r.text.includes("Review first") &&
    r.text.includes("Full automation") &&
    r.text.includes("AI processing") &&
    r.text.includes('id="theme-select-settings"') &&
    r.text.includes("Delete account"),
);

for (const badLimit of ["0", "11", "2.5"]) {
  r = await call(env, "/settings", {
    headers: { ...IP(1), ...AUTH_A },
    form: {
      csrf_token: csrfA,
      application_mode: "review_first",
      daily_send_limit: badLimit,
    },
  });
  check(`settings: daily limit ${badLimit} rejected`, r.response.status === 400);
}

await call(env, `/applications/${appField.id}/approve`, {
  headers: { ...IP(1), ...AUTH_A },
  form: { csrf_token: csrfA },
});
r = await call(env, "/settings", {
  headers: { ...IP(1), ...AUTH_A },
  form: {
    csrf_token: csrfA,
    application_mode: "review_first",
    daily_send_limit: "3",
    is_paused: "yes",
  },
});
check(
  "settings: pause saved",
  r.response.status === 303 && applicantA.is_paused === true,
);
r = await call(env, `/applications/${appField.id}/queue`, {
  headers: { ...IP(1), ...AUTH_A },
  form: { csrf_token: csrfA },
});
check(
  "queue: blocked while paused",
  r.response.status === 400 && r.text.includes("paused"),
);
await call(env, "/settings", {
  headers: { ...IP(1), ...AUTH_A },
  form: {
    csrf_token: csrfA,
    application_mode: "review_first",
    daily_send_limit: "3",
  },
});

r = await call(env, "/settings/consents", {
  headers: { ...IP(1), ...AUTH_A },
  form: { csrf_token: csrfA, consent_type: "ai_processing", action: "revoke" },
});
check(
  "consent: revoking ai_processing clears applicant stamp",
  r.response.status === 303 &&
    applicantA.ai_consent_at === null &&
    applicantA.ai_consent_version === null,
);
r = await call(env, `/applications/${appField.id}/queue`, {
  headers: { ...IP(1), ...AUTH_A },
  form: { csrf_token: csrfA },
});
check(
  "queue: blocked without current ai consent",
  r.response.status === 400 && r.text.includes("AI consent is not current"),
);
await call(env, "/settings/consents", {
  headers: { ...IP(1), ...AUTH_A },
  form: { csrf_token: csrfA, consent_type: "ai_processing", action: "grant" },
});
check(
  "consent: re-granting ai_processing restamps applicant",
  applicantA.ai_consent_version === CONSENT_VERSION &&
    db.hb2_consents.some(
      (c) =>
        c.applicant_id === applicantA.id &&
        c.consent_type === "ai_processing" &&
        c.revoked_at === null,
    ),
);
r = await call(env, `/applications/${appField.id}/queue`, {
  headers: { ...IP(1), ...AUTH_A },
  form: { csrf_token: csrfA },
});
check(
  "queue: succeeds again once consent restored",
  r.response.status === 303 && appField.status === "queued",
);
await call(env, `/applications/${appField.id}/cancel`, {
  headers: { ...IP(1), ...AUTH_A },
  form: { csrf_token: csrfA },
});

// --- Full automation -----------------------------------------------------------

r = await call(env, "/settings", {
  headers: { ...IP(1), ...AUTH_A },
  form: {
    csrf_token: csrfA,
    application_mode: "full_automation",
    daily_send_limit: "2",
  },
});
check(
  "full automation: switch without authorization checkbox rejected",
  r.response.status === 400 &&
    r.text.includes("explicit authorization") &&
    applicantA.application_mode === "review_first",
);
r = await call(env, "/settings", {
  headers: { ...IP(1), ...AUTH_A },
  form: {
    csrf_token: csrfA,
    application_mode: "full_automation",
    daily_send_limit: "2",
    full_automation_authorization: "yes",
  },
});
check(
  "full automation: authorized switch grants consent and stamps applicant",
  r.response.status === 303 &&
    applicantA.application_mode === "full_automation" &&
    applicantA.daily_send_limit === 2 &&
    applicantA.full_automation_authorized_at !== null &&
    db.hb2_consents.some(
      (c) =>
        c.applicant_id === applicantA.id &&
        c.consent_type === "full_automation" &&
        c.revoked_at === null,
    ),
);

r = await call(env, `/apply/${oppEmail2.id}`, { headers: { ...IP(1), ...AUTH_A } });
const appFinance = db.hb2_applications.find(
  (a) => a.applicant_id === applicantA.id && a.opportunity_id === oppEmail2.id,
);
await call(env, `/applications/${appFinance.id}/save`, {
  headers: { ...IP(1), ...AUTH_A },
  form: [
    ["csrf_token", csrfA],
    ["recipient", "hr@finance.example.invalid"],
    ["subject", "Application for Finance Officer"],
    ["body", "Dear Finance Org, I apply."],
    ["intent", "save"],
  ],
});
r = await call(env, `/applications/${appFinance.id}/queue`, {
  headers: { ...IP(1), ...AUTH_A },
  form: { csrf_token: csrfA },
});
const outboxFinance = db.hb2_outbox.find(
  (o) => o.application_id === appFinance.id,
);
check(
  "full automation: queue without per-application approval when authorized",
  r.response.status === 303 &&
    appFinance.status === "queued" &&
    appFinance.approval_status === "not_required" &&
    outboxFinance.content_snapshot.mode === "full_automation" &&
    outboxFinance.content_snapshot.approval.status === "not_required",
);
await call(env, `/applications/${appFinance.id}/cancel`, {
  headers: { ...IP(1), ...AUTH_A },
  form: { csrf_token: csrfA },
});

r = await call(env, "/settings/consents", {
  headers: { ...IP(1), ...AUTH_A },
  form: { csrf_token: csrfA, consent_type: "full_automation", action: "revoke" },
});
check(
  "full automation: revoking consent clears authorization and reverts mode",
  r.response.status === 303 &&
    applicantA.application_mode === "review_first" &&
    applicantA.full_automation_authorized_at === null,
);

// Simulated inconsistent state: mode full + authorized stamp, consent gone.
applicantA.application_mode = "full_automation";
applicantA.full_automation_authorized_at = nowIso();
r = await call(env, `/apply/${oppEmail2.id}`, { headers: { ...IP(1), ...AUTH_A } });
const appFinance2 = db.hb2_applications
  .filter((a) => a.applicant_id === applicantA.id && a.opportunity_id === oppEmail2.id)
  .sort((a, b) => (a.created_at < b.created_at ? 1 : -1))[0];
await call(env, `/applications/${appFinance2.id}/save`, {
  headers: { ...IP(1), ...AUTH_A },
  form: [
    ["csrf_token", csrfA],
    ["recipient", "hr@finance.example.invalid"],
    ["subject", "Application for Finance Officer"],
    ["body", "Dear Finance Org, I apply again."],
    ["intent", "save"],
  ],
});
r = await call(env, `/applications/${appFinance2.id}/queue`, {
  headers: { ...IP(1), ...AUTH_A },
  form: { csrf_token: csrfA },
});
check(
  "full automation: queue blocked without current full-automation consent",
  r.response.status === 400 &&
    r.text.includes("not fully authorized") &&
    appFinance2.status !== "queued",
);
applicantA.application_mode = "review_first";
applicantA.full_automation_authorized_at = null;

// --- URL-only opportunity ------------------------------------------------------

r = await call(env, `/apply/${oppUrl.id}`, { headers: { ...IP(1), ...AUTH_A } });
const appPortal = db.hb2_applications.find(
  (a) => a.applicant_id === applicantA.id && a.opportunity_id === oppUrl.id,
);
check(
  "url-only: apply page explains external submission, no queue promise",
  r.response.status === 200 &&
    r.text.includes("cannot email it for you") &&
    r.text.includes("https://example.invalid/apply-portal") &&
    !r.text.includes("Save and review"),
);
await call(env, `/applications/${appPortal.id}/save`, {
  headers: { ...IP(1), ...AUTH_A },
  form: [
    ["csrf_token", csrfA],
    ["recipient", ""],
    ["subject", "Portal Scholarship application"],
    ["body", "Prepared statement."],
    ["intent", "save"],
  ],
});
r = await call(env, `/applications/${appPortal.id}/queue`, {
  headers: { ...IP(1), ...AUTH_A },
  form: { csrf_token: csrfA },
});
check(
  "url-only: queue path blocked with explanation",
  r.response.status === 400 &&
    r.text.includes("takes applications on the organisation") &&
    !db.hb2_outbox.some((o) => o.application_id === appPortal.id),
);

// Attachment limit and foreign document selection.
const extraDocIds = [];
for (let i = 0; i < 6; i += 1) {
  const id = crypto.randomUUID();
  extraDocIds.push(id);
  db.hb2_applicant_documents.push({
    id,
    applicant_id: applicantA.id,
    application_id: null,
    document_type: "certificate",
    original_filename: `extra${i}.pdf`,
    storage_bucket: "hb2-private-documents",
    storage_path: `applicants/${applicantA.id}/${id}-extra${i}.pdf`,
    mime_type: "application/pdf",
    size_bytes: 100,
    content_hash: String(100 + i).padStart(64, "0"),
    upload_status: "stored",
    created_at: nowIso(),
    updated_at: nowIso(),
  });
}
r = await call(env, `/applications/${appPortal.id}/save`, {
  headers: { ...IP(1), ...AUTH_A },
  form: [
    ["csrf_token", csrfA],
    ["recipient", ""],
    ["subject", "Portal Scholarship application"],
    ["body", "Prepared statement."],
    ...extraDocIds.map((id) => ["attachment", id]),
    ["intent", "save"],
  ],
});
check("save: more than 5 attachments rejected", r.response.status === 400);
const foreignDoc = db.hb2_applicant_documents.find(
  (d) => d.applicant_id === applicantB.id,
);
r = await call(env, `/applications/${appPortal.id}/save`, {
  headers: { ...IP(1), ...AUTH_A },
  form: [
    ["csrf_token", csrfA],
    ["recipient", ""],
    ["subject", "Portal Scholarship application"],
    ["body", "Prepared statement."],
    ["attachment", foreignDoc.id],
    ["intent", "save"],
  ],
});
check("save: another applicant's document rejected", r.response.status === 400);

// --- Ownership, list, detail, audit hygiene -----------------------------------

for (const [label, path, options] of [
  ["detail", `/applications/${appField.id}`, {}],
  ["review", `/applications/${appField.id}/review`, {}],
  ["save", `/applications/${appField.id}/save`, { form: { csrf_token: csrfB } }],
  ["approve", `/applications/${appField.id}/approve`, { form: { csrf_token: csrfB } }],
  ["queue", `/applications/${appField.id}/queue`, { form: { csrf_token: csrfB } }],
  ["cancel", `/applications/${appField.id}/cancel`, { form: { csrf_token: csrfB } }],
]) {
  r = await call(env, path, { headers: { ...IP(1), ...AUTH_B }, ...options });
  check(`ownership: other applicant ${label} is 404`, r.response.status === 404);
}

r = await call(env, "/applications", { headers: { ...IP(1), ...AUTH_A } });
check(
  "list: shows applications with statuses",
  r.response.status === 200 &&
    r.text.includes("Nurse Officer") &&
    r.text.includes("Cancelled") &&
    r.text.includes("Field Officer"),
);
r = await call(env, `/applications/${appMain.id}`, {
  headers: { ...IP(1), ...AUTH_A },
});
check(
  "detail: content, approval state and event history shown",
  r.response.status === 200 &&
    r.text.includes("Edited letter after approval") &&
    r.text.includes("Approved by you") &&
    r.text.includes("Queued for sending") &&
    r.text.includes("Cancelled"),
);

const auditJson = JSON.stringify(db.hb2_audit_logs);
const eventsJson = JSON.stringify(db.hb2_application_events);
check(
  "audit: no raw emails, filenames or letter content in audit/event rows",
  !auditJson.includes("seeker@example.invalid") &&
    !auditJson.includes("other@example.invalid") &&
    !auditJson.includes("My-CV.pdf") &&
    !auditJson.includes("Edited letter") &&
    !eventsJson.includes("seeker@example.invalid") &&
    !eventsJson.includes("Edited letter"),
);
check(
  "audit: stage 4 actions recorded",
  [
    "document_uploaded",
    "document_deleted",
    "application_created",
    "application_approved",
    "application_queued",
    "application_cancelled",
    "ai_draft_generated",
    "settings_updated",
    "consent_granted",
    "consent_revoked",
  ].every((action) => db.hb2_audit_logs.some((row) => row.action === action)),
);

check(
  "gates: no email sent by any Stage 4 path",
  sentEmails.length === 0,
);

r = await call(env, "/health", { headers: { ...IP(1) } });
check("health: stage 71", r.text.includes('"stage":71'));

r = await call(env, "/settings", { headers: { ...IP(1), ...AUTH_A } });
check(
  "pages: no secret values rendered",
  !r.text.includes("TEST_SUPABASE_SECRET") &&
    !r.text.includes("TEST_OPENROUTER_KEY") &&
    !r.text.includes("TEST_BREVO_KEY"),
);

// ---------------------------------------------------------------------------

const failed = results.filter((entry) => !entry.pass);
console.log(
  `\n${results.length - failed.length}/${results.length} checks passed`,
);
if (failed.length) {
  console.log("Failed:", failed.map((entry) => entry.name).join("; "));
  process.exit(1);
}
