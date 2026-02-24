import type { Config } from "./config";
import type { VaultState, PoolState, PositionInfo } from "./reader";

export type ProfitabilityResult = {
  shouldRebalance: boolean;
  reason: string;
  gasCostWei?: bigint;
  netBenefitUsd?: number;
};

/**
 * Simple profitability: rebalance when current tick is outside the position range
 * or near the edge, and gas cost is below a threshold.
 */
export function checkProfitability(
  config: Config,
  vault: VaultState,
  pool: PoolState,
  position: PositionInfo | null,
  gasCostWei: bigint
): ProfitabilityResult {
  const gasCostGwei = Number(gasCostWei) / 1e9;
  if (gasCostGwei > config.maxGasPriceGwei * 1e9) {
    return {
      shouldRebalance: false,
      reason: `gas_price_above_max: ${gasCostGwei} > ${config.maxGasPriceGwei}`,
      gasCostWei,
    };
  }

  if (vault.totalAssets === 0n) {
    return { shouldRebalance: false, reason: "no_assets", gasCostWei };
  }

  if (!position || position.liquidity === 0n) {
    return {
      shouldRebalance: true,
      reason: "no_position_or_zero_liquidity",
      gasCostWei,
      netBenefitUsd: config.minRebalanceProfitUsd,
    };
  }

  const { currentTick } = pool;
  const inRange = currentTick >= position.tickLower && currentTick <= position.tickUpper;
  const rangeSize = position.tickUpper - position.tickLower;
  const distanceFromLower = currentTick - position.tickLower;
  const distanceFromUpper = position.tickUpper - currentTick;
  const nearEdge = rangeSize > 0 && (distanceFromLower < rangeSize * 0.1 || distanceFromUpper < rangeSize * 0.1);

  if (!inRange || nearEdge) {
    return {
      shouldRebalance: true,
      reason: inRange ? "near_edge" : "out_of_range",
      gasCostWei,
      netBenefitUsd: config.minRebalanceProfitUsd,
    };
  }

  return {
    shouldRebalance: false,
    reason: "in_range",
    gasCostWei,
  };
}
