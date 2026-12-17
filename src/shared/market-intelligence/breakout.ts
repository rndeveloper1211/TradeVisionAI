import { dayOpen } from "../chart-strategies";
import { body, range } from "../research/indicators";
import { indicatorPoints, confirmedStructure, volumeRatio } from "./indicators";
import { frameAt, type MarketData } from "./timeframes";
import { sideDirection, type BreakoutAttempt } from "./types";
import { validateMarketConfig, type MarketConfig } from "./config";

export type ConfirmationState =
  | "CONFIRMED"
  | "PENDING"
  | "FAILED"
  | "NOT_REQUIRED";
export type HigherAlignment = "ALIGNED" | "OPPOSED" | "NEUTRAL" | "UNAVAILABLE";
export type BreakoutAssessment = Readonly<{
  status: "PASS" | "REJECTED" | "PENDING" | "UNAVAILABLE";
  reasons: readonly string[];
  strength: number | null;
  bodyRatio: number | null;
  adverseWickRatio: number | null;
  rejectionWickRatio: number | null;
  distanceAtr: number | null;
  rangeAtr: number | null;
  entryExtensionAtr: number | null;
  sweepDepthAtr: number | null;
  liquiditySweep: boolean;
  retest: ConfirmationState;
  retestQuality: number | null;
  followThrough: ConfirmationState;
  followThroughAtr: number | null;
  higherAlignment: HigherAlignment;
  opposingLevel: number | null;
  oppositionDistanceAtr: number | null;
  volumeRatio: number | null;
  volumeConfirmed: boolean | null;
}>;
const empty = (reason: string): BreakoutAssessment => ({
  status: "UNAVAILABLE",
  reasons: [reason],
  strength: null,
  bodyRatio: null,
  adverseWickRatio: null,
  rejectionWickRatio: null,
  distanceAtr: null,
  rangeAtr: null,
  entryExtensionAtr: null,
  sweepDepthAtr: null,
  liquiditySweep: false,
  retest: "PENDING",
  retestQuality: null,
  followThrough: "PENDING",
  followThroughAtr: null,
  higherAlignment: "UNAVAILABLE",
  opposingLevel: null,
  oppositionDistanceAtr: null,
  volumeRatio: null,
  volumeConfirmed: null,
});
export const clamp01 = (n: number) =>
  Math.max(0, Math.min(1, Number.isFinite(n) ? n : 0));

