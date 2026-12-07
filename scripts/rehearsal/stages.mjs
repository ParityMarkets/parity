// The rehearsal, step by step. Each stage runs the real scripts against the local copy and checks the chain after.
import { readFileSync } from "node:fs";
import { join } from "node:path";

function check(ctx, name, ok, detail = "") {
  ctx.results.push({ name, ok: !!ok, detail: String(detail) });
  ctx.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? `: ${detail}` : ""}`);
  if (!ok) throw new Error(`check failed: ${name} ${detail}`);
}

function envFile(path) {
  const out = {};
  for (const line of readFileSync(path, "utf8").split("\n")) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m) out[m[1]] = m[2].trim();
  }
  return out;
}

const call = (ctx, to, sig, ...args) => ctx.cast("call", to, sig, ...args, "--rpc-url", ctx.RPC).split(" ")[0];

export const core = {
  name: "core deployment (deploy/core.sh)",
  async run(ctx) {
    ctx.w = {};
    for (const n of ["deployer", "guardian", "keeper", "alice", "bob", "carol"]) ctx.w[n] = ctx.wallet(n);
    const d = ctx.w.deployer;
    const out = ctx.sh("bash", ["deploy/core.sh", d.address, d.address, ctx.w.guardian.address, ctx.w.keeper.address, d.address, "--broadcast"], { RPC_URL: ctx.RPC, REHEARSAL_KEY: d.key, NAME: "rehearsal" });
    process.stdout.write(out.split("\n").map((l) => `      ${l}`).join("\n") + "\n");
    ctx.env = envFile(join(ctx.CONTRACTS, "broadcast", "rehearsal.env"));
    const e = ctx.env;
    check(ctx, "hook deployed with its permission bits", (BigInt(e.PARITY_HOOK) & 0x3fffn) === 0x28c4n, e.PARITY_HOOK);
    check(ctx, "timelock owns the hook", call(ctx, e.PARITY_HOOK, "owner()(address)").toLowerCase() === e.PARITY_TIMELOCK.toLowerCase());
    check(ctx, "timelock owns the registry", call(ctx, e.PARITY_REGISTRY, "owner()(address)").toLowerCase() === e.PARITY_TIMELOCK.toLowerCase());
    check(ctx, "timelock owns the clock", call(ctx, e.PARITY_CLOCK, "owner()(address)").toLowerCase() === e.PARITY_TIMELOCK.toLowerCase());
    check(ctx, "guardian set", call(ctx, e.PARITY_HOOK, "guardian()(address)").toLowerCase() === ctx.w.guardian.address.toLowerCase());
    check(ctx, "NVDA listed", call(ctx, e.PARITY_REGISTRY, "isListed(address)(bool)", "0xd0601CE157Db5bdC3162BbaC2a2C8aF5320D9EEC") === "true");
    check(ctx, "lookalike not listed", call(ctx, e.PARITY_REGISTRY, "isListed(address)(bool)", "0xa96c0b3a068889d7b8eb9f9487e9bd1324cbd834") === "false");
    const s = Number(call(ctx, e.PARITY_CLOCK, "sessionAt(uint256)(uint8)", String(Math.floor(Date.now() / 1000))));
    check(ctx, "the clock reads a session", s >= 0 && s <= 4, ["closed", "overnight", "pre", "regular", "after"][s]);
  },
};

const ALL = [core];
export function stages(which) {
  if (which === "core") return [core];
  return ALL;
}
