import { high, low, body } from "../research/indicators";
import { evaluate } from "../research/engine";
import { parameters, type Settings } from "../research/config";
import { analyzeBreakout, clamp01, type BreakoutAssessment } from "./breakout";
import { volumeRatio } from "./indicators";
import { frameAt, type MarketData } from "./timeframes";
import type { RegimeObservation, RegimeState } from "./regime";
import {
  sideDirection,
  type BreakoutAttempt,
  type CandidateSignal,
  type TrendRegime,
  type VolatilityRegime,
  type MarketRegime,
  type Direction,
} from "./types";
import { validateMarketConfig, type MarketConfig } from "./config";

export const strategyNames = [
  "15 Minute ORB + Retest",
  "Intraday Momentum Breakout",
  "PDH/PDL Breakout + Retest",
  "Liquidity Sweep + CHoCH",
  "Big Bar + EMA 9/15",
  "Volatility Compression Breakout",
  "Opening Range Fake Breakout",
  "VWAP Trend Pullback",
  "SMC FVG + Order Block",
  "VWAP Mean Reversion",
] as const;
export type StrategyName = (typeof strategyNames)[number];
export type StrategyRule = Readonly<{
  trends: readonly TrendRegime[];
  extraRegimes: readonly MarketRegime[];
  volatility: readonly VolatilityRegime[];
  family: "TREND_BREAKOUT" | "STRUCTURE" | "VWAP";
  evidence: "CONTINUATION" | "SWEEP_REVERSAL" | "OPTIONAL";
  requireVolume: boolean;
  requirePriorSession: boolean;
  openingMinutes: number;
  requireMultiTimeframe: boolean;
  allowCounterBias: boolean;
  regimePreference: number;
}>;
const directional: TrendRegime[] = [
  "STRONG_BULLISH",
  "STRONG_BEARISH",
  "WEAK_BULLISH",
  "WEAK_BEARISH",
];
const weakOrSideways: TrendRegime[] = [
  "WEAK_BULLISH",
  "WEAK_BEARISH",
  "SIDEWAYS",
];
const normalVol: VolatilityRegime[] = [
  "NORMAL",
  "LOW_VOLATILITY",
  "VOLATILITY_COMPRESSION",
  "HIGH_VOLATILITY",
];
const trendRule: StrategyRule = {
  trends: directional,
  extraRegimes: ["BREAKOUT"],
  volatility: ["NORMAL", "LOW_VOLATILITY", "HIGH_VOLATILITY"],
  family: "TREND_BREAKOUT",
  evidence: "CONTINUATION",
  requireVolume: false,
  requirePriorSession: false,
  openingMinutes: 0,
  requireMultiTimeframe: false,
  allowCounterBias: false,
  regimePreference: 1,
};
const reversal: StrategyRule = {
  ...trendRule,
  trends: weakOrSideways,
  extraRegimes: [],
  family: "STRUCTURE",
  volatility: normalVol,
  evidence: "SWEEP_REVERSAL",
  allowCounterBias: true,
};
export const defaultStrategyRules: Readonly<
  Record<StrategyName, StrategyRule>
