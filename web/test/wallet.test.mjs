// The connect button in a real headless Chrome: a phone with no wallet is sent to the MetaMask app on this exact page;
// a desktop with no wallet gets MetaMask's download page; a desktop wallet is asked for an account and moved to
// Robinhood Chain (4663), adding the network when the wallet does not know it. Skips when Chrome is not installed.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { startStub } from "./stub-engine.mjs";
import { hasChrome, launch } from "./cdp.mjs";

const WEB = join(dirname(fileURLToPath(import.meta.url)), "..");
const PORT = 3800 + Math.floor(Math.random() * 150);
const ORIGIN = `http://127.0.0.1:${PORT}`;
const skip = !hasChrome();
const PHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
let stub, site, chrome;

before(async () => {
  if (skip) return;
  stub = await startStub(0);
  const env = { ...process.env, ENGINE_URL: `http://127.0.0.1:${stub.port}` };
  if (!existsSync(join(WEB, ".next", "BUILD_ID"))) execFileSync("npx", ["next", "build"], { cwd: WEB, stdio: "ignore", env });
  site = spawn("npx", ["next", "start", "-p", String(PORT)], { cwd: WEB, env, stdio: "ignore", detached: true });
  for (let i = 0; i < 200; i++) {
    try { if ((await fetch(ORIGIN + "/")).status < 500) break; } catch {}
    await new Promise((r) => setTimeout(r, 300));
  }
  chrome = await launch();
});

after(async () => {
  await chrome?.close();
  try { if (site?.pid) process.kill(-site.pid, "SIGTERM"); } catch {}
  stub?.server.close();
});

async function open(path, { phone = false, provider = null } = {}) {
  const page = await chrome.page();
  await page.send("Emulation.setDeviceMetricsOverride", phone ? { width: 390, height: 844, deviceScaleFactor: 3, mobile: true } : { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  if (phone) {
    await page.send("Emulation.setUserAgentOverride", { userAgent: PHONE_UA });
    await page.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  }
  if (provider) await page.send("Page.addScriptToEvaluateOnNewDocument", { source: provider });
  // never let the test leave for the real internet: catch the hand-off and record where it was going
  await page.send("Fetch.enable", { patterns: [{ urlPattern: "*metamask*" }] });
  const loaded = new Promise((r) => { const o = chrome.on((m) => { if (m.sessionId === page.sessionId && m.method === "Page.loadEventFired") { o(); r(); } }); });
  await page.send("Page.navigate", { url: ORIGIN + path });
  await loaded;
  await new Promise((r) => setTimeout(r, 700));
  return page;
}

const evaluate = async (page, expr) => (await page.send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true })).result.value;
// a real mouse press, so the browser treats it as the visitor's own gesture (popups need one)
async function click(page, sel) {
  const r = JSON.parse(await evaluate(page, `(() => { const b = document.querySelector('${sel}'); b.scrollIntoView({block:'center'}); const x = b.getBoundingClientRect(); return JSON.stringify({x: x.x + x.width / 2, y: x.y + x.height / 2}); })()`));
  for (const type of ["mousePressed", "mouseReleased"]) await page.send("Input.dispatchMouseEvent", { type, x: r.x, y: r.y, button: "left", clickCount: 1 });
}

test("a phone without a wallet opens this page in the MetaMask app", { skip }, async () => {
  const page = await open("/app?x=1#swap", { phone: true });
  assert.equal(await evaluate(page, "matchMedia('(pointer: coarse)').matches"), true, "the emulated phone has a coarse pointer");
  // the page asks for the navigation with its full address (the fragment never travels over the network)
  const seen = new Promise((r) => { const o = chrome.on((m) => {
    if (m.method === "Page.frameRequestedNavigation" && /metamask/.test(m.params.url)) { o(); r(m.params.url); }
    if (m.method === "Fetch.requestPaused") chrome.send("Fetch.failRequest", { requestId: m.params.requestId, errorReason: "Aborted" }, m.sessionId).catch(() => {});
  }); });
  await click(page, "[data-wallet=connect]");
  const url = await Promise.race([seen, new Promise((r) => setTimeout(() => r(null), 5000))]);
  assert.equal(url, `https://metamask.app.link/dapp/127.0.0.1:${PORT}/app?x=1#swap`);
});

test("a desktop without a wallet opens MetaMask's download page", { skip }, async () => {
  await chrome.send("Target.setDiscoverTargets", { discover: true });
  const page = await open("/app");
  // metamask.io forwards to metamask.com: either address, and the new tab is closed at once
  const created = new Promise((r) => { const o = chrome.on((m) => {
    const info = m.params?.targetInfo;
    if ((m.method === "Target.targetCreated" || m.method === "Target.targetInfoChanged") && info?.type === "page" && /metamask\.(io|com)\/download/.test(info.url || "")) {
      o();
      chrome.send("Target.closeTarget", { targetId: info.targetId }).catch(() => {});
      r(info.url);
    }
  }); });
  await click(page, "[data-wallet=connect]");
  const url = await Promise.race([created, new Promise((r) => setTimeout(() => r(null), 5000))]);
  assert.match(String(url), /^https:\/\/metamask\.(io|com)\/download/);
});

test("a desktop wallet connects and is moved to Robinhood Chain", { skip }, async () => {
  const provider = `window.__calls=[];let chain='0x1';window.ethereum={request:async({method,params})=>{window.__calls.push({method,params});
    if(method==='eth_accounts')return[];if(method==='eth_requestAccounts')return['0x1111111111111111111111111111111111111111'];
    if(method==='eth_chainId')return chain;
    if(method==='wallet_switchEthereumChain'){const e=new Error('Unrecognized chain ID');e.code=4902;throw e}
    if(method==='wallet_addEthereumChain'){chain=params[0].chainId;return null}
    return null},on(){},removeListener(){}};`;
  const page = await open("/app", { provider });
  await click(page, "[data-wallet=connect]");
  await new Promise((r) => setTimeout(r, 800));
  const calls = await evaluate(page, "JSON.stringify(window.__calls)");
  const list = JSON.parse(calls);
  const add = list.find((c) => c.method === "wallet_addEthereumChain");
  assert.ok(add, "the network was added");
  assert.equal(add.params[0].chainId, "0x1237");
  assert.equal(add.params[0].rpcUrls[0], "https://rpc.mainnet.chain.robinhood.com");
  assert.equal(await evaluate(page, "document.querySelector('[data-wallet=connected]')?.textContent"), "0x1111...1111");
});
