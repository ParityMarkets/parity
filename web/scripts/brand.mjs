// Regenerates every brand file from brand/mark.svg: favicons, app icons, the web manifest, the OG card and the X
// header. When the owner's logo arrives: replace brand/mark.svg (and components/Mark.tsx), run `npm run brand`.
// Text is drawn as outlines from the fonts in brand/fonts, so the cards look the same on any machine.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import opentype from "opentype.js";

const WEB = join(dirname(fileURLToPath(import.meta.url)), "..");
const PUB = join(WEB, "public");
mkdirSync(PUB, { recursive: true });

const PAPER = "#F4F1EA";
const INK = "#0B1020";
const AMBER = "#F2A93B";
const MUTED = "#555A6B";

const font = (f) => opentype.parse(readFileSync(join(WEB, "brand", "fonts", f)).buffer);
const serif = font("Newsreader-Regular.ttf");
const serifI = font("Newsreader-Italic.ttf");
const mono = font("SplineSansMono-Regular.ttf");

// the mark's inner shapes, re-coloured per background
const markSvg = readFileSync(join(WEB, "brand", "mark.svg"), "utf8");
const inner = markSvg.replace(/^[\s\S]*?<svg[^>]*>/, "").replace(/<\/svg>\s*$/, "");
const mark = (x, y, size, ink = INK) => `<g transform="translate(${x} ${y}) scale(${size / 26})">${inner.replaceAll(INK, ink)}</g>`;

// glyph by glyph with kerning, without the shaping engine (some fonts use lookups it does not support)
function glyphs(f, str, x, y, size, spacing) {
  const scale = size / f.unitsPerEm;
  const d = [];
  let cx = x;
  let prev = null;
  for (const ch of str) {
    const g = f.charToGlyph(ch);
    if (prev) cx += f.getKerningValue(prev, g) * scale;
    // serialise the outline ourselves: some glyphs (the italic o, the i) carry a NaN point in opentype.js;
    // a broken coordinate takes the last good point so the letter still draws whole
    let px = cx, py = y, out = "";
    const fx = (v) => (Number.isFinite(v) ? v : px), fy = (v) => (Number.isFinite(v) ? v : py), n = (v) => +v.toFixed(2);
    for (const c of g.getPath(cx, y, size).commands) {
      if (c.type === "Z") { out += "Z"; continue; }
      if (c.type === "Q") out += `Q${n(fx(c.x1))} ${n(fy(c.y1))} `;
      else if (c.type === "C") out += `C${n(fx(c.x1))} ${n(fy(c.y1))} ${n(fx(c.x2))} ${n(fy(c.y2))} `;
      else out += c.type;
      px = fx(c.x); py = fy(c.y);
      out += `${n(px)} ${n(py)}`;
    }
    d.push(out);
    cx += g.advanceWidth * scale + spacing;
    prev = g;
  }
  return { d, w: cx - x - spacing };
}
// nonzero: the variable-born fonts keep overlapping contours, which evenodd would punch holes through
function text(f, str, x, y, size, fill, spacing = 0) {
  return glyphs(f, str, x, y, size, spacing).d.map((d) => (d ? `<path d="${d}" fill="${fill}" fill-rule="nonzero"/>` : "")).join("");
}
const width = (f, s, size, spacing = 0) => glyphs(f, s, 0, 0, size, spacing).w;

async function png(svg, file, w, h) {
  const buf = await sharp(Buffer.from(svg)).resize(w, h).png({ compressionLevel: 9 }).toBuffer();
  writeFileSync(join(PUB, file), buf);
  return buf;
}

// ---------- icons ----------
const icon = (pad = 0.16, round = 0.22) => {
  const s = 512;
  const m = s * (1 - pad * 2);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 ${s} ${s}"><rect width="${s}" height="${s}" rx="${s * round}" fill="${PAPER}"/>${mark(s * pad, s * pad, m)}</svg>`;
};
const iconSvg = icon();
writeFileSync(join(PUB, "icon.svg"), iconSvg);
const sizes = { "favicon-16.png": 16, "favicon-32.png": 32, "favicon-48.png": 48, "apple-touch-icon.png": 180, "icon-192.png": 192, "icon-512.png": 512 };
const pngs = {};
for (const [f, s] of Object.entries(sizes)) pngs[s] = await png(f === "apple-touch-icon.png" ? icon(0.18, 0) : iconSvg, f, s, s);
await png(icon(0.26, 0), "icon-maskable-512.png", 512, 512);

