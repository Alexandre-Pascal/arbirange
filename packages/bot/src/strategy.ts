/**
 * Range strategy: compute tickLower and tickUpper for the LP position.
 * The range is centered on the pool's current tick with a configurable width
 * (rangeWidthPercent). All ticks are rounded to the pool's tickSpacing so they
 * are valid for Uniswap V3.
 */

/** Uniswap V3 min/max tick constants (same as in TickMath). */
const MIN_TICK = -887272;
const MAX_TICK = 887272;

/**
 * Rounds a tick to the nearest valid tick for the pool (multiple of tickSpacing).
 * Clamps to [MIN_TICK, MAX_TICK] by nudging one step if out of bounds.
 */
export function nearestUsableTick(tick: number, tickSpacing: number): number {
  const rounded = Math.round(tick / tickSpacing) * tickSpacing;
  if (rounded < MIN_TICK) return rounded + tickSpacing;
  if (rounded > MAX_TICK) return rounded - tickSpacing;
  return rounded;
}

/**
 * Computes tickLower and tickUpper centered on currentTick.
 * rangeWidthPercent is the half-width in percent (e.g. 5 => ±5% around current price).
 * Uses the approximation: tick range ~ 200 * rangeWidthPercent (from ln(1+r)/ln(1.0001)).
 * Ensures tickLower < tickUpper; if rounding would make them equal, uses one tickSpacing each side.
 */
export function computeRangeTicks(
  currentTick: number,
  tickSpacing: number,
  rangeWidthPercent: number
): { tickLower: number; tickUpper: number } {
  const halfWidthTicks = Math.max(
    tickSpacing,
    Math.floor((200 * rangeWidthPercent) / 2)
  );
  const tickLower = nearestUsableTick(currentTick - halfWidthTicks, tickSpacing);
  const tickUpper = nearestUsableTick(currentTick + halfWidthTicks, tickSpacing);
  if (tickLower >= tickUpper) {
    return {
      tickLower: nearestUsableTick(currentTick - tickSpacing, tickSpacing),
      tickUpper: nearestUsableTick(currentTick + tickSpacing, tickSpacing),
    };
  }
  return { tickLower, tickUpper };
}
