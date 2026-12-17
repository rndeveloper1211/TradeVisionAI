import { dayOpen } from "../chart-strategies";
import { high, low, body } from "../research/indicators";
import {
  confirmedStructure,
  indicatorPoints,
  type IndicatorPoint,
  type Structure,
} from "./indicators";
import { frameAt, type MarketData } from "./timeframes";
import {
  sideDirection,
  type Direction,
  type TrendRegime,
  type VolatilityRegime,
  type MarketRegime,
  type DataStatus,
} from "./types";
import type { MarketConfig } from "./config";

export type OpeningGap = Readonly<{
  kind: "GAP_UP" | "GAP_DOWN" | "FLAT" | "UNKNOWN";
  points: number | null;
  percent: number | null;
  atrUnits: number | null;
}>;
export type BreakoutRegime = Readonly<{
  direction: Direction;
  level: number | null;
  confirmedSec: number | null;
  fromCompression: boolean;
}>;
export type Classification = Readonly<{
  regime: MarketRegime;
  trend: TrendRegime;
  volatility: VolatilityRegime;
  bias: Direction;
  breakoutDirection: Direction;
}>;
export type RegimeObservation = Readonly<{
  instrumentId: string;
  primaryMinutes: number;
  decisionSec: number;
  sessionOpenSec: number;
  status: DataStatus;
  reasons: readonly string[];
  raw: Classification;
  indicators: IndicatorPoint | null;
  structure: Structure | null;
  gap: OpeningGap;
  breakout: BreakoutRegime;
  trendStrength: number | null;
}>;
const unknown: Classification = {
  regime: "UNCERTAIN",
  trend: "UNCERTAIN",
  volatility: "UNKNOWN",
  bias: "NEUTRAL",
  breakoutDirection: "NEUTRAL",
};
const noGap: OpeningGap = {
  kind: "UNKNOWN",
  points: null,
  percent: null,
  atrUnits: null,
};
const noBreak: BreakoutRegime = {
  direction: "NEUTRAL",
  level: null,
  confirmedSec: null,
  fromCompression: false,
};

function volatility(p: IndicatorPoint, c: MarketConfig): VolatilityRegime {
  if (p.atrPercentile === null || p.bandwidthPercentile === null)
    return "UNKNOWN";
  const r = c.regime;
  if (p.atrPercentile >= r.highAtrPercentile) return "HIGH_VOLATILITY";
  if (
    p.bandwidthPercentile <= r.compressionWidthPercentile &&
    p.atrPercentile <= r.lowAtrPercentile
  )
    return "VOLATILITY_COMPRESSION";
  if (p.atrPercentile <= r.lowAtrPercentile) return "LOW_VOLATILITY";
  return "NORMAL";
}
function trend(p: IndicatorPoint, s: Structure, c: MarketConfig): TrendRegime {
  const {
    adx,
    diPlus,
    diMinus,
    emaSlopeAtr,
    emaSeparationAtr,
    efficiencyRatio,
  } = p;
  if (
    adx === null ||
    diPlus === null ||
    diMinus === null ||
    emaSlopeAtr === null ||
    emaSeparationAtr === null ||
    efficiencyRatio === null
  )
    return "UNCERTAIN";
  const r = c.regime;
  for (const d of [1, -1] as const) {
    if (
      (d === 1 && s.state === "LOWER_HIGHS_LOWER_LOWS") ||
      (d === -1 && s.state === "HIGHER_HIGHS_HIGHER_LOWS")
    )
      continue;
    const strong =
      adx >= r.strongAdx &&
      d * (diPlus - diMinus) >= r.strongDiGap &&
      d * emaSlopeAtr >= r.strongSlopeAtr &&
      d * emaSeparationAtr >= r.strongSeparationAtr &&
      efficiencyRatio >= r.strongEfficiency;
    const weak =
      adx >= r.weakAdx &&
      d * (diPlus - diMinus) >= r.weakDiGap &&
      d * emaSlopeAtr >= r.weakSlopeAtr &&
      d * emaSeparationAtr >= r.weakSeparationAtr &&
      efficiencyRatio >= r.weakEfficiency;
    // Require direction even under zero thresholds.
    if (
      d * (diPlus - diMinus) > 0 &&
      d * emaSlopeAtr > 0 &&
      d * emaSeparationAtr > 0 &&
      (strong || weak)
    )
      return d === 1
        ? strong
          ? "STRONG_BULLISH"
          : "WEAK_BULLISH"
        : strong
          ? "STRONG_BEARISH"
          : "WEAK_BEARISH";
  }
  if (
    adx <= r.sidewaysAdx &&
    efficiencyRatio <= r.sidewaysEfficiency &&
    Math.abs(emaSeparationAtr) <= r.sidewaysSeparationAtr
  )
    return "SIDEWAYS";
  return "UNCERTAIN";
}
const trendBias = (t: TrendRegime): Direction =>
  t.endsWith("BULLISH")
    ? "BULLISH"
    : t.endsWith("BEARISH")
      ? "BEARISH"
      : "NEUTRAL";
