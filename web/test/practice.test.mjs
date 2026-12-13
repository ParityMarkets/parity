// Practice mode in headless Chrome against the stub engine: a swap at the live price, kept across a reload.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { hasChrome } from "./cdp.mjs";
import { startSite, evaluate, typeInto, clickText, waitFor } from "./harness.mjs";

const skip = !hasChrome();
let s;
before(async () => { if (!skip) s = await startSite(); });
after(async () => { await s?.stop(); });

test("a practice swap fills at the live price with the live fee and survives a reload", { skip }, async () => {
  const page = await s.open("/practice");
  await evaluate(page, "localStorage.removeItem('parity-practice'), true");
  await page.send("Page.reload", {});
  await new Promise((r) => setTimeout(r, 1500));
  await typeInto(page, "input[aria-label='Amount to sell']", "1300");
  await clickText(page, "Practice swap");
  // the stub's pool prices NVDA at 130.12 USDG and USDG at its feed price: 1300 USDG buys 9.98... NVDA less 0.05%
  await waitFor(page, "document.querySelector('.ok')?.textContent.includes('NVDA') || document.querySelector('.err')").catch(() => {});
  const err = await evaluate(page, "document.querySelector('.err')?.textContent || ''");
  assert.equal(err, "");
  const text = await evaluate(page, "document.querySelector('.ok').textContent");
  assert.match(text, /Sold 1300 USDG for 9\.9\d+ NVDA, fee 0\.05%/);
  await page.send("Page.reload", {});
  await new Promise((r) => setTimeout(r, 1500));
  assert.ok(await evaluate(page, "[...document.querySelectorAll('.quote span')].some((x) => x.textContent === 'NVDA')"));
});

test("selling NVDA moves the buy side to USDG, so the label and the swap agree", { skip }, async () => {
  const page = await s.open("/practice");
  await evaluate(page, "localStorage.removeItem('parity-practice'), true");
  await page.send("Page.reload", {});
  await new Promise((r) => setTimeout(r, 1500));
  await typeInto(page, "input[aria-label='Amount to sell']", "1300");
  await clickText(page, "Practice swap");
  await waitFor(page, "document.querySelector('.ok')?.textContent.includes('NVDA')");
  // pick NVDA on the sell side, the way a person does with the select
  await evaluate(page, `(() => { const el = document.querySelector("select[aria-label='Sell']"); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(el, "NVDA"); el.dispatchEvent(new Event("change", { bubbles: true })); return true; })()`);
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(await evaluate(page, "document.querySelector(\"select[aria-label='Buy']\").value"), "USDG");
  await typeInto(page, "input[aria-label='Amount to sell']", "1");
  await clickText(page, "Practice swap");
  await waitFor(page, "document.querySelector('.ok')?.textContent.startsWith('Sold 1 NVDA') || document.querySelector('.err')").catch(() => {});
  assert.equal(await evaluate(page, "document.querySelector('.err')?.textContent || ''"), "");
  assert.match(await evaluate(page, "document.querySelector('.ok').textContent"), /^Sold 1 NVDA for 1\d\d\.\d+ USDG/);
});
