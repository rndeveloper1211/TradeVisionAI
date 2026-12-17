import type { Candle } from "../../src/shared/chart-strategies";
import {
  defaultMarketConfig,
  type MarketConfig,
  type SpotInput,
  type CandidateSignal,
  type BreakoutAttempt,
} from "../../src/shared/market-intelligence";

export const open = Date.parse("2025-01-02T09:15:00+05:30") / 1000;
export const instrumentId = "SYNTHETIC-NIFTY";
export const candle = (
  i: number,
  o: number,
  h: number,
  l: number,
  c: number,
  volume: number | undefined = 100,
  start = open,
): Candle => ({
  time: start + i * 60,
  open: o,
  high: h,
  low: l,
  close: c,
  volume,
});
export const cfg: MarketConfig = {
  ...defaultMarketConfig,
  primaryMinutes: 1,
  lowerMinutes: 1,
  higherMinutes: 3,
  additionalMinutes: [5, 15, 30, 75],
  indicators: {
    atrPeriod: 3,
    adxPeriod: 3,
    emaFast: 3,
    emaSlow: 7,
    emaSlopeBars: 2,
    bandPeriod: 5,
    bandMultiplier: 2,
    percentileHistory: 5,
    efficiencyPeriod: 5,
    pivotLeft: 1,
    pivotRight: 1,
  },
  regime: {
    ...defaultMarketConfig.regime,
    breakoutLookback: 5,
    breakoutMinBody: 0.95,
    breakoutHoldBars: 3,
  },
  breakout: { ...defaultMarketConfig.breakout, volumeLookback: 5 },
  selection: {
    ...defaultMarketConfig.selection,
    minScore: 35,
    allowHighVolatility: true,
  },
};
export function spot(
  bars: readonly Candle[],
  reliable = true,
  baseMinutes: SpotInput["baseMinutes"] = 1,
): SpotInput {
  return {
    kind: "SPOT_INDEX",
    instrumentId,
    baseMinutes,
    candles: bars,
    volumeReliability: reliable ? "RELIABLE_SAME_INSTRUMENT" : "UNAVAILABLE",
  };
}
export const trend = (
  n: number,
  d: 1 | -1 = 1,
  start = open,
  base = 1000,
  wing = 0.8,
): Candle[] =>
  Array.from({ length: n }, (_, i) => {
    const o = base + d * i * 2,
      c = o + d * 2;
    return candle(
      i,
      o,
      Math.max(o, c) + wing,
      Math.min(o, c) - wing,
      c,
      100,
      start,
    );
  });
export const sideways = (n: number, start = open): Candle[] =>
  Array.from({ length: n }, (_, i) =>
    candle(i, i % 2 ? 1001 : 1000, 1002, 999, i % 2 ? 1000 : 1001, 100, start),
  );
export const bullishBreak = candle(20, 1000, 1004.3, 999.8, 1004, 300);
export const bearishBreak = candle(20, 1000, 1000.2, 994.7, 995, 300);
export const fakeBreak = candle(20, 1000, 1005, 999.8, 1001, 300);
export const breakoutCfg: MarketConfig = {
  ...cfg,
  regime: { ...cfg.regime, breakoutMinBody: 0.55 },
};
export const breakAt = open + 21 * 60;
export const attempt: BreakoutAttempt = {
  kind: "CONTINUATION",
  level: { price: 1002, knownSec: open + 20 * 60 },
  breakoutCloseSec: breakAt,
  requireRetest: false,
};
export const signal = (
  strategy: string,
  side: 1 | -1,
  confirmed: number,
  entry: number,
  breakout?: BreakoutAttempt,
  detected = confirmed,
): CandidateSignal => ({
  instrumentId,
  timeframeMinutes: 1,
  strategy,
  version: "1.0.0",
  side,
  detected,
  confirmed,
  entry,
  stop: entry - side,
  target: entry + side * 3,
  breakout,
});
