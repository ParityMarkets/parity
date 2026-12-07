// Every event of every Parity contract, from the ABIs the SDK copies out of the Foundry build.
import { PARITY_ABIS } from "parity-sdk";

export const PARITY_EVENTS = Object.values(PARITY_ABIS)
  .flat()
  .filter((x) => (x as { type: string }).type === "event")
  .filter((x, i, all) => all.findIndex((y) => JSON.stringify(y) === JSON.stringify(x)) === i);
