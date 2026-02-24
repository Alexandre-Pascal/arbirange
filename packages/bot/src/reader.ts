/**
 * On-chain state reader for the ArbiRange bot.
 * Reads Vault state (tokenIdPosition, totalAssets, paused, operator, pool),
 * pool state (slot0, liquidity, tickSpacing), and position details (tickLower, tickUpper, liquidity).
 * Uses multicall on non-local chains; separate readContract calls on chainId 31337 (no multicall3).
 */
import { createPublicClient, http, type Address } from "viem";
import type { Config } from "./config";

/* Minimal ABIs for the contracts we read from. */
const vaultAbi = [
  {
    inputs: [],
    name: "tokenIdPosition",
    outputs: [{ name: "", type: "uint256", internalType: "uint256" }],
    stateMutability: "view",
    type: "function",
  },
  {
    inputs: [],
    name: "totalAssets",
    outputs: [{ name: "", type: "uint256", internalType: "uint256" }],
    stateMutability: "view",
    type: "function",
  },
  {
    inputs: [],
    name: "paused",
    outputs: [{ name: "", type: "bool", internalType: "bool" }],
    stateMutability: "view",
    type: "function",
  },
  {
    inputs: [],
    name: "operator",
    outputs: [{ name: "", type: "address", internalType: "address" }],
    stateMutability: "view",
    type: "function",
  },
  {
    inputs: [],
    name: "pool",
    outputs: [{ name: "", type: "address", internalType: "address" }],
    stateMutability: "view",
    type: "function",
  },
] as const;

const poolAbi = [
  {
    inputs: [],
    name: "slot0",
    outputs: [
      { name: "sqrtPriceX96", type: "uint160", internalType: "uint160" },
      { name: "tick", type: "int24", internalType: "int24" },
      { name: "observationIndex", type: "uint16", internalType: "uint16" },
      { name: "observationCardinality", type: "uint16", internalType: "uint16" },
      { name: "observationCardinalityNext", type: "uint16", internalType: "uint16" },
      { name: "feeProtocol", type: "uint8", internalType: "uint8" },
      { name: "unlocked", type: "bool", internalType: "bool" },
    ],
    stateMutability: "view",
    type: "function",
  },
  {
    inputs: [],
    name: "liquidity",
    outputs: [{ name: "", type: "uint128", internalType: "uint128" }],
    stateMutability: "view",
    type: "function",
  },
  {
    inputs: [],
    name: "tickSpacing",
    outputs: [{ name: "", type: "int24", internalType: "int24" }],
    stateMutability: "view",
    type: "function",
  },
] as const;

const positionManagerAbi = [
  {
    inputs: [{ name: "tokenId", type: "uint256", internalType: "uint256" }],
    name: "positions",
    outputs: [
      { name: "nonce", type: "uint96", internalType: "uint96" },
      { name: "operator", type: "address", internalType: "address" },
      { name: "token0", type: "address", internalType: "address" },
      { name: "token1", type: "address", internalType: "address" },
      { name: "fee", type: "uint24", internalType: "uint24" },
      { name: "tickLower", type: "int24", internalType: "int24" },
      { name: "tickUpper", type: "int24", internalType: "int24" },
      { name: "liquidity", type: "uint128", internalType: "uint128" },
      { name: "feeGrowthInside0LastX128", type: "uint256", internalType: "uint256" },
      { name: "feeGrowthInside1LastX128", type: "uint256", internalType: "uint256" },
      { name: "tokensOwed0", type: "uint128", internalType: "uint128" },
      { name: "tokensOwed1", type: "uint128", internalType: "uint128" },
    ],
    stateMutability: "view",
    type: "function",
  },
] as const;

/** Vault on-chain state used by profitability and kill-switch. */
export type VaultState = {
  tokenIdPosition: bigint;
  totalAssets: bigint;
  paused: boolean;
  operator: Address;
  poolAddress: Address;
};

/** Uniswap V3 pool state (current price and tick spacing). */
export type PoolState = {
  sqrtPriceX96: bigint;
  currentTick: number;
  liquidity: bigint;
  tickSpacing: number;
};

/** LP position bounds and liquidity from the Position Manager. */
export type PositionInfo = {
  tickLower: number;
  tickUpper: number;
  liquidity: bigint;
};

/**
 * Reads vault state. Uses multicall on non-31337 chains; on local (31337) uses
 * parallel readContract calls because multicall3 may not be available.
 */
