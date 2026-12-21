/**
 * HONEYBADGER HB2 Worker — Stage 7 local test harness.
 *
 * Mocks env bindings and global fetch to simulate PostgREST, the
 * hb2_claim_send_slot and hb2_cleanup_expired_artifacts RPCs (claim logic
 * simulated faithfully per the Phase 1 schema specification, including
 * check order and send_blocked events), Supabase Storage and Brevo,
 * entirely in memory. No network, no live database, synthetic data only.
 * The send cap is raised only inside the mock settings row; production
 * stays at 0 and the cap-0 scenarios prove the pipeline inert.
 *
 * Run: node test-stage7.mjs
 */

import worker from "./worker.js";

// ---------------------------------------------------------------------------
// In-memory database + fetch mock
// ---------------------------------------------------------------------------

const db = {
  hb2_applicants: [],
  hb2_opportunities: [],
  hb2_applications: [],
  hb2_application_events: [],
  hb2_outbox: [],
  hb2_consents: [],
  hb2_settings: [],
  hb2_audit_logs: [],
  hb2_login_tokens: [],
  hb2_applicant_sessions: [],
  hb2_admin_sessions: [],
  hb2_rate_limits: [],
  hb2_applicant_documents: [],
  hb2_saved_opportunities: [],
};

const storageObjects = new Map(); // path -> { bytes, contentType }
const storageFailures = new Map(); // path -> HTTP status to return
const brevoCalls = [];
let brevoBehavior = null; // optional fn(payload) -> { status } | "network"
let claimCalls = 0;
let settingsReadFails = false;
let failInsertTables = new Set();
const openRouterCalls = [];

function nowIso() {
  return new Date().toISOString();
}

function daysFromNow(days) {
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
}

function applyDefaults(table, row) {
  const out = { ...row };
  if (table !== "hb2_settings" && table !== "hb2_rate_limits") {
    out.id = out.id ?? crypto.randomUUID();
  }
  out.created_at = out.created_at ?? nowIso();
  out.updated_at = out.updated_at ?? out.created_at;
  if (table === "hb2_audit_logs") {
    out.actor_id_hash = out.actor_id_hash ?? null;
    out.target_type = out.target_type ?? null;
    out.target_id_hash = out.target_id_hash ?? null;
    out.details = out.details ?? {};
    out.ip_hash = out.ip_hash ?? null;
  }
  if (table === "hb2_application_events") {
    out.details = out.details ?? {};
  }
  return out;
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
  if (op === "in") {
    const list = operand.replace(/^\(|\)$/g, "").split(",");
    return list.includes(String(cell));
  }
  return false;
}

