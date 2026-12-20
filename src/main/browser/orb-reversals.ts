import type { Bar, OpeningRange } from "./five-minute-patterns";

export const orbBandFraction = 0.05;

export type OrbCheck = {
  side: 1 | -1;
  from: number;
  to: number;
  low: number;
  high: number;
  extreme: number;
  status: "pending" | "failed" | "expired" | "confirmed";
  trade?: {
    entry: number;
    stop: number;
    target: number;
    pattern: "Retest" | "Momentum";
  };
};

// A first close outside is only a watch. Use completed 5m bars for both
// a return to the band and a strong continuation that never retests it.
export function orbConfirmations(range: OpeningRange, bars: readonly Bar[]) {
  const attempts: OrbCheck[] = [];
  const width = range.high - range.low;
  if (width <= 0) return attempts;
  const band = width * orbBandFraction;
  const last = range.from + 22500 - 300;
  let watch: OrbCheck | undefined;
  const armed = { 1: true, [-1]: true };
  let active: OrbCheck["trade"];
  for (let i = 3; i < bars.length; i++) {
    const b = bars[i]!;
    const prev = bars[i - 1]!;
    if (b.time !== range.from + 300 * i) {
      if (watch) watch.status = "expired";
      break;
    }
    if (
      active &&
      (b.low <= Math.min(active.stop, active.target) ||
        b.high >= Math.max(active.stop, active.target))
    )
      active = undefined;
    if (prev.close <= range.high - band) armed[1] = true;
    if (prev.close >= range.low + band) armed[-1] = true;
    if (watch) {
      const { side, high, low } = watch;
      const edge = side === 1 ? range.high : range.low;
      const wick = side === 1 ? b.low : b.high;
      const far = side === 1 ? b.high : b.low;
      const span = b.high - b.low;
      const body = side * (b.close - b.open);
      const tail = side * (far - b.close);
      const retest =
        wick >= low && wick <= high && body >= 0.3 * span && tail <= span / 3;
      const first = bars[(watch.from - range.from) / 300]!;
      const momentum =
        side * (wick - edge) > band &&
        body >= 0.6 * span &&
        side * (b.close - prev.close) >= band &&
        side * (b.close - (side === 1 ? first.high : first.low)) > 0;
      watch.to = b.time;
      if (side * (b.close - edge) <= 0) {
        watch.status = "failed";
      } else if (
        b.time < last &&
        span > 0 &&
        side * (prev.close - edge) > band &&
        side * (b.close - edge) > band &&
        (retest || momentum)
      ) {
        const stop = Number((edge - side * (band + width * 0.01)).toFixed(2));
        const risk = side * (b.close - stop);
        if (stop > 0 && side * (edge - stop) > band && risk <= width / 2) {
          watch.status = "confirmed";
          watch.trade = {
            pattern: retest ? "Retest" : "Momentum",
            entry: b.close,
            stop,
            target: Number((b.close + side * risk * 1.5).toFixed(2)),
          };
          active = watch.trade;
          armed[side] = false;
          watch = undefined;
          continue;
        }
      }
      if (watch.status === "pending") {
        watch.extreme =
          side === 1
            ? Math.max(watch.extreme, b.high)
            : Math.min(watch.extreme, b.low);
        if (b.time - watch.from >= 900 || b.time >= last - 300)
          watch.status = "expired";
      }
      if (watch.status === "pending") continue;
      watch = undefined;
    }
    if (b.time >= last - 300) break;
    const side = b.close > range.high ? 1 : b.close < range.low ? -1 : 0;
    if (!side || !armed[side] || active) continue;
    const edge = side === 1 ? range.high : range.low;
    if (side * (prev.close - edge) > 0) continue;
    watch = {
      side,
      from: b.time,
      to: b.time,
      status: "pending",
      low: edge - band,
      high: edge + band,
      extreme: side === 1 ? b.high : b.low,
    };
    attempts.push(watch);
  }
  return attempts;
}

export type OrbReversal = {
  time: number;
  side: 1 | -1;
  entry: number;
  stop: number;
  target: number;
  pattern:
    | "Wick rejection"
    | "Failed breakout"
    | "Two-bar reclaim"
    | "Zone reclaim";
};