> = {
  "15 Minute ORB + Retest": { ...trendRule, openingMinutes: 15 },
  "Intraday Momentum Breakout": {
    ...trendRule,
    volatility: ["NORMAL", "HIGH_VOLATILITY"],
  },
  "PDH/PDL Breakout + Retest": { ...trendRule, requirePriorSession: true },
  "Liquidity Sweep + CHoCH": reversal,
  "Big Bar + EMA 9/15": {
    ...trendRule,
    volatility: ["NORMAL", "HIGH_VOLATILITY"],
  },
  "Volatility Compression Breakout": {
    ...trendRule,
    trends: [],
    extraRegimes: ["VOLATILITY_COMPRESSION", "BREAKOUT"],
    volatility: normalVol,
  },
  "Opening Range Fake Breakout": { ...reversal, openingMinutes: 15 },
  "VWAP Trend Pullback": {
    ...trendRule,
    family: "VWAP",
    evidence: "OPTIONAL",
    requireVolume: true,
  },
  "SMC FVG + Order Block": {
    ...trendRule,
    family: "STRUCTURE",
    evidence: "OPTIONAL",
    requireMultiTimeframe: true,
  },
  "VWAP Mean Reversion": {
    ...reversal,
    trends: ["SIDEWAYS"],
    family: "VWAP",
    evidence: "OPTIONAL",
    requireVolume: true,
    volatility: ["NORMAL", "LOW_VOLATILITY", "VOLATILITY_COMPRESSION"],
  },
};
export type StrategyEligibility = Readonly<{
  strategy: StrategyName;
  eligible: boolean;
  reasons: readonly string[];
  family: StrategyRule["family"];
}>;
export type ScoreComponents = Readonly<{
  regime: number;
  priceAction: number;
  rewardRisk: number;
  volume: number | null;
}>;
export type CandidateEvaluation = Readonly<{
  strategy: string;
  signalKey: string;
  setupKey: string;
  side: 1 | -1;
  eligible: boolean;
  score: number | null;
  components: ScoreComponents | null;
  rewardRisk: number | null;
  breakout: BreakoutAssessment | null;
  reasons: readonly string[];
  family: StrategyRule["family"] | null;
  signal: CandidateSignal;
  /** Original strategy confirmation when the intelligence engine deferred entry. */
  originalConfirmed?: number;
}>;
export type SelectedReference = Readonly<{
  signalKey: string;
  setupKey: string;
  family: StrategyRule["family"];
  side: 1 | -1;
  entry: number;
  confirmed: number;
}>;
export type PendingReference = Readonly<{
  signal: CandidateSignal;
  evidence: BreakoutAttempt;
}>;
export type SelectionState = Readonly<{
  instrumentId: string;
  primaryMinutes: number;
  lastDecisionSec: number;
  seenSignalKeys: readonly string[];
  seenSetupKeys: readonly string[];
  recentSelected: readonly SelectedReference[];
  pendingBreakouts?: readonly PendingReference[];
}>;
export type SelectionResult = Readonly<{
  decision: "SELECT" | "NO_TRADE";
  selected: CandidateEvaluation | null;
  setupQualityScore: number | null;
  eligibility: readonly StrategyEligibility[];
  eligibleStrategies: readonly StrategyName[];
  rejectedStrategies: readonly {
    strategy: StrategyName;
    reasons: readonly string[];
  }[];
  candidates: readonly CandidateEvaluation[];
  ranking: readonly { strategy: string; signalKey: string; score: number }[];
  correlatedGroups: readonly (readonly string[])[];
  noTradeReasons: readonly string[];
  nextState: SelectionState | undefined;
}>;

function validateRule(rule: StrategyRule) {
  const trendNames: readonly TrendRegime[] = [
    "STRONG_BULLISH",
    "STRONG_BEARISH",
    "WEAK_BULLISH",
    "WEAK_BEARISH",
    "SIDEWAYS",
    "UNCERTAIN",
  ];
  const volNames: readonly VolatilityRegime[] = [
    "HIGH_VOLATILITY",
    "LOW_VOLATILITY",
    "VOLATILITY_COMPRESSION",
    "NORMAL",
    "UNKNOWN",
  ];
  const regimeNames: readonly string[] = [
    ...trendNames,
    ...volNames.filter((v) => v !== "NORMAL" && v !== "UNKNOWN"),
    "BREAKOUT",
  ];
  if (
    !Array.isArray(rule.trends) ||
    !Array.isArray(rule.extraRegimes) ||
    !Array.isArray(rule.volatility) ||
    rule.trends.some((t) => !trendNames.includes(t)) ||
    rule.extraRegimes.some((t) => !regimeNames.includes(t)) ||
    rule.volatility.some((t) => !volNames.includes(t))
  )
    throw new RangeError("strategy rule categories");
  if (
    !Number.isFinite(rule.regimePreference) ||
    rule.regimePreference < 0 ||
    rule.regimePreference > 1 ||
    !Number.isSafeInteger(rule.openingMinutes) ||
    rule.openingMinutes < 0 ||
    rule.openingMinutes > 375 ||
    !["CONTINUATION", "SWEEP_REVERSAL", "OPTIONAL"].includes(rule.evidence) ||
    !["TREND_BREAKOUT", "STRUCTURE", "VWAP"].includes(rule.family) ||
    [
      rule.requireVolume,
      rule.requirePriorSession,
      rule.requireMultiTimeframe,
      rule.allowCounterBias,
    ].some((v) => typeof v !== "boolean")
  )
    throw new RangeError("strategy rule");
}
function regimeReasons(
  data: MarketData,
  observation: RegimeObservation,
  state: RegimeState,
  c: MarketConfig,
  rule: StrategyRule,
): string[] {
  const reasons: string[] = [];
  const s = state.stable;
  if (observation.status !== "READY") reasons.push(...observation.reasons);
  if (data.decisionSec >= data.sessionOpenSec + 22500)
    reasons.push("SESSION_ENTRY_CLOSED");
  if (
    s.regime === "UNCERTAIN" ||
    (s.trend === "UNCERTAIN" && s.regime !== "BREAKOUT")
  )
    reasons.push("UNCERTAIN_MARKET");
  if (
    (s.trend === "STRONG_BULLISH" && s.breakoutDirection === "BEARISH") ||
    (s.trend === "STRONG_BEARISH" && s.breakoutDirection === "BULLISH")
  )
    reasons.push("BREAKOUT_CONFLICTS_WITH_STRONG_TREND");
  if (state.pending && !c.selection.allowPendingTransition)
    reasons.push("REGIME_TRANSITION_PENDING");
  if (
    (s.volatility === "HIGH_VOLATILITY" && !c.selection.allowHighVolatility) ||
    (observation.raw.volatility === "HIGH_VOLATILITY" &&
      !c.selection.allowHighVolatility)
  )
    reasons.push("HIGH_VOLATILITY_VETO");
  if (!rule.trends.includes(s.trend) && !rule.extraRegimes.includes(s.regime))
    reasons.push("REGIME_NOT_SUITABLE");
  if (!rule.volatility.includes(s.volatility))
    reasons.push("VOLATILITY_NOT_SUITABLE");
  if (
    rule.requireVolume &&
    (!frameAt(data, c.primaryMinutes)?.volumeReliable ||
      observation.indicators?.vwap === null ||
      observation.indicators?.vwap === undefined)
  )
    reasons.push("RELIABLE_VOLUME_UNAVAILABLE");
  if (rule.requirePriorSession && data.priorSessionClose === null)
    reasons.push("COMPLETE_PRIOR_SESSION_REQUIRED");
  if (
    rule.openingMinutes > 0 &&
    data.decisionSec <= data.sessionOpenSec + rule.openingMinutes * 60
  )
    reasons.push("OPENING_RANGE_INCOMPLETE");
  if (
    rule.requireMultiTimeframe &&
    (frameAt(data, c.lowerMinutes)?.status !== "READY" ||
      frameAt(data, c.higherMinutes)?.status !== "READY")
  )
    reasons.push("MULTI_TIMEFRAME_DATA_UNAVAILABLE");
  return [...new Set(reasons)];
}
const isName = (s: string): s is StrategyName =>
  (strategyNames as readonly string[]).includes(s);
