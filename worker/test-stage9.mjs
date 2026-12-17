/**
 * HONEYBADGER HB2 Worker — Stage 9 local test harness (installable PWA).
 *
 * Mocks env bindings and global fetch (PostgREST returns empty lists) and
 * asserts the manifest, service worker cache policy, offline fallback,
 * PWA head tags, install UX hooks, CSP directives and icon files.
 * No network, synthetic data only.
 *
 * Run: node test-stage9.mjs
 */

import { readFileSync } from "node:fs";
import worker from "./worker.js";
import { ensureTestAssets } from "./test-assets.mjs";
ensureTestAssets(); // Stage 50 fresh-clone placeholders if assets absent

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

// Any database read returns an empty list: PWA routes must not need the
// database at all, and public pages render their empty states.
globalThis.fetch = async (input) => {
  const url = String(input && input.url ? input.url : input);
  if (url.startsWith("https://example.supabase.co/")) {
    return new Response("[]", {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }
  throw new Error(`unexpected fetch in stage 9 tests: ${url}`);
};

const results = [];
function check(name, condition, extra = "") {
  results.push({ name, pass: Boolean(condition), extra });
  console.log(`${condition ? "PASS" : "FAIL"}  ${name}${extra ? ` — ${extra}` : ""}`);
}

async function call(path, options = {}) {
  const pending = [];
  const ctx = { waitUntil: (promise) => pending.push(promise) };
  const request = new Request(`https://honeybadger.test${path}`, {
    method: options.method ?? "GET",
    headers: { Origin: "https://honeybadger.test", ...(options.headers ?? {}) },
    redirect: "manual",
  });
  const response = await worker.fetch(request, { ...BASE_ENV }, ctx);
  await Promise.allSettled(pending);
  const text = await response.text();
  return { response, text };
}

function pngDimensions(path) {
  const bytes = readFileSync(new URL(path, import.meta.url));
  const signature = bytes.subarray(0, 8).toString("hex");
  return {
    signature,
    width: bytes.readUInt32BE(16),
    height: bytes.readUInt32BE(20),
    size: bytes.length,
  };
}

// --- Health -----------------------------------------------------------------

let r = await call("/health");
check("health: stage 54", r.text.includes('"stage":54'));

// --- Manifest ---------------------------------------------------------------

r = await call("/manifest.webmanifest");
check("manifest: 200", r.response.status === 200);
check(
  "manifest: content type application/manifest+json",
  (r.response.headers.get("Content-Type") ?? "").startsWith(
    "application/manifest+json",
  ),
);
check(
  "manifest: public cache header",
  (r.response.headers.get("Cache-Control") ?? "").includes("public"),
);
const manifest = JSON.parse(r.text);
check("manifest: name/short_name", manifest.name === "HONEYBADGER" &&
  manifest.short_name === "HONEYBADGER");
check("manifest: description present", typeof manifest.description === "string" &&
  manifest.description.length > 20);
check("manifest: start_url/scope/display",
  manifest.start_url === "/" && manifest.scope === "/" &&
  manifest.display === "standalone");
check("manifest: background/theme colors",
  manifest.background_color === "#faf9f5" &&
  manifest.theme_color === "#b26046");
const iconByPurpose = Object.fromEntries(
  manifest.icons.map((icon) => [`${icon.sizes}:${icon.purpose}`, icon]),
);
check("manifest: 192 any icon",
  iconByPurpose["192x192:any"]?.src === "/assets/icon-192.png");
check("manifest: 512 any icon",
  iconByPurpose["512x512:any"]?.src === "/assets/icon-512.png");
check("manifest: 512 maskable icon",
  iconByPurpose["512x512:maskable"]?.src === "/assets/icon-maskable-512.png");
check("manifest: icons are png type",
  manifest.icons.every((icon) => icon.type === "image/png"));
r = await call("/manifest.webmanifest", { method: "POST" });
check("manifest: POST rejected", r.response.status === 405);

// --- Icons on disk ------------------------------------------------------------

for (const [file, width, height] of [
  ["./assets/icon-192.png", 192, 192],
  ["./assets/icon-512.png", 512, 512],
  ["./assets/icon-maskable-512.png", 512, 512],
  ["./assets/apple-touch-icon.png", 180, 180],
]) {
  const png = pngDimensions(file);
  check(
    `icon ${file}: PNG ${width}x${height}`,
    png.signature === "89504e470d0a1a0a" &&
      png.width === width &&
      png.height === height &&
      png.size > 1000,
    `${png.width}x${png.height}, ${png.size} bytes`,
  );
}

// --- Service worker -----------------------------------------------------------

r = await call("/sw.js");
check("sw: 200 javascript",
  r.response.status === 200 &&
  (r.response.headers.get("Content-Type") ?? "").includes("text/javascript"));
check("sw: no-cache + root scope allowed",
  r.response.headers.get("Cache-Control") === "no-cache" &&
  r.response.headers.get("Service-Worker-Allowed") === "/");
const sw = r.text;
check("sw: versioned cache name", sw.includes('SW_CACHE_VERSION = "hb2-v54-1"') &&
  sw.includes('"honeybadger-static-" + SW_CACHE_VERSION'));
for (const url of [
  "/offline",
  "/assets/app.css",
  "/assets/app.js",
  "/assets/theme.js",
  "/assets/mascot.png",
  "/assets/icon-192.png",
  "/assets/icon-512.png",
  "/assets/icon-maskable-512.png",
  "/assets/apple-touch-icon.png",
  "/favicon.png",
  "/manifest.webmanifest",
]) {
  check(`sw: precaches ${url}`, sw.includes(`"${url}"`));
}
for (const prefix of [
  "/admin",
  "/account",
  "/applications",
  "/documents",
  "/apply",
  "/saved",
  "/settings",
  "/sign-in",
  "/register",
  "/auth",
  "/logout",
]) {
  check(`sw: never caches ${prefix}*`, sw.includes(`"${prefix}"`));
}
check("sw: non-GET bypassed", sw.includes('request.method !== "GET"'));
check("sw: cross-origin bypassed",
  sw.includes("url.origin !== self.location.origin"));
check("sw: Set-Cookie responses never stored",
  sw.includes('response.headers.has("Set-Cookie")'));
check("sw: no-store/private responses never stored",
  sw.includes('"no-store"') && sw.includes('"private"'));
check("sw: assets stale-while-revalidate",
  sw.includes("isStaticAssetPath") && sw.includes("cache.put"));
check("sw: navigations network-first with offline fallback",
  sw.includes('request.mode === "navigate"') &&
  sw.includes('cache.match("/offline")'));
check("sw: navigations never stored (no cache.put on navigate path)",
  sw.indexOf('request.mode === "navigate"') >
    sw.lastIndexOf("cache.put"));
check("sw: skipWaiting + clients.claim + old cache cleanup",
  sw.includes("self.skipWaiting()") &&
  sw.includes("self.clients.claim()") &&
  sw.includes("caches.delete"));
r = await call("/sw.js", { method: "POST" });
check("sw: POST rejected", r.response.status === 405);

// --- Offline page ---------------------------------------------------------------

r = await call("/offline");
check("offline: 200 branded notice",
  r.response.status === 200 && r.text.includes("You are offline") &&
  r.text.includes("HONEYBADGER"));
check("offline: public cache header (precacheable)",
  (r.response.headers.get("Cache-Control") ?? "").includes("public"));
check("offline: no session content",
  !r.text.includes("Signed in as") && !r.text.includes("Admin:"));
r = await call("/offline", { method: "POST" });
check("offline: POST rejected", r.response.status === 405);

// --- Head tags + install UX on pages ---------------------------------------------

for (const path of ["/", "/sign-in", "/admin/sign-in"]) {
  r = await call(path);
  check(`${path}: 200`, r.response.status === 200);
  check(`${path}: manifest link`,
    r.text.includes('<link rel="manifest" href="/manifest.webmanifest">'));
  check(`${path}: theme-color light/dark metas`,
    r.text.includes(
      '<meta name="theme-color" media="(prefers-color-scheme: light)" content="#faf9f5">',
    ) &&
    r.text.includes(
      '<meta name="theme-color" media="(prefers-color-scheme: dark)" content="#181715">',
    ));
  check(`${path}: apple touch icon + capable metas`,
    r.text.includes(
      '<link rel="apple-touch-icon" href="/assets/apple-touch-icon.png">',
    ) &&
    r.text.includes('<meta name="mobile-web-app-capable" content="yes">') &&
    r.text.includes(
      '<meta name="apple-mobile-web-app-capable" content="yes">',
    ) &&
    r.text.includes("apple-mobile-web-app-status-bar-style"));
  check(`${path}: favicon unchanged`,
    r.text.includes('<link rel="icon" href="/favicon.png" type="image/png">'));
  check(`${path}: install button + iOS hint hidden by default`,
    r.text.includes('id="install-app-button"') &&
    r.text.includes('id="ios-install-hint"') &&
    r.text.includes("Add to Home Screen"));
  const csp = r.response.headers.get("Content-Security-Policy") ?? "";
  check(`${path}: CSP worker-src/manifest-src self, no unsafe-inline`,
    csp.includes("worker-src 'self'") &&
    csp.includes("manifest-src 'self'") &&
    csp.includes("script-src 'self'") &&
    csp.includes("style-src 'self'") &&
    !csp.includes("unsafe-inline"));
}

// --- app.js / theme.js PWA behaviour ----------------------------------------------

r = await call("/assets/app.js");
check("app.js: registers service worker at root scope",
  r.text.includes('navigator.serviceWorker.register("/sw.js", { scope: "/" })'));
check("app.js: registration feature-detected + failure silent",
  r.text.includes('"serviceWorker" in navigator') &&
  r.text.includes(".catch("));
check("app.js: beforeinstallprompt captured, button revealed",
  r.text.includes("beforeinstallprompt") &&
  r.text.includes("deferredInstallPrompt") &&
  r.text.includes("promptEvent.prompt()"));
check("app.js: standalone check + session dismissal + appinstalled",
  r.text.includes("(display-mode: standalone)") &&
  r.text.includes("hb-install-dismissed") &&
  r.text.includes("appinstalled"));
check("app.js: iOS Safari hint gating",
  r.text.includes("iphone|ipad|ipod") && r.text.includes("ios-install-hint"));
check("app.js: theme-color metas follow resolved theme",
  r.text.includes('meta[name="theme-color"]'));

r = await call("/assets/theme.js");
check("theme.js: theme-color metas follow resolved theme pre-paint",
  r.text.includes('meta[name="theme-color"]'));

r = await call("/assets/app.css");
check("app.css: install button/hint styles, 44px targets",
  r.text.includes(".install-button") &&
  r.text.includes(".ios-install-hint") &&
  r.text.includes("min-height: 44px"));

// --- Summary -----------------------------------------------------------------------

const failed = results.filter((result) => !result.pass);
console.log(
  `\n${results.length - failed.length}/${results.length} checks passed`,
);
if (failed.length) {
  console.log("Failed:", failed.map((result) => result.name).join("; "));
  process.exit(1);
}
