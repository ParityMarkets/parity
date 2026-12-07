// Shared by the browser tests: the built site served against the stub engine, and headless Chrome.
import { spawn, execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { startStub } from "./stub-engine.mjs";
import { launch } from "./cdp.mjs";

const WEB = join(dirname(fileURLToPath(import.meta.url)), "..");

export async function startSite(engineUrl) {
  const port = 4000 + Math.floor(Math.random() * 800);
  const stub = engineUrl ? null : await startStub(0);
  const env = { ...process.env, ENGINE_URL: engineUrl || `http://127.0.0.1:${stub.port}` };
  if (!existsSync(join(WEB, ".next", "BUILD_ID"))) execFileSync("npx", ["next", "build"], { cwd: WEB, stdio: "ignore", env });
  const site = spawn("npx", ["next", "start", "-p", String(port)], { cwd: WEB, env, stdio: "ignore", detached: true });
  const origin = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 200; i++) {
    try { if ((await fetch(origin + "/")).status < 500) break; } catch {}
    await new Promise((r) => setTimeout(r, 300));
  }
  const chrome = await launch();
  return {
    origin,
    chrome,
    async stop() {
      await chrome.close();
      try { process.kill(-site.pid, "SIGTERM"); } catch {}
      stub?.server.close();
    },
    async open(path, { provider, width = 1280 } = {}) {
      const page = await chrome.page();
      await page.send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: width < 600 });
      if (provider) await page.send("Page.addScriptToEvaluateOnNewDocument", { source: provider });
      const loaded = new Promise((r) => { const o = chrome.on((m) => { if (m.sessionId === page.sessionId && m.method === "Page.loadEventFired") { o(); r(); } }); });
      await page.send("Page.navigate", { url: origin + path });
      await loaded;
      await new Promise((r) => setTimeout(r, 800));
      return page;
    },
  };
}

export const evaluate = async (page, expr) => {
  const r = await page.send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
};

/** Type into a React-controlled input the way a person does: through the native value setter and an input event. */
export const typeInto = (page, sel, value) =>
  evaluate(page, `(() => { const el = document.querySelector(${JSON.stringify(sel)}); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(el, ${JSON.stringify(value)}); el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);

export async function clickText(page, text) {
  const r = JSON.parse(await evaluate(page, `(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === ${JSON.stringify(text)}); if (!b) return 'null'; b.scrollIntoView({block:'center'}); const x = b.getBoundingClientRect(); return JSON.stringify({x: x.x + x.width / 2, y: x.y + x.height / 2}); })()`));
  if (!r) throw new Error(`no button "${text}"`);
  for (const type of ["mousePressed", "mouseReleased"]) await page.send("Input.dispatchMouseEvent", { type, x: r.x, y: r.y, button: "left", clickCount: 1 });
}

export const waitFor = async (page, expr, ms = 15_000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await evaluate(page, expr)) return true;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`timed out waiting for ${expr}`);
};