// Both edges use the same distances measured inward from the opening range.
// Only completed 5m bars are passed in. Never infer the order of two touches.
export function orbReversals(
  range: OpeningRange,
  bars: readonly Bar[],
  attempts?: OrbCheck[],
) {
  const signals: OrbReversal[] = [];
  const width = range.high - range.low;
  if (width <= 0) return signals;
  const band = width * orbBandFraction;
  const buffer = width * 0.01;
  const armed = { 1: true, [-1]: true };
  let active: OrbReversal | undefined;
  for (let i = 3; i < bars.length; i++) {
    const b = bars[i]!;
    if (b.time !== range.from + i * 300 || b.time + 300 >= range.from + 22500)
      break;
    const prev = bars[i - 1]!;
    if (active) {
      const bottom = Math.min(active.stop, active.target);
      const top = Math.max(active.stop, active.target);
      if (b.low <= bottom || b.high >= top) active = undefined;
    }
    const support = b.low <= range.low + band;
    const resistance = b.high >= range.high - band;
    // A series of taps on the same edge is one attempt. Require a prior
    // close back at the midpoint before arming that side again.
    const midpoint = range.low + width / 2;
    if (prev.close >= midpoint) armed[1] = true;
    if (prev.close <= midpoint) armed[-1] = true;
    const span = b.high - b.low;
    if (active || (support && resistance) || span <= 0) continue;
    const side = b.close > b.open ? 1 : -1;
    const edge = side === 1 ? range.low : range.high;
    const inward = (price: number) => side * (price - edge);
    const close = inward(b.close);
    const extreme = (bar: Bar) => inward(side === 1 ? bar.low : bar.high);
    const far = (bar: Bar) => inward(side === 1 ? bar.high : bar.low);
    // Require a directional body and a close in the outer third, back
    // inside the range but still on the near side of its midpoint.
    if (
      !armed[side] ||
      close <= band ||
      close >= width / 2 ||
      side * (b.close - b.open) < span * 0.3 ||
      far(b) - close > span / 3
    )
      continue;

    const touched = extreme(b) <= band;
    const priorTouch =
      i > 3 &&
      extreme(prev) <= band &&
      far(prev) < width - band &&
      inward(bars[i - 2]!.close) > band;
    // Keep the single-bar fresh-test rule. For a longer trap, the approach
    // must also have started inside, and the stop must cover the entire move.
    const failedWatch = attempts?.find(
      (a) =>
        a.status === "failed" &&
        a.to === b.time &&
        a.side === -side &&
        a.to - a.from >= 600 &&
        inward(bars[(a.from - range.from) / 300 - 1]!.close) > band,
    );
    const failed = !!failedWatch || (priorTouch && inward(prev.close) < 0);
    const reclaim =
      priorTouch &&
      inward(prev.close) >= 0 &&
      inward(prev.close) <= band &&
      close > far(prev);
    // A marginal close back inside can mark a failed break without being
    // an entry. Give the next bar one chance to hold and clear that band.
    const zoneReclaim =
      inward(prev.close) >= 0 &&
      inward(prev.close) <= band &&
      Math.abs(extreme(b)) <= band &&
      close > far(prev) &&
      side * (b.close - b.open) >= 0.6 * span &&
      attempts?.some(
        (a) =>
          a.status === "failed" &&
          a.side === -side &&
          a.to === prev.time &&
          inward(a.extreme) < -band,
      );
    const rejection =
      touched &&
      inward(prev.close) > band &&
      inward(b.open) - extreme(b) >= span * 0.3;
    if (!failed && !reclaim && !rejection && !zoneReclaim) continue;

    const wick = zoneReclaim
      ? -band
      : Math.min(
          0,
          extreme(b),
          failed || reclaim ? extreme(prev) : 0,
          failedWatch ? inward(failedWatch.extreme) : 0,
        );
    const stop = Number((edge + side * (wick - buffer)).toFixed(2));
    const risk = side * (b.close - stop);
    const target = Number((b.close + side * 1.5 * risk).toFixed(2));
    if (
      risk > width / 2 ||
      stop <= 0 ||
      inward(stop) >= wick ||
      inward(target) > width - band ||
      inward(target) <= close
    )
      continue;
    active = {
      time: b.time,
      side,
      entry: b.close,
      stop,
      target,
      pattern: zoneReclaim
        ? "Zone reclaim"
        : failed
          ? "Failed breakout"
          : reclaim
            ? "Two-bar reclaim"
            : "Wick rejection",
    };
    signals.push(active);
    armed[side] = false;
  }
  return signals;
}
