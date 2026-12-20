import type { Candle } from "../chart-strategies";
import { smooth } from "./indicators";

export const trendLines = [
  ["sma9", "SMA 9", "#9333ea"],
  ["ema9", "EMA 9", "#2563eb"],
  ["ema15", "EMA 15", "#d97706"],
] as const;

// Always warm up on the full closed session, even for a zoomed chart.
export function sessionAverages(bars: readonly Candle[], step: number) {
  let fast = smooth(9),
    slow = smooth(15);
  const closes: number[] = [];
  return bars.map(({ time, close }, i) => {
    if (i && bars[i - 1]!.time + step !== time) {
      fast = smooth(9);
      slow = smooth(15);
      closes.length = 0;
    }
    closes.push(close);
    if (closes.length > 9) closes.shift();
    const sma9 =
      closes.length === 9 ? closes.reduce((a, b) => a + b, 0) / 9 : NaN;
    return { time, close, sma9, ema9: fast(close), ema15: slow(close) };
  });
}

type Averages = ReturnType<typeof sessionAverages>[number];

// Decimal closes can produce slightly different sums for equal averages.
function compare(a: number, b: number) {
  const tolerance = 16 * Number.EPSILON * Math.max(Math.abs(a), Math.abs(b));
  return Math.abs(a - b) <= tolerance ? 0 : Math.sign(a - b);
}

export function trendDirection({
  sma9,
  ema9,
  ema15,
}: Pick<Averages, "sma9" | "ema9" | "ema15">) {
  if (!Number.isFinite(ema15)) return "Warm-up";
  const side = compare(sma9, ema15);
  if (!side || side !== compare(ema9, ema15)) return "Mixed";
  return side > 0 ? "Up" : "Down";
}

export function trendRejection(
  sign: number,
  prev: Averages,
  bar: Averages,
  stage: "Big Bar" | "Confirmation",
) {
  const expected = sign === 1 ? "Up" : "Down";
  // A breakout cannot establish its own prior trend.
  if (stage === "Big Bar") {
    if (!Number.isFinite(prev.ema15)) return "Waiting for 15 prior closes";
    if (trendDirection(prev) !== expected)
      return "No matching trend before Big Bar";
  }
  if (trendDirection(bar) !== expected) return stage + " lost trend";
  if (
    compare(bar.close, bar.ema9) !== sign ||
    compare(bar.close, bar.sma9) !== sign
  )
    return stage + " close inside or against trend";
  if (trendLines.some(([key]) => compare(bar[key], prev[key]) !== sign))
    return stage + " slope mismatch";
}
