/**
 * Bot configuration loaded from environment variables.
 * Used by the rebalance runner, reader, profitability, and kill-switch logic.
 */
import "dotenv/config";

/** Reads an env var; throws if missing (unless a default is provided). */
const getEnv = (key: string, defaultValue?: string): string => {
  const v = process.env[key] ?? defaultValue;
  if (!v) throw new Error(`Missing env: ${key}`);
  return v;
};

/** Runtime configuration for the ArbiRange rebalance bot. */
export type Config = {
  /** Chain ID (e.g. 31337 local, 42161 Arbitrum One). */
  chainId: number;
  /** RPC URL for the target chain. */
  rpcUrl: string;
  /** Vault contract address. */
  vaultAddress: `0x${string}`;
  /** Uniswap V3 pool address (used when vault does not expose pool). */
  poolAddress: `0x${string}`;
  /** Uniswap V3 Nonfungible Position Manager address. */
  positionManagerAddress: `0x${string}`;
  /** Private key of the wallet that holds OPERATOR_ROLE on the Vault. */
  operatorPrivateKey: `0x${string}`;
  /** If true, bot never sends transactions (only logs decisions). */
  dryRun: boolean;
  /** Delay in ms between each rebalance check cycle. */
  pollIntervalMs: number;
  /** Minimum net benefit in USD used when reporting profitability (informational). */
  minRebalanceProfitUsd: number;
  /** Minimum blocks to wait between two rebalance transactions. */
  cooldownBlocks: number;
  /** Rebalance is skipped when current gas price (Gwei) exceeds this. */
  maxGasPriceGwei: number;
  /** Half-width of the LP range in percent around current tick (e.g. 5 => ±5%). */
  rangeWidthPercent: number;
};

/** Loads and parses config from process.env (via dotenv). */
export function loadConfig(): Config {
  return {
    chainId: parseInt(getEnv("CHAIN_ID", "31337"), 10),
    rpcUrl: getEnv("RPC_URL", "http://127.0.0.1:8545"),
    vaultAddress: getEnv("VAULT_ADDRESS") as `0x${string}`,
    poolAddress: getEnv("POOL_ADDRESS", "0x0000000000000000000000000000000000000000") as `0x${string}`,
    positionManagerAddress: getEnv(
      "POSITION_MANAGER_ADDRESS",
      "0x0000000000000000000000000000000000000000"
    ) as `0x${string}`,
    operatorPrivateKey: getEnv("OPERATOR_PRIVATE_KEY") as `0x${string}`,
    dryRun: getEnv("DRY_RUN", "true").toLowerCase() === "true",
    pollIntervalMs: parseInt(getEnv("POLL_INTERVAL_MS", "15000"), 10),
    minRebalanceProfitUsd: parseFloat(getEnv("MIN_REBALANCE_PROFIT_USD", "5")),
    cooldownBlocks: parseInt(getEnv("COOLDOWN_BLOCKS", "1"), 10),
    maxGasPriceGwei: parseFloat(getEnv("MAX_GAS_PRICE_GWEI", "100")),
    rangeWidthPercent: parseFloat(getEnv("RANGE_WIDTH_PERCENT", "5")),
  };
}
