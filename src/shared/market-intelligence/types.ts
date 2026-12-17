import type { Candle } from "../chart-strategies";
import type { Signal } from "../research/engine";

export type Direction = "BULLISH" | "BEARISH" | "NEUTRAL";
export type TrendRegime =
  | "STRONG_BULLISH"
  | "STRONG_BEARISH"
  | "WEAK_BULLISH"
  | "WEAK_BEARISH"
  | "SIDEWAYS"
  | "UNCERTAIN";
export type VolatilityRegime =
  | "HIGH_VOLATILITY"
  | "LOW_VOLATILITY"
  | "VOLATILITY_COMPRESSION"
  | "NORMAL"
  | "UNKNOWN";
export type MarketRegime =
  | TrendRegime
  | Exclude<VolatilityRegime, "NORMAL" | "UNKNOWN">
  | "BREAKOUT";
export type DataStatus =
  | "READY"
  | "INSUFFICIENT_DATA"
  | "INSUFFICIENT_WARMUP"
  | "MISSING_CANDLES"
  | "STALE_CANDLES"
  | "INVALID_DATA"
  | "OUTSIDE_SESSION";
export type SpotInput = Readonly<{
  kind: "SPOT_INDEX";
  instrumentId: string;
  baseMinutes: 1 | 3 | 5 | 15;
  candles: readonly Candle[];
  volumeReliability: "RELIABLE_SAME_INSTRUMENT" | "UNAVAILABLE";
}>;
export type KnownLevel = Readonly<{ price: number; knownSec: number }>;
export type BreakoutAttempt = Readonly<{
  kind: "CONTINUATION" | "SWEEP_REVERSAL";
  level: KnownLevel;
  breakoutCloseSec: number;
  requireRetest: boolean;
  opposingLevels?: readonly KnownLevel[];
}>;
export type CandidateSignal = Readonly<
  Pick<
    Signal,
    | "strategy"
    | "version"
    | "side"
    | "detected"
    | "confirmed"
    | "entry"
    | "stop"
    | "target"
  > & {
    instrumentId: string;
    timeframeMinutes: number;
    breakout?: BreakoutAttempt;
  }
>;
/** Copy reference-only fields; intentionally discard simulated execution. */
export function fromResearchSignal(
  signal: Signal,
  instrumentId: string,
  timeframeMinutes: number,
  breakout: BreakoutAttempt | undefined = signal.breakout,
): CandidateSignal {
  return {
    strategy: signal.strategy,
    version: signal.version,
    side: signal.side,
    detected: signal.detected,
    confirmed: signal.confirmed,
    entry: signal.entry,
    stop: signal.stop,
    target: signal.target,
    instrumentId,
    timeframeMinutes,
    breakout,
  };
}
export const sideDirection = (side: 1 | -1): Direction =>
  side === 1 ? "BULLISH" : "BEARISH";
export const direction = (v: number): Direction =>
  v > 0 ? "BULLISH" : v < 0 ? "BEARISH" : "NEUTRAL";