export async function readVaultState(
  config: Config,
  publicClient: ReturnType<typeof createPublicClient>
): Promise<VaultState> {
  const useMulticall = config.chainId !== 31337;
  if (useMulticall) {
    const [tokenIdPosition, totalAssets, paused, operator, poolAddress] = await publicClient.multicall({
      contracts: [
        { address: config.vaultAddress, abi: vaultAbi, functionName: "tokenIdPosition" },
        { address: config.vaultAddress, abi: vaultAbi, functionName: "totalAssets" },
        { address: config.vaultAddress, abi: vaultAbi, functionName: "paused" },
        { address: config.vaultAddress, abi: vaultAbi, functionName: "operator" },
        { address: config.vaultAddress, abi: vaultAbi, functionName: "pool" },
      ],
    });
    return {
      tokenIdPosition: BigInt(tokenIdPosition.status === "success" ? tokenIdPosition.result : 0),
      totalAssets: BigInt(totalAssets.status === "success" ? totalAssets.result : 0),
      paused: paused.status === "success" ? paused.result : true,
      operator: (operator.status === "success" ? operator.result : "0x0000000000000000000000000000000000000000") as Address,
      poolAddress: (poolAddress.status === "success" ? poolAddress.result : config.poolAddress) as Address,
    };
  }
  const [tokenIdPosition, totalAssets, paused, operator, poolAddress] = await Promise.all([
    publicClient.readContract({ address: config.vaultAddress, abi: vaultAbi, functionName: "tokenIdPosition" }),
    publicClient.readContract({ address: config.vaultAddress, abi: vaultAbi, functionName: "totalAssets" }),
    publicClient.readContract({ address: config.vaultAddress, abi: vaultAbi, functionName: "paused" }),
    publicClient.readContract({ address: config.vaultAddress, abi: vaultAbi, functionName: "operator" }),
    publicClient.readContract({ address: config.vaultAddress, abi: vaultAbi, functionName: "pool" }),
  ]);
  return {
    tokenIdPosition: BigInt(tokenIdPosition),
    totalAssets: BigInt(totalAssets),
    paused: paused,
    operator: operator as Address,
    poolAddress: (poolAddress as Address) || config.poolAddress,
  };
}

/**
 * Reads pool state (slot0, liquidity, tickSpacing). Same multicall vs single-call
 * strategy as readVaultState depending on chainId.
 */
export async function readPoolState(
  config: Config,
  poolAddress: Address,
  publicClient: ReturnType<typeof createPublicClient>
): Promise<PoolState> {
  const useMulticall = config.chainId !== 31337;
  if (useMulticall) {
    const [slot0, liquidity, tickSpacing] = await publicClient.multicall({
      contracts: [
        { address: poolAddress, abi: poolAbi, functionName: "slot0" },
        { address: poolAddress, abi: poolAbi, functionName: "liquidity" },
        { address: poolAddress, abi: poolAbi, functionName: "tickSpacing" },
      ],
    });
    const s = slot0.status === "success" ? slot0.result : [0n, 0, 0, 0, 0, 0, false];
    return {
      sqrtPriceX96: BigInt(s[0]),
      currentTick: Number(s[1]),
      liquidity: BigInt(liquidity.status === "success" ? liquidity.result : 0),
      tickSpacing: tickSpacing.status === "success" ? Number(tickSpacing.result) : 60,
    };
  }
  const [slot0, liquidity, tickSpacing] = await Promise.all([
    publicClient.readContract({ address: poolAddress, abi: poolAbi, functionName: "slot0" }),
    publicClient.readContract({ address: poolAddress, abi: poolAbi, functionName: "liquidity" }),
    publicClient.readContract({ address: poolAddress, abi: poolAbi, functionName: "tickSpacing" }),
  ]);
  return {
    sqrtPriceX96: BigInt(slot0[0]),
    currentTick: Number(slot0[1]),
    liquidity: BigInt(liquidity),
    tickSpacing: Number(tickSpacing),
  };
}

/**
 * Reads position bounds and liquidity for the given NFT tokenId.
 * Returns null if tokenId is 0 (no position).
 */
export async function readPosition(
  positionManagerAddress: Address,
  tokenId: bigint,
  publicClient: ReturnType<typeof createPublicClient>
): Promise<PositionInfo | null> {
  if (tokenId === 0n) return null;
  const result = await publicClient.readContract({
    address: positionManagerAddress,
    abi: positionManagerAbi,
    functionName: "positions",
    args: [tokenId],
  });
  return {
    tickLower: Number(result[5]),
    tickUpper: Number(result[6]),
    liquidity: result[7],
  };
}
