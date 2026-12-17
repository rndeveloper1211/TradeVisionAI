import { ceilDiv, nonnegative, positive, safe } from "./money";
import {
  completedPremiumHistory,
  candleCloseSec,
  validatePremiumCandle,
  type PremiumCandle,
} from "./premium-data";

export type StopMethod =
  | { kind: "FIXED"; distancePaise: number }
  | { kind: "ATR"; period: number; multiplierBps: number }
  | { kind: "SWING"; leftBars: number; rightBars: number; bufferPaise: number }
  | {
      kind: "VOLATILITY";
      period: number;
      baseDistancePaise: number;
      referenceAtrPaise: number;
    };
export type StopConfig = Readonly<{
  method: StopMethod;
  minDistancePaise: number;
  maxDistancePaise: number;
}>;
export type StopDecision =
  | {
      allowed: true;
      stopPaise: number;
      distancePaise: number;
      rawDistancePaise: number;
      clamped: boolean;
      pivotOpenSec?: number;
      confirmedSec?: number;
    }
  | {
      allowed: false;
      reason: "INSUFFICIENT_HISTORY" | "NO_CONFIRMED_SWING" | "INVALID_STOP";
    };

/** Wilder ATR, seeded by mean TR; round each update upward to integer paise.
 * Input must be a validated continuous prefix of completed premium candles. */
export function wilderAtrPaise(
  history: readonly PremiumCandle[],
  period: number,
): number | null {
  positive(period, "ATR period");
  const first = history[0];
  if (first) {
    for (let i = 0; i < history.length; i++) {
      const b = history[i]!;
      validatePremiumCandle(b, first.contractId);
      const previous = history[i - 1];
      if (
        previous &&
        (b.openSec !== candleCloseSec(previous) ||
          b.durationSec !== previous.durationSec)
      ) {
        throw new RangeError(
          "ATR requires continuous completed premium history",
        );
      }
    }
  }
  if (history.length < period) return null;
  let total = 0n;
  let atr = 0n;
  let prevClose: number | undefined;
  for (let i = 0; i < history.length; i++) {
    const b = history[i]!;
    const tr = BigInt(
      Math.max(
        b.highPaise - b.lowPaise,
        prevClose === undefined ? 0 : Math.abs(b.highPaise - prevClose),
        prevClose === undefined ? 0 : Math.abs(b.lowPaise - prevClose),
      ),
    );
    prevClose = b.closePaise;
    if (i < period) {
      total += tr;
      if (i === period - 1) atr = ceilDiv(total, BigInt(period));
    } else {
      atr = ceilDiv(atr * BigInt(period - 1) + tr, BigInt(period));
    }
  }
  return safe(atr);
}

export function validateInitialStop(
  entryPaise: number,
  stopPaise: number,
  minDistancePaise: number,
  maxDistancePaise: number,
): boolean {
  positive(entryPaise, "entry premium");
  positive(minDistancePaise, "minimum stop distance");
  positive(maxDistancePaise, "maximum stop distance");
  if (minDistancePaise > maxDistancePaise) throw new RangeError("stop bounds");
  return (
    Number.isSafeInteger(stopPaise) &&
    stopPaise > 0 &&
    stopPaise < entryPaise &&
    entryPaise - stopPaise >= minDistancePaise &&
    entryPaise - stopPaise <= maxDistancePaise
  );
}

export function initialStop(
  input: Readonly<{
    contractId: string;
    asOfSec: number;
    entryPaise: number;
    history: readonly PremiumCandle[];
    config: StopConfig;
  }>,
): StopDecision {
  const { config, entryPaise } = input;
  positive(entryPaise, "entry premium");
  positive(config.minDistancePaise, "minimum stop distance");
  positive(config.maxDistancePaise, "maximum stop distance");
  if (config.minDistancePaise > config.maxDistancePaise)
    throw new RangeError("stop bounds");
  const history = completedPremiumHistory(
    input.history,
    input.contractId,
    input.asOfSec,
  );
  const m = config.method;
  let raw: number;
  let pivot: { pivotOpenSec: number; confirmedSec: number } | undefined;
  switch (m.kind) {
    case "FIXED":
      raw = positive(m.distancePaise, "fixed distance");
      break;
    case "ATR":
    case "VOLATILITY": {
      if (m.kind === "ATR") positive(m.multiplierBps, "ATR multiplier");
      else {
        positive(m.baseDistancePaise, "base distance");
        positive(m.referenceAtrPaise, "reference ATR");
      }
      const atr = wilderAtrPaise(history, m.period);
      if (atr === null)
        return { allowed: false, reason: "INSUFFICIENT_HISTORY" };
      raw =
        m.kind === "ATR"
          ? safe(ceilDiv(BigInt(atr) * BigInt(m.multiplierBps), 10_000n))
          : safe(
              ceilDiv(
                BigInt(atr) * BigInt(m.baseDistancePaise),
                BigInt(m.referenceAtrPaise),
              ),
            );
      break;
    }
    case "SWING": {
      positive(m.leftBars, "leftBars");
      positive(m.rightBars, "rightBars");
      nonnegative(m.bufferPaise, "swing buffer");
      if (
        BigInt(history.length) <
        BigInt(m.leftBars) + BigInt(m.rightBars) + 1n
      ) {
        return { allowed: false, reason: "INSUFFICIENT_HISTORY" };
      }
      let found: PremiumCandle | undefined;
      for (let i = history.length - 1 - m.rightBars; i >= m.leftBars; i--) {
        const b = history[i]!;
        const neighbours = history.slice(i - m.leftBars, i + m.rightBars + 1);
        if (
          neighbours.every(
            (n, index) => index === m.leftBars || n.lowPaise > b.lowPaise,
          )
        ) {
          found = b;
          pivot = {
            pivotOpenSec: b.openSec,
            confirmedSec: candleCloseSec(history[i + m.rightBars]!),
          };
          break;
        }
      }
      if (!found) return { allowed: false, reason: "NO_CONFIRMED_SWING" };
      const level = safe(BigInt(found.lowPaise) - BigInt(m.bufferPaise));
      if (level <= 0 || level >= entryPaise)
        return { allowed: false, reason: "INVALID_STOP" };
      raw = entryPaise - level;
      // Do not move a structural stop inside its confirmed swing just to fit a cap.
      if (raw > config.maxDistancePaise)
        return { allowed: false, reason: "INVALID_STOP" };
      break;
    }
    default:
      throw new RangeError("unknown stop method");
  }
  const distance = Math.max(
    config.minDistancePaise,
    Math.min(config.maxDistancePaise, raw),
  );
  const stop = entryPaise - distance;
  if (
    !validateInitialStop(
      entryPaise,
      stop,
      config.minDistancePaise,
      config.maxDistancePaise,
    )
  ) {
    return { allowed: false, reason: "INVALID_STOP" };
  }
  return {
    allowed: true,
    stopPaise: stop,
    distancePaise: distance,
    rawDistancePaise: raw,
    clamped: distance !== raw,
    ...pivot,
  };
}
