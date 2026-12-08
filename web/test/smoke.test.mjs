// Builds the site (unless SMOKE_SKIP_BUILD=1), serves it against the stub engine and checks the real HTML of every
// page: section ids, chrome, no em dashes, no forbidden words, the OG card, hostile paths and page weight.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { startStub, setKeptMode } from "./stub-engine.mjs";
import { reSub, reWhole, reSplit } from "../../scripts/forbidden.mjs";

const WEB = join(dirname(fileURLToPath(import.meta.url)), "..");
const PORT = 3190 + Math.floor(Math.random() * 300);
const SITE_URL = `http://127.0.0.1:${PORT}`;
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
  await waitFor(SITE_URL + "/");
});

after(() => {
  // the whole process group: npx and the next server it started
  try {
    if (site?.pid) process.kill(-site.pid, "SIGTERM");
  } catch {}
  stub?.server.close();
});

const get = async (p) => {
  const r = await fetch(SITE_URL + p, { redirect: "manual" });
  return { status: r.status, html: await r.text(), type: r.headers.get("content-type") || "" };
};
const text = (html) => html.replace(/<script[\s\S]*?<\/script>/g, " ").replace(/<style[\s\S]*?<\/style>/g, " ").replace(/<[^>]+>/g, " ");

const POOL = "/pools/0x" + "ab".repeat(32);
const PAGES = ["/", "/app", "/pools", POOL, POOL + "/gaps", POOL + "/gaps/2026-12-11", "/vote", "/tape", "/practice", "/portfolio", "/lp", "/status", "/docs", "/docs/fee", "/docs/clock", "/docs/contracts", "/docs/sdk", "/docs/mcp", "/docs/api", "/legal/terms", "/legal/privacy", "/legal/risk", "/legal/regions"];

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
  const r = await fetch(SITE_URL + "/og.png");
  assert.equal(r.status, 200);
  const b = Buffer.from(await r.arrayBuffer());
  assert.equal(b.subarray(1, 4).toString(), "PNG");
  assert.equal(b.readUInt32BE(16), 1200);
  assert.equal(b.readUInt32BE(20), 630);
  for (const f of ["/favicon.ico", "/icon.svg", "/apple-touch-icon.png", "/manifest.webmanifest", "/icon-192.png", "/icon-512.png"]) assert.equal((await fetch(SITE_URL + f)).status, 200, f);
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
  const ok = await fetch(SITE_URL + "/api/engine/state");
  assert.equal(ok.status, 200);
  const j = await ok.json();
  assert.equal(j.pools.length, 1);
  assert.equal((await fetch(SITE_URL + "/api/engine/state", { method: "POST" })).status, 405);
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

// what a reader sees: the text of the page, React's separators gone, whitespace folded
const seen = (html) => text(html.replace(/<!-- -->/g, "")).replace(/&#x27;|&apos;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");
const BROKEN = /\bNaN\b|undefined|\bnull\b|Infinity|placeholder|\bmock\b|coming soon|\bsample\b|\bdemo\b/i;
const KEPT_PAGES = ["/", "/pools", POOL, POOL + "/gaps", POOL + "/gaps/2026-12-11", "/tape"];

test("kept for LPs and the gap replay show the engine's numbers", async () => {
  setKeptMode("counted");
  const pages = Object.fromEntries(await Promise.all(KEPT_PAGES.map(async (p) => [p, await get(p)])));
  for (const [p, r] of Object.entries(pages)) {
    assert.equal(r.status, 200, p);
    const m = seen(r.html).match(BROKEN);
    assert.equal(m, null, `${p} shows ${m && m[0]}`);
  }
  const t = (p) => seen(pages[p].html);
  assert.match(t("/"), /Kept for liquidity providers 5\.32 USDG Gap fees and guards paid to liquidity providers by 4 swaps/);
  assert.match(t("/"), /since 11 Dec 2026, 80\.4% of all LP fees/);
  assert.match(t("/pools"), /Kept for LPs/);
  assert.match(t("/pools"), /5\.32 USDG/);
  assert.match(t(POOL), /Kept for liquidity providers Since 11 Dec 2026/);
  assert.match(t(POOL), /Stale-price swaps 4/);
  assert.match(t(POOL), /Largest one 2\.70 USDG Sell of 10 NVDA, Sat 12 Dec, 12:00/);
  assert.match(t(POOL), /Last closure Weekend, 11 Dec 5\.22 USDG kept/);
  assert.ok(pages[POOL].html.includes(`href="${POOL}/gaps/2026-12-11"`), "the pool page links to its last closure");
  assert.match(t(POOL + "/gaps"), /Weekend, 11 Dec Fri 11 Dec, 16:00 2d 17h 2 5\.22 USDG -0\.95% 1\.73% 30m/);
  assert.match(t(POOL + "/gaps"), /In progress|Being written/);
  const r = t(POOL + "/gaps/2026-12-11");
  assert.match(r, /Weekend, 11 Dec/);
  assert.match(r, /From the close on Friday 11 December at 16:00 to the open on Monday 14 December at 09:30, New York time\./);
  assert.match(r, /Kept for LPs 5\.22 USDG 3 swaps paid a gap fee or a guard/);
  assert.match(r, /Pool drift while closed -0\.95%/);
  assert.match(r, /Back within the band 30m at 10:00, after 1 swap/);
  assert.match(r, /The close .*Sell 10 NVDA for 1,295\.00 USDG .*The open .*Buy 7\.6 NVDA .*Back within the band/);
  assert.ok(pages["/tape"].html.includes(`href="${POOL}/gaps/2026-12-11"`), "the rate tape links to the last closure");
});

test("before anything is counted every place says what will be", async () => {
  setKeptMode("empty");
  try {
    for (const p of KEPT_PAGES) {
      const r = await get(p);
      assert.equal(r.status, 200, p);
      const m = seen(r.html).match(BROKEN);
      assert.equal(m, null, `${p} shows ${m && m[0]}`);
      assert.ok(!/5\.32|5\.22/.test(seen(r.html)), `${p} still shows counted figures`);
    }
    assert.match(seen((await get("/")).html), /Kept for liquidity providers Counted from the first stale-price swap\./);
    assert.match(seen((await get("/pools")).html), /Not yet/);
    const poolPage = (await get(POOL)).html;
    assert.match(seen(poolPage), /Counted from the first stale-price swap When this pool trades outside regular hours/);
    assert.ok(poolPage.includes(`href="${POOL}/gaps"`), "the pool page links to its closures before the first one");
    assert.match(seen((await get(POOL + "/gaps")).html), /The first replay comes after the first closure/);
    assert.match(seen((await get(POOL + "/gaps/2026-12-11")).html), /This replay is written after the open/);
    assert.match(seen((await get("/tape")).html), /None yet/);
  } finally {
    setKeptMode("counted");
  }
});

test("a replay of a day the market did not close from is a 404", async () => {
  for (const p of [POOL + "/gaps/2026-12-12", POOL + "/gaps/latest", "/pools/0x" + "cd".repeat(32) + "/gaps", "/api/engine/pools/0x" + "ab".repeat(32) + "/gaps/x"]) {
    const { status } = await get(p);
    assert.equal(status, 404, `${p} answered ${status}`);
  }
  const ok = await fetch(SITE_URL + "/api/engine/pools/0x" + "ab".repeat(32) + "/gaps/2026-12-11");
  assert.equal(ok.status, 200);
  assert.equal((await ok.json()).replay.keptUsdg, "5.224");
  assert.equal((await fetch(SITE_URL + "/api/engine/kept?range=week")).status, 200);
});
