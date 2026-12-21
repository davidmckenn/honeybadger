/**
 * HONEYBADGER Stage 72 release security checks.
 * Run from worker/: node test-stage72-release.mjs
 *
 * These tests use synthetic values and mocked fetch only. They do not contact
 * Cloudflare Turnstile, Supabase, Brevo, applicants, or external organisations.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("./worker.js", import.meta.url), "utf8");
let passed = 0;
async function check(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log("PASS", name);
  } catch (error) {
    console.error("FAIL", name, error?.message ?? error);
    process.exitCode = 1;
  }
}

function turnstileHarness(fetchImpl) {
  const start = source.indexOf("async function turnstileOk");
  const end = source.indexOf("// Email subjects must never carry CR/LF", start);
  assert.ok(start >= 0 && end > start, "turnstileOk helper must exist");
  const helper = source.slice(start, end) +
    "\nglobalThis.__turnstileOk = turnstileOk;";
  const sandbox = {
    URLSearchParams,
    clientIp: () => "192.0.2.10",
    fetch: fetchImpl,
  };
  vm.runInNewContext(helper, sandbox);
  return sandbox.__turnstileOk;
}

await check("release candidate remains Stage 71", () => {
  assert.match(source, /const BUILD_STAGE = 71;/);
});

await check("no Turnstile configuration keeps the optional challenge disabled", async () => {
  let calls = 0;
  const verify = turnstileHarness(async () => { calls += 1; return { json: async () => ({ success: true }) }; });
  assert.equal(await verify({}, {}, { get: () => "synthetic-token" }), true);
  assert.equal(calls, 0);
});

await check("secret without public site key fails closed", async () => {
  let calls = 0;
  const verify = turnstileHarness(async () => { calls += 1; return { json: async () => ({ success: true }) }; });
  assert.equal(await verify({ TURNSTILE_SECRET: "synthetic-secret" }, {}, { get: () => "synthetic-token" }), false);
  assert.equal(calls, 0);
});

await check("site key without secret fails closed", async () => {
  let calls = 0;
  const verify = turnstileHarness(async () => { calls += 1; return { json: async () => ({ success: true }) }; });
  assert.equal(await verify({ TURNSTILE_SITE_KEY: "synthetic-site-key" }, {}, { get: () => "synthetic-token" }), false);
  assert.equal(calls, 0);
});

await check("configured Turnstile requires a submitted challenge token", async () => {
  let calls = 0;
  const verify = turnstileHarness(async () => { calls += 1; return { json: async () => ({ success: true }) }; });
  assert.equal(await verify({ TURNSTILE_SECRET: "synthetic-secret", TURNSTILE_SITE_KEY: "synthetic-site-key" }, {}, null), false);
  assert.equal(calls, 0);
});

await check("valid configured challenge is verified server-side", async () => {
  let request;
  const verify = turnstileHarness(async (url, options) => {
    request = { url, options };
    return { json: async () => ({ success: true }) };
  });
  const ok = await verify(
    { TURNSTILE_SECRET: "synthetic-secret", TURNSTILE_SITE_KEY: "synthetic-site-key" },
    {},
    { get: (name) => name === "cf-turnstile-response" ? "synthetic-token" : null },
  );
  assert.equal(ok, true);
  assert.equal(request.url, "https://challenges.cloudflare.com/turnstile/v0/siteverify");
  const body = String(request.options.body);
  assert.match(body, /secret=synthetic-secret/);
  assert.match(body, /response=synthetic-token/);
  assert.match(body, /remoteip=192.0.2.10/);
});

await check("Turnstile rejection remains rejected", async () => {
  const verify = turnstileHarness(async () => ({ json: async () => ({ success: false }) }));
  assert.equal(await verify(
    { TURNSTILE_SECRET: "synthetic-secret", TURNSTILE_SITE_KEY: "synthetic-site-key" },
    {},
    { get: () => "synthetic-token" },
  ), false);
});

await check("Turnstile network failure fails closed", async () => {
  const verify = turnstileHarness(async () => { throw new Error("synthetic network failure"); });
  assert.equal(await verify(
    { TURNSTILE_SECRET: "synthetic-secret", TURNSTILE_SITE_KEY: "synthetic-site-key" },
    {},
    { get: () => "synthetic-token" },
  ), false);
});

await check("native intake code has no Jotform webhook dependency", () => {
  assert.doesNotMatch(source, /JOTFORM_WEBHOOK_SECRET|jotform/i);
});

await check("sending remains claim-gated and references the server-side claim RPC", () => {
  assert.match(source, /hb2_claim_send_slot/);
  assert.match(source, /global_daily_send_cap/);
});

await check("public opportunity category allowlist remains scholarship-only", () => {
  const block = source.match(/const CATEGORIES = \[([\s\S]*?)\];/)?.[1] ?? "";
  assert.match(block, /value: "scholarship"/);
  assert.doesNotMatch(block, /value: "(?:job|grant|fellowship|internship|training|admission)"/);
});

console.log(`\n${passed}/11 Stage 72 release security checks passed`);
if (passed !== 11) process.exitCode = 1;
