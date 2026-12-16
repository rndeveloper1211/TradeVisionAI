import {
  direction,
  isBigBar,
  type PriceMode,
} from "../../shared/priceDirection";
export { direction, type PriceMode };
import type { Bar } from "./five-minute-patterns";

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
) {
  if (!Number.isFinite(stopPoints) || stopPoints <= 0)
    throw Error("Invalid stop distance.");
  const results = [];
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
    const sign = direction(mode, window.slice(0, 10), setup, bar);
    if (!sign) continue;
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
