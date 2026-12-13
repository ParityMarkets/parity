// Real headless Chrome against the built site and the stub engine: every page on a phone and a desktop, light and
// dark. Fails on any console error, uncaught exception or sideways scroll. Skips when Chrome is not installed.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { startStub, setKeptMode, RECEIPT_TX } from "./stub-engine.mjs";
import { hasChrome, launch } from "./cdp.mjs";

const WEB = join(dirname(fileURLToPath(import.meta.url)), "..");
const PORT = 3500 + Math.floor(Math.random() * 300);
const URL0 = `http://127.0.0.1:${PORT}`;
const skip = !hasChrome();
let stub, site, chrome;

const POOL = "/pools/0x" + "ab".repeat(32);
export const PAGES = ["/", "/app", "/route", "/board", "/pools", POOL, POOL + "/gaps", POOL + "/gaps/2026-12-11", "/vote", "/tape", "/practice", "/portfolio", "/lp", "/status", "/docs", "/docs/fee", "/docs/api", "/legal/terms", "/nope"];
// each homepage section told in full on a page of its own
const SITE_PAGES = ["/problem", "/fee", "/tokens", "/lock-and-vote", "/liquidity", "/builders", "/faq"];
const PHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

before(async () => {
  if (skip) return;
  stub = await startStub(0);
  const env = { ...process.env, ENGINE_URL: `http://127.0.0.1:${stub.port}` };
  // BROWSER_DEV=1 runs the dev server instead: production builds hide hydration warnings, dev reports them
  const dev = process.env.BROWSER_DEV === "1";
  if (!dev && (!existsSync(join(WEB, ".next", "BUILD_ID")) || process.env.BROWSER_BUILD === "1")) execFileSync("npx", ["next", "build"], { cwd: WEB, stdio: "ignore", env });
  site = spawn("npx", ["next", dev ? "dev" : "start", "-p", String(PORT)], { cwd: WEB, env, stdio: "ignore", detached: true });
  for (let i = 0; i < 200; i++) {
    try { if ((await fetch(URL0 + "/")).status < 500) break; } catch {}
    await new Promise((r) => setTimeout(r, 300));
  }
  chrome = await launch();
});

after(async () => {
  await chrome?.close();
  try { if (site?.pid) process.kill(-site.pid, "SIGTERM"); } catch {}
  stub?.server.close();
});

