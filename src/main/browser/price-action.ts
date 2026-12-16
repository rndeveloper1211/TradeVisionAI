import type { Bar } from "./five-minute-patterns";

export type PriceMode = "bigbar" | "sweep";
export const priceNames = { bigbar: "Big Bar", sweep: "Liquidity Sweep" };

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
    const ranges = prior.map((b) => b.high - b.low).sort((a, b) => a - b);
    const median = (ranges[4]! + ranges[5]!) / 2;
    if (
      median <= 0 ||
      range < 1.8 * median ||
      Math.abs(setup.close - setup.open) < 0.7 * range
    )
      return 0;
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

// Input is cleaned, ordered and de-duplicated by the chart adapter.
export function priceSignals(
  mode: PriceMode,
  bars: readonly Bar[],
  step: number,
  now: number,
  stopPoints: number,
) {
  if (!Number.isFinite(stopPoints) || stopPoints <= 0)
    throw Error("Invalid stop distance.");
  const results = [];
  const open = (time: number) =>
    Math.floor((time + 19800) / 86400) * 86400 + 13500;
  let nextAllowed = 0;
  for (let i = 11; i < bars.length; i++) {
    const bar = bars[i]!,
      setup = bars[i - 1]!;
    const time = bar.time + step;
    const start = open(bar.time),
      end = start + 22500;
    if (time > now || time >= end || bar.time < nextAllowed) continue;
    const window = bars.slice(i - 11, i + 1);
    if (
      window[0]!.time < start ||
      window.some((b, j) => b.time !== bar.time - (11 - j) * step)
    )
      continue;
    const sign = direction(mode, window.slice(0, 10), setup, bar);
    if (!sign) continue;
    const entry = bar.close;
    const level = (distance: number) =>
      Number((entry + sign * distance).toFixed(6));
    const stop = level(-stopPoints),
      t1 = level(10),
      t2 = level(15);
    const outcome = (target: number) => {
      for (let j = i + 1; time + (j - i) * step <= end; j++) {
        const b = bars[j];
        const expected = bar.time + (j - i) * step;
        if (expected + step > now) return "pending";
        if (b?.time !== expected) return "missing";
        const hit = sign === 1 ? b.high >= target : b.low <= target;
        const stopped = sign === 1 ? b.low <= stop : b.high >= stop;
        if (hit && stopped) return "ambiguous";
        if (stopped) return "stop";
        if (hit) return "hit";
      }
      return "expired";
    };
    results.push({
      time,
      entry,
      side: sign === 1 ? "Long" : "Short",
      stop,
      t1,
      t2,
      first: outcome(t1),
      second: outcome(t2),
    });
    nextAllowed = bar.time + step * 5;
  }
  return results;
}
