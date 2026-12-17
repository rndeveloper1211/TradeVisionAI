export type IndicatorConfig = Readonly<{
  atrPeriod: number;
  adxPeriod: number;
  emaFast: number;
  emaSlow: number;
  emaSlopeBars: number;
  bandPeriod: number;
  bandMultiplier: number;
  percentileHistory: number;
  efficiencyPeriod: number;
  pivotLeft: number;
  pivotRight: number;
}>;
export type MarketConfig = Readonly<{
  primaryMinutes: number;
  lowerMinutes: number;
  higherMinutes: number;
  additionalMinutes: readonly number[];
  maxDecisionLagSec: number;
  indicators: IndicatorConfig;
  regime: Readonly<{
    strongAdx: number;
    weakAdx: number;
    sidewaysAdx: number;
    strongDiGap: number;
    weakDiGap: number;
    strongSlopeAtr: number;
    weakSlopeAtr: number;
    strongSeparationAtr: number;
    weakSeparationAtr: number;
    strongEfficiency: number;
    weakEfficiency: number;
    sidewaysEfficiency: number;
    sidewaysSeparationAtr: number;
    highAtrPercentile: number;
    lowAtrPercentile: number;
    compressionWidthPercentile: number;
    breakoutLookback: number;
    breakoutMinDistanceAtr: number;
    breakoutMinBody: number;
    breakoutHoldBars: number;
    gapMinAtr: number;
    hysteresisBars: number;
  }>;
  breakout: Readonly<{
    minBody: number;
    maxAdverseWick: number;
    minRangeAtr: number;
    minDistanceAtr: number;
    maxExtensionAtr: number;
    retestToleranceAtr: number;
    maxRetestPenetrationAtr: number;
    minSweepAtr: number;
    followThroughBars: number;
    minFollowThroughAtr: number;
    minOppositionDistanceAtr: number;
    volumeLookback: number;
    minVolumeRatio: number;
    requireVolume: boolean;
    requireHigherAlignment: boolean;
    maxAttemptBars: number;
  }>;
  selection: Readonly<{
    minScore: number;
    minRewardRisk: number;
    rewardRiskFullScore: number;
    conflictMargin: number;
    correlationEntryAtr: number;
    correlationWindowSec: number;
    allowHighVolatility: boolean;
    allowPendingTransition: boolean;
    weights: Readonly<{
      regime: number;
      priceAction: number;
      rewardRisk: number;
      volume: number;
    }>;
  }>;
}>;
export const defaultMarketConfig: MarketConfig = {
  primaryMinutes: 5,
  lowerMinutes: 1,
  higherMinutes: 15,
  additionalMinutes: [3],
  maxDecisionLagSec: 30,
  indicators: {
    atrPeriod: 14,
    adxPeriod: 14,
    emaFast: 20,
    emaSlow: 50,
    emaSlopeBars: 5,
    bandPeriod: 20,
    bandMultiplier: 2,
    percentileHistory: 100,
    efficiencyPeriod: 10,
    pivotLeft: 3,
    pivotRight: 3,
  },
  regime: {
    strongAdx: 25,
    weakAdx: 18,
    sidewaysAdx: 20,
    strongDiGap: 10,
    weakDiGap: 3,
    strongSlopeAtr: 0.08,
    weakSlopeAtr: 0.02,
    strongSeparationAtr: 0.3,
    weakSeparationAtr: 0.08,
    strongEfficiency: 0.6,
    weakEfficiency: 0.25,
    sidewaysEfficiency: 0.35,
    sidewaysSeparationAtr: 0.35,
    highAtrPercentile: 0.85,
    lowAtrPercentile: 0.2,
    compressionWidthPercentile: 0.15,
    breakoutLookback: 10,
    breakoutMinDistanceAtr: 0.2,
    breakoutMinBody: 0.6,
    breakoutHoldBars: 3,
    gapMinAtr: 0.5,
    hysteresisBars: 2,
  },
  breakout: {
    minBody: 0.55,
    maxAdverseWick: 0.35,
    minRangeAtr: 0.8,
    minDistanceAtr: 0.15,
    maxExtensionAtr: 2,
    retestToleranceAtr: 0.2,
    maxRetestPenetrationAtr: 0.35,
    minSweepAtr: 0.1,
    followThroughBars: 0,
    minFollowThroughAtr: 0.1,
    minOppositionDistanceAtr: 0.35,
    volumeLookback: 10,
    minVolumeRatio: 1.2,
    requireVolume: false,
    requireHigherAlignment: false,
    maxAttemptBars: 20,
  },
  selection: {
    minScore: 60,
    minRewardRisk: 1.5,
    rewardRiskFullScore: 3,
    conflictMargin: 10,
    correlationEntryAtr: 0.5,
    correlationWindowSec: 900,
    allowHighVolatility: false,
    allowPendingTransition: false,
    weights: { regime: 40, priceAction: 35, rewardRisk: 15, volume: 10 },
  },
};
const finite = (v: number, name: string, min: number, max: number) => {
  if (!Number.isFinite(v) || v < min || v > max) throw new RangeError(name);
};
const integer = (v: number, name: string, min: number, max: number) => {
  finite(v, name, min, max);
  if (!Number.isSafeInteger(v)) throw new RangeError(name);
};
export function validateMarketConfig(c: MarketConfig): void {
  for (const t of [
    c.primaryMinutes,
    c.lowerMinutes,
    c.higherMinutes,
    ...c.additionalMinutes,
  ])
    integer(t, "timeframe", 1, 375);
  if (c.lowerMinutes > c.primaryMinutes || c.higherMinutes <= c.primaryMinutes)
    throw new RangeError("timeframe order");
  integer(c.maxDecisionLagSec, "decision lag", 0, 22_500);
  const i = c.indicators;
  for (const k of [
    "atrPeriod",
    "adxPeriod",
    "emaFast",
    "emaSlow",
    "emaSlopeBars",
    "bandPeriod",
    "percentileHistory",
    "efficiencyPeriod",
    "pivotLeft",
    "pivotRight",
  ] as const)
    integer(i[k], k, 1, 500);
  if (i.emaFast >= i.emaSlow || i.bandPeriod < 2)
    throw new RangeError("indicator periods");
  finite(i.bandMultiplier, "band multiplier", 0.000001, 100);
  const r = c.regime;
  for (const k of [
    "strongAdx",
    "weakAdx",
    "sidewaysAdx",
    "strongDiGap",
    "weakDiGap",
  ] as const)
    finite(r[k], k, 0, 100);
  for (const k of [
    "strongSlopeAtr",
    "weakSlopeAtr",
    "strongSeparationAtr",
    "weakSeparationAtr",
    "sidewaysSeparationAtr",
    "breakoutMinDistanceAtr",
    "gapMinAtr",
  ] as const)
    finite(r[k], k, 0, 100);
  for (const k of [
    "strongEfficiency",
    "weakEfficiency",
    "sidewaysEfficiency",
    "highAtrPercentile",
    "lowAtrPercentile",
    "compressionWidthPercentile",
    "breakoutMinBody",
  ] as const)
    finite(r[k], k, 0, 1);
  for (const k of [
    "breakoutLookback",
    "breakoutHoldBars",
    "hysteresisBars",
  ] as const)
    integer(r[k], k, 1, 500);
  if (
    r.strongAdx < r.weakAdx ||
    r.sidewaysAdx >= r.strongAdx ||
    r.strongDiGap < r.weakDiGap ||
    r.strongSlopeAtr < r.weakSlopeAtr ||
    r.strongSeparationAtr < r.weakSeparationAtr ||
    r.strongEfficiency < r.weakEfficiency ||
    r.highAtrPercentile <= r.lowAtrPercentile
  )
    throw new RangeError("regime threshold order");
  const b = c.breakout;
  for (const k of ["minBody", "maxAdverseWick"] as const) finite(b[k], k, 0, 1);
  for (const k of [
    "minRangeAtr",
    "minDistanceAtr",
    "maxExtensionAtr",
    "retestToleranceAtr",
    "maxRetestPenetrationAtr",
    "minSweepAtr",
    "minFollowThroughAtr",
    "minOppositionDistanceAtr",
    "minVolumeRatio",
  ] as const)
    finite(b[k], k, 0, 100);
  integer(b.followThroughBars, "follow through bars", 0, 100);
  integer(b.volumeLookback, "volume lookback", 1, 500);
  integer(b.maxAttemptBars, "max attempt bars", 1, 500);
  if (
    b.maxExtensionAtr < b.minDistanceAtr ||
    b.maxRetestPenetrationAtr < b.retestToleranceAtr ||
    b.maxAttemptBars < b.followThroughBars
  )
    throw new RangeError("breakout thresholds");
  for (const x of [
    b.requireVolume,
    b.requireHigherAlignment,
    c.selection.allowHighVolatility,
    c.selection.allowPendingTransition,
  ])
    if (typeof x !== "boolean") throw new RangeError("boolean config");
  const s = c.selection;
  finite(s.minScore, "minimum score", 0, 100);
  finite(s.conflictMargin, "conflict margin", 0, 100);
  finite(s.minRewardRisk, "minimum reward risk", 0.000001, 100);
  finite(s.rewardRiskFullScore, "reward risk full score", s.minRewardRisk, 100);
  finite(s.correlationEntryAtr, "correlation entry", 0, 100);
  integer(s.correlationWindowSec, "correlation window", 0, 22_500);
  const weights = [
    s.weights.regime,
    s.weights.priceAction,
    s.weights.rewardRisk,
    s.weights.volume,
  ];
  for (const w of weights) finite(w, "score weight", 0, 100);
  if (weights.reduce((a, v) => a + v, 0) <= 0)
    throw new RangeError("score weights");
}
