// The engine process: `npm start -w engine`. Settings come from the environment (see engine/.env.example).
import { Engine } from "./engine.js";
import { installKeepers } from "./keepers/index.js";

const engine = new Engine();
installKeepers(engine);
await engine.start();
console.log(`parity engine on ${engine.cfg.host}:${engine.cfg.port}, hook ${engine.cfg.contracts.hook ?? "not set"}, keepers: ${engine.keepers.filter((k) => k.on).map((k) => k.name).join(", ") || "none"}`);

const stop = async () => {
  await engine.stop();
  process.exit(0);
};
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