async function visit(path, { phone, dark, probe, width = 390 }) {
  const page = await chrome.page();
  const problems = [];
  const off = chrome.on((m) => {
    if (m.sessionId !== page.sessionId) return;
    if (m.method === "Runtime.exceptionThrown") problems.push("exception: " + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text));
    if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") problems.push("console: " + m.params.args.map((a) => a.value ?? a.description).join(" "));
    if (m.method === "Log.entryAdded" && m.params.entry.level === "error" && !/status of 404|_next\/hmr/.test(m.params.entry.text)) problems.push("log: " + m.params.entry.text + " " + (m.params.entry.url || ""));
  });
  await page.send("Emulation.setDeviceMetricsOverride", phone ? { width, height: 844, deviceScaleFactor: 3, mobile: true } : { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  if (phone) {
    await page.send("Emulation.setUserAgentOverride", { userAgent: PHONE_UA });
    await page.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  }
  await page.send("Page.addScriptToEvaluateOnNewDocument", { source: `try{localStorage.setItem('parity-theme','${dark ? "dark" : "light"}')}catch(e){}` });
  const loaded = new Promise((r) => { const o = chrome.on((m) => { if (m.sessionId === page.sessionId && m.method === "Page.loadEventFired") { o(); r(); } }); });
  await page.send("Page.navigate", { url: URL0 + path });
  await loaded;
  await new Promise((r) => setTimeout(r, 900));
  const { result } = await page.send("Runtime.evaluate", { expression: "JSON.stringify({sw:document.documentElement.scrollWidth,iw:window.innerWidth,theme:document.documentElement.getAttribute('data-theme'),h1:!!document.querySelector('h1'),text:document.body.innerText})", returnByValue: true });
  let probed;
  if (probe) {
    const p = await page.send("Runtime.evaluate", { expression: `Promise.resolve(${probe}).then((v)=>JSON.stringify(v))`, awaitPromise: true, returnByValue: true });
    if (p.exceptionDetails) problems.push("probe: " + (p.exceptionDetails.exception?.description || p.exceptionDetails.text));
    else probed = JSON.parse(p.result.value);
  }
  off();
  await chrome.send("Target.closeTarget", { targetId: page.targetId });
  return { problems, ...JSON.parse(result.value), probe: probed };
}

for (const phone of [true, false]) {
  test(`${phone ? "phone" : "desktop"}: no errors, no sideways scroll, both themes`, { skip }, async () => {
    for (const path of PAGES) {
      for (const dark of [false, true]) {
        const r = await visit(path, { phone, dark });
        assert.deepEqual(r.problems, [], `${path} ${dark ? "dark" : "light"}: ${r.problems.join(" | ")}`);
        assert.ok(r.sw <= r.iw + 1, `${path} ${dark ? "dark" : "light"} scrolls sideways: ${r.sw} > ${r.iw}`);
        assert.equal(r.theme, dark ? "dark" : "light");
        assert.ok(r.h1, `${path} has no h1`);
      }
    }
  });
}

// the new pages again with nothing counted yet, the state right after launch
const KEPT_PAGES = ["/", "/pools", POOL, POOL + "/gaps", POOL + "/gaps/2026-12-11", "/tape"];
const BROKEN = /\bNaN\b|undefined|\bnull\b|Infinity|placeholder/i;
for (const phone of [true, false]) {
  test(`${phone ? "phone" : "desktop"}: kept and gap pages, counted and empty, both themes`, { skip }, async () => {
    for (const mode of ["counted", "empty"]) {
      setKeptMode(mode);
      try {
        for (const path of KEPT_PAGES) {
          for (const dark of [false, true]) {
            const r = await visit(path, { phone, dark });
            const where = `${path} ${mode} ${dark ? "dark" : "light"}`;
            assert.deepEqual(r.problems, [], `${where}: ${r.problems.join(" | ")}`);
            assert.ok(r.sw <= r.iw + 1, `${where} scrolls sideways: ${r.sw} > ${r.iw}`);
            const m = r.text.match(BROKEN);
            assert.equal(m, null, `${where} shows ${m && m[0]}`);
          }
        }
      } finally {
        setKeptMode("counted");
      }
    }
  });
}

// the site pages: both themes on a phone and a desktop, the open page marked in the header, nothing broken on show,
// and the phone menu carrying the same pages
for (const phone of [true, false]) {
  test(`${phone ? "phone" : "desktop"}: every site page, both themes`, { skip }, async () => {
    for (const path of SITE_PAGES) {
      for (const dark of [false, true]) {
        const r = await visit(path, { phone, dark, probe: `({on:[...document.querySelectorAll('.nav a.on')].map((a)=>a.getAttribute('href')),menu:[...document.querySelectorAll('.mnav a')].map((a)=>a.getAttribute('href')),nav:getComputedStyle(document.querySelector('.nav')).display,burger:getComputedStyle(document.querySelector('.burger')).display,hidden:[...document.querySelectorAll('[data-r]')].filter((e)=>e.getBoundingClientRect().top<innerHeight*0.5&&getComputedStyle(e).opacity==='0').length,final:!!document.querySelector('.final .btn-a[href="/app"]'),wide:[...document.querySelectorAll('main *')].filter((e)=>e instanceof HTMLElement&&e.getBoundingClientRect().right>innerWidth+1&&!e.closest('pre,.tbl-wrap,.subnav,.hero-photo,.tape')).map((e)=>e.className||e.tagName)})` });
        const where = `${path} ${phone ? "phone" : "desktop"} ${dark ? "dark" : "light"}`;
        assert.deepEqual(r.problems, [], `${where}: ${r.problems.join(" | ")}`);
        assert.ok(r.sw <= r.iw + 1, `${where} scrolls sideways: ${r.sw} > ${r.iw}`);
        assert.equal(r.theme, dark ? "dark" : "light", where);
        assert.ok(r.h1, `${where} has no h1`);
        const m = r.text.match(BROKEN);
        assert.equal(m, null, `${where} shows ${m && m[0]}`);
        assert.deepEqual(r.probe.on, [path], `${where}: the open page is marked in the header`);
        assert.deepEqual(r.probe.menu.filter((h) => SITE_PAGES.includes(h)), SITE_PAGES, `${where}: the menu carries the pages`);
        assert.equal(r.probe.nav, phone ? "none" : "flex", `${where}: the nav`);
        assert.equal(r.probe.burger, phone ? "grid" : "none", `${where}: the menu button`);
        assert.equal(r.probe.hidden, 0, `${where}: something in view never faded in`);
        assert.deepEqual(r.probe.wide, [], `${where}: something runs past the right edge`);
        assert.ok(r.probe.final, `${where}: no closing call`);
      }
    }
  });
}

// the price board and the router on the narrowest phone the site is built for, and on a desktop
for (const width of [375, 1280]) {
  test(`${width}px: the price board and the router fit, both themes`, { skip }, async () => {
    const phone = width < 600;
    for (const path of ["/board", "/route"]) {
      for (const dark of [false, true]) {
        const r = await visit(path, { phone, dark, width, probe: `new Promise((r)=>setTimeout(r,1200)).then(()=>({rows:document.querySelectorAll('.gb-row').length,marks:document.querySelectorAll('.gs i').length,open:!!document.querySelector('.gb-row[open] .gb-pools'),ticket:!!document.querySelector('.route .ticket'),wide:[...document.querySelectorAll('main *')].filter((e)=>e instanceof HTMLElement&&e.getBoundingClientRect().right>innerWidth+1&&!e.closest('pre,.tbl-wrap')).map((e)=>e.className||e.tagName)}))` });
        const where = `${path} ${width}px ${dark ? "dark" : "light"}`;
        assert.deepEqual(r.problems, [], `${where}: ${r.problems.join(" | ")}`);
        assert.ok(r.sw <= r.iw + 1, `${where} scrolls sideways: ${r.sw} > ${r.iw}`);
        assert.deepEqual(r.probe.wide, [], `${where}: something runs past the right edge`);
        const m = r.text.match(BROKEN);
        assert.equal(m, null, `${where} shows ${m && m[0]}`);
        if (path === "/board") {
          assert.equal(r.probe.rows, 2, `${where}: one row per stock with pools`);
          assert.equal(r.probe.marks, 4, `${where}: one mark per pool`);
          assert.ok(r.probe.open, `${where}: the widest row opens on its pools`);
          assert.match(r.text, /widest gap now/i);
          assert.match(r.text, /\+0\.62%/);
        } else assert.ok(r.probe.ticket, `${where}: the ticket`);
      }
    }
  });
}

// the swap guard on the swap screen and a receipt, on the narrowest phone the site is built for and on a desktop
for (const width of [375, 1280]) {
  test(`${width}px: the swap guard and the receipt fit, both themes`, { skip }, async () => {
    const phone = width < 600;
    for (const path of ["/app", "/receipt/" + RECEIPT_TX]) {
      for (const dark of [false, true]) {
        const r = await visit(path, { phone, dark, width, probe: `({checks:document.querySelectorAll('.g-list li').length,shield:!!document.querySelector('[aria-label="Fault fee shield"] button[aria-pressed="true"]'),sheet:!!document.querySelector('.rc'),rows:document.querySelectorAll('.rc .quote > div').length,wide:[...document.querySelectorAll('main *')].filter((e)=>e instanceof HTMLElement&&e.getBoundingClientRect().right>window.innerWidth+1).map((e)=>e.className).slice(0,5)})` });
        const where = `${path.slice(0, 12)} ${width}px ${dark ? "dark" : "light"}`;
        assert.deepEqual(r.problems, [], `${where}: ${r.problems.join(" | ")}`);
        assert.ok(r.sw <= r.iw + 1, `${where} scrolls sideways: ${r.sw} > ${r.iw}`);
        assert.deepEqual(r.probe.wide, [], `${where}: something runs past the right edge`);
        const m = r.text.match(BROKEN);
        assert.equal(m, null, `${where} shows ${m && m[0]}`);
        if (path === "/app") {
          assert.equal(r.probe.checks, 7, `${where}: the seven checks`);
          assert.ok(r.probe.shield, `${where}: the shield switch, on`);
        } else {
          assert.ok(r.probe.sheet, `${where}: the receipt sheet`);
          assert.equal(r.probe.rows, 9, `${where}: the receipt's rows`);
          assert.match(r.text, /1\.32% above the real price/);
        }
      }
    }
  });
}

test("phone: the menu opens and leads from the homepage to a page", { skip }, async () => {
  const r = await visit("/", { phone: true, dark: false, probe: `(async()=>{document.querySelector('.burger').click();await new Promise((r)=>setTimeout(r,900));const open=document.querySelector('.hdr').classList.contains('open');const a=document.querySelector('.mnav a[href="/fee"]');const box=a.getBoundingClientRect();a.click();await new Promise((r)=>setTimeout(r,1500));return {open,shown:box.height>0&&box.top<innerHeight,path:location.pathname,h1:document.querySelector('h1')?.innerText||'',closed:!document.querySelector('.hdr').classList.contains('open')}})()` });
  assert.deepEqual(r.problems, []);
  assert.ok(r.probe.open && r.probe.shown, "the menu opens and shows the pages");
  assert.equal(r.probe.path, "/fee");
  assert.match(r.probe.h1, /The fee that knows what hour it is/);
  assert.ok(r.probe.closed, "the menu closes after the tap");
});
