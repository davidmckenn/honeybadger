/**
 * HONEYBADGER HB2 Worker — Stage 6 local test harness.
 *
 * Mocks env bindings and global fetch to simulate PostgREST, the
 * hb2_claim_send_slot and hb2_cleanup_expired_artifacts RPCs (claim logic
 * simulated faithfully per the Phase 1 schema specification, including
 * check order and send_blocked events), Supabase Storage and Brevo,
 * entirely in memory. No network, no live database, synthetic data only.
 * The send cap is raised only inside the mock settings row; production
 * stays at 0 and the cap-0 scenarios prove the pipeline inert.
 *
 * Run: node test-stage6.mjs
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
};

const storageObjects = new Map(); // path -> { bytes, contentType }
const storageFailures = new Map(); // path -> HTTP status to return
const brevoCalls = [];
let brevoBehavior = null; // optional fn(payload) -> { status } | "network"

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
      return jsonResponseMock(claimSendSlot(args));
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
// Scenarios
// ---------------------------------------------------------------------------

// Health reports the current build stage.
{
  const pending = [];
  const ctx = { waitUntil: (promise) => pending.push(promise) };
  const response = await worker.fetch(
    new Request("https://honeybadger.test/health"),
    BASE_ENV,
    ctx,
  );
  const text = await response.text();
  check("health: stage 71", text.includes('"stage":71'));
}

// Cap 0 (production state): the pipeline is inert. The batch stops at the
// first row; nothing sends, no row is touched.
{
  resetState(0);
  const first = await seedQueuedApplication();
  const second = await seedQueuedApplication();
  const dueBefore = [first.outbox.next_attempt_at, second.outbox.next_attempt_at];
  await runCron(DISPATCH_CRON);
  check("cap 0: no email sent", brevoCalls.length === 0);
  check(
    "cap 0: outbox rows untouched",
    [first, second].every(
      (seed, index) =>
        seed.outbox.status === "pending" &&
        seed.outbox.attempts === 0 &&
        seed.outbox.next_attempt_at === dueBefore[index] &&
        seed.outbox.last_error === null,
    ),
  );
  check(
    "cap 0: applications still queued",
    first.application.status === "queued" &&
      second.application.status === "queued",
  );
  const blocked = db.hb2_application_events.filter(
    (row) =>
      row.event_type === "send_blocked" &&
      row.details.reason === "global_cap_zero",
  );
  // Stage 7: the read-only cap pre-check skips the batch entirely at
  // cap 0, so no claim is attempted and no send_blocked event is recorded
  // (supersedes the Stage 6 one-claim-one-event behaviour).
  check(
    "cap 0: batch skipped by pre-check (zero claims, zero events)",
    blocked.length === 0 &&
      db.hb2_application_events.length === 0 &&
      db.hb2_audit_logs.length === 0,
  );
}

// Unknown cron expressions are a no-op.
{
  resetState(10);
  const seed = await seedQueuedApplication();
  await runCron("0 0 * * *");
  check(
    "unknown cron: no-op",
    brevoCalls.length === 0 &&
      db.hb2_application_events.length === 0 &&
      seed.outbox.status === "pending" &&
      seed.outbox.attempts === 0,
  );
}

// Happy path: review-first, cap raised in the mock only, two attachments.
{
  resetState(10);
  const cvBytes = new TextEncoder().encode("%PDF-1.4 synthetic cv content");
  const certBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4]);
  const seed = await seedQueuedApplication({
    applicantEmail: "happy-seeker@example.invalid",
    attachments: [
      { filename: "Synthetic-CV.pdf", mime: "application/pdf", bytes: cvBytes },
      { filename: "Certificate.png", mime: "image/png", bytes: certBytes },
    ],
  });
  await runCron(DISPATCH_CRON);
  const sent = applicationEmails();
  check(
    "happy: one application email to recipient with applicant reply-to",
    sent.length === 1 &&
      sent[0].to[0].email === "jobs@org.example.invalid" &&
      sent[0].replyTo.email === "happy-seeker@example.invalid" &&
      sent[0].replyTo.name === "Synthetic Seeker" &&
      sent[0].sender.email === BASE_ENV.BREVO_SENDER_EMAIL,
  );
  check(
    "happy: subject, bodies and idempotency tag/header from snapshot",
    sent[0].subject === "Application for Synthetic Scholarship Award" &&
      sent[0].textContent === seed.outbox.body_text &&
      sent[0].htmlContent === seed.outbox.body_html &&
      sent[0].tags.includes(seed.outbox.idempotency_key) &&
      sent[0].headers["X-HB2-Idempotency-Key"] === seed.outbox.idempotency_key,
  );
  const roundTrip = (attachment) =>
    new Uint8Array(Buffer.from(attachment.content, "base64"));
  check(
    "happy: attachment names and bytes round-trip",
    sent[0].attachment.length === 2 &&
      sent[0].attachment[0].name === "Synthetic-CV.pdf" &&
      Buffer.from(roundTrip(sent[0].attachment[0])).equals(Buffer.from(cvBytes)) &&
      sent[0].attachment[1].name === "Certificate.png" &&
      Buffer.from(roundTrip(sent[0].attachment[1])).equals(Buffer.from(certBytes)),
  );
  check(
    "happy: outbox and application sent with provider message id",
    seed.outbox.status === "sent" &&
      seed.outbox.sent_at !== null &&
      typeof seed.outbox.provider_message_id === "string" &&
      seed.outbox.attempts === 1 &&
      seed.application.status === "sent" &&
      seed.application.sent_at !== null,
  );
  check(
    "happy: sent event and application_sent audit recorded",
    eventsFor(seed.application.id, "sent").length === 1 &&
      db.hb2_audit_logs.some((row) => row.action === "application_sent"),
  );
  const confirmations = confirmationEmails();
  check(
    "happy: applicant confirmation names recipient and opportunity",
    confirmations.length === 1 &&
      confirmations[0].to[0].email === "happy-seeker@example.invalid" &&
      confirmations[0].textContent.includes("jobs@org.example.invalid") &&
      confirmations[0].textContent.includes("Synthetic Scholarship Award"),
  );
}

// Full automation sends without per-application approval when authorized.
{
  resetState(10);
  const seed = await seedQueuedApplication({ mode: "full_automation" });
  await runCron(DISPATCH_CRON);
  check(
    "full automation: authorized application sends",
    applicationEmails().length === 1 &&
      seed.outbox.status === "sent" &&
      seed.application.status === "sent",
  );
}

// Snapshot tampering after queueing fails closed; never retried.
{
  resetState(10);
  const seed = await seedQueuedApplication();
  seed.outbox.body_text = "Tampered letter that was never approved.";
  await runCron(DISPATCH_CRON);
  check(
    "snapshot mismatch: failed closed, nothing sent",
    brevoCalls.length === 0 &&
      seed.outbox.status === "failed" &&
      seed.outbox.last_error === "snapshot_mismatch" &&
      seed.application.status === "failed",
  );
  await runCron(DISPATCH_CRON);
  check(
    "snapshot mismatch: terminal, no retry",
    brevoCalls.length === 0 && seed.outbox.attempts === 1,
  );
}

// Attachment bytes that no longer match the manifest fail closed.
{
  resetState(10);
  const seed = await seedQueuedApplication({
    attachments: [{ filename: "Synthetic-CV.pdf", mime: "application/pdf" }],
  });
  const path = seed.manifest[0].storage_path;
  const original = storageObjects.get(path).bytes;
  const tampered = new Uint8Array(original);
  tampered[tampered.length - 1] ^= 0xff;
  storageObjects.set(path, { bytes: tampered, contentType: "application/pdf" });
  await runCron(DISPATCH_CRON);
  check(
    "attachment mismatch: failed closed, nothing sent",
    brevoCalls.length === 0 &&
      seed.outbox.status === "failed" &&
      seed.outbox.last_error === "attachment_mismatch" &&
      seed.application.status === "failed",
  );
}

// Missing attachment object fails closed.
{
  resetState(10);
  const seed = await seedQueuedApplication({
    attachments: [{ filename: "Synthetic-CV.pdf", mime: "application/pdf" }],
  });
  storageObjects.delete(seed.manifest[0].storage_path);
  await runCron(DISPATCH_CRON);
  check(
    "attachment missing: failed closed, nothing sent",
    brevoCalls.length === 0 &&
      seed.outbox.status === "failed" &&
      seed.outbox.last_error === "attachment_mismatch" &&
      seed.application.status === "failed",
  );
}

// Transient storage failure backs off, then a later tick sends.
{
  resetState(10);
  const seed = await seedQueuedApplication({
    attachments: [{ filename: "Synthetic-CV.pdf", mime: "application/pdf" }],
  });
  storageFailures.set(seed.manifest[0].storage_path, 500);
  const tick = Date.now();
  await runCron(DISPATCH_CRON, tick);
  check(
    "storage transient: back to pending/queued with 5-minute backoff",
    brevoCalls.length === 0 &&
      seed.outbox.status === "pending" &&
      seed.application.status === "queued" &&
      seed.outbox.attempts === 1 &&
      seed.outbox.last_error === "storage_unavailable" &&
      seed.outbox.next_attempt_at === new Date(tick + 5 * 60 * 1000).toISOString(),
  );
  storageFailures.clear();
  seed.outbox.next_attempt_at = new Date(Date.now() - 1000).toISOString();
  await runCron(DISPATCH_CRON);
  check(
    "storage recovered: retry sends on attempt 2",
    applicationEmails().length === 1 &&
      seed.outbox.status === "sent" &&
      seed.outbox.attempts === 2,
  );
}

// Terminal claim block reasons: failed with the reason code, nothing sent.
const blockCases = [
  {
    name: "paused",
    reason: "applicant_paused",
    options: { applicant: { is_paused: true } },
  },
  {
    name: "consent missing",
    reason: "consent_missing",
    options: {
      consents: [],
      applicant: { ai_consent_at: null, ai_consent_version: null },
    },
  },
  {
    name: "approval missing",
    reason: "approval_missing",
    options: {
      application: {
        approval_status: "pending",
        approved_at: null,
        approved_content_hash: null,
      },
    },
  },
  {
    name: "full automation not authorized",
    reason: "full_automation_not_authorized",
    options: {
      mode: "full_automation",
      consents: ["ai_processing"],
      applicant: { full_automation_authorized_at: null },
    },
  },
  {
    name: "opportunity expired",
    reason: "opportunity_expired",
    options: { opportunity: { deadline_at: daysFromNow(-1) } },
  },
];
for (const blockCase of blockCases) {
  resetState(10);
  const seed = await seedQueuedApplication(blockCase.options);
  await runCron(DISPATCH_CRON);
  check(
    `block ${blockCase.name}: terminal ${blockCase.reason}, nothing sent`,
    brevoCalls.length === 0 &&
      seed.outbox.status === "failed" &&
      seed.outbox.last_error === blockCase.reason &&
      seed.application.status === "failed" &&
      db.hb2_audit_logs.some(
        (row) =>
          row.action === "application_send_blocked" &&
          row.details.reason === blockCase.reason,
      ),
  );
}

// Daily limit (full automation): deferred to the next UTC midnight, one
// send_blocked event per day, still queued.
{
  resetState(10);
  const first = await seedQueuedApplication({
    mode: "full_automation",
    applicant: { daily_send_limit: 1 },
  });
  first.application.status = "sent";
  first.application.sent_at = nowIso();
  first.outbox.status = "sent";
  first.outbox.claimed_at = nowIso();
  first.outbox.sent_at = nowIso();
  const second = await seedQueuedApplication({ mode: "full_automation" });
  second.application.applicant_id = first.applicant.id;
  const tick = Date.now();
  await runCron(DISPATCH_CRON, tick);
  const midnight = new Date(tick);
  midnight.setUTCHours(24, 0, 0, 0);
  check(
    "daily limit: deferred to next UTC midnight, still queued",
    brevoCalls.length === 0 &&
      second.outbox.status === "pending" &&
      second.application.status === "queued" &&
      second.outbox.attempts === 0 &&
      second.outbox.next_attempt_at === midnight.toISOString(),
  );
  await runCron(DISPATCH_CRON, tick + 60 * 1000);
  const dailyEvents = eventsFor(second.application.id, "send_blocked").filter(
    (row) => row.details.reason === "daily_limit_reached",
  );
  check(
    "daily limit: exactly one block event across same-day ticks",
    dailyEvents.length === 1 && brevoCalls.length === 0,
  );
}

// Global cap reached stops the batch; later rows are untouched.
{
  resetState(1);
  const alreadySent = await seedQueuedApplication();
  alreadySent.application.status = "sent";
  alreadySent.application.sent_at = nowIso();
  alreadySent.outbox.status = "sent";
  alreadySent.outbox.claimed_at = nowIso();
  alreadySent.outbox.sent_at = nowIso();
  const first = await seedQueuedApplication();
  const second = await seedQueuedApplication();
  await runCron(DISPATCH_CRON);
  const capEvents = db.hb2_application_events.filter(
    (row) =>
      row.event_type === "send_blocked" &&
      row.details.reason === "global_cap_reached",
  );
  check(
    "cap reached: batch stops, queued rows untouched, nothing sent",
    brevoCalls.length === 0 &&
      first.outbox.status === "pending" &&
      second.outbox.status === "pending" &&
      first.outbox.attempts === 0 &&
      second.outbox.attempts === 0 &&
      capEvents.length === 1,
  );
}

// Brevo transient failure backs off; the retry sends.
{
  resetState(10);
  const seed = await seedQueuedApplication();
  brevoBehavior = () => ({ status: 503 });
  const tick = Date.now();
  await runCron(DISPATCH_CRON, tick);
  check(
    "brevo transient: pending/queued, attempt 1, 5-minute backoff",
    seed.outbox.status === "pending" &&
      seed.application.status === "queued" &&
      seed.outbox.attempts === 1 &&
      seed.outbox.last_error === "brevo_transient_503" &&
      seed.outbox.next_attempt_at === new Date(tick + 5 * 60 * 1000).toISOString() &&
      eventsFor(seed.application.id, "send_failed").some(
        (row) => row.details.retry === true,
      ),
  );
  brevoBehavior = null;
  seed.outbox.next_attempt_at = new Date(Date.now() - 1000).toISOString();
  await runCron(DISPATCH_CRON);
  check(
    "brevo retry: sends on attempt 2",
    seed.outbox.status === "sent" &&
      seed.application.status === "sent" &&
      seed.outbox.attempts === 2,
  );
}

// Brevo permanent failure is terminal immediately.
{
  resetState(10);
  const seed = await seedQueuedApplication();
  brevoBehavior = () => ({ status: 400 });
  await runCron(DISPATCH_CRON);
  const callsAfterFirst = brevoCalls.length;
  await runCron(DISPATCH_CRON);
  check(
    "brevo permanent: terminal failed, no retry",
    seed.outbox.status === "failed" &&
      seed.outbox.last_error === "brevo_permanent_400" &&
      seed.application.status === "failed" &&
      seed.outbox.attempts === 1 &&
      brevoCalls.length === callsAfterFirst,
  );
}

// Transient failure on the final attempt is terminal (max_attempts).
{
  resetState(10);
  const seed = await seedQueuedApplication({ outbox: { attempts: 4 } });
  brevoBehavior = () => ({ status: 503 });
  await runCron(DISPATCH_CRON);
  check(
    "max attempts: final transient failure is terminal",
    seed.outbox.status === "failed" &&
      seed.outbox.last_error === "max_attempts" &&
      seed.application.status === "failed" &&
      seed.outbox.attempts === 5,
  );
}

// A pending row that already exhausted its attempts is never claimed again.
{
  resetState(10);
  const seed = await seedQueuedApplication({ outbox: { attempts: 5 } });
  await runCron(DISPATCH_CRON);
  check(
    "exhausted pending row: terminal without claim or send",
    brevoCalls.length === 0 &&
      seed.outbox.status === "failed" &&
      seed.outbox.last_error === "max_attempts" &&
      seed.application.status === "failed" &&
      eventsFor(seed.application.id, "send_claimed").length === 0,
  );
}

// Concurrent dispatch runs send exactly once.
{
  resetState(10);
  const seed = await seedQueuedApplication({
    attachments: [{ filename: "Synthetic-CV.pdf", mime: "application/pdf" }],
  });
  await Promise.all([runCron(DISPATCH_CRON), runCron(DISPATCH_CRON)]);
  check(
    "concurrent dispatch: exactly one application email",
    applicationEmails().length === 1 &&
      seed.outbox.status === "sent" &&
      seed.outbox.attempts === 1,
  );
}

// Daily cleanup: stale claims recovered or terminal, old artifacts pruned,
// fresh rows untouched, audited with the affected count.
{
  resetState(0);
  db.hb2_login_tokens.push(
    { id: crypto.randomUUID(), expires_at: daysFromNow(-8) },
    { id: crypto.randomUUID(), expires_at: daysFromNow(-1) },
  );
  db.hb2_applicant_sessions.push(
    { id: crypto.randomUUID(), expires_at: daysFromNow(-8), revoked_at: null },
    { id: crypto.randomUUID(), expires_at: daysFromNow(20), revoked_at: daysFromNow(-8) },
    { id: crypto.randomUUID(), expires_at: daysFromNow(20), revoked_at: null },
  );
  db.hb2_admin_sessions.push({
    id: crypto.randomUUID(),
    expires_at: daysFromNow(-8),
    revoked_at: null,
  });
  db.hb2_rate_limits.push(
    { scope: "login_ip", key_hash: "a".repeat(64), window_start: daysFromNow(-3), count: 1 },
    { scope: "login_ip", key_hash: "b".repeat(64), window_start: nowIso(), count: 1 },
  );
  const stale = await seedQueuedApplication();
  stale.application.status = "sending";
  stale.outbox.status = "sending";
  stale.outbox.attempts = 1;
  stale.outbox.claimed_at = new Date(Date.now() - 31 * 60 * 1000).toISOString();
  const exhausted = await seedQueuedApplication();
  exhausted.application.status = "sending";
  exhausted.outbox.status = "sending";
  exhausted.outbox.attempts = 5;
  exhausted.outbox.claimed_at = new Date(Date.now() - 31 * 60 * 1000).toISOString();
  const fresh = await seedQueuedApplication();
  fresh.application.status = "sending";
  fresh.outbox.status = "sending";
  fresh.outbox.attempts = 1;
  fresh.outbox.claimed_at = new Date(Date.now() - 5 * 60 * 1000).toISOString();

  await runCron(CLEANUP_CRON);
  check(
    "cleanup: stale claim reset to pending/queued",
    stale.outbox.status === "pending" && stale.application.status === "queued",
  );
  check(
    "cleanup: stale exhausted claim terminal failed",
    exhausted.outbox.status === "failed" &&
      exhausted.application.status === "failed",
  );
  check(
    "cleanup: expired tokens/sessions/rate limits pruned, fresh kept",
    db.hb2_login_tokens.length === 1 &&
      db.hb2_applicant_sessions.length === 1 &&
      db.hb2_admin_sessions.length === 0 &&
      db.hb2_rate_limits.length === 1,
  );
  check(
    "cleanup: fresh sending row untouched",
    fresh.outbox.status === "sending" && fresh.application.status === "sending",
  );
  const cleanupAudit = db.hb2_audit_logs.find(
    (row) => row.action === "cleanup_run",
  );
  check(
    "cleanup: audited with affected count",
    cleanupAudit && cleanupAudit.details.affected === 9,
    cleanupAudit ? `affected=${cleanupAudit.details.affected}` : "no audit row",
  );
}

// Batch limit and oldest-first order.
{
  resetState(20);
  const base = Date.now() - 60 * 60 * 1000;
  const seeds = [];
  for (let i = 0; i < 12; i += 1) {
    const seed = await seedQueuedApplication();
    seed.outbox.next_attempt_at = new Date(base + i * 1000).toISOString();
    seed.outbox.created_at = new Date(base).toISOString();
    seeds.push(seed);
  }
  await runCron(DISPATCH_CRON);
  const pending = seeds.filter((seed) => seed.outbox.status === "pending");
  check(
    "batch limit: 10 sent, 2 newest remain pending",
    applicationEmails().length === 10 &&
      pending.length === 2 &&
      pending.every((seed) => seeds.indexOf(seed) >= 10),
  );
}

// Rows not yet due are not dispatched.
{
  resetState(10);
  const seed = await seedQueuedApplication({
    outbox: { next_attempt_at: daysFromNow(1) },
  });
  await runCron(DISPATCH_CRON);
  check(
    "not due: future next_attempt_at is left alone",
    brevoCalls.length === 0 &&
      seed.outbox.status === "pending" &&
      db.hb2_application_events.length === 0,
  );
}

// Confirmation failure never changes the sent state.
{
  resetState(10);
  const seed = await seedQueuedApplication({
    applicantEmail: "confirm-seeker@example.invalid",
  });
  brevoBehavior = (payload) =>
    payload.to[0].email === "confirm-seeker@example.invalid"
      ? { status: 500 }
      : null;
  await runCron(DISPATCH_CRON);
  check(
    "confirmation failure: application still sent, audited",
    applicationEmails().length === 1 &&
      seed.outbox.status === "sent" &&
      seed.application.status === "sent" &&
      db.hb2_audit_logs.some(
        (row) => row.action === "send_confirmation_failed",
      ),
  );
}

// Stale row whose application is no longer queued is skipped silently.
{
  resetState(10);
  const seed = await seedQueuedApplication();
  seed.application.status = "withdrawn";
  await runCron(DISPATCH_CRON);
  check(
    "not_queued stale row: skipped, nothing sent, no send audit",
    brevoCalls.length === 0 &&
      seed.outbox.status === "pending" &&
      seed.outbox.attempts === 0 &&
      !db.hb2_audit_logs.some((row) =>
        row.action.startsWith("application_send"),
      ),
  );
}

// Audit and event hygiene across a send plus a terminal block.
{
  resetState(10);
  const happy = await seedQueuedApplication({
    applicantEmail: "hygiene-seeker@example.invalid",
    attachments: [{ filename: "Synthetic-CV.pdf", mime: "application/pdf" }],
  });
  const blockedSeed = await seedQueuedApplication({
    applicant: { is_paused: true },
  });
  await runCron(DISPATCH_CRON);
  const trail = JSON.stringify(db.hb2_audit_logs) +
    JSON.stringify(db.hb2_application_events);
  check(
    "hygiene: no raw emails, letter text, subject or filenames in audit/events",
    happy.outbox.status === "sent" &&
      blockedSeed.outbox.status === "failed" &&
      !trail.includes("hygiene-seeker@example.invalid") &&
      !trail.includes("jobs@org.example.invalid") &&
      !trail.includes(BODY_MARKER) &&
      !trail.includes("Application for Synthetic Scholarship Award") &&
      !trail.includes("Synthetic-CV.pdf"),
  );
}

const failed = results.filter((row) => !row.pass);
console.log(
  `\n${results.length - failed.length}/${results.length} checks passed`,
);
if (failed.length) {
  console.log(`FAILED: ${failed.map((row) => row.name).join("; ")}`);
  process.exit(1);
}
