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
  audit?: ReadOnlyAudit;
  strategy: string;
  version: string;
  confirmed: number;
  entry: number;
  target: number;
  execution?: { time: number; price: number };
};
type ReadOnlyAudit = Readonly<{
  primaryMinutes: number;
  priorAtr: number;
  rewardRisk: number;
  eligibleOpenSec: number;
  expirySec: number;
  sourceInstrument?: string;
  higherCloseSec?: number;
  lowerCloseSec?: number;
}>;
export type ResearchSource = Readonly<{
  instrumentId: string;
  reliableVolumeInstrumentId?: string;
}>;
export type Status = {
  strategy: string;
  version: string;
  reason: string;
  signal?: Signal;
};
export type Run = {
  settingsKey?: string;
  instrumentId?: string;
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
  source?: ResearchSource,
): Run {
  const p = parameters.parse(settings),
    step = p.primary * 60;
  if (
    !Number.isSafeInteger(asOf) ||
    ![1, 3, 5, 15].includes(base) ||
    p.primary % base
  )
    throw Error("Invalid source clock or timeframe.");
  // A historical caller can supply a longer tape. Do not even inspect OHLC
  // on a developing or future candle when evaluating a closed prefix.
  const prefix = (tape: Candle[], duration: number) =>
    validateBars(
      tape.filter(
        (b) => !Number.isSafeInteger(b.time) || b.time + duration <= asOf,
      ),
      asOf,
      duration,
    );
  const rows = prefix(input, base * 60);
  const volumeVerified =
    !!source?.instrumentId.trim() &&
    source.instrumentId === source.reliableVolumeInstrumentId;
  const bars = aggregate(rows, p.primary, base);
  const minutesFeed = base === 1 ? rows : prefix(minuteInput ?? [], 60);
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
  const highKnown = new Map<number, number>(),
    lowKnown = new Map<number, number>();
  let highs: number[] = [],
    lows: number[] = [],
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
        highKnown.clear();
        lowKnown.clear();
      }
      continuous = row.time === session;
      lowerOK = true;
      open = session;
      today = [];
      zones = [];
      opening = undefined;
      runners = enabled.map((m) => m.create());
    } else if (prev && row.time !== prev.time + step) continuous = false;
    const b = calc(volumeVerified ? row : { ...row, volume: undefined }),
      now = b.time + step;
    if (today.length * step === p.openingMinutes * 60 && continuous)
      opening = { high: high(today), low: low(today) };
    // Only pivots confirmed before the new candle are references.
    const window = history.slice(-2 * p.pivot - 1);
    if (window.length === 2 * p.pivot + 1) {
      const pivot = window[p.pivot]!,
        others = window.filter((v) => v !== pivot);
      const known = window.at(-1)!.time + step;
      if (pivot.high > high(others)) {
        highs.push(pivot.high);
        // The sweep rule selects the first matching price in history. Its
        // original knowledge time must survive a later equal-price pivot.
        if (!highKnown.has(pivot.high)) highKnown.set(pivot.high, known);
      }
      if (pivot.low < low(others)) {
        lows.push(pivot.low);
        if (!lowKnown.has(pivot.low)) lowKnown.set(pivot.low, known);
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
      highKnown,
      lowKnown,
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
            [risk, target, stop].every(Number.isFinite) &&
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
              audit: {
                primaryMinutes: p.primary,
                priorAtr: b.atr,
                rewardRisk: (side * (target - b.close)) / risk,
                eligibleOpenSec: now,
                expirySec: Math.min(now + base * 60, open + 22500),
                sourceInstrument: source?.instrumentId,
                ...(strategy === smc.name &&
                context.higher &&
                context.lower.length
                  ? {
                      higherCloseSec: context.higher.time + p.higher * 60,
                      lowerCloseSec:
                        context.lower.at(-1)!.time + p.confirmation * 60,
                    }
                  : {}),
              },
            };
            signals.push(result.signal);
            result.reason = "Confirmed reference";
          } else result.reason = "Invalid stop or insufficient reward/risk";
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
  return {
    signals,
    status,
    zones,
    today,
    bars,
    settingsKey: JSON.stringify(p),
    instrumentId: source?.instrumentId,
  };
}
const openForFill = (t: number) => dayOpen(t - 1);
