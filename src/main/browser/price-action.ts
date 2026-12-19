import {
  direction,
  isBigBar,
  medianRange,
  type PriceMode,
} from "../../shared/priceDirection";
export { direction, type PriceMode };
import type { Bar } from "./five-minute-patterns";
import { smooth } from "../../shared/research/indicators";
import type { BigBarCheck } from "../../shared/research/toolbar-backtest";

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

// Use the same session-local averages for the Flash chart and paper replay.
// Missing intervals restart all three warm-ups.
export function sessionAverages(bars: readonly Bar[], step: number) {
  let fast = smooth(9),
    slow = smooth(15);
  const closes: number[] = [];
  return bars.map(({ time, close }, i) => {
    if (i && bars[i - 1]!.time + step !== time) {
      fast = smooth(9);
      slow = smooth(15);
      closes.length = 0;
    }
    closes.push(close);
    if (closes.length > 9) closes.shift();
    const sma9 =
      closes.length === 9 ? closes.reduce((a, b) => a + b, 0) / 9 : NaN;
    return { time, close, sma9, ema9: fast(close), ema15: slow(close) };
  });
}

type Averages = ReturnType<typeof sessionAverages>[number];

// A single outsized candle can flip the fast averages on its own. Require
// agreement before it starts, then continuation on both completed candles.
function trendRejection(
  sign: number,
  before: Averages,
  setup: Averages,
  next: Averages,
) {
  if (!Number.isFinite(before.ema15)) return "Waiting for 15 prior closes";
  const aligned = (b: Averages) =>
    sign * (b.sma9 - b.ema15) > 0 && sign * (b.ema9 - b.ema15) > 0;
  if (!aligned(before)) return "No matching trend before Big Bar";
  for (const [prev, bar] of [
    [before, setup],
    [setup, next],
  ] as const) {
    const stage = bar === setup ? "Big Bar" : "Confirmation";
    if (!aligned(bar)) return stage + " lost trend";
    if (
      sign * (bar.close - bar.ema9) <= 0 ||
      sign * (bar.close - bar.sma9) <= 0
    )
      return stage + " close inside or against trend";
    if (
      (["sma9", "ema9", "ema15"] as const).some(
        (key) => sign * (bar[key] - prev[key]) <= 0,
      )
    )
      return stage + " slope mismatch";
  }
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
  for (let i = 11; i < bars.length; i++) {
    const bar = bars[i]!,
      setup = bars[i - 1]!;
    const time = bar.time + step;
    const start = open(bar.time),
      end = start + 22500;
    if (time > now || time >= end || bar.time < nextAllowed) continue;
    const window = bars.slice(i - 11, i + 1);
    if (
      window[0]!.time < start ||
      window.some((b, j) => b.time !== bar.time - (11 - j) * step)
    )
      continue;
    const prior = window.slice(0, 10);
    const sign = direction(mode, prior, setup, bar);
    if (!sign) continue;
    if (averages) {
      const at = averages[i - 1]!;
      const reason = trendRejection(sign, averages[i - 2]!, at, averages[i]!);
      const range = setup.high - setup.low;
      checks?.push({
        setup: setup.time,
        confirmed: time,
        side: sign,
        close: setup.close,
        rangeMultiple: range / medianRange(prior),
        bodyPercent: (100 * Math.abs(setup.close - setup.open)) / range,
        sma9: at.sma9,
        ema9: at.ema9,
        ema15: Number.isFinite(at.ema15) ? at.ema15 : undefined,
        reason,
      });
      if (reason) continue;
    }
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
