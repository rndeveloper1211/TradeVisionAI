import type { Bar } from "./indices";
export type Candle = Bar & { volume?: number };
export const dayOpen = (t: number) =>
  Math.floor((t + 19800) / 86400) * 86400 + 13500;
export const prices = ["open", "high", "low", "close"] as const;
export function validateBars(rows: Candle[], asOf: number, step = 300) {
  const seen = new Set<number>();
  const out: Candle[] = [];
  for (const b of rows) {
    const t = b.time,
      delta = t - dayOpen(t);
    if (
      !Number.isSafeInteger(t) ||
      t > asOf ||
      delta < 0 ||
      delta + step > 22500 ||
      delta % step ||
      seen.has(t) ||
      prices.some((k) => !Number.isFinite(b[k]) || b[k] <= 0) ||
      b.high < Math.max(b.open, b.close) ||
      b.low > Math.min(b.open, b.close)
    )
      throw Error("Unreliable OHLC, duplicate or misaligned timestamp.");
    seen.add(t);
    if (t + step <= asOf) out.push(b);
  }
  return out.sort((a, b) => a.time - b.time);
}
export function compareBars(a: Candle[], b: Candle[]) {
  const reference = new Map(b.map((r) => [r.time, r]));
  let matched = 0,
    different = 0,
    maxDeviation = 0;
  for (const r of a) {
    const other = reference.get(r.time);
    if (!other) continue;
    matched++;
    const diff = Math.max(...prices.map((k) => Math.abs(r[k] - other[k])));
    maxDeviation = Math.max(diff, maxDeviation);
    if (diff > 1e-7) different++;
  }
  return {
    matched,
    different,
    maxDeviation,
    unmatched: a.length - matched,
    referenceOnly: b.length - matched,
  };
}
