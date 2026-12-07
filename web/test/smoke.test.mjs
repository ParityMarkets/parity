// Builds the site (unless SMOKE_SKIP_BUILD=1), serves it against the stub engine and checks the real HTML of every
// page: section ids, chrome, no em dashes, no forbidden words, the OG card, hostile paths and page weight.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { startStub } from "./stub-engine.mjs";
import { reSub, reWhole, reSplit } from "../../scripts/forbidden.mjs";

const WEB = join(dirname(fileURLToPath(import.meta.url)), "..");
const PORT = 3190 + Math.floor(Math.random() * 300);
const BASE_URL = `http://127.0.0.1:${PORT}`;
let stub;
let site;

async function waitFor(url, ms = 60_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try {
      const r = await fetch(url);
      if (r.status < 500) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error("site did not start");
}

before(async () => {
  stub = await startStub(0);
  if (process.env.SMOKE_SKIP_BUILD !== "1") execFileSync("npx", ["next", "build"], { cwd: WEB, stdio: "ignore", env: { ...process.env, ENGINE_URL: `http://127.0.0.1:${stub.port}` } });
  site = spawn("npx", ["next", "start", "-p", String(PORT)], { cwd: WEB, env: { ...process.env, ENGINE_URL: `http://127.0.0.1:${stub.port}` }, stdio: "ignore", detached: true });
  await waitFor(BASE_URL + "/");
});

after(() => {
  // the whole process group: npx and the next server it started
  try {
    if (site?.pid) process.kill(-site.pid, "SIGTERM");
  } catch {}
  stub?.server.close();
});

const get = async (p) => {
  const r = await fetch(BASE_URL + p, { redirect: "manual" });
  return { status: r.status, html: await r.text(), type: r.headers.get("content-type") || "" };
};
const text = (html) => html.replace(/<script[\s\S]*?<\/script>/g, " ").replace(/<style[\s\S]*?<\/style>/g, " ").replace(/<[^>]+>/g, " ");

const PAGES = ["/", "/app", "/pools", "/pools/0x" + "ab".repeat(32), "/vote", "/tape", "/practice", "/portfolio", "/lp", "/status", "/docs", "/docs/fee", "/docs/clock", "/docs/contracts", "/docs/sdk", "/docs/mcp", "/docs/api", "/legal/terms", "/legal/privacy", "/legal/risk", "/legal/regions"];

test("every homepage section the nav points at exists", async () => {
  const { html } = await get("/");
  for (const id of ["hero", "problem", "fee", "tokens", "vote", "lps", "builders", "faq", "final"]) assert.match(html, new RegExp(`id="${id}"`), `missing #${id}`);
  for (const href of ["#problem", "#fee", "#tokens", "#vote", "#lps", "#builders", "#faq"]) assert.ok(html.includes(`href="${href}"`), `nav lacks ${href}`);
});

test("every page renders with the chrome, no em dashes and no forbidden words", async () => {
  for (const p of PAGES) {
    const { status, html } = await get(p);
    assert.equal(status, 200, `${p} status ${status}`);
    assert.ok(html.includes('class="hdr'), `${p} has no header`);
    assert.ok(html.includes("<footer"), `${p} has no footer`);
    assert.ok(html.includes('aria-label="GitHub"') && html.includes('aria-label="X"'), `${p} lacks social icons`);
    assert.ok(html.includes("Launch app"), `${p} lacks the app button`);
    assert.ok(html.includes('id="theme"'), `${p} lacks the theme toggle`);
    const t = text(html);
    assert.ok(!t.includes("—"), `${p} has an em dash`);
    const m = t.match(reSub) || t.match(reWhole);
    assert.equal(m, null, `${p} contains a forbidden word: ${m && m[0]}`);
    assert.ok(!reSplit.test(t), `${p} shows the fee split`);
    for (const w of [/\bdemo\b/i, /\bsample\b/i, /\bexample\b/i, /\billustration\b/i, /coming soon/i, /lorem/i]) assert.ok(!w.test(t), `${p} says ${w}`);
  }
});

test("the OG card is a 1200x630 PNG and the icons exist", async () => {
  const r = await fetch(BASE_URL + "/og.png");
  assert.equal(r.status, 200);
  const b = Buffer.from(await r.arrayBuffer());
  assert.equal(b.subarray(1, 4).toString(), "PNG");
  assert.equal(b.readUInt32BE(16), 1200);
  assert.equal(b.readUInt32BE(20), 630);
  for (const f of ["/favicon.ico", "/icon.svg", "/apple-touch-icon.png", "/manifest.webmanifest", "/icon-192.png", "/icon-512.png"]) assert.equal((await fetch(BASE_URL + f)).status, 200, f);
  const { html } = await get("/");
  assert.match(html, /property="og:image"[^>]*og\.png/);
});

test("hostile and unknown paths are 404", async () => {
  for (const p of ["/../../etc/passwd", "/.env", "/wp-admin", "/api/engine/admin", "/api/engine/../../x", "/api/engine/pools/1;drop", "/pools/0x123", "/nope"]) {
    const { status } = await get(p);
    assert.ok(status === 404 || status === 400, `${p} answered ${status}`);
  }
});

test("pages are light enough for a phone", async () => {
  for (const p of ["/", "/pools", "/app"]) {
    const { html } = await get(p);
    assert.ok(html.length < 450_000, `${p} is ${html.length} bytes`);
  }
});

test("the engine proxy passes only read-only paths", async () => {
  const ok = await fetch(BASE_URL + "/api/engine/state");
  assert.equal(ok.status, 200);
  const j = await ok.json();
  assert.equal(j.pools.length, 1);
  assert.equal((await fetch(BASE_URL + "/api/engine/state", { method: "POST" })).status, 405);
});

test("the phone menu and theme pre-paint script are present", async () => {
  const { html } = await get("/pools");
  assert.ok(html.includes('aria-label="Menu"'));
  assert.ok(html.includes("parity-theme"));
  assert.ok(html.includes('name="viewport"'));
  const css = readFileSync(join(WEB, "app", "globals.css"), "utf8");
  assert.ok(css.includes('[data-theme="dark"]'));
  assert.ok(css.includes("@media (max-width:600px)"));
});
