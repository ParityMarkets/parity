// The browser's way to the engine. Only these read-only paths pass; everything else is a 404.
import { ENGINE_URL } from "@/lib/engine";

const ALLOWED = /^(state|health|status|uptime|clock|assets|tape|stream|epochs|lookalikes|vaults|lp|kept|board|venues|route|pools(\/0x[0-9a-fA-F]{64}(\/swaps|\/kept|\/gaps(\/\d{4}-\d{2}-\d{2})?)?)?|account\/0x[0-9a-fA-F]{40}|receipt\/0x[0-9a-fA-F]{64}|epochs\/\d{1,6})$/;

export const dynamic = "force-dynamic";

export async function GET(req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  const { path } = await ctx.params;
  const p = path.join("/");
  if (!ALLOWED.test(p)) return new Response("Not found", { status: 404 });
  const search = new URL(req.url).search;
  try {
    const upstream = await fetch(`${ENGINE_URL}/api/${p}${search}`, {
      cache: "no-store",
      signal: p === "stream" ? req.signal : AbortSignal.timeout(12_000),
      headers: {
        accept: p === "stream" ? "text/event-stream" : "application/json",
        // the visitor's own address, so the engine's per-visitor budget is not shared by everyone
        "x-forwarded-for": (req.headers.get("x-forwarded-for") || "").split(",")[0]!.trim() || "unknown",
      },
    });
    const headers = new Headers({ "content-type": upstream.headers.get("content-type") || "application/json", "cache-control": "no-store" });
    if (p === "stream") headers.set("x-accel-buffering", "no");
    return new Response(upstream.body, { status: upstream.status, headers });
  } catch {
    return Response.json({ error: "engine unavailable" }, { status: 503 });
  }
}
