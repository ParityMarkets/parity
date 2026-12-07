// A small Chrome DevTools Protocol driver: headless Chrome, one page, the events the tests need. No screenshots.
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CHROME = process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
export const hasChrome = () => existsSync(CHROME);

export async function launch() {
  const dir = mkdtempSync(join(tmpdir(), "parity-cdp-"));
  const proc = spawn(CHROME, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${dir}`, "--no-first-run", "--no-default-browser-check", "--disable-gpu", "--mute-audio", "about:blank"], { stdio: "ignore" });
  let port = 0;
  for (let i = 0; i < 200 && !port; i++) {
    await new Promise((r) => setTimeout(r, 50));
    const f = join(dir, "DevToolsActivePort");
    if (existsSync(f)) port = Number(readFileSync(f, "utf8").split("\n")[0]);
  }
  if (!port) throw new Error("chrome did not open its debugging port");
  const version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
  const ws = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let id = 0;
  const pending = new Map();
  const listeners = new Set();
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (msg.id && pending.has(msg.id)) {
      const { res, rej } = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? rej(new Error(msg.error.message)) : res(msg.result);
    } else for (const l of listeners) l(msg);
  };
  const send = (method, params = {}, sessionId) =>
    new Promise((res, rej) => {
      const n = ++id;
      pending.set(n, { res, rej });
      ws.send(JSON.stringify({ id: n, method, params, sessionId }));
    });
  return {
    send,
    on(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    async page() {
      const { targetId } = await send("Target.createTarget", { url: "about:blank" });
      const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
      const s = (m, p) => send(m, p, sessionId);
      await s("Page.enable");
      await s("Runtime.enable");
      await s("Log.enable");
      return { sessionId, targetId, send: s };
    },
    async close() {
      try { ws.close(); } catch {}
      proc.kill("SIGKILL");
      await new Promise((r) => setTimeout(r, 200));
      try { rmSync(dir, { recursive: true, force: true }); } catch {}
    },
  };
}