// favicon.ico: 16, 32 and 48 pixel PNGs in one ICO container
{
  const imgs = [16, 32, 48].map((s) => ({ s, b: pngs[s] }));
  const head = Buffer.alloc(6 + 16 * imgs.length);
  head.writeUInt16LE(0, 0);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(imgs.length, 4);
  let off = head.length;
  imgs.forEach(({ s, b }, i) => {
    const o = 6 + i * 16;
    head.writeUInt8(s, o);
    head.writeUInt8(s, o + 1);
    head.writeUInt16LE(1, o + 4);
    head.writeUInt16LE(32, o + 6);
    head.writeUInt32LE(b.length, o + 8);
    head.writeUInt32LE(off, o + 12);
    off += b.length;
  });
  writeFileSync(join(PUB, "favicon.ico"), Buffer.concat([head, ...imgs.map((i) => i.b)]));
}

writeFileSync(
  join(PUB, "manifest.webmanifest"),
  JSON.stringify(
    {
      name: "Parity",
      short_name: "Parity",
      description: "A DEX for Robinhood stock tokens with a fee that reads the market clock.",
      start_url: "/",
      display: "standalone",
      background_color: PAPER,
      theme_color: PAPER,
      icons: [
        { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
        { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
        { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      ],
    },
    null,
    2,
  ) + "\n",
);

// ---------- cards ----------
function horizon(w, h, y) {
  return `<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${PAPER}"/><stop offset="${(y / h).toFixed(3)}" stop-color="#F2DDB4"/><stop offset="1" stop-color="${PAPER}"/></linearGradient></defs><rect width="${w}" height="${h}" fill="url(#g)"/><rect y="${y}" width="${w}" height="1.5" fill="${INK}" opacity=".18"/>`;
}

{
  const W = 1200, H = 630;
  const l1 = "A fee that knows";
  const l2a = "what ", l2b = "hour", l2c = " it is.";
  const size = 104;
  const x = 80;
  let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${horizon(W, H, 470)}`;
  svg += mark(x, 70, 44) + text(serif, "Parity", x + 58, 106, 46, INK);
  svg += text(serif, l1, x, 300, size, INK);
  const w1 = width(serif, l2a, size);
  const w2 = width(serifI, l2b, size);
  svg += text(serif, l2a, x, 400, size, INK) + text(serifI, l2b, x + w1, 400, size, INK) + text(serif, l2c, x + w1 + w2, 400, size, INK);
  svg += `<rect x="${x}" y="540" width="34" height="1.5" fill="${MUTED}"/>` + text(mono, "STOCK TOKENS ON ROBINHOOD CHAIN", x + 48, 548, 20, MUTED, 2);
  svg += `<circle cx="${W - 92}" cy="541" r="7" fill="${AMBER}"/>`;
  svg += "</svg>";
  await png(svg, "og.png", W, H);
}

{
  const W = 1500, H = 500;
  let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${horizon(W, H, 330)}`;
  const size = 84;
  const s1 = "Trade at ", s2 = "parity", s3 = ".";
  const tw = width(serif, s1, size) + width(serifI, s2, size) + width(serif, s3, size);
  const x = W - 120 - tw;
  svg += text(serif, s1, x, 250, size, INK) + text(serifI, s2, x + width(serif, s1, size), 250, size, INK) + text(serif, s3, x + width(serif, s1, size) + width(serifI, s2, size), 250, size, INK);
  svg += text(mono, "ANY HOUR · THE REAL PRICE", W - 120 - width(mono, "ANY HOUR · THE REAL PRICE", 20, 2), 410, 20, MUTED, 2);
  svg += "</svg>";
  await png(svg, "x-header.png", W, H);
}

console.log("brand files written to public/");
