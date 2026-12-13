// Which release of the SDK and the MCP server npm has now, so the docs never tell anyone to install a tool that is not
// published yet. Read from the npm registry at most every ten minutes; when it cannot be read, nothing new is shown.

/** The first release with the router: bestRoute and prepareRoute with the aggregators, best_route and prepare_route. */
export const ROUTER_RELEASE = "0.4.0";

const newer = (have: string, want: string) => {
  const a = have.split(".").map(Number);
  const b = want.split(".").map(Number);
  for (let i = 0; i < 3; i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
  return true;
};

async function published(pkg: string, version: string): Promise<boolean> {
  try {
    const r = await fetch(`https://registry.npmjs.org/${pkg}/latest`, { next: { revalidate: 600 }, signal: AbortSignal.timeout(4_000) });
    if (!r.ok) return false;
    const v = String(((await r.json()) as { version?: string }).version ?? "");
    return /^\d+\.\d+\.\d+$/.test(v) && newer(v, version);
  } catch {
    return false;
  }
}

/** Whether npm has the router in each package yet. */
export async function routerOnNpm(): Promise<{ sdk: boolean; mcp: boolean }> {
  const [sdk, mcp] = await Promise.all([published("parity-sdk", ROUTER_RELEASE), published("parity-markets-mcp", ROUTER_RELEASE)]);
  return { sdk, mcp };
}
