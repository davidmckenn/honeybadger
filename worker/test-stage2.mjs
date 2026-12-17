/**
 * HONEYBADGER HB2 Worker — Stage 2 local test harness.
 *
 * Mocks env bindings and global fetch to simulate PostgREST, the two auth
 * RPCs, Brevo and Turnstile siteverify entirely in memory. No network, no
 * live database, synthetic data only.
 *
 * Run: node test-stage2.mjs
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
};

const sentEmails = [];
let brevoShouldFail = false;
let turnstileShouldPass = true;

function nowIso() {
  return new Date().toISOString();
}

function applyDefaults(table, row) {
  const out = { ...row };
  out.id = out.id ?? crypto.randomUUID();
  out.created_at = out.created_at ?? nowIso();
  if ("updated_at" in out || table !== "hb2_consents") {
    out.updated_at = out.updated_at ?? out.created_at;
  }
  if (table === "hb2_applicants") {
    out.phone = out.phone ?? null;
    out.country_code = out.country_code ?? null;
    out.email_verified_at = out.email_verified_at ?? null;
    out.is_paused = out.is_paused ?? false;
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
  if (table === "hb2_login_tokens") {
    out.purpose = out.purpose ?? "set_password";
    out.expires_at =
      out.expires_at ?? new Date(Date.now() + 10 * 60 * 1000).toISOString();
    out.consumed_at = out.consumed_at ?? null;
    out.invalidated_at = out.invalidated_at ?? null;
    out.requested_ip_hash = out.requested_ip_hash ?? null;
  }
  if (table === "hb2_applicant_sessions") {
    out.last_seen_at = out.last_seen_at ?? null;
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
  if (table === "hb2_login_tokens") {
    return rows.some((r) => r.token_hash === candidate.token_hash);
  }
  if (table === "hb2_applicant_sessions") {
    return rows.some((r) => r.session_hash === candidate.session_hash);
  }
  if (table === "hb2_consents") {
    return rows.some(
      (r) =>
        r.applicant_id === candidate.applicant_id &&
        r.consent_type === candidate.consent_type &&
        r.revoked_at === null,
    );
  }
  return false;
}

function matchesFilters(row, params) {
  for (const [key, value] of params.entries()) {
    if (key === "select" || key === "limit" || key === "order") continue;
    const dot = value.indexOf(".");
    const op = value.slice(0, dot);
    const operand = value.slice(dot + 1);
    const cell = row[key];
    if (op === "eq" && String(cell) !== operand) return false;
    if (op === "is" && operand === "null" && cell !== null) return false;
    if (op === "gt" && !(String(cell) > operand)) return false;
  }
  return true;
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
    if (brevoShouldFail) return jsonResponseMock({ code: "mock" }, 500);
    sentEmails.push(JSON.parse(init.body));
    return jsonResponseMock({ messageId: "mock-1" }, 201);
  }

  if (url.hostname === "challenges.cloudflare.com") {
    return jsonResponseMock({ success: turnstileShouldPass });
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
          updated_at: nowIso(),
        };
        db.hb2_rate_limits.push(row);
      }
      row.count += 1;
      row.updated_at = nowIso();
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
      const applicant = db.hb2_applicants.find(
        (r) => r.id === token.applicant_id,
      );
      if (applicant && !applicant.email_verified_at) {
        applicant.email_verified_at = nowIso();
      }
      return jsonResponseMock(token.applicant_id);
    }
    return jsonResponseMock({ code: "PGRST202" }, 404);
  }

  const table = path.slice(1);
  if (!(table in db)) return jsonResponseMock({ code: "42P01" }, 404);
  const params = url.searchParams;

  if (method === "GET") {
    let rows = db[table].filter((row) => matchesFilters(row, params));
    const limit = params.get("limit");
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

function tokenFromEmail(email) {
  const match = email.textContent.match(/password code is:\s*(\d{6})/);
  return match ? match[1] : null;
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
// Cases
// ---------------------------------------------------------------------------

async function main() {
  const env = { ...BASE_ENV };

  // Stage 53: password login. Registration sets the password directly
  // and signs in at once; email links only set/reset a password.
  const PW1 = "Synthetic-Password-One-53";
  const PW2 = "Synthetic-Password-Two-53";

  // Generic check-email body (forgot-password, unknown email).
  let r = await call(env, "/forgot-password", {
    headers: IP(90),
    form: { email: "ghost@example.invalid" },
  });
  const genericRegisterBody = r.text;
  check("forgot unknown: generic check-email page, no email",
    r.response.status === 200 && r.text.includes("Check your email") &&
      sentEmails.length === 0);

  // 1. Register a new applicant with all consents + password.
  r = await call(env, "/register", {
    headers: IP(1),
    form: {
      full_name: "Synthetic Applicant One",
      email: "  One@Example.Invalid ",
      phone: "+232 00 000 000",
      country_code: "sl",
      password: PW1,
      confirm_password: PW1,
      consent_ai_processing: "yes",
      consent_opportunity_matching: "yes",
      consent_profile_analysis: "yes",
    },
  });
  check("register new: 303 to /account, signed in at once",
    r.response.status === 303 &&
      r.response.headers.get("location") === "/account" &&
      (r.response.headers.get("set-cookie") ?? "").includes("hb_session="));
  const applicant1 = db.hb2_applicants.find(
    (a) => a.email_normalized === "one@example.invalid",
  );
  check("register new: applicant row created, email normalized", Boolean(applicant1));
  check(
    "register new: ai consent stamped on applicant",
    Boolean(applicant1?.ai_consent_at) &&
      applicant1?.ai_consent_version === "2026-12-13.1",
  );
  const consents1 = db.hb2_consents.filter(
    (c) => c.applicant_id === applicant1?.id,
  );
  check(
    "register new: 3 consent rows at current version",
    consents1.length === 3 &&
      consents1.every((c) => c.consent_version === "2026-12-13.1"),
  );
  check("register new: no email link sent (password set directly)",
    sentEmails.length === 0 && db.hb2_login_tokens.length === 0);
  check("register new: password stored as salted PBKDF2 hash only",
    /^pbkdf2-sha256\$100000\$[0-9a-f]{64}$/.test(applicant1?.password_hash ?? "") &&
      /^[0-9a-f]{32}$/.test(applicant1?.password_salt ?? "") &&
      Boolean(applicant1?.password_updated_at) &&
      !JSON.stringify(db.hb2_applicants).includes(PW1));
  const hashAfterRegister = applicant1.password_hash;

  // 2. Register the same email again: generic, no duplicate, password
  //    unchanged, set-password link emailed instead.
  r = await call(env, "/register", {
    headers: IP(2),
    form: {
      full_name: "Someone Else",
      email: "one@example.invalid",
      password: PW2,
      confirm_password: PW2,
      consent_ai_processing: "yes",
    },
  });
  check("register existing: identical generic response", r.response.status === 200 && r.text.replaceAll("one@example.invalid", "E") === genericRegisterBody.replaceAll("ghost@example.invalid", "E"));
  check(
    "register existing: still one applicant row, password unchanged",
    db.hb2_applicants.filter((a) => a.email_normalized === "one@example.invalid").length === 1 &&
      applicant1.password_hash === hashAfterRegister,
  );
  check("register existing: set-password link emailed", sentEmails.length === 1 &&
    /password code is:\s*\d{6}/.test(sentEmails[0].textContent) &&
    sentEmails[0].textContent.includes("password code is"));
  const rawToken2 = tokenFromEmail(sentEmails[0]);
  const tokenRow1 = db.hb2_login_tokens.find(
    (t) => t.applicant_id === applicant1?.id,
  );
  check(
    "register existing: token purpose set_password, hash-only",
    tokenRow1?.purpose === "set_password" &&
      tokenRow1?.token_hash === (await sha256Hex(`password-code:applicant:${applicant1.id}:${rawToken2}`)) &&
      !JSON.stringify(db.hb2_login_tokens).includes(rawToken2),
  );

  // 3. Register without ai_processing consent: rejected, nothing created.
  const emailsBefore = sentEmails.length;
  r = await call(env, "/register", {
    headers: IP(3),
    form: {
      full_name: "No Consent", email: "noconsent@example.invalid",
      password: PW1, confirm_password: PW1,
    },
  });
  check("register without ai consent: 400 with error", r.response.status === 400 && r.text.includes("consent is required"));
  check(
    "register without ai consent: no row, no email",
    !db.hb2_applicants.some((a) => a.email_normalized === "noconsent@example.invalid") &&
      sentEmails.length === emailsBefore,
  );

  // 4. Register with invalid email: rejected.
  r = await call(env, "/register", {
    headers: IP(4),
    form: {
      full_name: "Bad Email",
      email: "not-an-email",
      password: PW1, confirm_password: PW1,
      consent_ai_processing: "yes",
    },
  });
  check("register invalid email: 400", r.response.status === 400);

  // 5. Password sign-in: unknown email and wrong password are the
  //    identical generic failure (modulo the typed email echoed back).
  const unknownSignIn = await call(env, "/sign-in", {
    headers: IP(5),
    form: { email: "ghost@example.invalid", password: PW1 },
  });
  const wrongSignIn = await call(env, "/sign-in", {
    headers: IP(5),
    form: { email: "one@example.invalid", password: "Wrong-Password-53" },
  });
  check("sign-in unknown vs wrong password: identical generic failure",
    unknownSignIn.response.status === 400 &&
      wrongSignIn.response.status === 400 &&
      unknownSignIn.text.replaceAll("ghost@example.invalid", "E") ===
        wrongSignIn.text.replaceAll("one@example.invalid", "E") &&
      sentEmails.length === emailsBefore);

  // 6. Password sign-in with the correct password: session + redirect.
  r = await call(env, "/sign-in", {
    headers: IP(6),
    form: { email: "one@example.invalid", password: PW1 },
  });
  check("sign-in correct password: 303 to /account",
    r.response.status === 303 &&
      r.response.headers.get("location") === "/account");
  const signInCookie = r.response.headers.get("set-cookie") ?? "";
  check(
    "sign-in correct password: hardened 30-day session cookie",
    signInCookie.includes("hb_session=") &&
      signInCookie.includes("HttpOnly") &&
      signInCookie.includes("Secure") &&
      signInCookie.includes("SameSite=Lax") &&
      signInCookie.includes("Max-Age=2592000"),
  );

  // 7. Opening the set-password page must not consume the token.
  r = await call(env, "/auth/confirm", { headers: IP(7) });
  check("confirm GET: 200 code-entry page",
    r.response.status === 200 && r.text.includes('name="code"') &&
      r.text.includes("Set your password"));
  check(
    "confirm GET: token still unconsumed",
    db.hb2_login_tokens.find((t) => t.id === tokenRow1.id)?.consumed_at === null,
  );

  // 8. Weak password does not burn the token; valid set-password POST
  //    changes the password, revokes old sessions, signs in.
  r = await call(env, "/auth/confirm", {
    headers: IP(8),
    form: { email: "one@example.invalid", code: rawToken2, password: "short", confirm_password: "short" },
  });
  check("confirm weak password: 400, token unburned",
    r.response.status === 400 &&
      db.hb2_login_tokens.find((t) => t.id === tokenRow1.id)?.consumed_at === null);
  r = await call(env, "/auth/confirm", {
    headers: IP(8),
    form: { email: "one@example.invalid", code: rawToken2, password: PW2, confirm_password: PW2 },
  });
  const setCookie = r.response.headers.get("set-cookie") ?? "";
  check("confirm valid: 303 to /account", r.response.status === 303 && r.response.headers.get("location") === "/account");
  check(
    "confirm valid: hardened session cookie",
    setCookie.includes("hb_session=") &&
      setCookie.includes("HttpOnly") &&
      setCookie.includes("Secure") &&
      setCookie.includes("SameSite=Lax") &&
      setCookie.includes("Max-Age=2592000"),
  );
  const cookieValue = setCookie.match(/hb_session=([A-Za-z0-9_-]+)/)?.[1];
  const sessionRow = db.hb2_applicant_sessions[db.hb2_applicant_sessions.length - 1];
  check(
    "confirm valid: session stored hash-only, older sessions revoked",
    sessionRow?.session_hash === (await sha256Hex(cookieValue)) &&
      db.hb2_applicant_sessions
        .filter((row) => row.id !== sessionRow.id)
        .every((row) => row.revoked_at !== null),
  );
  check(
    "confirm valid: password changed + email_verified_at set by RPC",
    applicant1.password_hash !== hashAfterRegister &&
      Boolean(db.hb2_applicants.find((a) => a.id === applicant1.id)?.email_verified_at),
  );
  check(
    "confirm valid: password_set + login_succeeded audited",
    db.hb2_audit_logs.some((a) => a.action === "password_set") &&
      db.hb2_audit_logs.some((a) => a.action === "login_succeeded"),
  );

  // 9. Reusing the same token fails; no second session.
  const sessionsBefore = db.hb2_applicant_sessions.length;
  r = await call(env, "/auth/confirm", {
    headers: IP(9),
    form: { email: "one@example.invalid", code: rawToken2, password: PW1, confirm_password: PW1 },
  });
  check("confirm reuse: 400 generic failure", r.response.status === 400 && r.text.includes("not valid"));
  check("confirm reuse: no new session", db.hb2_applicant_sessions.length === sessionsBefore);

  // 10. Expired token fails.
  const expiredRaw = "000000";
  db.hb2_login_tokens.push({
    id: crypto.randomUUID(),
    applicant_id: applicant1.id,
    token_hash: await sha256Hex(`password-code:applicant:${applicant1.id}:${expiredRaw}`),
    purpose: "set_password",
    created_at: new Date(Date.now() - 20 * 60 * 1000).toISOString(),
    expires_at: new Date(Date.now() - 10 * 60 * 1000).toISOString(),
    consumed_at: null,
    invalidated_at: null,
    requested_ip_hash: null,
  });
  r = await call(env, "/auth/confirm", {
    headers: IP(10),
    form: { email: "one@example.invalid", code: expiredRaw, password: PW1, confirm_password: PW1 },
  });
  check("confirm expired: 400 generic failure", r.response.status === 400);

  // 11. Account page: authed shows details; unauthed redirects.
  r = await call(env, "/account", {
    headers: { ...IP(11), Cookie: `hb_session=${cookieValue}` },
  });
  check(
    "account authed: shows name, subtitle (no email), mode, limit",
    r.response.status === 200 &&
      r.text.includes("Synthetic Applicant One") &&
      r.text.includes("Applicant account") &&
      !r.text.includes("one@example.invalid") &&
      r.text.includes("Review first") &&
      r.text.includes("Daily send limit"),
  );
  check("account authed: nav shows sign out", r.text.includes("Sign out"));
  const csrf = r.text.match(/name="csrf_token" value="([0-9a-f]{64})"/)?.[1];
  check("account authed: CSRF token rendered", Boolean(csrf));

  r = await call(env, "/account", { headers: IP(12) });
  check("account unauthed: redirect to /sign-in",
    r.response.status === 302 && r.response.headers.get("location") === "/sign-in");
  r = await call(env, "/saved", { headers: IP(12) });
  check("saved unauthed: redirect to /sign-in", r.response.status === 302);

  // 12. Logout: wrong CSRF rejected; correct CSRF revokes + clears cookie.
  r = await call(env, "/logout", {
    headers: { ...IP(13), Cookie: `hb_session=${cookieValue}` },
    form: { csrf_token: "0".repeat(64) },
  });
  check("logout wrong CSRF: 403, session alive",
    r.response.status === 403 && sessionRow.revoked_at === null);
  r = await call(env, "/logout", {
    headers: { ...IP(13), Cookie: `hb_session=${cookieValue}` },
    form: { csrf_token: csrf },
  });
  check("logout: 303 home, cookie cleared",
    r.response.status === 303 &&
      r.response.headers.get("location") === "/" &&
      (r.response.headers.get("set-cookie") ?? "").includes("Max-Age=0"));
  check("logout: session revoked + audited",
    sessionRow.revoked_at !== null &&
      db.hb2_audit_logs.some((a) => a.action === "logout"));
  r = await call(env, "/account", {
    headers: { ...IP(14), Cookie: `hb_session=${cookieValue}` },
  });
  check("account after logout: redirect to /sign-in", r.response.status === 302);

  // 13. Rate limit: 5 set-password emails per email per hour, 6th
  //     blocked silently with the same generic response.
  await call(env, "/register", {
    headers: IP(20),
    form: {
      full_name: "Rate Limit Tester",
      email: "ratelimit@example.invalid",
      password: PW1, confirm_password: PW1,
      consent_ai_processing: "yes",
    },
  });
  const emailsAtStart = sentEmails.length;
  let lastBody = "";
  for (let i = 0; i < 5; i += 1) {
    r = await call(env, "/forgot-password", {
      headers: IP(21),
      form: { email: "ratelimit@example.invalid" },
    });
    lastBody = r.text;
  }
  check("rate limit: 5 set-password links sent", sentEmails.length === emailsAtStart + 5);
  r = await call(env, "/forgot-password", {
    headers: IP(21),
    form: { email: "ratelimit@example.invalid" },
  });
  check("rate limit: 6th request generic but no email",
    r.response.status === 200 &&
      r.text === lastBody &&
      sentEmails.length === emailsAtStart + 5);

  // 14. Origin check rejects cross-origin POSTs.
  const emailsBeforeOrigin = sentEmails.length;
  r = await call(env, "/forgot-password", {
    headers: { ...IP(30), Origin: "https://evil.example" },
    form: { email: "one@example.invalid" },
  });
  check("origin check: cross-origin POST 403, no email",
    r.response.status === 403 && sentEmails.length === emailsBeforeOrigin);

  // 15. Turnstile enforced when secret + site key configured.
  const tsEnv = {
    ...BASE_ENV,
    TURNSTILE_SECRET: "TEST_TURNSTILE_SECRET",
    TURNSTILE_SITE_KEY: "TEST_SITE_KEY",
  };
  r = await call(tsEnv, "/sign-in", { headers: IP(31) });
  check("turnstile: widget rendered + CSP host allowed, no unsafe-inline",
    r.text.includes("cf-turnstile") &&
      (r.response.headers.get("content-security-policy") ?? "").includes("challenges.cloudflare.com") &&
      !(r.response.headers.get("content-security-policy") ?? "").includes("unsafe-inline"));
  r = await call(tsEnv, "/sign-in", {
    headers: IP(31),
    form: { email: "one@example.invalid" },
  });
  check("turnstile: missing token rejected", r.response.status === 400);
  turnstileShouldPass = false;
  r = await call(tsEnv, "/sign-in", {
    headers: IP(31),
    form: { email: "one@example.invalid", password: PW2, "cf-turnstile-response": "bad" },
  });
  check("turnstile: invalid token rejected", r.response.status === 400);
  turnstileShouldPass = true;
  const emailsBeforeTs = sentEmails.length;
  r = await call(tsEnv, "/sign-in", {
    headers: IP(31),
    form: { email: "one@example.invalid", password: PW2, "cf-turnstile-response": "good" },
  });
  check("turnstile: valid token proceeds to password sign-in",
    r.response.status === 303 && sentEmails.length === emailsBeforeTs);

  // 16. Brevo failure does not change the generic response.
  brevoShouldFail = true;
  r = await call(env, "/forgot-password", {
    headers: IP(40),
    form: { email: "one@example.invalid" },
  });
  check("brevo failure: identical generic response",
    r.response.status === 200 && r.text.replaceAll("one@example.invalid", "E") === genericRegisterBody.replaceAll("ghost@example.invalid", "E"));
  check("brevo failure: audited as set_password_email_failed",
    db.hb2_audit_logs.some((a) => a.action === "set_password_email_failed"));
  brevoShouldFail = false;

  // 17. Audit hygiene: no raw emails anywhere in audit rows; hashes are
  //     64-hex or null.
  const auditJson = JSON.stringify(db.hb2_audit_logs);
  check("audit: no raw email addresses",
    !auditJson.includes("@example.invalid") && !auditJson.includes("one@"));
  check("audit: identifier hashes are 64-hex or null",
    db.hb2_audit_logs.every((a) =>
      [a.actor_id_hash, a.target_id_hash, a.ip_hash].every(
        (h) => h === null || /^[0-9a-f]{64}$/.test(h),
      ),
    ));

  // 18. CSP + no inline handlers + no secrets in pages.
  r = await call(env, "/register", { headers: IP(50) });
  const csp = r.response.headers.get("content-security-policy") ?? "";
  check("csp: strict, no unsafe-inline", csp.includes("script-src 'self'") && !csp.includes("unsafe-inline"));
  check("pages: no inline event handlers",
    !/\son(click|submit|load|error|change|input)=/.test(r.text));
  check("pages: no secret values rendered",
    !r.text.includes("TEST_SUPABASE_SECRET") &&
      !r.text.includes("TEST_BREVO_KEY") &&
      !r.text.includes("TEST_HMAC_KEY"));

  // 19. Health reports the current build stage (updated in Stage 4).
  r = await call(env, "/health", { headers: IP(51) });
  check("health: stage 65", r.text.includes('"stage":66'));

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