const ids = (s: CandidateSignal) => {
  const identity = [
    s.instrumentId,
    s.timeframeMinutes,
    s.strategy,
    s.version,
    s.side,
    s.detected,
  ];
  return {
    setupKey: JSON.stringify(identity),
    signalKey: JSON.stringify([...identity, s.confirmed]),
  };
};
const matchesDirection = (bias: Direction, side: 1 | -1) =>
  bias !== "NEUTRAL" && bias === sideDirection(side);

/** Derive only levels whose exact definition is available from the existing
 * research settings. Compression/sweep/SMC context must be supplied explicitly. */
export function deriveResearchBreakout(
  s: CandidateSignal,
  data: MarketData,
  c: MarketConfig,
  p: Settings,
): BreakoutAttempt | undefined {
  if (p.primary !== c.primaryMinutes || s.timeframeMinutes !== p.primary)
    return undefined;
  const primary = frameAt(data, c.primaryMinutes);
  if (!primary) return undefined;
  const bars = primary.bars,
    step = c.primaryMinutes * 60;
  let level: number | undefined,
    knownSec: number,
    breakoutCloseSec = s.detected,
    requireRetest = false;
  switch (s.strategy) {
    case "15 Minute ORB + Retest": {
      const close = data.sessionOpenSec + p.openingMinutes * 60;
      const opening = bars.filter(
        (b) => b.time >= data.sessionOpenSec && b.time + step <= close,
      );
      if (
        !opening.length ||
        opening.length * step !== p.openingMinutes * 60 ||
        close > s.detected - step
      )
        return undefined;
      level = s.side === 1 ? high(opening) : low(opening);
      knownSec = close;
      requireRetest = !p.directOrb;
      break;
    }
    case "PDH/PDL Breakout + Retest":
      level =
        s.side === 1
          ? (data.priorSessionHigh ?? undefined)
          : (data.priorSessionLow ?? undefined);
      knownSec = data.sessionOpenSec;
      requireRetest = true;
      break;
    case "Intraday Momentum Breakout": {
      const index = bars.findIndex((b) => b.time + step === s.detected);
      if (index < p.rangeLookback) return undefined;
      const prior = bars.slice(index - p.rangeLookback, index);
      level = s.side === 1 ? high(prior) : low(prior);
      knownSec = bars[index]!.time;
      break;
    }
    case "Big Bar + EMA 9/15": {
      const b = bars.find((b) => b.time + step === s.detected);
      if (!b || s.detected >= s.confirmed) return undefined;
      level = s.side === 1 ? b.high : b.low;
      knownSec = s.detected;
      breakoutCloseSec = s.confirmed;
      break;
    }
    default:
      return undefined;
  }
  return level === undefined
    ? undefined
    : {
        kind: "CONTINUATION",
        level: { price: level, knownSec },
        breakoutCloseSec,
        requireRetest,
      };
}

