import "dotenv/config";

const getEnv = (key: string, defaultValue?: string): string => {
  const v = process.env[key] ?? defaultValue;
  if (!v) throw new Error(`Missing env: ${key}`);
  return v;
};

export type Config = {
  chainId: number;
  rpcUrl: string;
  vaultAddress: `0x${string}`;
  poolAddress: `0x${string}`;
  positionManagerAddress: `0x${string}`;
  operatorPrivateKey: `0x${string}`;
  dryRun: boolean;
  pollIntervalMs: number;
  minRebalanceProfitUsd: number;
  cooldownBlocks: number;
  maxGasPriceGwei: number;
  rangeWidthPercent: number;
};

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
