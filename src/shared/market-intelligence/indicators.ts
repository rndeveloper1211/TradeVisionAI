import { dayOpen, type Candle } from "../chart-strategies";
import { indicators, smooth, body, range } from "../research/indicators";
import { defaults } from "../research/config";
import type { IndicatorConfig } from "./config";

export type IndicatorPoint = Readonly<{
  bar: Candle;
  atr: number | null;
  priorAtr: number | null;
  atrPercentile: number | null;
  adx: number | null;
  diPlus: number | null;
  diMinus: number | null;
  emaFast: number | null;
  emaSlow: number | null;
  emaSlopeAtr: number | null;
  emaSeparationAtr: number | null;
  bandwidth: number | null;
  bandwidthPercentile: number | null;
  efficiencyRatio: number | null;
  vwap: number | null;
  vwapDeviationAtr: number | null;
}>;
const finite = (n: number): number | null => (Number.isFinite(n) ? n : null);
const normalized = (n: number, d: number | null): number | null =>
  d !== null && d > 0 ? finite(n / d) : null;
/** Compare with prior observations only. Ties receive half weight, avoiding
 * falsely labeling a constant series as extreme. */
export function percentileRank(
  current: number | null,
  prior: readonly number[],
  count: number,
): number | null {
  if (current === null || prior.length < count) return null;
  let less = 0,
    equal = 0;
  for (const value of prior.slice(-count)) {
    const tolerance = 1e-12 * Math.max(1, Math.abs(value), Math.abs(current));
    if (Math.abs(value - current) <= tolerance) equal++;
    else if (value < current) less++;
  }
  return (less + 0.5 * equal) / count;
}
export function indicatorPoints(
  bars: readonly Candle[],
  p: IndicatorConfig,
): IndicatorPoint[] {
  // Reuse the strategy lab's EMA, previous ATR, ADX, bandwidth, VWAP.
  const calculate = indicators({
    ...defaults,
    atr: p.atrPeriod,
    adxPeriod: p.adxPeriod,
    momentumFast: p.emaFast,
    momentumSlow: p.emaSlow,
    bandPeriod: p.bandPeriod,
    bandMultiplier: p.bandMultiplier,
    bandHistory: p.percentileHistory,
  });
  const currentAtr = smooth(p.atrPeriod, 1 / p.atrPeriod),
    tr = smooth(p.adxPeriod, 1 / p.adxPeriod),
    plus = smooth(p.adxPeriod, 1 / p.adxPeriod),
    minus = smooth(p.adxPeriod, 1 / p.adxPeriod);
  let previous: Candle | undefined;
  const fastHistory: number[] = [],
    atrHistory: number[] = [],
    widthHistory: number[] = [],
    closes: number[] = [];
  return bars.map((b) => {
    const old = previous;
    const point = calculate(b);
    const trueRange = Math.max(
      range(b),
      Math.abs(b.high - (old?.close ?? b.open)),
      Math.abs(b.low - (old?.close ?? b.open)),
    );
    const atr = finite(currentAtr(trueRange)),
      priorAtr = finite(point.atr);
    let diPlus: number | null = null,
      diMinus: number | null = null;
    if (old) {
      const up = b.high - old.high,
        down = old.low - b.low;
      const scale = tr(trueRange),
        pos = plus(up > down && up > 0 ? up : 0),
        neg = minus(down > up && down > 0 ? down : 0);
      if (
        Number.isFinite(scale) &&
        Number.isFinite(pos) &&
        Number.isFinite(neg)
      ) {
        diPlus = scale > 0 ? finite((100 * pos) / scale) : 0;
        diMinus = scale > 0 ? finite((100 * neg) / scale) : 0;
      }
    }
    const priorFast = fastHistory.at(-p.emaSlopeBars);
    const slope =
      priorFast === undefined
        ? null
        : normalized((point.mf - priorFast) / p.emaSlopeBars, priorAtr);
    fastHistory.push(point.mf);
    if (fastHistory.length > p.emaSlopeBars) fastHistory.shift();
    closes.push(b.close);
    if (closes.length > p.efficiencyPeriod + 1) closes.shift();
    let efficiencyRatio: number | null = null;
    if (closes.length === p.efficiencyPeriod + 1) {
      const path = closes
        .slice(1)
        .reduce((acc, x, j) => acc + Math.abs(x - closes[j]!), 0);
      efficiencyRatio =
        path > 0 ? finite(Math.abs(b.close - closes[0]!) / path) : 0;
    }
    const width = finite(point.width);
    const atrPercentile = percentileRank(atr, atrHistory, p.percentileHistory);
    const bandwidthPercentile = percentileRank(
      width,
      widthHistory,
      p.percentileHistory,
    );
    if (atr !== null) {
      atrHistory.push(atr);
      if (atrHistory.length > p.percentileHistory) atrHistory.shift();
    }
    if (width !== null) {
      widthHistory.push(width);
      if (widthHistory.length > p.percentileHistory) widthHistory.shift();
    }
    previous = b;
    return {
      bar: b,
      atr,
      priorAtr,
      atrPercentile,
      adx: finite(point.adx),
      diPlus,
      diMinus,
      emaFast: finite(point.mf),
      emaSlow: finite(point.ms),
      emaSlopeAtr: slope,
      emaSeparationAtr: normalized(point.mf - point.ms, priorAtr),
      bandwidth: width,
      bandwidthPercentile,
      efficiencyRatio,
      vwap: finite(point.vwap),
      vwapDeviationAtr: normalized(b.close - point.vwap, priorAtr),
    };
  });
}
export type Pivot = Readonly<{
  kind: "HIGH" | "LOW";
  price: number;
  openSec: number;
  confirmedSec: number;
}>;
export type Structure = Readonly<{
  state:
    | "HIGHER_HIGHS_HIGHER_LOWS"
    | "LOWER_HIGHS_LOWER_LOWS"
    | "MIXED"
    | "UNCONFIRMED";
  higherHigh: boolean | null;
  higherLow: boolean | null;
  lowerHigh: boolean | null;
  lowerLow: boolean | null;
  pivots: readonly Pivot[];
}>;
export function confirmedStructure(
  bars: readonly Candle[],
  minutes: number,
  left: number,
  right: number,
): Structure {
  const pivots: Pivot[] = [];
  for (let i = left; i + right < bars.length; i++) {
    const b = bars[i]!;
    const window = bars.slice(i - left, i + right + 1);
    // Do not confirm a pivot across an overnight break or missing bar.
    if (window.some((v, j) => v.time !== window[0]!.time + j * minutes * 60))
      continue;
    const other = window.filter((_, j) => j !== left);
    const confirmedSec = bars[i + right]!.time + minutes * 60;
    if (other.every((v) => b.high > v.high))
      pivots.push({
        kind: "HIGH",
        price: b.high,
        openSec: b.time,
        confirmedSec,
      });
    if (other.every((v) => b.low < v.low))
      pivots.push({ kind: "LOW", price: b.low, openSec: b.time, confirmedSec });
  }
  const highs = pivots.filter((p) => p.kind === "HIGH").slice(-2);
  const lows = pivots.filter((p) => p.kind === "LOW").slice(-2);
  const hh = highs.length === 2 ? highs[1]!.price > highs[0]!.price : null;
  const lh = highs.length === 2 ? highs[1]!.price < highs[0]!.price : null;
  const hl = lows.length === 2 ? lows[1]!.price > lows[0]!.price : null;
  const ll = lows.length === 2 ? lows[1]!.price < lows[0]!.price : null;
  return {
    state:
      hh === null || hl === null
        ? "UNCONFIRMED"
        : hh && hl
          ? "HIGHER_HIGHS_HIGHER_LOWS"
          : lh && ll
            ? "LOWER_HIGHS_LOWER_LOWS"
            : "MIXED",
    higherHigh: hh,
    higherLow: hl,
    lowerHigh: lh,
    lowerLow: ll,
    pivots,
  };
}
export function volumeRatio(
  bars: readonly Candle[],
  index: number,
  lookback: number,
  reliable: boolean,
): number | null {
  if (!reliable || index < lookback) return null;
  const b = bars[index]!;
  const prior = bars.slice(index - lookback, index);
  if (
    prior.some((x) => dayOpen(x.time) !== dayOpen(b.time)) ||
    [...prior, b].some(
      (x) =>
        x.volume === undefined || !Number.isFinite(x.volume) || x.volume < 0,
    )
  )
    return null;
  const average = prior.reduce((sum, x) => sum + x.volume!, 0) / lookback;
  return average > 0 && Number.isFinite(average)
    ? finite(b.volume! / average)
    : null;
}
export const bodyRatio = body;