function breakoutRegime(
  points: readonly IndicatorPoint[],
  c: MarketConfig,
  decisionSec: number,
): BreakoutRegime {
  const r = c.regime,
    step = c.primaryMinutes * 60,
    session = dayOpen(decisionSec - 1);
  for (
    let i = points.length - 1;
    i >= Math.max(r.breakoutLookback, points.length - r.breakoutHoldBars);
    i--
  ) {
    const p = points[i]!,
      last = points[i - 1]!;
    if (
      dayOpen(p.bar.time) !== session ||
      p.priorAtr === null ||
      p.priorAtr <= 0 ||
      body(p.bar) < r.breakoutMinBody
    )
      continue;
    const prior = points.slice(i - r.breakoutLookback, i).map((x) => x.bar);
    if (prior.some((b) => dayOpen(b.time) !== session)) continue;
    for (const side of [1, -1] as const) {
      const level = side === 1 ? high(prior) : low(prior);
      if (
        side * (p.bar.close - level) <= 0 ||
        side * (p.bar.close - p.bar.open) <= 0 ||
        (side * (p.bar.close - level)) / p.priorAtr < r.breakoutMinDistanceAtr
      )
        continue;
      if (points.slice(i + 1).some((x) => side * (x.bar.close - level) <= 0))
        continue;
      return {
        direction: sideDirection(side),
        level,
        confirmedSec: p.bar.time + step,
        fromCompression: volatility(last, c) === "VOLATILITY_COMPRESSION",
      };
    }
  }
  return noBreak;
}
export function observeRegime(
  data: MarketData,
  c: MarketConfig,
): RegimeObservation {
  const base = {
    instrumentId: data.instrumentId,
    primaryMinutes: c.primaryMinutes,
    decisionSec: data.decisionSec,
    sessionOpenSec: data.sessionOpenSec,
  };
  const unavailable = (
    status: DataStatus,
    reasons: readonly string[],
    p: IndicatorPoint | null = null,
    structure: Structure | null = null,
    gap: OpeningGap = noGap,
  ): RegimeObservation => ({
    ...base,
    status,
    reasons,
    raw: unknown,
    indicators: p,
    structure,
    gap,
    breakout: noBreak,
    trendStrength: p?.adx ?? null,
  });
  if (data.status !== "READY") return unavailable(data.status, data.reasons);
  const frame = frameAt(data, c.primaryMinutes);
  if (!frame || frame.status !== "READY")
    return unavailable("INSUFFICIENT_DATA", ["PRIMARY_TIMEFRAME_UNAVAILABLE"]);
  const points = indicatorPoints(frame.bars, c.indicators);
  const p = points.at(-1);
  if (!p) return unavailable("INSUFFICIENT_WARMUP", ["INDICATOR_WARMUP"]);
  const s = confirmedStructure(
    frame.bars,
    c.primaryMinutes,
    c.indicators.pivotLeft,
    c.indicators.pivotRight,
  );
  let gap = noGap;
  const previous = points
    .filter((x) => dayOpen(x.bar.time) < data.sessionOpenSec)
    .at(-1);
  if (data.priorSessionClose !== null && data.openingPrice !== null) {
    const diff = data.openingPrice - data.priorSessionClose;
    const units =
      previous?.atr && previous.atr > 0 ? diff / previous.atr : null;
    gap = {
      kind:
        units === null
          ? "UNKNOWN"
          : Math.abs(units) < c.regime.gapMinAtr || diff === 0
            ? "FLAT"
            : diff > 0
              ? "GAP_UP"
              : "GAP_DOWN",
      points: diff,
      percent: (100 * diff) / data.priorSessionClose,
      atrUnits: units,
    };
  }
  const reported = frame.volumeReliable
    ? p
    : { ...p, vwap: null, vwapDeviationAtr: null };
  if (
    p.priorAtr === null ||
    p.priorAtr <= 0 ||
    p.adx === null ||
    p.diPlus === null ||
    p.diMinus === null ||
    p.emaSlopeAtr === null ||
    p.emaSeparationAtr === null ||
    p.efficiencyRatio === null ||
    p.atrPercentile === null ||
    p.bandwidthPercentile === null
  )
    return unavailable(
      "INSUFFICIENT_WARMUP",
      ["INDICATOR_WARMUP_OR_ZERO_ATR"],
      reported,
      s,
      gap,
    );
  const t = trend(p, s, c),
    v = volatility(p, c),
    b = breakoutRegime(points, c, data.decisionSec);
  const bias = b.direction !== "NEUTRAL" ? b.direction : trendBias(t);
  const regime: MarketRegime =
    b.direction !== "NEUTRAL"
      ? "BREAKOUT"
      : v !== "NORMAL" && v !== "UNKNOWN"
        ? v
        : t;
  return {
    ...base,
    status: "READY",
    reasons: regime === "UNCERTAIN" ? ["DIRECTIONAL_INDICATORS_DISAGREE"] : [],
    raw: {
      regime,
      trend: t,
      volatility: v,
      bias,
      breakoutDirection: b.direction,
    },
    indicators: reported,
    structure: s,
    gap,
    breakout: b,
    trendStrength: p.adx,
  };
}
export type RegimeState = Readonly<{
  instrumentId: string;
  primaryMinutes: number;
  sessionOpenSec: number;
  lastDecisionSec: number;
  stable: Classification;
  pending: Classification | null;
  pendingCount: number;
  /** A failed observation does not seal the completed decision. Retain at
   * most one previous READY transition for an in-window retry. */
  unavailable?: true;
  recoveryAnchor?: Readonly<
    Omit<RegimeState, "unavailable" | "recoveryAnchor">
  >;
}>;
const key = (v: Classification) =>
  [v.regime, v.trend, v.volatility, v.bias, v.breakoutDirection].join("|");
