import { ceilDiv, nonnegative, positive, safe } from "./money";
import { completedPremiumHistory, type PremiumCandle } from "./premium-data";
import { wilderAtrPaise } from "./dynamic-stop";

export type TrailingMethod =
  | { kind: "FIXED"; distancePaise: number }
  | { kind: "ATR"; period: number; multiplierBps: number }
  | {
      kind: "STEP";
      activationGainPaise: number;
      stepPaise: number;
      lockAtActivationPaise: number;
    };
export type ProfitLock = Readonly<{
  triggerGainPaise: number;
  lockGainPaise: number;
}>;
export type TrailConfig = Readonly<{
  method?: TrailingMethod;
  activationGainPaise?: number;
  breakEven?: { triggerGainPaise: number; offsetPaise: number };
  profitLocks?: readonly ProfitLock[];
}>;

export function validateTrailConfig(config: TrailConfig): void {
  nonnegative(config.activationGainPaise ?? 0, "activation gain");
  const m = config.method;
  if (m) {
    switch (m.kind) {
      case "FIXED":
        positive(m.distancePaise, "trailing distance");
        break;
      case "ATR":
        positive(m.period, "ATR period");
        positive(m.multiplierBps, "ATR multiplier");
        break;
      case "STEP":
        positive(m.activationGainPaise, "step activation");
        positive(m.stepPaise, "step");
        nonnegative(m.lockAtActivationPaise, "step lock");
        if (m.lockAtActivationPaise >= m.activationGainPaise)
          throw new RangeError("step lock must trail activation");
        break;
      default:
        throw new RangeError("unknown trailing method");
    }
  }
  if (config.breakEven) {
    positive(config.breakEven.triggerGainPaise, "break-even trigger");
    nonnegative(config.breakEven.offsetPaise, "break-even offset");
    if (config.breakEven.offsetPaise >= config.breakEven.triggerGainPaise)
      throw new RangeError("break-even offset");
  }
  for (const lock of config.profitLocks ?? []) {
    positive(lock.triggerGainPaise, "profit lock trigger");
    nonnegative(lock.lockGainPaise, "profit lock");
    if (lock.lockGainPaise >= lock.triggerGainPaise)
      throw new RangeError("profit lock must trail trigger");
  }
}

/** A tightened stop is active only on the NEXT observation. Never lower it. */
export function tightenStop(
  input: Readonly<{
    contractId: string;
    asOfSec: number;
    entryPaise: number;
    previousStopPaise: number;
    highWaterPaise: number;
    latestClosePaise: number;
    history: readonly PremiumCandle[];
    config: TrailConfig;
  }>,
): number {
  const {
    entryPaise,
    previousStopPaise,
    highWaterPaise,
    latestClosePaise,
    config,
  } = input;
  positive(entryPaise, "entry");
  positive(previousStopPaise, "previous stop");
  positive(highWaterPaise, "high water");
  positive(latestClosePaise, "latest close");
  if (highWaterPaise < latestClosePaise) throw new RangeError("high water");
  validateTrailConfig(config);
  const history = completedPremiumHistory(
    input.history,
    input.contractId,
    input.asOfSec,
  );
  const latest = history[history.length - 1];
  if (
    !latest ||
    latest.closePaise !== latestClosePaise ||
    latest.highPaise > highWaterPaise
  ) {
    throw new RangeError(
      "trailing close must match a completed premium candle",
    );
  }
  const gain = highWaterPaise - entryPaise;
  let candidate = previousStopPaise;
  const m = config.method;
  if (m && gain >= (config.activationGainPaise ?? 0)) {
    switch (m.kind) {
      case "FIXED":
        candidate = Math.max(candidate, highWaterPaise - m.distancePaise);
        break;
      case "ATR": {
        const atr = wilderAtrPaise(history, m.period);
        if (atr !== null) {
          const distance = safe(
            ceilDiv(BigInt(atr) * BigInt(m.multiplierBps), 10_000n),
          );
          candidate = Math.max(candidate, highWaterPaise - distance);
        }
        break;
      }
      case "STEP":
        if (gain >= m.activationGainPaise) {
          const steps =
            (BigInt(gain) - BigInt(m.activationGainPaise)) /
            BigInt(m.stepPaise);
          candidate = Math.max(
            candidate,
            safe(
              BigInt(entryPaise) +
                BigInt(m.lockAtActivationPaise) +
                steps * BigInt(m.stepPaise),
            ),
          );
        }
        break;
    }
  }
  if (config.breakEven && gain >= config.breakEven.triggerGainPaise) {
    candidate = Math.max(
      candidate,
      safe(BigInt(entryPaise) + BigInt(config.breakEven.offsetPaise)),
    );
  }
  for (const lock of config.profitLocks ?? []) {
    if (gain >= lock.triggerGainPaise)
      candidate = Math.max(
        candidate,
        safe(BigInt(entryPaise) + BigInt(lock.lockGainPaise)),
      );
  }
  // If an intrabar high retraced, never install a newly tightened stop above
  // the completed close. A previous stop is preserved, not silently loosened.
  return Math.max(previousStopPaise, Math.min(candidate, latestClosePaise - 1));
}