function matchesFilters(row, params) {
  for (const [key, value] of params.entries()) {
    if (["select", "limit", "offset", "order"].includes(key)) continue;
    if (!matchesOne(row, `${key}.${value}`)) return false;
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

// Faithful simulation of hb2_claim_send_slot (schema specification check
// order). Runs synchronously so concurrent dispatches serialize exactly
// like the settings-row lock does in the database.
function claimSendSlot(args) {
  const settingsRow = db.hb2_settings.find(
    (r) => r.key === "global_daily_send_cap",
  );
  let cap = 0;
  if (settingsRow && typeof settingsRow.value === "number") {
    cap = settingsRow.value;
  }
  const application = db.hb2_applications.find(
    (r) => r.id === args.p_application_id,
  );
  const outbox = db.hb2_outbox.find(
    (r) =>
      r.application_id === args.p_application_id &&
      r.idempotency_key === args.p_idempotency_key,
  );
  // not_found inserts no event (REVIEW-001 addendum).
  if (!application || !outbox) return "not_found";
  const blocked = (reason) => {
    db.hb2_application_events.push({
      id: crypto.randomUUID(),
      application_id: application.id,
      event_type: "send_blocked",
      actor: "system",
      details: { reason },
      created_at: nowIso(),
    });
    return reason;
  };
  if (
    application.status !== "queued" ||
    !(
      outbox.status === "pending" ||
      (outbox.status === "failed" && outbox.attempts < outbox.max_attempts)
    )
  ) {
    return blocked("not_queued");
  }
  if (cap <= 0) return blocked("global_cap_zero");
  const midnight = new Date();
  midnight.setUTCHours(0, 0, 0, 0);
  const claimedToday = db.hb2_outbox.filter(
    (r) =>
      r.claimed_at &&
      new Date(r.claimed_at) >= midnight &&
      ["sending", "sent"].includes(r.status),
  );
  if (claimedToday.length >= cap) return blocked("global_cap_reached");
  const applicant = db.hb2_applicants.find(
    (r) => r.id === application.applicant_id,
  );
  if (!applicant || applicant.is_paused || applicant.deleted_at) {
    return blocked("applicant_paused");
  }
  const aiConsent = db.hb2_consents.find(
    (r) =>
      r.applicant_id === applicant.id &&
      r.consent_type === "ai_processing" &&
      !r.revoked_at,
  );
  if (!aiConsent || aiConsent.consent_version !== applicant.ai_consent_version) {
    return blocked("consent_missing");
  }
  if (application.mode === "review_first") {
    if (
      application.approval_status !== "approved" ||
      application.approved_content_hash !== application.content_hash
    ) {
      return blocked("approval_missing");
    }
  } else {
    const faConsent = db.hb2_consents.find(
      (r) =>
        r.applicant_id === applicant.id &&
        r.consent_type === "full_automation" &&
        !r.revoked_at,
    );
    if (!applicant.full_automation_authorized_at || !faConsent) {
      return blocked("full_automation_not_authorized");
    }
    const ownApplicationIds = new Set(
      db.hb2_applications
        .filter((r) => r.applicant_id === applicant.id)
        .map((r) => r.id),
    );
    const mineToday = claimedToday.filter((r) =>
      ownApplicationIds.has(r.application_id),
    );
    if (mineToday.length >= applicant.daily_send_limit) {
      return blocked("daily_limit_reached");
    }
  }
  const opportunity = db.hb2_opportunities.find(
    (r) => r.id === application.opportunity_id,
  );
  if (
    !opportunity ||
    opportunity.status !== "published" ||
    (opportunity.deadline_at && new Date(opportunity.deadline_at) < new Date())
  ) {
    return blocked("opportunity_expired");
  }
  outbox.status = "sending";
  outbox.claimed_at = nowIso();
  outbox.attempts += 1;
  outbox.updated_at = nowIso();
  application.status = "sending";
  application.updated_at = nowIso();
  db.hb2_application_events.push({
    id: crypto.randomUUID(),
    application_id: application.id,
    event_type: "send_claimed",
    actor: "system",
    details: {},
    created_at: nowIso(),
  });
  return "claimed";
}

// Faithful simulation of hb2_cleanup_expired_artifacts including the
// REVIEW-001 stale-claim addendum (application reset counted too, stale
// exhausted rows terminal).
function cleanupExpiredArtifacts() {
  const now = Date.now();
  const dayMs = 24 * 60 * 60 * 1000;
  let affected = 0;
  const prune = (table, keep) => {
    const before = db[table].length;
    db[table] = db[table].filter(keep);
    affected += before - db[table].length;
  };
  prune(
    "hb2_login_tokens",
    (r) => new Date(r.expires_at).getTime() >= now - 7 * dayMs,
  );
  const sessionKeep = (r) =>
    new Date(r.expires_at).getTime() >= now - 7 * dayMs &&
    (!r.revoked_at || new Date(r.revoked_at).getTime() >= now - 7 * dayMs);
  prune("hb2_applicant_sessions", sessionKeep);
  prune("hb2_admin_sessions", sessionKeep);
  prune(
    "hb2_rate_limits",
    (r) => new Date(r.window_start).getTime() >= now - 2 * dayMs,
  );
  for (const outbox of db.hb2_outbox) {
    if (
      outbox.status === "sending" &&
      outbox.claimed_at &&
      new Date(outbox.claimed_at).getTime() < now - 30 * 60 * 1000
    ) {
      const application = db.hb2_applications.find(
        (r) => r.id === outbox.application_id,
      );
      if (outbox.attempts >= outbox.max_attempts) {
        outbox.status = "failed";
        if (application) application.status = "failed";
      } else {
        outbox.status = "pending";
        outbox.next_attempt_at = nowIso();
        if (application) application.status = "queued";
      }
      affected += application ? 2 : 1;
    }
  }
  return affected;
}

async function mockFetch(input, init = {}) {
  const url = new URL(String(input));
  const method = (init.method ?? "GET").toUpperCase();

  if (url.hostname === "api.brevo.com") {
    const payload = JSON.parse(init.body);
    brevoCalls.push(payload);
    const behavior = brevoBehavior ? brevoBehavior(payload) : null;
    if (behavior === "network") throw new TypeError("fetch failed");
    if (behavior && behavior.status && behavior.status >= 400) {
      return jsonResponseMock({ code: "mock_error" }, behavior.status);
    }
    return jsonResponseMock(
      { messageId: `mock-message-${brevoCalls.length}` },
      201,
    );
  }
  if (url.hostname === "openrouter.ai") {
    const payload = JSON.parse(init.body);
    openRouterCalls.push(payload);
    return jsonResponseMock({
      choices: [{ message: { content: "Dear team,\n\nAI drafted letter." } }],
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
    if (method === "GET") {
      if (storageFailures.has(objectPath)) {
        return jsonResponseMock(
          { error: "mock storage failure" },
          storageFailures.get(objectPath),
        );
      }
      const object = storageObjects.get(objectPath);
      if (!object) return jsonResponseMock({ error: "not found" }, 404);
      return new Response(object.bytes, {
        status: 200,
        headers: { "Content-Type": object.contentType },
      });
    }
    return jsonResponseMock({ error: "mock" }, 405);
  }

  const path = url.pathname.replace(/^\/rest\/v1/, "");

  if (path.startsWith("/rpc/")) {
    const fn = path.slice("/rpc/".length);
    const args = JSON.parse(init.body);
    if (fn === "hb2_claim_send_slot") {
      claimCalls += 1;
      return jsonResponseMock(claimSendSlot(args));
    }
    if (fn === "hb2_consume_login_token") {
      const token = db.hb2_login_tokens.find(
        (row) => row.token_hash === args.p_token_hash,
      );
      if (
        !token ||
        token.consumed_at ||
        token.invalidated_at ||
        Date.parse(token.expires_at) <= Date.now()
      ) {
        return jsonResponseMock(null);
      }
      token.consumed_at = nowIso();
      const applicant = db.hb2_applicants.find(
        (row) => row.id === token.applicant_id,
      );
      if (applicant && !applicant.email_verified_at) {
        applicant.email_verified_at = nowIso();
      }
      return jsonResponseMock(token.applicant_id);
    }
    if (fn === "hb2_increment_rate_limit") {
      const existing = db.hb2_rate_limits.find(
        (row) =>
          row.scope === args.p_scope &&
          row.key_hash === args.p_key_hash &&
          row.window_start === args.p_window_start,
      );
      if (existing) {
        existing.count += 1;
        return jsonResponseMock(existing.count);
      }
      db.hb2_rate_limits.push({
        scope: args.p_scope,
        key_hash: args.p_key_hash,
        window_start: args.p_window_start,
        count: 1,
        created_at: nowIso(),
        updated_at: nowIso(),
      });
      return jsonResponseMock(1);
    }
    if (fn === "hb2_cleanup_expired_artifacts") {
      return jsonResponseMock(cleanupExpiredArtifacts());
    }
    return jsonResponseMock({ code: "PGRST202" }, 404);
  }

  const table = path.slice(1);
  if (!(table in db)) return jsonResponseMock({ code: "42P01" }, 404);
  const params = url.searchParams;

  if (method === "GET") {
    if (table === "hb2_settings" && settingsReadFails) {
      return jsonResponseMock({ code: "mock_settings_failure" }, 500);
    }
    let rows = db[table].filter((row) => matchesFilters(row, params));
    rows = applyOrder(rows, params.get("order"));
    const offset = Number(params.get("offset") ?? 0);
    const limit = params.get("limit");
    if (offset) rows = rows.slice(offset);
    if (limit) rows = rows.slice(0, Number(limit));
    // Deep copy so the Worker cannot mutate stored rows (snapshot included).
    return jsonResponseMock(JSON.parse(JSON.stringify(rows)));
  }

  if (method === "POST") {
    if (failInsertTables.has(table)) {
      return jsonResponseMock({ code: "mock_insert_failure" }, 500);
    }
    const incoming = JSON.parse(init.body);
    const list = Array.isArray(incoming) ? incoming : [incoming];
    const inserted = [];
    for (const raw of list) {
      const row = applyDefaults(table, JSON.parse(JSON.stringify(raw)));
      db[table].push(row);
      inserted.push(JSON.parse(JSON.stringify(row)));
    }
    return jsonResponseMock(inserted, 201);
  }

  if (method === "PATCH") {
    const patch = JSON.parse(init.body);
    const updated = [];
    for (const row of db[table]) {
      if (matchesFilters(row, params)) {
        Object.assign(row, JSON.parse(JSON.stringify(patch)));
        updated.push(JSON.parse(JSON.stringify(row)));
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

const DISPATCH_CRON = "*/1 * * * *";
const CLEANUP_CRON = "17 3 * * *";
const CONSENT_VERSION = "2026-12-13.1";

const results = [];
function check(name, condition, extra = "") {
  results.push({ name, pass: Boolean(condition), extra });
  console.log(`${condition ? "PASS" : "FAIL"}  ${name}${extra ? ` — ${extra}` : ""}`);
}

async function runCron(cron, scheduledTime = Date.now()) {
  const pending = [];
  const ctx = { waitUntil: (promise) => pending.push(promise) };
  await worker.scheduled({ cron, scheduledTime }, BASE_ENV, ctx);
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

async function sha256HexBytes(bytes) {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

// Mirror of the Stage 4 canonical content hash (BUILD-SPEC.md section 7).
async function computeContentHash({ recipient, subject, body, attachments }) {
  const bodyHash = await sha256Hex(body ?? "");
  const pairs = [...attachments]
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((doc) => `${doc.id}:${doc.content_hash ?? ""}`)
    .join(",");
  return sha256Hex(
    [
      "hb2-content-v1",
      `recipient:${recipient ?? ""}`,
      `subject:${subject ?? ""}`,
      `body-sha256:${bodyHash}`,
      `attachments:${pairs}`,
    ].join("\n"),
  );
}

// Mirror of the Stage 4 body renderer so seeded body_html matches its hash.
function bodyToHtml(body) {
  const escape = (value) =>
    String(value ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#39;");
  return String(body ?? "")
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean)
    .map(
      (paragraph) =>
        `<p>${escape(paragraph).replaceAll("\n", "<br>")}</p>`,
    )
    .join("");
}

function resetState(cap = 0) {
  for (const table of Object.keys(db)) db[table] = [];
  storageObjects.clear();
  storageFailures.clear();
  brevoCalls.length = 0;
  brevoBehavior = null;
  claimCalls = 0;
  settingsReadFails = false;
  failInsertTables = new Set();
  openRouterCalls.length = 0;
  db.hb2_settings.push({
    key: "global_daily_send_cap",
    value: cap,
    description: "Maximum application emails sent per UTC day.",
    updated_by: "seed",
    updated_at: daysFromNow(-5),
  });
}

const BODY_MARKER = "SYNTHETIC-LETTER-MARKER";
const DEFAULT_BODY =
  `Dear hiring team,\n\nI am applying for the synthetic role. ${BODY_MARKER}\n\nKind regards,\nSynthetic Seeker`;

// Seed one queued application exactly as Stage 4 queueing leaves it:
// approved (review-first) or authorized (full automation), one pending
// outbox row with a faithful content snapshot, attachment bytes in the
// storage mock. Returns every seeded row for assertions.
async function seedQueuedApplication(options = {}) {
  const mode = options.mode ?? "review_first";
  const recipient = options.recipient ?? "jobs@org.example.invalid";
  const subject = options.subject ?? "Application for Synthetic Scholarship Award";
  const body = options.body ?? DEFAULT_BODY;
  const applicantEmail =
    options.applicantEmail ?? `seeker-${crypto.randomUUID().slice(0, 8)}@example.invalid`;

  const applicant = {
    id: crypto.randomUUID(),
    email_normalized: applicantEmail,
    full_name: "Synthetic Seeker",
    phone: null,
    country_code: "SL",
    email_verified_at: daysFromNow(-2),
    is_paused: false,
    paused_at: null,
    application_mode: mode,
    daily_send_limit: 3,
    ai_consent_at: daysFromNow(-2),
    ai_consent_version: CONSENT_VERSION,
    full_automation_authorized_at:
      mode === "full_automation" ? daysFromNow(-1) : null,
    deleted_at: null,
    created_at: daysFromNow(-3),
    updated_at: daysFromNow(-3),
    ...(options.applicant ?? {}),
  };
  db.hb2_applicants.push(applicant);

  const consentTypes = options.consents ?? (
    mode === "full_automation"
      ? ["ai_processing", "full_automation"]
      : ["ai_processing"]
  );
  for (const type of consentTypes) {
    db.hb2_consents.push({
      id: crypto.randomUUID(),
      applicant_id: applicant.id,
      consent_type: type,
      consent_version: CONSENT_VERSION,
      granted_at: daysFromNow(-2),
      revoked_at: null,
      ip_hash: null,
      created_at: daysFromNow(-2),
      updated_at: daysFromNow(-2),
    });
  }

  const opportunity = {
    id: crypto.randomUUID(),
    source_id: crypto.randomUUID(),
    title: "Synthetic Scholarship Award",
    organization: "Synthetic Organisation",
    category: "scholarship",
    country_code: "SL",
    location_text: "Freetown",
    is_remote: false,
    source_url: `https://org.example.invalid/scholarships/${crypto.randomUUID()}`,
    application_url: null,
    application_email: recipient,
    rewritten_summary: "A synthetic opportunity summary.",
    source_content_hash: null,
    deadline_at: daysFromNow(10),
    status: "published",
    published_at: daysFromNow(-1),
    discovered_at: daysFromNow(-2),
    created_at: daysFromNow(-2),
    updated_at: daysFromNow(-2),
    ...(options.opportunity ?? {}),
  };
  db.hb2_opportunities.push(opportunity);

  const attachmentSpecs = options.attachments ?? [];
  const manifest = [];
  const hashAttachments = [];
  for (const spec of attachmentSpecs) {
    const bytes =
      spec.bytes ?? new TextEncoder().encode(`%PDF-1.4 ${spec.filename} bytes`);
    const documentId = crypto.randomUUID();
    const storagePath = `applicants/${applicant.id}/${documentId}-${spec.filename}`;
    const contentHash = await sha256HexBytes(bytes);
    storageObjects.set(storagePath, { bytes, contentType: spec.mime });
    manifest.push({
      document_id: documentId,
      storage_path: storagePath,
      filename: spec.filename,
      mime_type: spec.mime,
      size_bytes: bytes.byteLength,
      content_hash: contentHash,
    });
    hashAttachments.push({ id: documentId, content_hash: contentHash });
  }

  const contentHash = await computeContentHash({
    recipient,
    subject,
    body,
    attachments: hashAttachments,
  });
  const queuedAt = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const application = {
    id: crypto.randomUUID(),
    applicant_id: applicant.id,
    opportunity_id: opportunity.id,
    mode,
    status: "queued",
    cover_letter_text: body,
    application_content: {
      version: 1,
      recipient_email: recipient,
      subject,
      attachment_document_ids: manifest.map((entry) => entry.document_id),
      ai_drafted: false,
      application_method: "email",
    },
    content_hash: contentHash,
    approval_status: mode === "review_first" ? "approved" : "not_required",
    approved_at: mode === "review_first" ? queuedAt : null,
    approved_content_hash: mode === "review_first" ? contentHash : null,
    queued_at: queuedAt,
    sent_at: null,
    created_at: daysFromNow(-1),
    updated_at: queuedAt,
    ...(options.application ?? {}),
  };
  db.hb2_applications.push(application);

  const bodyHtml = bodyToHtml(body);
  const snapshot = {
    version: 1,
    application_id: application.id,
    opportunity_id: opportunity.id,
    mode,
    approval:
      mode === "review_first"
        ? {
            status: "approved",
            approved_at: queuedAt,
            approved_content_hash: contentHash,
          }
        : { status: "not_required" },
    recipient,
    subject,
    content_hash: contentHash,
    body_text_sha256: await sha256Hex(body),
    body_html_sha256: await sha256Hex(bodyHtml),
    attachments: manifest,
    queued_at: queuedAt,
  };
  const outbox = {
    id: crypto.randomUUID(),
    application_id: application.id,
    idempotency_key: `hb2-${application.id}`,
    recipient_email: recipient,
    subject,
    body_text: body,
    body_html: bodyHtml,
    content_snapshot: snapshot,
    provider: "brevo",
    status: "pending",
    attempts: 0,
    max_attempts: 5,
    next_attempt_at: queuedAt,
    claimed_at: null,
    sent_at: null,
    last_error: null,
    provider_message_id: null,
    created_at: queuedAt,
    updated_at: queuedAt,
    ...(options.outbox ?? {}),
  };
  db.hb2_outbox.push(outbox);

  return { applicant, opportunity, application, outbox, manifest };
}

function applicationEmails() {
  return brevoCalls.filter((call) => call.replyTo);
}

function confirmationEmails() {
  return brevoCalls.filter((call) => !call.replyTo);
}

function eventsFor(applicationId, eventType = null) {
  return db.hb2_application_events.filter(
    (row) =>
      row.application_id === applicationId &&
      (!eventType || row.event_type === eventType),
  );
}

// ---------------------------------------------------------------------------
// Stage 7 scenarios
// ---------------------------------------------------------------------------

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

// Seed a signed-in applicant session for page-level checks.
async function seedSession(applicant) {
  const rawToken = `test-session-${crypto.randomUUID()}`;
  const sessionHash = await sha256Hex(rawToken);
  db.hb2_applicant_sessions.push({
    id: crypto.randomUUID(),
    applicant_id: applicant.id,
    session_hash: sessionHash,
    expires_at: daysFromNow(30),
    last_seen_at: nowIso(),
    revoked_at: null,
    ip_hash: null,
    created_at: nowIso(),
    updated_at: nowIso(),
  });
  const csrfToken = await hmacHex(
    BASE_ENV.HB_TOKEN_ENCRYPTION_KEY,
    `csrf:${sessionHash}`,
  );
  return { cookie: `hb_session=${rawToken}`, csrfToken };
}

async function callWorker(path, options = {}) {
  const pending = [];
  const ctx = { waitUntil: (promise) => pending.push(promise) };
  const response = await worker.fetch(
    new Request(`https://honeybadger.test${path}`, options),
    BASE_ENV,
    ctx,
  );
  await Promise.allSettled(pending);
  return { status: response.status, text: await response.text(), response };
}

function formPost(fields, headers = {}) {
  return {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      origin: "https://honeybadger.test",
      "cf-connecting-ip": "203.0.113.99",
      ...headers,
    },
    body: new URLSearchParams(fields).toString(),
  };
}

// Health reports the current build stage.
{
  const r = await callWorker("/health");
  check("health: stage 71", r.text.includes('"stage":71'));
}

// A1: cap 0 -> pre-check skips batch, zero claims, zero events.
{
  resetState(0);
  const seed = await seedQueuedApplication();
  await runCron(DISPATCH_CRON);
  await runCron(DISPATCH_CRON);
  check("cap 0: zero claim RPC calls", claimCalls === 0);
  check(
    "cap 0: zero events or audit rows across ticks",
    db.hb2_application_events.length === 0 &&
      db.hb2_audit_logs.length === 0,
  );
  check(
    "cap 0: nothing sent, rows untouched",
    brevoCalls.length === 0 &&
      seed.outbox.status === "pending" &&
      seed.application.status === "queued",
  );
}

// A1: cap row missing -> zero claims.
{
  resetState(0);
  db.hb2_settings = [];
  await seedQueuedApplication();
  await runCron(DISPATCH_CRON);
  check("cap missing: zero claim RPC calls", claimCalls === 0);
  check("cap missing: nothing sent", brevoCalls.length === 0);
}

// A1: cap non-numeric -> zero claims.
{
  resetState(0);
  db.hb2_settings[0].value = "not-a-number";
  await seedQueuedApplication();
  await runCron(DISPATCH_CRON);
  check("cap non-numeric: zero claim RPC calls", claimCalls === 0);
  check("cap non-numeric: nothing sent", brevoCalls.length === 0);
}

// A1: cap negative -> zero claims.
{
  resetState(-3);
  await seedQueuedApplication();
  await runCron(DISPATCH_CRON);
  check("cap negative: zero claim RPC calls", claimCalls === 0);
}

// A1: settings read failure -> claims attempted (fail toward the gate).
{
  resetState(10);
  const seed = await seedQueuedApplication();
  settingsReadFails = true;
  await runCron(DISPATCH_CRON);
  check(
    "settings read failure: claim attempted and send proceeded",
    claimCalls === 1 && seed.application.status === "sent",
  );
}

// A1: cap above 0 -> pre-check passes, claim remains authority, send works.
{
  resetState(10);
  const seed = await seedQueuedApplication();
  await runCron(DISPATCH_CRON);
  check(
    "cap above 0: claimed and sent as before",
    claimCalls === 1 && seed.application.status === "sent",
  );
}

// A2: plain-language reasons on the application detail page; raw codes
// never rendered.
async function detailPageFor(reason, applicationStatus, outboxStatus) {
  resetState(0);
  const seed = await seedQueuedApplication();
  seed.application.status = applicationStatus;
  seed.outbox.status = outboxStatus;
  seed.outbox.last_error = reason;
  db.hb2_application_events.push({
    id: crypto.randomUUID(),
    application_id: seed.application.id,
    event_type: outboxStatus === "failed" ? "send_blocked" : "send_failed",
    actor: "system",
    details: { reason, terminal: outboxStatus === "failed" },
    created_at: nowIso(),
  });
  const session = await seedSession(seed.applicant);
  return callWorker(`/applications/${seed.application.id}`, {
    headers: { cookie: session.cookie },
  });
}

{
  const cases = [
    ["applicant_paused", "failed", "failed", "paused in Settings"],
    ["global_cap_zero", "queued", "pending", "paused platform-wide"],
    ["global_cap_reached", "queued", "pending", "daily sending limit"],
    ["daily_limit_reached", "queued", "pending", "Your daily send limit"],
    ["consent_missing", "failed", "failed", "AI consent is not current"],
    ["approval_missing", "failed", "failed", "no longer matches"],
    [
      "full_automation_not_authorized",
      "failed",
      "failed",
      "not fully authorized",
    ],
    ["opportunity_expired", "failed", "failed", "closed before"],
    ["snapshot_mismatch", "failed", "failed", "safety check"],
    ["attachment_mismatch", "failed", "failed", "verify one of the attachments"],
    ["brevo_permanent_400", "failed", "failed", "rejected this application"],
    ["brevo_transient_503", "queued", "pending", "temporary problem"],
    ["max_attempts", "failed", "failed", "kept failing"],
    ["internal_error", "queued", "pending", "retried"],
    ["some_future_code", "failed", "failed", "blocked by a safety check"],
  ];
  for (const [reason, appStatus, outboxStatus, expected] of cases) {
    const page = await detailPageFor(reason, appStatus, outboxStatus);
    check(
      `plain language: ${reason}`,
      page.status === 200 &&
        page.text.includes(expected) &&
        !page.text.includes(reason),
    );
  }
  const failed = await detailPageFor("applicant_paused", "failed", "failed");
  check(
    "plain language: outbox status label, not raw status",
    failed.text.includes("Sending stopped") &&
      failed.text.includes("(attempts"),
  );
}

// Review fix: x-forwarded-for is not trusted for rate-limit keys. Rotating
// forged headers without cf-connecting-ip share one bucket and hit the
// registration limit.
{
  resetState(0);
  for (let i = 0; i < 11; i += 1) {
    await callWorker(
      "/register",
      formPost(
        {
          full_name: "Synthetic Seeker",
          email: `seeker-${i}@example.invalid`,
          consent_ai_processing: "yes", password: "Synthetic-Password-53", confirm_password: "Synthetic-Password-53",
        },
        {
          "cf-connecting-ip": "",
          "x-forwarded-for": `198.51.100.${i}`,
        },
      ),
    );
  }
  const limited = db.hb2_audit_logs.filter(
    (row) =>
      row.action === "registration" &&
      row.details &&
      row.details.result === "rate_limited",
  );
  check(
    "xff spoofing: forged headers share one rate-limit bucket",
    limited.length === 1 && db.hb2_applicants.length === 10,
  );
}

// Review fix: subject with a newline is rejected at save time, so the sent
// subject is always exactly the approved subject.
{
  resetState(0);
  const seed = await seedQueuedApplication();
  seed.application.status = "draft";
  const session = await seedSession(seed.applicant);
  const page = await callWorker(
    `/applications/${seed.application.id}/save`,
    formPost(
      {
        csrf_token: session.csrfToken,
        recipient: "jobs@org.example.invalid",
        subject: "Hello\nBcc: victim@example.invalid",
        body: "Letter body.",
        intent: "save",
      },
      { cookie: session.cookie },
    ),
  );
  check(
    "subject newline: rejected at save",
    page.status === 400 && page.text.includes("single line"),
  );
}

// Review fix: AI drafting prompt excludes the applicant phone number.
{
  resetState(0);
  const seed = await seedQueuedApplication();
  seed.application.status = "draft";
  seed.applicant.phone = "+232 00 000 000";
  const session = await seedSession(seed.applicant);
  const page = await callWorker(
    `/applications/${seed.application.id}/draft-ai`,
    formPost(
      { csrf_token: session.csrfToken },
      { cookie: session.cookie },
    ),
  );
  const prompt = JSON.stringify(openRouterCalls);
  check(
    "ai prompt: phone excluded, draft applied",
    page.status === 303 &&
      openRouterCalls.length === 1 &&
      !prompt.includes("+232 00 000 000"),
  );
}

// Review fix: consent insert failure rolls the applicant row back.
{
  resetState(0);
  failInsertTables = new Set(["hb2_consents"]);
  const page = await callWorker(
    "/register",
    formPost({
      full_name: "Synthetic Seeker",
      email: "rollback@example.invalid",
      consent_ai_processing: "yes", password: "Synthetic-Password-53", confirm_password: "Synthetic-Password-53",
    }),
  );
  check(
    "consent failure: HTML error, applicant rolled back",
    page.status === 500 &&
      page.text.includes("Something went wrong") &&
      db.hb2_applicants.length === 0,
  );
}

// Review fix: session insert failure at confirm renders the generic
// failure page, not a JSON 500.
{
  resetState(0);
  const seed = await seedQueuedApplication();
  const rawToken = "123456";
  db.hb2_login_tokens.push({
    id: crypto.randomUUID(),
    applicant_id: seed.applicant.id,
    token_hash: await sha256Hex(`password-code:applicant:${seed.applicant.id}:${rawToken}`),
    purpose: "set_password",
    expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
    consumed_at: null,
    invalidated_at: null,
    requested_ip_hash: null,
    created_at: nowIso(),
    updated_at: nowIso(),
  });
  failInsertTables = new Set(["hb2_applicant_sessions"]);
  const page = await callWorker(
    "/auth/confirm",
    formPost({ email: seed.applicant.email_normalized, code: rawToken, password: "Synthetic-Password-53", confirm_password: "Synthetic-Password-53", }),
  );
  check(
    "confirm session failure: password set, sent to password sign-in",
    page.status === 303 && page.response.headers.get("location") === "/sign-in",
  );
}

// Review fix: attachment filename sanitized before Brevo; confirmation
// subject single-line even with a newline in the opportunity title.
{
  resetState(10);
  const seed = await seedQueuedApplication({
    attachments: [
      { filename: "cv.pdf", mime: "application/pdf" },
    ],
    opportunity: { title: "Synthetic Scholarship Award\nBcc: victim@example.invalid" },
  });
  seed.outbox.content_snapshot.attachments[0].filename = "../../evil.pdf";
  await runCron(DISPATCH_CRON);
  const applicationEmail = applicationEmails()[0];
  const confirmation = confirmationEmails()[0];
  check(
    "attachment filename: sanitized for provider",
    seed.application.status === "sent" &&
      applicationEmail.attachment[0].name === "evil.pdf",
  );
  check(
    "confirmation subject: single line",
    confirmation && !/[\r\n]/.test(confirmation.subject),
  );
}

const failed = results.filter((result) => !result.pass);
console.log(
  `\n${results.length - failed.length}/${results.length} checks passed`,
);
if (failed.length) {
  console.log(`FAILED: ${failed.map((result) => result.name).join("; ")}`);
  process.exit(1);
}
