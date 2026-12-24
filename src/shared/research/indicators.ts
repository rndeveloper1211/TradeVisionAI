import { dayOpen, type Candle } from "../chart-strategies";
import type { Settings } from "./config";
export const high = (b: Candle[]) => Math.max(...b.map((x) => x.high));
export const low = (b: Candle[]) => Math.min(...b.map((x) => x.low));
export const range = (b: Candle) => b.high - b.low;
export const body = (b: Candle) =>
  range(b) > 0 ? Math.abs(b.close - b.open) / range(b) : 0;
export const average = (xs: number[]) =>
  xs.reduce((s, x) => s + x, 0) / xs.length;
export function smooth(period: number, alpha = 2 / (period + 1)) {
  let count = 0,
    sum = 0,
    value = NaN;
  return (x: number) => {
    if (!Number.isFinite(x)) return NaN;
    if (++count <= period) {
      sum += x;
      if (count === period) value = sum / period;
    } else value += alpha * (x - value);
    return value;
  };
}
export function aggregate(rows: Candle[], minutes: number, base = 1) {
  if (minutes === base) return rows;
  if (minutes % base) return [];
  const out: Candle[] = [];
  const n = minutes / base;
  for (let i = 0; i + n <= rows.length; i++) {
    const first = rows[i]!,
      last = rows[i + n - 1]!;
    if (
      (first.time - dayOpen(first.time)) % (minutes * 60) ||
      last.time - first.time !== (n - 1) * base * 60
    )
      continue;
    const block = rows.slice(i, i + n);
    out.push({
      time: first.time,
      open: first.open,
      high: high(block),
      low: low(block),
      close: last.close,
      volume: block.every((b) => b.volume !== undefined && b.volume >= 0)
        ? block.reduce((v, b) => v + b.volume!, 0)
        : undefined,
    });
    i += n - 1;
  }
  return out;
}
export function sessionVolumeStats() {
  let volume = 0;
  let vwap = 0;
  let m2 = 0;
  let reliable = true;
  return (bar: Candle) => {
    if (bar.time === dayOpen(bar.time)) {
      volume = vwap = m2 = 0;
      reliable = true;
    }
    const weight = bar.volume;
    if (weight === undefined || !Number.isFinite(weight) || weight < 0)
      reliable = false;
    else if (weight > 0) {
      const typical = (bar.high + bar.low + bar.close) / 3;
      const delta = typical - vwap;
      volume += weight;
      vwap += (weight * delta) / volume;
      m2 += weight * delta * (typical - vwap);
    }
    return {
      vwap: reliable && volume > 0 ? vwap : NaN,
      sd: reliable && volume > 0 ? Math.sqrt(Math.max(0, m2 / volume)) : NaN,
    };
  };
}

export function indicators(p: Settings) {
  const atr = smooth(p.atr, 1 / p.atr),
    tr = smooth(p.adxPeriod, 1 / p.adxPeriod),
    plus = smooth(p.adxPeriod, 1 / p.adxPeriod),
    minus = smooth(p.adxPeriod, 1 / p.adxPeriod),
    adx = smooth(p.adxPeriod, 1 / p.adxPeriod);
  const fast = smooth(p.bigFast),
    slow = smooth(p.bigSlow),
    mf = smooth(p.momentumFast),
    ms = smooth(p.momentumSlow),
    trend = smooth(p.trendEma);
  const closes: number[] = [],
    widths: number[] = [];
  const volumeStats = sessionVolumeStats();
  let prev: Candle | undefined;
  let previousAtr = NaN;
  return (b: Candle) => {
    const r = Math.max(
      range(b),
      Math.abs(b.high - (prev?.close ?? b.open)),
      Math.abs(b.low - (prev?.close ?? b.open)),
    );
    const up = prev ? b.high - prev.high : 0,
      down = prev ? prev.low - b.low : 0;
    const scale = prev ? tr(r) : NaN;
    const pos = prev ? plus(up > down && up > 0 ? up : 0) : NaN,
      neg = prev ? minus(down > up && down > 0 ? down : 0) : NaN;
    const strength = adx(
      !Number.isFinite(scale)
        ? NaN
        : pos + neg === 0
          ? 0
          : (100 * Math.abs(pos - neg)) / (pos + neg),
    );
    closes.push(b.close);
    if (closes.length > p.bandPeriod) closes.shift();
    const mean = average(closes);
    const width =
      closes.length === p.bandPeriod
        ? (2 *
            p.bandMultiplier *
            Math.sqrt(average(closes.map((x) => (x - mean) ** 2)))) /
          mean
        : NaN;
    const threshold =
      widths.length === p.bandHistory
        ? [...widths].sort((a, b) => a - b)[
            Math.max(0, Math.ceil(p.percentile * p.bandHistory) - 1)
          ]!
        : NaN;
    if (Number.isFinite(width)) {
      widths.push(width);
      if (widths.length > p.bandHistory) widths.shift();
    }
    const data = {
      ...b,
      atr: previousAtr,
      fast: fast(b.close),
      slow: slow(b.close),
      mf: mf(b.close),
      ms: ms(b.close),
      trend: trend(b.close),
      width,
      threshold,
      adx: strength,
      ...volumeStats(b),
    };
    previousAtr = atr(r);
    prev = b;
    return data;
  };
}
export type Point = ReturnType<ReturnType<typeof indicators>>;