export function advanceRegime(
  previous: RegimeState | undefined,
  observation: RegimeObservation,
  c: MarketConfig,
): RegimeState {
  const base = {
    instrumentId: observation.instrumentId,
    primaryMinutes: observation.primaryMinutes,
    sessionOpenSec: observation.sessionOpenSec,
    lastDecisionSec: observation.decisionSec,
  };
  if (
    previous &&
    (previous.instrumentId !== base.instrumentId ||
      previous.primaryMinutes !== base.primaryMinutes)
  )
    throw new RangeError("regime state stream mismatch");
  if (previous && base.lastDecisionSec < previous.lastDecisionSec)
    throw new RangeError("out-of-order regime decision");
  // A completed decision is immutable. Intrabar polls may become too old to
  // authorize an entry, but must not reset or advance hysteresis on that close.
  const sameDecision = previous?.lastDecisionSec === base.lastDecisionSec;
  if (sameDecision && !previous?.unavailable) return previous!;
  if (observation.status !== "READY") {
    if (sameDecision && previous?.unavailable) return previous;
    const anchor =
      previous &&
      !previous.unavailable &&
      previous.sessionOpenSec === base.sessionOpenSec &&
      base.lastDecisionSec - previous.lastDecisionSec ===
        base.primaryMinutes * 60
        ? {
            instrumentId: previous.instrumentId,
            primaryMinutes: previous.primaryMinutes,
            sessionOpenSec: previous.sessionOpenSec,
            lastDecisionSec: previous.lastDecisionSec,
            stable: previous.stable,
            pending: previous.pending,
            pendingCount: previous.pendingCount,
          }
        : undefined;
    return {
      ...base,
      stable: unknown,
      pending: null,
      pendingCount: 0,
      unavailable: true,
      recoveryAnchor: anchor,
    };
  }
  // A timely, now-complete retry uses the exact pre-failure state. A later
  // distinct close after a missing decision starts a new regime sequence.
  if (previous?.unavailable)
    previous = sameDecision ? previous.recoveryAnchor : undefined;
  const raw = observation.raw;
  if (raw.regime === "UNCERTAIN")
    return { ...base, stable: unknown, pending: null, pendingCount: 0 };
  if (
    !previous ||
    previous.sessionOpenSec !== base.sessionOpenSec ||
    base.lastDecisionSec - previous.lastDecisionSec > base.primaryMinutes * 60
  )
    return { ...base, stable: raw, pending: null, pendingCount: 0 };
  if (key(previous.stable) === key(raw))
    return { ...base, stable: previous.stable, pending: null, pendingCount: 0 };
  const count =
    previous.pending && key(previous.pending) === key(raw)
      ? previous.pendingCount + 1
      : 1;
  return count >= c.regime.hysteresisBars
    ? { ...base, stable: raw, pending: null, pendingCount: 0 }
    : { ...base, stable: previous.stable, pending: raw, pendingCount: count };
}
