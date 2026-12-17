import type { Settings } from "../research/config";
import { defaultMarketConfig, type MarketConfig } from "./config";
import { prepareMarketData } from "./timeframes";
import { advanceRegime, observeRegime, type RegimeState } from "./regime";
import {
  selectStrategies,
  type SelectionState,
  type StrategyName,
  type StrategyRule,
} from "./selection";
import type { CandidateSignal, SpotInput } from "./types";

export type IntelligenceState = Readonly<{
  regime?: RegimeState;
  selection?: SelectionState;
}>;
export type IntelligenceInput = Readonly<{
  spot: SpotInput;
  asOfSec: number;
  signals: readonly CandidateSignal[];
  config?: MarketConfig;
  previous?: IntelligenceState;
  rules?: Partial<Record<StrategyName, StrategyRule>>;
  researchSettings?: Settings;
}>;
/** Independent reference filter. No orders, no risk sizing or broker connection. */
export function evaluateMarketIntelligence(input: IntelligenceInput) {
  const config = input.config ?? defaultMarketConfig;
  const data = prepareMarketData(input.spot, input.asOfSec, config);
  const observation = observeRegime(data, config);
  const regimeState = advanceRegime(
    input.previous?.regime,
    observation,
    config,
  );
  const selection = selectStrategies({
    data,
    observation,
    regimeState,
    config,
    signals: input.signals,
    previous: input.previous?.selection,
    rules: input.rules,
    researchSettings: input.researchSettings,
  });
  const nextState: IntelligenceState = {
    regime: regimeState,
    selection: selection.nextState,
  };
  return {
    decisionSec: data.decisionSec,
    marketRegime: regimeState.stable.regime,
    rawRegime: observation.raw.regime,
    trend: regimeState.stable.trend,
    volatility: regimeState.stable.volatility,
    bias: regimeState.stable.bias,
    trendStrength: observation.trendStrength,
    setupQualityScore: selection.setupQualityScore,
    eligibleStrategies: selection.eligibleStrategies,
    rejectedStrategies: selection.rejectedStrategies,
    noTradeReasons: selection.noTradeReasons,
    dataQuality: {
      status: observation.status,
      reasons: observation.reasons,
      sessionVolumeReliable: data.sessionVolumeReliable,
      timeframes: data.frames.map((f) => ({
        minutes: f.minutes,
        status: f.status,
        latestCloseSec: f.latestCloseSec,
        bias: f.bias,
        volumeReliable: f.volumeReliable,
      })),
    },
    observation,
    regimeState,
    selection,
    nextState,
  };
}
export type ReplayStep = Readonly<{
  asOfSec: number;
  signals: readonly CandidateSignal[];
}>;
/** Replays the exact same pure single-decision transition, with no hidden state. */
export function replayMarketIntelligence(
  input: Omit<IntelligenceInput, "asOfSec" | "signals" | "previous">,
  steps: readonly ReplayStep[],
  previous?: IntelligenceState,
) {
  let state = previous;
  let last = 0;
  return steps.map((step) => {
    if (step.asOfSec <= last)
      throw new RangeError("replay steps must increase");
    last = step.asOfSec;
    const result = evaluateMarketIntelligence({
      ...input,
      ...step,
      previous: state,
    });
    state = result.nextState;
    return result;
  });
}
