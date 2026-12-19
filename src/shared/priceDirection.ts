import type { Bar } from "./indices";
export type PriceMode = "bigbar" | "sweep";
export function medianRange(prior: readonly Bar[]) {
  if (prior.length !== 10) return NaN;
  const ranges = prior.map((b) => b.high - b.low).sort((a, b) => a - b);
  return (ranges[4]! + ranges[5]!) / 2;
}
export function isBigBar(prior: readonly Bar[], bar: Bar) {
  const median = medianRange(prior);
  const range = bar.high - bar.low;
  return (
    median > 0 &&
    range >= 1.8 * median &&
    Math.abs(bar.close - bar.open) >= 0.7 * range
  );
}
// Both rules use the ten bars BEFORE the setup. Confirmation must be the
// next contiguous close. The plotted time is the confirmation candle.
export function direction(
  mode: PriceMode,
  prior: Bar[],
  setup: Bar,
  next: Bar,
) {
  const high = Math.max(...prior.map((b) => b.high));
  const low = Math.min(...prior.map((b) => b.low));
  const range = setup.high - setup.low;
  if (range <= 0 || (setup.high > high && setup.low < low)) return 0;
  let side = 0;
  if (mode === "bigbar") {
    if (!isBigBar(prior, setup)) return 0;
    if (setup.close > high && setup.close > setup.open) side = 1;
    if (setup.close < low && setup.close < setup.open) side = -1;
  } else {
    if (setup.close <= low || setup.close >= high) return 0;
    const lower = Math.min(setup.open, setup.close) - setup.low;
    const upper = setup.high - Math.max(setup.open, setup.close);
    if (setup.low < low && lower >= 0.35 * range) side = 1;
    if (setup.high > high && upper >= 0.35 * range) side = -1;
  }
  if (
    side === 1 &&
    next.close > setup.high &&
    next.close > next.open &&
    next.low >= setup.low
  )
    return 1;
  if (
    side === -1 &&
    next.close < setup.low &&
    next.close < next.open &&
    next.high <= setup.high
  )
    return -1;
  return 0;
}