export function analyzeBreakout(
  data: MarketData,
  c: MarketConfig,
  attempt: BreakoutAttempt,
  side: 1 | -1,
  entry: number,
): BreakoutAssessment {
  validateMarketConfig(c);
  if (data.status !== "READY") return empty("PRIMARY_DATA_UNAVAILABLE");
  if (
    ![1, -1].includes(side) ||
    !Number.isFinite(entry) ||
    entry <= 0 ||
    !["CONTINUATION", "SWEEP_REVERSAL"].includes(attempt.kind) ||
    typeof attempt.requireRetest !== "boolean" ||
    !Number.isSafeInteger(attempt.breakoutCloseSec) ||
    !Number.isSafeInteger(attempt.level.knownSec) ||
    attempt.level.knownSec <= 0 ||
    !Number.isFinite(attempt.level.price) ||
    attempt.level.price <= 0
  )
    return empty("INVALID_BREAKOUT_REFERENCE");
  const frame = frameAt(data, c.primaryMinutes);
  if (!frame || frame.status !== "READY")
    return empty("PRIMARY_DATA_UNAVAILABLE");
  const bars = frame.bars,
    step = c.primaryMinutes * 60,
    p = c.breakout,
    level = attempt.level.price;
  const index = bars.findIndex(
    (b) => b.time + step === attempt.breakoutCloseSec,
  );
  if (index < 0 || attempt.breakoutCloseSec > data.decisionSec)
    return empty("BREAKOUT_CANDLE_NOT_COMPLETED");
  const b = bars[index]!;
  if (
    dayOpen(b.time) !== data.sessionOpenSec ||
    bars.length - 1 - index > p.maxAttemptBars
  )
    return empty("BREAKOUT_REFERENCE_EXPIRED");
  if (attempt.level.knownSec > b.time)
    return empty("LEVEL_NOT_KNOWN_BEFORE_BREAKOUT");
  const points = indicatorPoints(bars, c.indicators),
    atr = points[index]?.priorAtr;
  if (atr === null || atr === undefined || atr <= 0)
    return empty("BREAKOUT_ATR_WARMUP");
  const current = bars.at(-1)!;
  if (Math.abs(entry - current.close) > 1e-7)
    return empty("ENTRY_NOT_CURRENT_COMPLETED_CLOSE");

  const reasons: string[] = [],
    pending: string[] = [];
  const r = range(b),
    bodyR = body(b);
  const upper = r > 0 ? (b.high - Math.max(b.open, b.close)) / r : 0;
  const lower = r > 0 ? (Math.min(b.open, b.close) - b.low) / r : 0;
  const adverse = side === 1 ? upper : lower,
    rejection = side === 1 ? lower : upper;
  const distance = (side * (b.close - level)) / atr,
    rangeAtr = r / atr,
    extension = (side * (entry - level)) / atr;
  const penetration =
    side === 1 ? (b.high - level) / atr : (level - b.low) / atr;
  const sweepDepth =
    side === 1 ? (level - b.low) / atr : (b.high - level) / atr;
  if (
    ![
      distance,
      rangeAtr,
      extension,
      penetration,
      sweepDepth,
      bodyR,
      adverse,
      rejection,
    ].every(Number.isFinite)
  )
    return empty("NONFINITE_BREAKOUT_METRIC");
  const isReversal = attempt.kind === "SWEEP_REVERSAL";
  const sweep = isReversal
    ? sweepDepth >= p.minSweepAtr && distance > 0
    : penetration >= p.minSweepAtr && distance <= 0;
  if (isReversal) {
    if (!sweep) reasons.push("NO_CONFIRMED_LIQUIDITY_SWEEP");
  } else {
    if (distance <= 0)
      reasons.push(
        sweep ? "LIQUIDITY_SWEEP_FAILED_BREAKOUT" : "NO_CLOSE_BEYOND_LEVEL",
      );
    else if (distance < p.minDistanceAtr)
      reasons.push("WEAK_BREAKOUT_DISTANCE");
    if (side * (b.close - b.open) <= 0 || bodyR < p.minBody)
      reasons.push("WEAK_BREAKOUT_BODY");
    if (adverse > p.maxAdverseWick) reasons.push("ADVERSE_WICK_REJECTION");
    if (rangeAtr < p.minRangeAtr) reasons.push("WEAK_BREAKOUT_RANGE");
  }
  if (extension < 0) reasons.push("ENTRY_BACK_INSIDE_LEVEL");
  if (extension > p.maxExtensionAtr) reasons.push("EXCESSIVE_ENTRY_EXTENSION");

  const post = bars.slice(index + 1);
  const crossedBack = post.some(
    (x) => side * (x.close - level) < -p.retestToleranceAtr * atr,
  );
  if (crossedBack) reasons.push("BREAKOUT_FOLLOW_THROUGH_FAILED");
  let retest: ConfirmationState = attempt.requireRetest
    ? "PENDING"
    : "NOT_REQUIRED";
  let retestQuality: number | null = null;
  let touch = -1;
  for (let i = 0; i < post.length; i++) {
    const x = post[i]!;
    if (
      x.low > level + p.retestToleranceAtr * atr ||
      x.high < level - p.retestToleranceAtr * atr
    )
      continue;
    const deep = (side === 1 ? level - x.low : x.high - level) / atr;
    if (deep > p.maxRetestPenetrationAtr) {
      retest = "FAILED";
      retestQuality = 0;
      break;
    }
    if (side * (x.close - level) >= 0) {
      if (touch < 0) touch = i;
      const quality = clamp01(
        1 - Math.max(0, deep) / Math.max(p.maxRetestPenetrationAtr, 1e-12),
      );
      retestQuality =
        retestQuality === null ? quality : Math.min(retestQuality, quality);
    }
  }
  if (
    retest !== "FAILED" &&
    touch >= 0 &&
    post
      .slice(touch + 1)
      .some(
        (y) => side * (y.close - y.open) > 0 && side * (y.close - level) > 0,
      )
  )
    retest = "CONFIRMED";
  if (retest === "FAILED") reasons.push("RETEST_TOO_DEEP");
  if (attempt.requireRetest && retest === "PENDING")
    pending.push(
      touch < 0 ? "WAITING_FOR_RETEST" : "WAITING_FOR_RETEST_CONFIRMATION",
    );
  const followThroughAtr = post.length
    ? (side * (current.close - b.close)) / atr
    : null;
  let followThrough: ConfirmationState =
    p.followThroughBars === 0 ? "NOT_REQUIRED" : "PENDING";
  if (crossedBack) followThrough = "FAILED";
  else if (post.length >= Math.max(1, p.followThroughBars)) {
    if (followThroughAtr !== null && followThroughAtr >= p.minFollowThroughAtr)
      followThrough = "CONFIRMED";
    else if (p.followThroughBars > 0) followThrough = "FAILED";
  }
  if (followThrough === "PENDING") pending.push("WAITING_FOR_FOLLOW_THROUGH");
  if (followThrough === "FAILED" && !crossedBack)
    reasons.push("INSUFFICIENT_FOLLOW_THROUGH");

  const higher = frameAt(data, c.higherMinutes);
  const higherAlignment: HigherAlignment =
    higher?.status !== "READY"
      ? "UNAVAILABLE"
      : higher.bias === "NEUTRAL"
        ? "NEUTRAL"
        : higher.bias === sideDirection(side)
          ? "ALIGNED"
          : "OPPOSED";
  if (p.requireHigherAlignment && higherAlignment !== "ALIGNED")
    reasons.push(
      higherAlignment === "UNAVAILABLE"
        ? "HIGHER_TIMEFRAME_UNAVAILABLE"
        : "HIGHER_TIMEFRAME_NOT_ALIGNED",
    );
  const pivots = confirmedStructure(
    bars,
    c.primaryMinutes,
    c.indicators.pivotLeft,
    c.indicators.pivotRight,
  ).pivots;
  const levels = pivots
    .filter((x) => x.kind === (side === 1 ? "HIGH" : "LOW"))
    .map((x) => ({ price: x.price, knownSec: x.confirmedSec }));
  // Prior levels are available at today's open. External levels must have an explicit known timestamp.
  if (data.priorSessionHigh !== null && side === 1)
    levels.push({
      price: data.priorSessionHigh,
      knownSec: data.sessionOpenSec,
    });
  if (data.priorSessionLow !== null && side === -1)
    levels.push({ price: data.priorSessionLow, knownSec: data.sessionOpenSec });
  for (const x of attempt.opposingLevels ?? []) {
    if (Number.isSafeInteger(x.knownSec) && x.knownSec > data.decisionSec)
      continue;
    if (
      !Number.isSafeInteger(x.knownSec) ||
      x.knownSec <= 0 ||
      !Number.isFinite(x.price) ||
      x.price <= 0
    )
      return empty("INVALID_OPPOSING_LEVEL");
    if (x.knownSec <= data.decisionSec) levels.push(x);
  }
  const opposing = levels
    .filter(
      (x) => x.knownSec <= data.decisionSec && side * (x.price - entry) > 0,
    )
    .sort((a, b) => side * (a.price - b.price))[0];
  const oppositionDistanceAtr = opposing
    ? (side * (opposing.price - entry)) / atr
    : null;
  if (
    oppositionDistanceAtr !== null &&
    oppositionDistanceAtr < p.minOppositionDistanceAtr
  )
    reasons.push("NEARBY_OPPOSING_LEVEL");
  const vr = volumeRatio(bars, index, p.volumeLookback, frame.volumeReliable);
  const volumeConfirmed = vr === null ? null : vr >= p.minVolumeRatio;
  if (p.requireVolume && volumeConfirmed !== true)
    reasons.push(
      vr === null ? "RELIABLE_VOLUME_UNAVAILABLE" : "VOLUME_NOT_CONFIRMED",
    );
  // One grouped price-action score, not separate independent confirmations.
  const shape = isReversal ? clamp01(rejection / 0.5) : clamp01(bodyR);
  const movement = clamp01(
    isReversal
      ? sweepDepth / Math.max(2 * p.minSweepAtr, 0.01)
      : distance / Math.max(2 * p.minDistanceAtr, 0.01),
  );
  const retention = crossedBack
    ? 0
    : clamp01(
        1 - Math.max(0, extension) / Math.max(2 * p.maxExtensionAtr, 0.01),
      );
  const quality = [
    shape,
    movement,
    retention,
    isReversal
      ? clamp01(distance / Math.max(p.minDistanceAtr, 0.01))
      : 1 - adverse,
  ];
  if (attempt.requireRetest)
    quality.push(retest === "CONFIRMED" ? (retestQuality ?? 0) : 0);
  if (p.followThroughBars > 0)
    quality.push(followThrough === "CONFIRMED" ? 1 : 0);
  return {
    status: reasons.length ? "REJECTED" : pending.length ? "PENDING" : "PASS",
    reasons: [...reasons, ...pending],
    strength: (100 * quality.reduce((a, x) => a + x, 0)) / quality.length,
    bodyRatio: bodyR,
    adverseWickRatio: adverse,
    rejectionWickRatio: rejection,
    distanceAtr: distance,
    rangeAtr,
    entryExtensionAtr: extension,
    sweepDepthAtr: sweepDepth,
    liquiditySweep: sweep,
    retest,
    retestQuality,
    followThrough,
    followThroughAtr,
    higherAlignment,
    opposingLevel: opposing?.price ?? null,
    oppositionDistanceAtr,
    volumeRatio: vr,
    volumeConfirmed,
  };
}
