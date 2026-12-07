// Liveness for the host: the site process answers. Engine health is on /status.
export const dynamic = "force-dynamic";
export function GET() {
  return Response.json({ ok: true, at: Math.floor(Date.now() / 1000) });
}
