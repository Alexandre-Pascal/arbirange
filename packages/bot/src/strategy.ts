/**
 * Strategy: center a range around the current tick with a configurable width.
 * Ticks are rounded to the pool's tickSpacing.
 */

const MIN_TICK = -887272;
const MAX_TICK = 887272;

export function nearestUsableTick(tick: number, tickSpacing: number): number {
  const rounded = Math.round(tick / tickSpacing) * tickSpacing;
  if (rounded < MIN_TICK) return rounded + tickSpacing;
  if (rounded > MAX_TICK) return rounded - tickSpacing;
  return rounded;
}

/**
 * Compute tickLower and tickUpper centered on currentTick.
 * rangeWidthPercent is the half-width in percent (e.g. 5 => ±5% around current).
 * Approximate: tick range ~ 2 * ln(1 + rangeWidth/100) / ln(1.0001) ~ 2 * (rangeWidth/100) / 0.0001 = 200 * rangeWidth.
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