/** Explicit evidence must belong to the specific strategy's detection or
 * confirmation candle. A nearby earlier breakout is not interchangeable. */
function breakoutMatchesSignal(
  signal: CandidateSignal,
  originalConfirmed: number,
  evidence: BreakoutAttempt,
  derived?: BreakoutAttempt,
): boolean {
  if (
    signal.strategy === "Intraday Momentum Breakout" &&
    signal.detected !== originalConfirmed
  )
    return false;
  let expected: number | undefined;
  switch (signal.strategy) {
    case "Intraday Momentum Breakout":
    case "15 Minute ORB + Retest":
    case "PDH/PDL Breakout + Retest":
    case "Liquidity Sweep + CHoCH":
    case "Opening Range Fake Breakout":
      expected = signal.detected;
      break;
    case "Big Bar + EMA 9/15":
    case "Volatility Compression Breakout":
      expected = originalConfirmed;
      break;
  }
  if (expected !== undefined && evidence.breakoutCloseSec !== expected)
    return false;
  if (
    evidence.breakoutCloseSec < signal.detected ||
    evidence.breakoutCloseSec > originalConfirmed
  )
    return false;
  if (
    derived &&
    (evidence.kind !== derived.kind ||
      evidence.breakoutCloseSec !== derived.breakoutCloseSec ||
      Math.abs(evidence.level.price - derived.level.price) > 1e-7 ||
      (derived.requireRetest && !evidence.requireRetest))
  )
    return false;
  return true;
}
// Reproduce these stateful research origins against the available primary
// history, as of the original confirmation (also for deferred candidates).
// Never infer a swept level or compression edge from a final stop/target.
function requiresOriginEvidence(strategy: string): boolean {
  return [
    "Volatility Compression Breakout",
    "Opening Range Fake Breakout",
    "Liquidity Sweep + CHoCH",
  ].includes(strategy);
}
function matchesResearchOrigin(
  origin: CandidateSignal,
  evidence: BreakoutAttempt,
  bars: readonly import("../chart-strategies").Candle[],
  p: Settings,
): boolean {
  const prefix = bars.filter(
    (b) => b.time + p.primary * 60 <= origin.confirmed,
  );
  const source = evaluate(
    prefix,
    origin.confirmed,
    p,
    [origin.strategy],
    p.primary,
  ).signals.find(
    (s) =>
      s.detected === origin.detected &&
      s.confirmed === origin.confirmed &&
      s.side === origin.side &&
      s.version === origin.version &&
      Math.abs(s.entry - origin.entry) <= 1e-7 &&
      Math.abs(s.stop - origin.stop) <= 1e-7 &&
      Math.abs(s.target - origin.target) <= 1e-7,
  );
  const expected = source?.breakout;
  return (
    !!expected &&
    evidence.kind === expected.kind &&
    evidence.breakoutCloseSec === expected.breakoutCloseSec &&
    evidence.level.knownSec === expected.level.knownSec &&
    Math.abs(evidence.level.price - expected.level.price) <= 1e-7 &&
    evidence.requireRetest === expected.requireRetest &&
    !evidence.opposingLevels?.length
  );
}
function correlate(
  a: Pick<SelectedReference, "side" | "entry" | "confirmed" | "family">,
  b: Pick<SelectedReference, "side" | "entry" | "confirmed" | "family">,
  atr: number,
  c: MarketConfig,
): boolean {
  return (
    a.side === b.side &&
    Math.abs(a.confirmed - b.confirmed) <= c.selection.correlationWindowSec &&
    (a.family === b.family ||
      Math.abs(a.entry - b.entry) <= c.selection.correlationEntryAtr * atr)
  );
}
function rank(a: CandidateEvaluation, b: CandidateEvaluation): number {
  return (
    (b.score ?? -1) - (a.score ?? -1) ||
    strategyNames.indexOf(a.strategy as StrategyName) -
      strategyNames.indexOf(b.strategy as StrategyName) ||
    (a.signalKey < b.signalKey ? -1 : a.signalKey > b.signalKey ? 1 : 0)
  );
}

