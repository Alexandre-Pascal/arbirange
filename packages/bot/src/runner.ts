/**
 * Rebalance cycle and main loop for the ArbiRange bot.
 * Each cycle: read vault/pool/position, check profitability, check kill-switch,
 * then if allowed call Vault.rebalance(tickLower, tickUpper, 0, 0, 0) with
 * a range centered on the current pool tick. The loop runs indefinitely with
 * pollIntervalMs delay between cycles.
 */
import {
  createPublicClient,
  createWalletClient,
  http,
  type Address,
  type Chain,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import type { Config } from "./config";
import { readVaultState, readPoolState, readPosition } from "./reader";
import { computeRangeTicks } from "./strategy";
import { checkProfitability } from "./profitability";
import { checkKillSwitch } from "./killSwitch";

/* ABI for the only write we perform: Vault.rebalance. */
const vaultAbi = [
  {
    inputs: [
      { name: "tickLower", type: "int24", internalType: "int24" },
      { name: "tickUpper", type: "int24", internalType: "int24" },
      { name: "liquidity", type: "uint128", internalType: "uint128" },
      { name: "amount0Min", type: "uint256", internalType: "uint256" },
      { name: "amount1Min", type: "uint256", internalType: "uint256" },
    ],
    name: "rebalance",
    outputs: [],
    stateMutability: "nonpayable",
    type: "function",
  },
] as const;

/** Builds viem Chain for the configured chainId (Foundry, Arbitrum One, Arbitrum Sepolia, or generic). */
function getChain(config: Config): Chain {
  const chainId = config.chainId;
  if (chainId === 31337) {
    return { id: 31337, name: "Foundry", nativeCurrency: { decimals: 18, name: "Ether", symbol: "ETH" }, rpcUrls: { default: { http: [config.rpcUrl] } } };
  }
  if (chainId === 42161) {
    return { id: 42161, name: "Arbitrum One", nativeCurrency: { decimals: 18, name: "Ether", symbol: "ETH" }, rpcUrls: { default: { http: [config.rpcUrl] } } };
  }
  if (chainId === 421614) {
    return { id: 421614, name: "Arbitrum Sepolia", nativeCurrency: { decimals: 18, name: "Ether", symbol: "ETH" }, rpcUrls: { default: { http: [config.rpcUrl] } } };
  }
  return { id: chainId, name: "Unknown", nativeCurrency: { decimals: 18, name: "Ether", symbol: "ETH" }, rpcUrls: { default: { http: [config.rpcUrl] } } };
}

/**
 * Runs one rebalance cycle: read state, decide whether to rebalance, and if so
 * send Vault.rebalance with a new range. Returns action "rebalance" with tx hash
 * or "skip" with reason.
 */
export async function runCycle(config: Config): Promise<{ action: "rebalance" | "skip"; reason: string; hash?: `0x${string}` }> {
  const chain = getChain(config);
  const transport = http(config.rpcUrl);
  const publicClient = createPublicClient({ chain, transport });
  const account = privateKeyToAccount(config.operatorPrivateKey as `0x${string}`);
  const walletClient = createWalletClient({ chain, transport, account });

  const vault = await readVaultState(config, publicClient);
  const poolAddress = vault.poolAddress;
  const pool = await readPoolState(config, poolAddress, publicClient);
  const position = await readPosition(
    config.positionManagerAddress as Address,
    vault.tokenIdPosition,
    publicClient
  );

  const gasPrice = await publicClient.getGasPrice();
  const gasLimit = 800000n;
  const gasCostWei = gasLimit * gasPrice;

  const profitability = checkProfitability(config, vault, pool, position, gasCostWei);
  if (!profitability.shouldRebalance) {
    return { action: "skip", reason: profitability.reason };
  }

  const kill = checkKillSwitch(config, vault, account.address);
  if (!kill.allowed) {
    return { action: "skip", reason: kill.reason };
  }

  /* New range centered on current tick; Vault uses its idle balance for mint (liquidity arg unused). */
  const { tickLower, tickUpper } = computeRangeTicks(
    pool.currentTick,
    pool.tickSpacing,
    config.rangeWidthPercent
  );

  const amount0Min = 0n;
  const amount1Min = 0n;
  const liquidity = 0n; /* Vault ignores this and mints with full idle balance. */

  const hash = await walletClient.writeContract({
    address: config.vaultAddress,
    abi: vaultAbi,
    functionName: "rebalance",
    args: [tickLower, tickUpper, liquidity, amount0Min, amount1Min],
    account,
    gas: gasLimit,
  });

  return { action: "rebalance", reason: profitability.reason, hash };
}

/**
 * Main loop: run a cycle every pollIntervalMs, log result (rebalance or skip), and continue.
 * Runs until process exit. Errors are logged but do not stop the loop.
 */
export async function runLoop(config: Config): Promise<void> {
  let lastBlock = 0n;
  const cooldownBlocks = BigInt(config.cooldownBlocks);

  // eslint-disable-next-line no-constant-condition
  while (true) {
    try {
      const result = await runCycle(config);
      const ts = new Date().toISOString();
      console.log(JSON.stringify({ ts, ...result }));

      if (result.action === "rebalance" && result.hash) {
        lastBlock = BigInt(Date.now());
      }
    } catch (err) {
      console.error(JSON.stringify({ ts: new Date().toISOString(), error: String(err) }));
    }

    await new Promise((r) => setTimeout(r, config.pollIntervalMs));
  }
}
