// Builds the site (unless SMOKE_SKIP_BUILD=1), serves it against the stub engine and checks the real HTML of every
// page: section ids, chrome, no em dashes, the OG card, hostile paths and page weight.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { startStub, setKeptMode, RECEIPT_TX } from "./stub-engine.mjs";
import { existsSync } from "node:fs";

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
const PAGES = ["/", "/app", "/route", "/board", "/pools", POOL, POOL + "/gaps", POOL + "/gaps/2026-12-11", "/vote", "/tape", "/practice", "/portfolio", "/lp", "/status", "/docs", "/docs/fee", "/docs/clock", "/docs/contracts", "/docs/sdk", "/docs/mcp", "/docs/api", "/legal/terms", "/legal/privacy", "/legal/risk", "/legal/regions"];
// each homepage section and the page that tells it in full: [route, homepage section id, words of its page head]
const SITE_PAGES = [
  ["/problem", "problem", "The token trades all week"],
  ["/fee", "fee", "The fee that knows what hour it is"],
  ["/tokens", "tokens", "If it is not the real stock token"],
  ["/lock-and-vote", "vote", "Lock for a week or a year"],
  ["/liquidity", "lps", "Leave it overnight"],
  ["/builders", "builders", "Built to be read by people and by agents"],
  ["/faq", "faq", "Asked before the bell"],
];
PAGES.push(...SITE_PAGES.map(([p]) => p));
PAGES.push("/roadmap");
PAGES.push("/receipt/" + RECEIPT_TX);
const block = (html, open) => {
  const a = html.indexOf(open);
  assert.ok(a >= 0, `no ${open}`);
  return html.slice(a, html.indexOf(open.startsWith("<nav") ? "</nav>" : "</div>", a));
};
const hrefs = (part) => [...part.matchAll(/<a [^>]*href="([^"]+)"/g)].map((m) => m[1]);