export function selectStrategies(
  input: Readonly<{
    data: MarketData;
    observation: RegimeObservation;
    regimeState: RegimeState;
    config: MarketConfig;
    signals: readonly CandidateSignal[];
    previous?: SelectionState;
    rules?: Partial<Record<StrategyName, StrategyRule>>;
    researchSettings?: Settings;
  }>,
): SelectionResult {
  const { data, observation, regimeState, config: c, previous } = input;
  validateMarketConfig(c);
  if (
    data.instrumentId !== observation.instrumentId ||
    data.instrumentId !== regimeState.instrumentId ||
    observation.primaryMinutes !== c.primaryMinutes ||
    regimeState.primaryMinutes !== c.primaryMinutes ||
    observation.decisionSec !== data.decisionSec ||
    regimeState.lastDecisionSec !== data.decisionSec ||
    observation.sessionOpenSec !== data.sessionOpenSec ||
    regimeState.sessionOpenSec !== data.sessionOpenSec ||
    (data.status !== "READY" && observation.status === "READY")
  )
    throw new RangeError("inconsistent selection context");
  if (
    input.researchSettings &&
    (!parameters.safeParse(input.researchSettings).success ||
      input.researchSettings.primary !== c.primaryMinutes)
  )
    throw new RangeError("research settings mismatch");
  if (
    previous &&
    (previous.instrumentId !== data.instrumentId ||
      previous.primaryMinutes !== c.primaryMinutes)
  )
    throw new RangeError("selection state stream mismatch");
  if (previous && data.decisionSec < previous.lastDecisionSec)
    throw new RangeError("out-of-order selection decision");
  const openingRules = input.researchSettings
    ? {
        "15 Minute ORB + Retest": {
          ...defaultStrategyRules["15 Minute ORB + Retest"],
          openingMinutes: input.researchSettings.openingMinutes,
        },
        "Opening Range Fake Breakout": {
          ...defaultStrategyRules["Opening Range Fake Breakout"],
          openingMinutes: input.researchSettings.openingMinutes,
        },
      }
    : {};
  const rules = { ...defaultStrategyRules, ...openingRules, ...input.rules };
  const eligibility: StrategyEligibility[] = strategyNames.map((strategy) => {
    const rule = rules[strategy];
    validateRule(rule);
    const reasons = regimeReasons(data, observation, regimeState, c, rule);
    return {
      strategy,
      eligible: reasons.length === 0,
      reasons,
      family: rule.family,
    };
  });
  const already = previous?.lastDecisionSec === data.decisionSec;
  const primary = frameAt(data, c.primaryMinutes);
  const latest = primary?.bars.at(-1);
  const priorAtr = observation.indicators?.priorAtr ?? null;
  const seenInBatch = new Set<string>();
  const raw: CandidateEvaluation[] = [];
  const pending: PendingReference[] = [];
  const deferred = new Map<string, PendingReference>();
  // Only a setup previously held PENDING by this engine can be re-confirmed.
  // A stale incoming signal on its own remains invalid.
  const currentSignals = [...input.signals];
  if (!already && observation.status === "READY" && latest && primary) {
    for (const item of previous?.pendingBreakouts ?? []) {
      const original = item.signal;
      if (
        original.instrumentId !== data.instrumentId ||
        original.timeframeMinutes !== c.primaryMinutes ||
        original.confirmed >= data.decisionSec ||
        original.confirmed < data.sessionOpenSec ||
        data.decisionSec - original.confirmed >
          c.breakout.maxAttemptBars * c.primaryMinutes * 60
      )
        continue;
      const refreshed: CandidateSignal = {
        ...original,
        confirmed: data.decisionSec,
        entry: latest.close,
        breakout: item.evidence,
      };
      deferred.set(ids(refreshed).signalKey, item);
      // Ignore re-sent identical stale originals, not conflicts with current payloads.
      for (let i = currentSignals.length - 1; i >= 0; i--) {
        const incoming = currentSignals[i]!;
        if (
          ids(incoming).signalKey === ids(original).signalKey &&
          incoming.entry === original.entry &&
          incoming.stop === original.stop &&
          incoming.target === original.target &&
          JSON.stringify(incoming.breakout ?? item.evidence) ===
            JSON.stringify(item.evidence)
        )
          currentSignals.splice(i, 1);
      }
      currentSignals.push(refreshed);
    }
  }
  // Canonical ordering avoids input order deciding which duplicated record wins.
  const signals = currentSignals.sort((a, b) => {
    const ka = ids(a).signalKey,
      kb = ids(b).signalKey;
    if (ka !== kb) return ka < kb ? -1 : 1;
    const pa = JSON.stringify([a.entry, a.stop, a.target, a.breakout]),
      pb = JSON.stringify([b.entry, b.stop, b.target, b.breakout]);
    return pa < pb ? -1 : pa > pb ? 1 : 0;
  });
  const batchCounts = new Map<string, number>();
  for (const s of signals) {
    const k = ids(s).signalKey;
    batchCounts.set(k, (batchCounts.get(k) ?? 0) + 1);
  }
  for (const signal of signals) {
    const identity = ids(signal);
    const priorPending = deferred.get(identity.signalKey);
    const originalConfirmed =
      priorPending?.signal.confirmed ?? signal.confirmed;
    // A duplicate key with conflicting payloads is ambiguous; reject the key, don't select either.
    if (seenInBatch.has(identity.signalKey)) continue;
    seenInBatch.add(identity.signalKey);
    const rule = isName(signal.strategy) ? rules[signal.strategy] : undefined;
    const eligible = eligibility.find((x) => x.strategy === signal.strategy);
    const reasons = [...(eligible?.reasons ?? ["UNKNOWN_STRATEGY"])];
    let assessment: BreakoutAssessment | null = null,
      components: ScoreComponents | null = null,
      score: number | null = null,
      rewardRisk: number | null = null;
    if (already) reasons.push("DECISION_ALREADY_PROCESSED");
    if ((batchCounts.get(identity.signalKey) ?? 0) > 1)
      reasons.push("DUPLICATE_SIGNAL_IN_BATCH");
    if (
      previous?.seenSignalKeys.includes(identity.signalKey) ||
      previous?.seenSetupKeys.includes(identity.setupKey)
    )
      reasons.push("DUPLICATE_SIGNAL_OR_SETUP");
    const valid =
      signal.instrumentId === data.instrumentId &&
      signal.timeframeMinutes === c.primaryMinutes &&
      (signal.side === 1 || signal.side === -1) &&
      typeof signal.version === "string" &&
      !!signal.version.trim() &&
      Number.isSafeInteger(signal.detected) &&
      signal.detected >= data.sessionOpenSec &&
      Number.isSafeInteger(signal.confirmed) &&
      signal.detected <= signal.confirmed &&
      signal.confirmed === data.decisionSec &&
      [signal.entry, signal.stop, signal.target].every(
        (v) => Number.isFinite(v) && v > 0,
      ) &&
      latest !== undefined &&
      Math.abs(signal.entry - latest.close) <= 1e-7;
    if (!valid) reasons.push("INVALID_OR_STALE_SIGNAL_REFERENCE");
    if (
      valid &&
      rule &&
      observation.status === "READY" &&
      priorAtr !== null &&
      priorAtr > 0 &&
      latest &&
      primary
    ) {
      const d = signal.side,
        risk = d * (signal.entry - signal.stop),
        reward = d * (signal.target - signal.entry);
      if (!(risk > 0 && reward > 0 && Number.isFinite(reward / risk)))
        reasons.push("INVALID_REWARD_RISK");
      else {
        rewardRisk = reward / risk;
        if (rewardRisk < c.selection.minRewardRisk)
          reasons.push("REWARD_RISK_BELOW_MINIMUM");
      }
      const bias = regimeState.stable.bias;
      const deviation = observation.indicators?.vwapDeviationAtr;
      if (
        signal.strategy === "VWAP Trend Pullback" &&
        deviation !== null &&
        deviation !== undefined &&
        d * deviation <= 0
      )
        reasons.push("VWAP_DIRECTION_CONFLICT");
      if (
        signal.strategy === "VWAP Mean Reversion" &&
        deviation !== null &&
        deviation !== undefined &&
        d * deviation >= 0
      )
        reasons.push("VWAP_NOT_AHEAD_OF_ENTRY");
      if (
        bias !== "NEUTRAL" &&
        !matchesDirection(bias, d) &&
        !rule.allowCounterBias
      )
        reasons.push("REGIME_DIRECTION_CONFLICT");
      const lower = frameAt(data, c.lowerMinutes),
        higher = frameAt(data, c.higherMinutes);
      if (
        rule.requireMultiTimeframe &&
        (lower?.status !== "READY" ||
          higher?.status !== "READY" ||
          !matchesDirection(lower.bias, d) ||
          !matchesDirection(higher.bias, d))
      )
        reasons.push("MULTI_TIMEFRAME_NOT_ALIGNED");
      const origin = priorPending?.signal ?? signal;
      const derived = input.researchSettings
        ? deriveResearchBreakout(origin, data, c, input.researchSettings)
        : undefined;
      const evidence = priorPending?.evidence ?? signal.breakout ?? derived;
      if (
        priorPending &&
        primary.bars.some(
          (b) =>
            b.time >= originalConfirmed &&
            (d === 1
              ? b.low <= origin.stop || b.high >= origin.target
              : b.high >= origin.stop || b.low <= origin.target),
        )
      )
        reasons.push("DEFERRED_SETUP_LEVEL_BREACHED");
      if (
        rule.evidence !== "OPTIONAL" &&
        (!evidence || evidence.kind !== rule.evidence)
      )
        reasons.push("VERIFIED_BREAKOUT_CONTEXT_REQUIRED");
      if (evidence) {
        if (
          !breakoutMatchesSignal(
            signal,
            originalConfirmed,
            evidence,
            derived,
          ) ||
          (input.researchSettings &&
            requiresOriginEvidence(origin.strategy) &&
            !matchesResearchOrigin(
              origin,
              evidence,
              primary.bars,
              input.researchSettings,
            ))
        )
          reasons.push("BREAKOUT_EVIDENCE_MISMATCH");
        else {
          assessment = analyzeBreakout(data, c, evidence, d, signal.entry);
          if (assessment.status !== "PASS") reasons.push(...assessment.reasons);
        }
      }
      const baseFit =
        bias === "NEUTRAL" ? 0.85 : matchesDirection(bias, d) ? 1 : 0.5;
      const alignment =
        higher?.status === "READY"
          ? matchesDirection(higher.bias, d)
            ? 1
            : higher.bias === "NEUTRAL"
              ? 0.75
              : 0.4
          : 0.7;
      // Higher timeframe, DI, EMA, ER and structure belong to the same price-trend family.
      const regimeFit = clamp01(
        rule.regimePreference * Math.min(baseFit, alignment),
      );
      const price =
        assessment?.strength !== null && assessment?.strength !== undefined
          ? clamp01(assessment.strength / 100)
          : d * (latest.close - latest.open) > 0
            ? body(latest)
            : 0;
      const vr = assessment
        ? assessment.volumeRatio
        : volumeRatio(
            primary.bars,
            primary.bars.length - 1,
            c.breakout.volumeLookback,
            primary.volumeReliable,
          );
      const volume =
        vr === null
          ? null
          : clamp01(vr / Math.max(c.breakout.minVolumeRatio, 0.01));
      components = {
        regime: regimeFit,
        priceAction: price,
        rewardRisk:
          rewardRisk === null
            ? 0
            : clamp01(rewardRisk / c.selection.rewardRiskFullScore),
        volume,
      };
      const w = c.selection.weights,
        total = w.regime + w.priceAction + w.rewardRisk + w.volume;
      score = Math.round(
        (100 *
          (w.regime * components.regime +
            w.priceAction * components.priceAction +
            w.rewardRisk * components.rewardRisk +
            w.volume * (volume ?? 0))) /
          total,
      );
      if (score < c.selection.minScore)
        reasons.push("SETUP_SCORE_BELOW_MINIMUM");
      const currentRef = {
        side: d,
        entry: signal.entry,
        confirmed: signal.confirmed,
        family: rule.family,
      };
      if (
        previous?.recentSelected.some((x) =>
          correlate(currentRef, x, priorAtr, c),
        )
      )
        reasons.push("CORRELATED_WITH_RECENT_SELECTION");
      if (
        evidence &&
        assessment?.status === "PENDING" &&
        reasons.every(
          (r) =>
            assessment!.reasons.includes(r) ||
            r === "SETUP_SCORE_BELOW_MINIMUM" ||
            r === "REGIME_TRANSITION_PENDING",
        )
      ) {
        pending.push({
          signal: structuredClone(origin),
          evidence: structuredClone(evidence),
        });
      }
    }
    raw.push({
      ...identity,
      strategy: signal.strategy,
      side: signal.side,
      eligible: reasons.length === 0 && score !== null,
      score,
      components,
      rewardRisk,
      breakout: assessment,
      reasons: [...new Set(reasons)],
      family: rule?.family ?? null,
      signal: { ...signal },
      ...(priorPending ? { originalConfirmed } : {}),
    });
  }
  const ranked = raw.filter((x) => x.eligible).sort(rank);
  const toRef = (x: CandidateEvaluation): SelectedReference => ({
    signalKey: x.signalKey,
    setupKey: x.setupKey,
    family: x.family!,
    side: x.side,
    entry: x.signal.entry,
    confirmed: x.signal.confirmed,
  });
  const groups: string[][] = [];
  if (priorAtr !== null && priorAtr > 0) {
    // Connected components of same-direction correlated candidates, not votes.
    const rest = new Set(ranked.map((x) => x.signalKey));
    for (const candidate of ranked) {
      if (!rest.delete(candidate.signalKey)) continue;
      const component = [candidate];
      for (let i = 0; i < component.length; i++)
        for (const other of ranked) {
          if (
            rest.has(other.signalKey) &&
            correlate(toRef(component[i]!), toRef(other), priorAtr, c)
          ) {
            rest.delete(other.signalKey);
            component.push(other);
          }
        }
      if (component.length > 1) groups.push(component.map((x) => x.signalKey));
    }
  }
  const reasons: string[] = [];
  let selected = ranked[0] ?? null;
  if (already) {
    selected = null;
    reasons.push("DECISION_ALREADY_PROCESSED");
    if (observation.status !== "READY") reasons.push(...observation.reasons);
  }
  if (selected) {
    const opposite = ranked.find((x) => x.side !== selected!.side);
    if (
      opposite &&
      selected.score! - opposite.score! <= c.selection.conflictMargin
    ) {
      selected = null;
      reasons.push("CONFLICTING_SIGNALS_NO_CLEAR_LEADER");
    }
  }
  const evaluations = raw.map((x) => {
    if (!x.eligible || x.signalKey === selected?.signalKey) return x;
    const rejection = selected
      ? priorAtr !== null && correlate(toRef(x), toRef(selected), priorAtr, c)
        ? "CORRELATED_SIGNAL_SUPPRESSED"
        : x.side !== selected.side
          ? "OPPOSING_SIGNAL_LOWER_RANK"
          : "LOWER_RANKED_SIGNAL"
      : reasons.includes("CONFLICTING_SIGNALS_NO_CLEAR_LEADER")
        ? "CONFLICTING_SIGNALS_NO_CLEAR_LEADER"
        : "NO_TRADE";
    return { ...x, eligible: false, reasons: [...x.reasons, rejection] };
  });
  if (!selected && !reasons.length) {
    if (observation.status !== "READY") reasons.push(...observation.reasons);
    else if (!signals.length) {
      reasons.push("NO_CONFIRMED_SIGNALS");
      if (!eligibility.some((e) => e.eligible))
        reasons.push(...new Set(eligibility.flatMap((e) => e.reasons)));
    } else
      reasons.push(
        "NO_ELIGIBLE_SETUP",
        ...new Set(raw.flatMap((x) => x.reasons)),
      );
  }
  const rejectedStrategies = strategyNames.flatMap((strategy) => {
    const e = eligibility.find((x) => x.strategy === strategy)!;
    if (!e.eligible) return [{ strategy, reasons: e.reasons }];
    const candidates = evaluations.filter((x) => x.strategy === strategy);
    if (!candidates.length)
      return [{ strategy, reasons: ["NO_CONFIRMED_SIGNAL"] }];
    if (!candidates.some((x) => x.eligible))
      return [
        {
          strategy,
          reasons: [...new Set(candidates.flatMap((x) => x.reasons))],
        },
      ];
    return [];
  });
  let nextState = previous;
  if (observation.status === "READY" && !already) {
    const recent = (previous?.recentSelected ?? []).filter(
      (x) => data.decisionSec - x.confirmed <= c.selection.correlationWindowSec,
    );
    nextState = {
      instrumentId: data.instrumentId,
      primaryMinutes: c.primaryMinutes,
      lastDecisionSec: data.decisionSec,
      seenSignalKeys: [
        ...(previous?.seenSignalKeys ?? []),
        ...(selected ? [selected.signalKey] : []),
      ],
      seenSetupKeys: [
        ...(previous?.seenSetupKeys ?? []),
        ...(selected ? [selected.setupKey] : []),
      ],
      recentSelected: [...recent, ...(selected ? [toRef(selected)] : [])],
      pendingBreakouts: pending.filter(
        (p) => ids(p.signal).setupKey !== selected?.setupKey,
      ),
    };
  }
  return {
    decision: selected ? "SELECT" : "NO_TRADE",
    selected,
    setupQualityScore: selected?.score ?? null,
    eligibility,
    eligibleStrategies: eligibility
      .filter((x) => x.eligible)
      .map((x) => x.strategy),
    rejectedStrategies,
    candidates: evaluations,
    ranking: ranked.map((x) => ({
      strategy: x.strategy,
      signalKey: x.signalKey,
      score: x.score!,
    })),
    correlatedGroups: groups,
    noTradeReasons: [...new Set(reasons)],
    nextState,
  };
}
