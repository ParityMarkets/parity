// Every keeper the engine can run. Each turns itself on only when its key and contract addresses are set:
//   PARITY_KEEPER_KEY  vaults and the clock (earnings windows)
//   PARITY_BOT_KEY     the burn keeper (sweeps the splitter, burns through the pot)
import type { Engine } from "../engine.js";
import { makeSigner } from "./wallet.js";
import { vaultKeeper } from "./vaults.js";
import { clockKeeper } from "./clock.js";
import { burnKeeper } from "./burn.js";

export function installKeepers(engine: Engine): void {
  const c = engine.cfg.contracts;
  const keeper = engine.cfg.keeperKey ? makeSigner(engine.cfg.keeperKey, engine.client) : null;
  engine.keepers.push(vaultKeeper(engine.client, keeper, c.vaults));
  engine.keepers.push(clockKeeper(engine.client, keeper, c.clock, () => engine.earnings()));
  const bot = engine.cfg.botKey ? makeSigner(engine.cfg.botKey, engine.client) : null;
  engine.keepers.push(burnKeeper(engine.client, bot, c.burnPot, c.splitter));
}
