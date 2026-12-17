import {
  dayOpen,
  validateBars,
  prices,
  type Candle,
} from "../chart-strategies";
import { aggregate, indicators, high, low, type Point } from "./indicators";
import { type Context, type Setup, type Zone } from "./model";
import { minutes, parameters, defaults } from "./config";
import { orb, daily, compression } from "./breakouts";
import { big, momentum } from "./trend";
import { fake, sweep } from "./structure";
import { pullback, reversion } from "./vwap";
import { smc } from "./smc";
import type { SpotInput } from "../market-intelligence/types";

export const modules = [
  orb,
  momentum,
  daily,
  sweep,
  big,
  compression,
  fake,
  pullback,
  smc,
  reversion,
];
export type Signal = Setup & {
  strategy: string;
  version: string;
  confirmed: number;
  entry: number;
  target: number;
  execution?: { time: number; price: number };
};
export type Status = {
  strategy: string;
  version: string;
  reason: string;
  signal?: Signal;
};
export type Run = {
  signals: Signal[];
  status: Status[];
  zones: Zone[];
  today: Point[];
  bars: Candle[];
};
function preceding(open: number) {
  let t = open - 86400;
  while ([0, 6].includes(new Date(t * 1000).getUTCDay())) t -= 86400;
  return t;
}
export function evaluate(
  input: Candle[],
  asOf: number,
  settings = defaults,
  selected = modules.map((m) => m.name),
  base = 1,
  minuteInput?: Candle[],
  volumeReliability: SpotInput["volumeReliability"] = "UNAVAILABLE",
): Run {
  const p = parameters.parse(settings),
    step = p.primary * 60;
  if (
    !Number.isSafeInteger(asOf) ||
    ![1, 3, 5, 15].includes(base) ||
    p.primary % base
  )
    throw Error("Invalid source clock or timeframe.");
  const rows = validateBars(input, asOf, base * 60);
  const bars = aggregate(rows, p.primary, base);
  const minutesFeed =
    base === 1 ? rows : validateBars(minuteInput ?? [], asOf, 60);
  const lower = aggregate(minutesFeed, p.confirmation),
    higher = aggregate(bars, p.higher, p.primary);
  const minuteCheck = new Map(
    aggregate(minutesFeed, p.primary).map((b) => [b.time, b]),
  );
  const enabled = modules.filter((m) => selected.includes(m.name));
  if (!enabled.length) throw Error("Select a strategy.");
  let runners = enabled.map((m) => m.create());
  const signals: Signal[] = [];
  let zones: Zone[] = [],
    today: Point[] = [],
    history: Point[] = [],
    status: Status[] = [];
  let calc = indicators(p),
    open = 0,
    continuous = false,
    prior: Context["prior"],
    opening: Context["opening"];
  let highs: number[] = [],
    lows: number[] = [],
    highKnownSecs: number[] = [],
    lowKnownSecs: number[] = [],
    li = 0,
    hi = 0,
    lowerOK = true;
  for (const row of bars) {
    const session = dayOpen(row.time);
    const prev = history.at(-1);
    if (session !== open) {
      const complete =
        continuous &&
        today.length * step === 22500 &&
        open === preceding(session);
      prior = complete
        ? { high: high(today), low: low(today), close: today.at(-1)!.close }
        : undefined;
      if (!complete) {
        history = [];
        calc = indicators(p);
        highs = [];
        lows = [];
        highKnownSecs = [];
        lowKnownSecs = [];
      }
      continuous = row.time === session;
      lowerOK = true;
      open = session;
      today = [];
      zones = [];
      opening = undefined;
      runners = enabled.map((m) => m.create());
    } else if (prev && row.time !== prev.time + step) continuous = false;
    // A numeric CSV or spot-volume field is not evidence of traded volume.
    const b = calc(
        volumeReliability === "RELIABLE_SAME_INSTRUMENT"
          ? row
          : { ...row, volume: undefined },
      ),
      now = b.time + step;
    if (today.length * step === p.openingMinutes * 60 && continuous)
      opening = { high: high(today), low: low(today) };
    // Only pivots confirmed before the new candle are references.
    const window = history.slice(-2 * p.pivot - 1);
    if (window.length === 2 * p.pivot + 1) {
      const pivot = window[p.pivot]!,
        others = window.filter((v) => v !== pivot);
      if (pivot.high > high(others)) {
        highs.push(pivot.high);
        highKnownSecs.push(window.at(-1)!.time + step);
      }
      if (pivot.low < low(others)) {
        lows.push(pivot.low);
        lowKnownSecs.push(window.at(-1)!.time + step);
      }
    }
    while (hi < higher.length && higher[hi]!.time + p.higher * 60 <= now) hi++;
    while (li < lower.length && lower[li]!.time + p.confirmation * 60 <= now)
      li++;
    const h = higher[hi - 1],
      l = lower[li - 1],
      check = minuteCheck.get(row.time);
    if (!check || prices.some((k) => Math.abs(check[k] - b[k]) > 1e-6))
      lowerOK = false;
    const context: Context = {
      b,
      p,
      now,
      step,
      prev: history.at(-1),
      history,
      today,
      opening,
      prior,
      highs,
      lows,
      highKnownSecs,
      lowKnownSecs,
      zones,
      higher:
        h && h.time >= open && now - h.time < 2 * p.higher * 60 ? h : undefined,
      lower: lowerOK && l && l.time + p.confirmation * 60 > b.time ? [l] : [],
    };
    status = enabled.map(({ name: strategy, version }, j) => {
      const result: Status = { strategy, version, reason: "No Valid Setup" };
      if (!continuous) result.reason = "Missing session candles";
      else if (!(b.atr > 0)) result.reason = "ATR warm-up";
      else {
        const setup = runners[j]!(context);
        if (
          now <= open + minutes(p.start) * 60 ||
          now > open + minutes(p.end) * 60
        )
          result.reason = "Outside configured hours";
        else if (typeof setup === "string") result.reason = setup;
        else if (setup && b.high > b.low) {
          const { stop, side } = setup,
            risk = side * (b.close - stop);
          const target = setup.target ?? b.close + side * risk * p.targetR;
          if (
            risk > 0 &&
            target > 0 &&
            stop > 0 &&
            side * (target - b.close) + 1e-9 >= risk * p.minimumR
          ) {
            result.signal = {
              ...setup,
              strategy,
              version,
              confirmed: now,
              entry: b.close,
              target,
            };
            signals.push(result.signal);
            result.reason = "Confirmed reference";
          }
        }
      }
      return result;
    });
    history.push(b);
    today.push(b);
  }
  // Execution is attached separately, only once the next bar exists in the replay.
  const fills = new Map(
    (base === 1 ? rows : bars).map((x) => [x.time, x.open]),
  );
  for (const s of signals) {
    const start = openForFill(s.confirmed);
    const fill = fills.get(s.confirmed);
    if (fill === undefined || s.confirmed >= start + 22500) continue;
    const price = fill + s.side * p.slippagePoints;
    if (
      (price - s.stop) * s.side > 0 &&
      (s.target - price) * s.side + 1e-9 >=
        p.minimumR * (price - s.stop) * s.side
    )
      s.execution = { time: s.confirmed, price };
  }
  if (!bars.length)
    status = enabled.map((m) => ({
      strategy: m.name,
      version: m.version,
      reason: "Insufficient Data",
    }));
  if (opening && selected.some((n) => n === orb.name || n === fake.name))
    zones.push({ name: "ORB", ...opening, from: open, to: today.at(-1)!.time });
  if (prior && selected.includes(daily.name)) {
    zones.push(
      { name: "PDH / PDL", ...prior, from: open, to: today.at(-1)!.time },
      {
        name: "PDC",
        low: prior.close,
        high: prior.close,
        from: open,
        to: today.at(-1)!.time,
      },
    );
  }
  return { signals, status, zones, today, bars };
}
const openForFill = (t: number) => dayOpen(t - 1);
