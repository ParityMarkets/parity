// Runs one keeper once against whatever node PARITY_RPC_URL names (the rehearsal uses it on its local fork).
//   npx tsx scripts/keeper-once.ts burn|vaults|clock
import { makeClient } from "../src/chain/client.js";
import { loadConfig } from "../src/config.js";
import { burnKeeper } from "../src/keepers/burn.js";
import { vaultKeeper } from "../src/keepers/vaults.js";
import { clockKeeper } from "../src/keepers/clock.js";
import { makeSigner } from "../src/keepers/wallet.js";
import { loadEarnings, windowFor } from "../src/earnings.js";

const which = process.argv[2];
const cfg = loadConfig();
const client = makeClient();
const c = cfg.contracts;
let k;
if (which === "burn") k = burnKeeper(client, cfg.botKey ? makeSigner(cfg.botKey, client) : null, c.burnPot, c.splitter);
else if (which === "vaults") k = vaultKeeper(client, cfg.keeperKey ? makeSigner(cfg.keeperKey, client) : null, c.vaults);
else if (which === "clock") k = clockKeeper(client, cfg.keeperKey ? makeSigner(cfg.keeperKey, client) : null, c.clock, () => loadEarnings(cfg.earningsFile).map(windowFor));
else throw new Error("usage: keeper-once.ts burn|vaults|clock");
if (!k.on) throw new Error(`${which} keeper is off: key or addresses missing`);
const r = await k.run();
console.log(JSON.stringify(r));
