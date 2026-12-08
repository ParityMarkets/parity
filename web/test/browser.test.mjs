// Real headless Chrome against the built site and the stub engine: every page on a phone and a desktop, light and
// dark. Fails on any console error, uncaught exception or sideways scroll. Skips when Chrome is not installed.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { startStub, setKeptMode } from "./stub-engine.mjs";
import { hasChrome, launch } from "./cdp.mjs";

const WEB = join(dirname(fileURLToPath(import.meta.url)), "..");
const PORT = 3500 + Math.floor(Math.random() * 300);
const URL0 = `http://127.0.0.1:${PORT}`;
const skip = !hasChrome();
let stub, site, chrome;

const POOL = "/pools/0x" + "ab".repeat(32);
export const PAGES = ["/", "/app", "/pools", POOL, POOL + "/gaps", POOL + "/gaps/2026-12-11", "/vote", "/tape", "/practice", "/portfolio", "/lp", "/status", "/docs", "/docs/fee", "/docs/api", "/legal/terms", "/nope"];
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

async function visit(path, { phone, dark }) {
  const page = await chrome.page();
  const problems = [];
  const off = chrome.on((m) => {
    if (m.sessionId !== page.sessionId) return;
    if (m.method === "Runtime.exceptionThrown") problems.push("exception: " + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text));
    if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") problems.push("console: " + m.params.args.map((a) => a.value ?? a.description).join(" "));
    if (m.method === "Log.entryAdded" && m.params.entry.level === "error" && !/status of 404|_next\/hmr/.test(m.params.entry.text)) problems.push("log: " + m.params.entry.text + " " + (m.params.entry.url || ""));
  });
  await page.send("Emulation.setDeviceMetricsOverride", phone ? { width: 390, height: 844, deviceScaleFactor: 3, mobile: true } : { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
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
  off();
  await chrome.send("Target.closeTarget", { targetId: page.targetId });
  return { problems, ...JSON.parse(result.value) };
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
