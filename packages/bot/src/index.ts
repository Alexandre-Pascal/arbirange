/**
 * ArbiRange rebalance bot entry point.
 * Loads config, logs startup, then runs the main loop which periodically
 * checks vault/pool/position state and sends rebalance transactions when profitable.
 */
import { loadConfig } from "./config";
import { runLoop } from "./runner";

async function main(): Promise<void> {
  const config = loadConfig();
  console.log(
    JSON.stringify({
      ts: new Date().toISOString(),
      msg: "starting",
      chainId: config.chainId,
      vault: config.vaultAddress,
      dryRun: config.dryRun,
    })
  );
  await runLoop(config);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
