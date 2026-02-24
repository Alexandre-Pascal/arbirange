/**
 * Profitability logic: decides whether the bot should trigger a rebalance.
 * Rebalance when: no position / zero liquidity, or current tick is out of range
 * or near the range edge; and gas price is below the configured maximum.
 */
import type { Config } from "./config";
import type { VaultState, PoolState, PositionInfo } from "./reader";

export type ProfitabilityResult = {
  /** True if the bot should call Vault.rebalance. */
  shouldRebalance: boolean;
  /** Short reason for logging (e.g. "in_range", "out_of_range", "no_position_or_zero_liquidity"). */
  reason: string;
  gasCostWei?: bigint;
  netBenefitUsd?: number;
};

/**
 * Determines if a rebalance is worthwhile.
 * - Skip if gas price is above maxGasPriceGwei.
 * - Skip if vault has no assets.
 * - Rebalance if there is no position or position has zero liquidity (deploy idle into LP).
 * - Rebalance if current tick is outside [tickLower, tickUpper] or within 10% of either edge.
 * - Otherwise skip (in range and not near edge).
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

  /* No LP position or position is empty: deploy all idle into a new range. */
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
  /* Consider "near edge" if within 10% of lower or upper bound (rebalance to recenter). */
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