test("the homepage keeps every section, and each one links to its full page", async () => {
  const { html } = await get("/");
  for (const id of ["hero", "problem", "fee", "tokens", "vote", "lps", "builders", "faq", "final"]) assert.match(html, new RegExp(`id="${id}"`), `missing #${id}`);
  const more = [...html.matchAll(/<div class="more"[^>]*>[\s\S]*?<a class="btn-t" href="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(more, SITE_PAGES.map(([p]) => p), "one full-page link per section, in page order");
  // the sections themselves are all still there: the figure, the simulator, the ledger, the calculator, the cards,
  // the builders panel and the questions
  for (const piece of ['class="fig', 'id="sim"', 'class="sched states"', 'class="ledger"', 'id="weeks"', 'class="cards"', 'class="build"', 'class="faq-list"', 'class="kept-line"']) assert.ok(html.includes(piece), `the homepage lost ${piece}`);
  assert.equal((html.match(/<details/g) || []).length, 8, "the homepage shows its eight questions");
  assert.ok(text(html).length > 9000, "the homepage got shorter");
});

test("the header links point to the pages, and the open page is marked", async () => {
  const routes = SITE_PAGES.map(([p]) => p);
  for (const p of ["/", ...routes]) {
    const { html } = await get(p);
    const nav = block(html, '<nav class="nav"');
    assert.deepEqual(hrefs(nav), [...routes, "/roadmap"], `${p}: the header nav, then the roadmap`);
    const menu = block(html, '<div class="mnav"');
    assert.deepEqual(hrefs(menu).filter((h) => routes.includes(h)), routes, `${p}: the phone menu`);
    assert.ok(!/href="#/.test(nav) && !/href="\/#/.test(nav), `${p}: the header still links to an anchor`);
    const on = [...nav.matchAll(/<a [^>]*>/g)].map((m) => m[0]).filter((a) => a.includes('aria-current="page"'));
    if (p === "/") assert.equal(on.length, 0, "no page is marked on the homepage");
    else {
      assert.equal(on.length, 1, `${p}: one page is marked`);
      assert.ok(on[0].includes(`href="${p}"`) && on[0].includes('class="on"'), `${p}: the marked link is its own`);
      assert.ok(new RegExp(`<a [^>]*class="on"[^>]*href="${p}"|<a [^>]*href="${p}"[^>]*class="on"`).test(menu), `${p}: marked in the phone menu`);
    }
  }
  // the app keeps its own sections in the header
  const app = block((await get("/pools")).html, '<nav class="nav"');
  assert.deepEqual(hrefs(app), ["/app", "/route", "/board", "/pools", "/vote", "/tape", "/practice", "/portfolio", "/docs"]);
});

test("every site page has its own head, share card, links onward, closing call and footer entry", async () => {
  const titles = new Set();
  const descriptions = new Set();
  const home = (await get("/")).html;
  for (const [p, , head] of SITE_PAGES) {
    const { status, html } = await get(p);
    assert.equal(status, 200, p);
    const title = html.match(/<title>([^<]*)<\/title>/)?.[1] ?? "";
    assert.match(title, / \| Parity$/, `${p} title: ${title}`);
    titles.add(title);
    const d = html.match(/<meta name="description" content="([^"]*)"/)?.[1] ?? "";
    assert.ok(d.length > 80 && d.length < 320, `${p} description is ${d.length} characters`);
    descriptions.add(d);
    assert.match(html, /property="og:image"[^>]*og\.png/, `${p} share card`);
    assert.match(html, /name="twitter:image"[^>]*og\.png/, `${p} X card`);
    assert.match(html, new RegExp(`rel="canonical" href="[^"]*${p}"`), `${p} canonical`);
    const t = seen(html);
    assert.ok(t.includes(head), `${p} page head`);
    assert.equal((html.match(/<h1/g) || []).length, 1, `${p} has one h1`);
    const onward = hrefs(block(html, '<nav class="onward"'));
    assert.equal(onward.length, 3, `${p} links onward`);
    assert.ok(!onward.includes(p), `${p} links onward to itself`);
    const end = html.slice(html.indexOf('<section class="final"'), html.indexOf("<footer"));
    assert.ok(end.includes('href="/app"') && end.includes("Launch app") && end.includes('href="/practice"') && end.includes("Try practice mode"), `${p} closing call`);
    const footer = home.slice(home.indexOf("<footer"));
    assert.ok(footer.includes(`href="${p}"`), `the footer lacks ${p}`);
    const m = t.match(BROKEN);
    assert.equal(m, null, `${p} shows ${m && m[0]}`);
    assert.ok(html.length < 450_000, `${p} is ${html.length} bytes`);
  }
  assert.equal(titles.size, SITE_PAGES.length, "every title is its own");
  assert.equal(descriptions.size, SITE_PAGES.length, "every description is its own");
});

test("the site pages carry the hook's own numbers and lead into the app", async () => {
  const page = async (p) => { const r = await get(p); return { html: r.html, t: seen(r.html) }; };
  const fee = await page("/fee");
  for (const w of ["Pre-market", "After hours", "Overnight", "Closed", "Holiday", "The gap", "Earnings", "0.05%", "0.10%", "0.15%", "0.10% to 0.75%", "105.00 USDG", "84.00 USDG", "21.00 USDG"]) assert.ok(fee.t.includes(w), `/fee lacks ${w}`);
  assert.ok(fee.html.includes('id="sim"') && fee.html.includes('id="week"') && fee.t.includes("Swap size, USDG"), "/fee has the expanded simulator and the week chart");
  const problem = await page("/problem");
  for (const w of ["168", "32.5", "120", "48", "0.58%", "0.75%", "145.00", "45.00"]) assert.ok(problem.t.includes(w), `/problem lacks ${w}`);
  const tokens = await page("/tokens");
  for (const a of ["0xd0601ce157db5bdc3162bbac2a2c8af5320d9eec", "0x117cc2133c37b721f49de2a7a74833232b3b4c0c", "0x5fc5360d0400a0fd4f2af552add042d716f1d168"]) assert.ok(tokens.t.includes(a), `/tokens lacks ${a}`);
  const vote = await page("/lock-and-vote");
  for (const w of ["1 to 52", "Thursday", "20%", "80%", "up to 4 ahead", "supply falls"]) assert.ok(vote.t.includes(w), `/lock-and-vote lacks ${w}`);
  assert.ok(vote.html.includes('href="/vote"') && vote.html.includes('id="weeks"'), "/lock-and-vote has the calculator and leads into /vote");
  const lp = await page("/liquidity");
  for (const w of ["Gap fee", "Clock guard", "Sandwich guard", "Anti-snipe", "Managed vaults", "Kept for liquidity providers 5.32 USDG", "Weekend, 11 Dec"]) assert.ok(lp.t.includes(w), `/liquidity lacks ${w}`);
  assert.ok(lp.html.includes('href="/lp"') && lp.html.includes(`href="${POOL}/gaps/2026-12-11"`) && lp.html.includes(`href="${POOL}/gaps"`), "/liquidity leads into /lp and the real replays");
  const build = await page("/builders");
  for (const w of ["parity-sdk", "market_clock", "GET /api/state", "EventSource"]) assert.ok(build.t.includes(w), `/builders lacks ${w}`);
  for (const h of ["/docs/sdk", "/docs/mcp", "/docs/api", "/tape"]) assert.ok(build.html.includes(`href="${h}"`), `/builders lacks ${h}`);
  const faq = await page("/faq");
  const questions = (faq.html.match(/<details/g) || []).length;
  assert.ok(questions >= 30, `/faq has ${questions} questions`);
  assert.ok(faq.t.includes(`${questions} questions, sorted by topic`), "/faq counts its own questions");
  for (const id of ["basics", "fee", "tokens", "liquidity", "vote", "control", "builders"]) assert.ok(faq.html.includes(`id="${id}"`) && faq.html.includes(`href="#${id}"`), `/faq lacks the ${id} topic`);
  for (const q of (await get("/")).html.matchAll(/<summary>([^<]+)</g)) assert.ok(faq.html.includes(`<summary>${q[1]}<`), `/faq lacks the homepage question ${q[1]}`);
});

// An optional word list kept outside the repository; skipped when it is not there.
const WORDS = join(dirname(fileURLToPath(import.meta.url)), "../../.private/words.mjs");
const words = existsSync(WORDS) ? await import(WORDS) : null;

test("every page renders with the chrome and no em dashes", async () => {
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
    if (words) {
      const m = t.match(words.reSub) || t.match(words.reWhole);
      assert.equal(m, null, `${p}: ${m && m[0]}`);
      assert.ok(!words.reSplit.test(t), `${p}: split`);
    }
    for (const w of [/\bdemo\b/i, /\bsample\b/i, /\bexample\b/i, /\billustration\b/i, /coming soon/i, /lorem/i]) assert.ok(!w.test(t), `${p} says ${w}`);
  }
});

test("the uptime history passes through the site", async () => {
  const r = await fetch(SITE_URL + "/api/engine/uptime");
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.equal(j.rows[0].kind, "engine");
  assert.equal(j.rows[0].slots.length, 96);
});

test("the roadmap shows ten phases of four steps, linked from the header and the footer", async () => {
  const { status, html } = await get("/roadmap");
  assert.equal(status, 200);
  assert.equal((html.match(/class="rm-phase(?: live)?"/g) || []).length, 10, "ten phases");
  assert.equal((html.match(/<ol class="rm-steps">([\s\S]*?)<\/ol>/g) || []).map((o) => (o.match(/<li/g) || []).length).join(","), Array(10).fill(4).join(","), "four steps each");
  assert.ok(block(html, '<nav class="nav"').includes('href="/roadmap"'), "the header links the roadmap");
  assert.ok((await get("/")).html.slice((await get("/")).html.indexOf("<footer")).includes('href="/roadmap"'), "the footer links the roadmap");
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

test("the swap screen carries the swap guard: seven checks, the shield switch and what happens before the wallet opens", async () => {
  const { html } = await get("/app");
  const t = text(html).replace(/\s+/g, " ");
  assert.match(t, /Before you sign/);
  assert.match(t, /Swap guard/);
  const list = html.slice(html.indexOf('<ul class="g-list'), html.indexOf("</ul>", html.indexOf('<ul class="g-list')));
  assert.ok(list.includes('aria-label="Swap guard checks"') && list.includes('data-guard="idle"'), "the check list waits for a quote");
  assert.deepEqual([...list.matchAll(/data-check="([a-z]+)"/g)].map((m) => m[1]), ["market", "feed", "sequencer", "gap", "impact", "funds", "fee"]);
  for (const label of ["Market", "Price feed", "Sequencer", "Real price and pool price", "Price impact", "Balance and approval", "Fee"]) assert.ok(list.includes(`<b>${label}</b>`), `the check list lacks ${label}`);
  assert.match(t, /seven checks, a run of the exact transaction from your address, and a shield against the 3% fault fee/);
  const shield = html.slice(html.indexOf('aria-label="Fault fee shield"'));
  assert.match(shield.slice(0, 300), /aria-pressed="true"[^>]*>On</, "the shield is on by default");
  assert.match(shield.slice(0, 300), /aria-pressed="false"[^>]*>Off</);
});

test("a swap's receipt renders from the engine's record, on a link of its own", async () => {
  const { status, html } = await get("/receipt/" + RECEIPT_TX);
  assert.equal(status, 200);
  const t = text(html).replace(/\s+/g, " ");
  assert.equal((html.match(/<h1/g) || []).length, 1);
  assert.match(t, /Receipt USDG for NVDA/);
  assert.ok(t.includes(RECEIPT_TX), "the hash is on the page");
  assert.match(t, /Parity receipt 2026-12-11 22:30:00 UTC/);
  assert.match(t, /Paid 500 USDG/);
  assert.match(t, /Received 3\.851725 NVDA/);
  assert.match(t, /Fee charged 0\.15% = 0\.05% low \+ 0\.10% guard/);
  assert.match(t, /To liquidity providers 0\.6 USDG/);
  assert.match(t, /To voters 0\.00115586 NVDA/);
  assert.match(t, /Execution price 129\.81 USDG/);
  assert.match(t, /Real price at that block 128\.11 USDG/);
  assert.match(t, /Execution against real 1\.32% above the real price/);
  assert.match(t, /Pool gap before the swap 0\.85%/);
  assert.match(t, /Pool gap after the swap 0\.91%/);
  assert.match(t, /Session After hours/);
  assert.match(t, /Block 136,504,132/);
  assert.match(t, /Trader 0x3708\.\.\.c85a/);
  assert.ok(html.includes(`href="https://robinhoodchain.blockscout.com/tx/${RECEIPT_TX}"`), "the receipt links to the explorer");
  assert.match(t, /Every figure comes from block 136,504,132 on Robinhood Chain/);
  // a hash in capitals is the same receipt
  assert.match(text((await get("/receipt/0x" + "7A".repeat(32))).html), /Paid/);
  // a transaction the engine does not hold is read from the block by the page itself, and says so meanwhile
  const other = await get("/receipt/0x" + "5c".repeat(32));
  assert.equal(other.status, 200);
  assert.match(text(other.html), /Reading the swap from its block/);
  // anything that is not a transaction hash is a 404
  for (const bad of ["/receipt/0x12", "/receipt/nope", "/receipt/0x" + "zz".repeat(32), "/receipt"]) assert.equal((await get(bad)).status, 404, bad);
});

test("the receipt passes through the engine proxy, and the docs name the guard", async () => {
  const r = await fetch(SITE_URL + "/api/engine/receipt/" + RECEIPT_TX);
  assert.equal(r.status, 200);
  assert.equal((await r.json()).receipt.amountIn, "500");
  assert.deepEqual(await (await fetch(SITE_URL + "/api/engine/receipt/0x" + "5c".repeat(32))).json(), { receipt: null });
  assert.equal((await fetch(SITE_URL + "/api/engine/receipt/0x12")).status, 404);
  assert.equal((await fetch(SITE_URL + "/api/engine/receipt/" + RECEIPT_TX + "/x")).status, 404);
  const api = text((await get("/docs/api")).html);
  assert.match(api, /GET \/api\/receipt\/:tx/);
  const mcp = text((await get("/docs/mcp")).html);
  assert.match(mcp, /swap_guard/);
  const sdk = text((await get("/docs/sdk")).html);
  assert.match(sdk, /parity\.guard\(quote, \{ trader, slippageBps: 50 \}\)/);
  assert.match(sdk, /parity\.receipt\(hash\)/);
  assert.match(sdk, /a swap signed at the normal fee reverts if the fault fee starts before it lands/);
});

test("the price board and the router are in the app's nav, the footer and the engine proxy", async () => {
  for (const p of ["/route", "/board"]) {
    const { html } = await get(p);
    const nav = block(html, '<nav class="nav"');
    assert.ok(new RegExp(`<a [^>]*class="on"[^>]*href="${p}"|<a [^>]*href="${p}"[^>]*class="on"`).test(nav), `${p} is marked in the nav`);
    assert.ok(html.slice(html.indexOf("<footer")).includes(`href="${p}"`), `the footer lacks ${p}`);
    assert.equal((html.match(/<h1/g) || []).length, 1, `${p} has one h1`);
    assert.ok(!/chainl[i]nk/i.test(seen(html)), `${p} names the feed provider`);
  }
  const b = await (await fetch(SITE_URL + "/api/engine/board")).json();
  assert.equal(b.rows[0].symbol, "NVDA");
  assert.equal((await fetch(SITE_URL + "/api/engine/venues?stock=NVDA")).status, 200);
  const r = await (await fetch(SITE_URL + "/api/engine/route?side=buy&stock=NVDA&amount=1000")).json();
  assert.equal(r.pick.via, "kyberswap");
  // the board leads into the router
  const board = (await get("/board")).html;
  assert.ok(board.slice(board.indexOf("<main"), board.indexOf("</main>")).includes('href="/route"'));
});

test("phase 01 is live on the roadmap, and the docs show the router without promising an unpublished release", async () => {
  const rm = seen((await get("/roadmap")).html);
  assert.match(rm, /Live since 13 December 2026/);
  assert.match(rm, /Open the router/);
  assert.equal((rm.match(/Live since/g) || []).length, 1, "only phase 01 is live");
  const api = seen((await get("/docs/api")).html);
  assert.match(api, /GET \/api\/route\?side=buy&stock=NVDA&with=USDG&amount=1000/);
  for (const p of ["/docs/sdk", "/docs/mcp", "/builders"]) {
    const t = seen((await get(p)).html);
    assert.ok(!/0\.4\.0|@0\.\d/.test(t), `${p} names a version`);
  }
  const route = seen((await get("/route")).html);
  assert.match(route, /Every venue, against the real price\./);
  assert.ok(!/chainl[i]nk|90%|split of the fee/i.test(route));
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
