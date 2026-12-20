import {
  direction,
  setupDirection,
  followsThrough,
  isBigBar,
  medianRange,
  type PriceMode,
} from "../../shared/priceDirection";
export { direction, type PriceMode };
import type { Bar, Mark } from "./five-minute-patterns";
import {
  sessionAverages,
  trendDirection,
  trendRejection,
} from "../../shared/research/big-bar";
export { sessionAverages };
import {
  bigBarLabels,
  type BigBarCheck,
} from "../../shared/research/toolbar-backtest";

export function bigBarMarker(setup: Bar, { side, status }: BigBarCheck): Mark {
  return {
    group: "bigbar",
    shape: "text",
    text: bigBarLabels[status],
    color:
      status === "pending"
        ? "#b45309"
        : status === "expired"
          ? "#64748b"
          : side === 1
            ? "#008576"
            : "#d13a53",
    points: [{ time: setup.time, price: side === 1 ? setup.high : setup.low }],
  };
}

export const priceNames = { bigbar: "Big Bar", sweep: "Liquidity Sweep" };

const open = (time: number) =>
  Math.floor((time + 19800) / 86400) * 86400 + 13500;

// Only candle-size labels can use the previous session for context.
export function bigBarCandles(
  bars: readonly Bar[],
  step: number,
  from: number,
  until: number,
) {
  const prior: Bar[] = [];
  const found: Bar[] = [];
  for (const bar of bars) {
    const start = open(bar.time);
    if (
      bar.time < start ||
      bar.time + step > start + 22500 ||
      bar.time + step > until ||
      (bar.time - start) % step !== 0
    )
      continue;
    const last = prior.at(-1);
    if (last && last.time + step !== bar.time) {
      const overnight =
        bar.time === start && last.time + step === open(last.time) + 22500;
      if (!overnight) prior.length = 0;
    }
    if (bar.time >= from && isBigBar(prior, bar)) found.push(bar);
    prior.push(bar);
    if (prior.length > 10) prior.shift();
  }
  return found;
}

// Input is cleaned, ordered and de-duplicated by the chart adapter.
export function priceSignals(
  mode: PriceMode,
  bars: readonly Bar[],
  step: number,
  now: number,
  stopPoints: number,
  confirmTrend = false,
  checks?: BigBarCheck[],
) {
  if (!Number.isFinite(stopPoints) || stopPoints <= 0)
    throw Error("Invalid stop distance.");
  const results = [];
  const averages =
    mode === "bigbar" && confirmTrend ? sessionAverages(bars, step) : undefined;
  let nextAllowed = 0;
  // i is the confirmation index. Include the last closed setup even when
  // there is no confirmation candle yet.
  for (let i = 11; i <= bars.length; i++) {
    const setup = bars[i - 1]!;
    const setupClose = setup.time + step;
    const time = setupClose + step;
    const start = open(setup.time),
      end = start + 22500;
    if (setupClose > now || time >= end || setupClose < nextAllowed) continue;
    const prior = bars.slice(i - 11, i - 1);
    if (
      prior[0]!.time < start ||
      prior.some((b, j) => b.time !== setup.time - (10 - j) * step)
    )
      continue;
    const sign = setupDirection(mode, prior, setup);
    if (!sign) continue;
    const bar =
      time <= now && bars[i]?.time === setupClose ? bars[i] : undefined;
    const follow = bar && followsThrough(sign, setup, bar);
    if (averages) {
      const at = averages[i - 1]!;
      const rejection = trendRejection(sign, averages[i - 2]!, at, "Big Bar");
      const reason =
        rejection ??
        (time > now
          ? undefined
          : !bar
            ? "Missing confirmation candle"
            : !follow
              ? "No follow-through on next close"
              : trendRejection(sign, at, averages[i]!, "Confirmation"));
      const status = rejection
        ? "rejected"
        : time > now
          ? "pending"
          : reason
            ? "expired"
            : "confirmed";
      const range = setup.high - setup.low;
      checks?.push({
        setup: setup.time,
        setupClose,
        status,
        confirmed: status === "confirmed" ? time : undefined,
        priorTrend: trendDirection(averages[i - 2]!),
        side: sign,
        close: setup.close,
        rangeMultiple: range / medianRange(prior),
        bodyPercent: (100 * Math.abs(setup.close - setup.open)) / range,
        sma9: at.sma9,
        ema9: at.ema9,
        ema15: Number.isFinite(at.ema15) ? at.ema15 : undefined,
        reason,
      });
      if (status !== "confirmed") continue;
    }
    if (!bar || !follow) continue;
    const entry = bar.close;
    const level = (distance: number) =>
      Number((entry + sign * distance).toFixed(6));
    const stop = level(-stopPoints),
      t1 = level(10),
      t2 = level(15);
    const outcome = (target: number) => {
      for (let j = i + 1; time + (j - i) * step <= end; j++) {
        const b = bars[j];
        const expected = bar.time + (j - i) * step;
        if (expected + step > now) return "pending";
        if (b?.time !== expected) return "missing";
        const hit = sign === 1 ? b.high >= target : b.low <= target;
        const stopped = sign === 1 ? b.low <= stop : b.high >= stop;
        if (hit && stopped) return "ambiguous";
        if (stopped) return "stop";
        if (hit) return "hit";
      }
      return "expired";
    };
    results.push({
      time,
      entry,
      side: sign === 1 ? "Long" : "Short",
      stop,
      t1,
      t2,
      first: outcome(t1),
      second: outcome(t2),
    });
    if (mode === "sweep") nextAllowed = bar.time + step * 5;
  }
  return results;
}
