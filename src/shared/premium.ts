import { direction } from "./priceDirection";
import { z } from "zod";
import { indices, type Bar } from "./indices";

const positive = z.number().finite().positive().max(100000);
export const premiumSettings = z
  .object({
    strategy: z
      .enum(["Premium scalp", "Big Bar EMA 9/15"])
      .default("Premium scalp"),
    index: z.enum(indices),
    opening: z.boolean(),
    goalMode: z.boolean(),
    stretchMode: z.boolean(),
    itm: z.boolean(),
    step: positive,
    lotSize: positive.int(),
    lots: positive.int().max(100),
    t1: positive,
    t2: positive,
    stop: positive,
    hold: positive.int().max(15),
    fees: z.number().min(0).max(1e5),
    slip: z.number().min(0).max(100),
    split: z.boolean(),
    goal: positive,
    stretch: positive,
  })
  .refine(
    (o) =>
      (o.strategy !== "Big Bar EMA 9/15" ||
        (!o.opening && !o.goalMode && o.itm)) &&
      (o.goalMode || o.t2 > o.t1) &&
      o.stretch >= o.goal &&
      (!o.split || o.lots >= 2),
    "Check targets, goal and number of lots.",
  );
export type PremiumSettings = z.infer<typeof premiumSettings>;
export const initialPremium: PremiumSettings = {
  strategy: "Premium scalp",
  index: "NIFTY 50",
  opening: true,
  goalMode: false,
  stretchMode: false,
  itm: false,
  step: 50,
  lotSize: 0,
  lots: 2,
  t1: 5,
  t2: 7,
  stop: 3,
  hold: 15,
  fees: 60,
  slip: 0.1,
  split: false,
  goal: 1000,
  stretch: 1500,
};
const contract = z.object({
  id: z.string().regex(/^\d{1,12}$/),
  strike: positive,
});
export const premiumFeed = z.object({
  type: z.literal("premiumFeed"),
  index: z.enum(indices),
  expiry: z.string().date(),
  CE: contract,
  PE: contract,
});
export type Side = "CE" | "PE";
export type PremiumBar = Bar &
  ({ side: "INDEX" } | { side: Side; strike: number; expiry: string });
export type Trade = {
  approvedLots?: number;
  day: string;
  signalTime?: number;
  fees?: number;
  status: string;
  side?: Side;
  strike?: number;
  expiry?: string;
  entryTime?: number;
  entry?: number;
  stop?: number;
  t1?: number;
  t2?: number;
  exitTime?: number;
  exitAtOpen?: boolean;
  exit?: number;
  firstHit?: boolean;
  ambiguous?: boolean;
  gross?: number;
  net?: number;
  mark?: number;
  markedAt?: number;
  openNet?: number;
  remainingLots?: number;
  deadline?: number;
};
export const dateIST = (time: number) =>
  new Date((time + 19800) * 1000).toISOString().slice(0, 10);
export const csvHeader = "time,side,strike,expiry,open,high,low,close";
export function premiumBarKey(b: PremiumBar): string {
  return b.side === "INDEX"
    ? `INDEX/${b.time}`
    : `${b.side}/${b.strike}/${b.expiry}/${b.time}`;
}
export function samePremiumBar(a: PremiumBar, b: PremiumBar): boolean {
  return (
    premiumBarKey(a) === premiumBarKey(b) &&
    a.open === b.open &&
    a.high === b.high &&
    a.low === b.low &&
    a.close === b.close
  );
}
/** A snapshot may repeat identical rows. Conflicting rows are not an
 * ordering preference: the entire batch is invalid. */
export function uniquePremiumBars(rows: readonly PremiumBar[]): PremiumBar[] {
  const seen = new Map<string, PremiumBar>();
  for (const b of rows) {
    const key = premiumBarKey(b),
      old = seen.get(key);
    if (old && !samePremiumBar(old, b))
      throw Error("Conflicting duplicate candle: " + key);
    if (!old) seen.set(key, b);
  }
  return [...seen.values()];
}
export function parsePremium(csv: string, now: number) {
  const [header, ...lines] = csv.trim().split(/\r?\n/);
  if (
    header?.trim().toLowerCase() !== csvHeader ||
    !lines.length ||
    lines.length > 500000
  )
    throw Error("Expected " + csvHeader + " with 1–500,000 one-minute rows.");
  const rows: PremiumBar[] = [];
  for (const [j, line] of lines.entries()) {
    const fields = line.trim().split(",");
    const [time, side, strike, expiry] = fields;
    const b = {
      time: Number(time),
      open: Number(fields[4]),
      high: Number(fields[5]),
      low: Number(fields[6]),
      close: Number(fields[7]),
    };
    const invalid = () =>
      Error("Invalid or unfinished bar on CSV line " + (j + 2));
    if (
      fields.length !== 8 ||
      !Number.isSafeInteger(b.time) ||
      b.time < 0 ||
      b.time % 60 ||
      b.time + 60 > now ||
      b.time % 86400 < 13500 ||
      b.time % 86400 >= 36000 ||
      ![b.open, b.high, b.low, b.close].every(
        (n) => Number.isFinite(n) && n > 0,
      ) ||
      b.high < Math.max(b.open, b.close) ||
      b.low > Math.min(b.open, b.close)
    )
      throw invalid();
    if (side === "INDEX" && !strike && !expiry) rows.push({ ...b, side });
    else if (
      (side === "CE" || side === "PE") &&
      Number.isFinite(Number(strike)) &&
      Number(strike) > 0 &&
      expiry &&
      /^\d{4}-\d\d-\d\d$/.test(expiry) &&
      Number.isFinite(Date.parse(expiry)) &&
      new Date(expiry).toISOString().startsWith(expiry) &&
      expiry >= dateIST(b.time)
    )
      rows.push({ ...b, side, strike: Number(strike), expiry });
    else throw invalid();
  }
  return uniquePremiumBars(rows);
}
type Series = Map<number, Bar>;
type Session = { spot: Series; options: Map<string, Series>; expiry?: string };

const money = (n: number) => Math.round(n * 100) / 100;

export function targets(o: PremiumSettings) {
  const points = (goal: number) =>
    Math.ceil(((goal + o.fees) / (o.lotSize * o.lots) + o.slip) * 20 - 1e-8) /
    20;
  return o.goalMode
    ? { first: points(o.goal), second: points(o.stretch) }
    : { first: o.t1, second: o.t2 };
}
export function simulate(
  trade: Trade,
  series: Series,
  at: number,
  cutoff: number,
  o: PremiumSettings,
  now: number,
  manualExitAt?: number,
): Trade {
  const deadline = Math.min(at + o.hold * 60, cutoff);
  const start = at + 60 <= now ? series.get(at) : undefined;
  const pending = (time: number) =>
    time + 60 > now ? "Awaiting candle" : "Missing premium bar";
  if (!start) return { ...trade, status: pending(at) };
  const levels = targets(o);
  const entry = money(start.open + o.slip),
    stop = money(entry - o.stop),
    t1 = money(
      entry + (o.goalMode && o.stretchMode ? levels.second : levels.first),
    ),
    t2 = money(entry + levels.second);
  if (stop <= 0) return { ...trade, status: "Stop exceeds premium" };
  Object.assign(trade, {
    entryTime: at,
    entry,
    stop,
    t1,
    t2: o.goalMode ? undefined : t2,
    deadline,
  });
  let remaining = o.lots,
    proceeds = 0;
  for (let t = at; t < deadline; t += 60) {
    const bar = t + 60 <= now ? series.get(t) : undefined;
    if (!bar) {
      const last = series.get(t - 60);
      const open = t + 60 > now;
      const openNet =
        open && last
          ? money(
              (proceeds +
                remaining * Math.max(0, last.close - o.slip) -
                o.lots * entry) *
                o.lotSize -
                o.fees,
            )
          : undefined;
      return {
        ...trade,
        mark: last?.close,
        markedAt: t,
        openNet,
        remainingLots: remaining,
        status: open ? "Paper position open" : "Incomplete trade",
      };
    }
    if (t === manualExitAt) {
      const exit = money(Math.max(0, bar.open - o.slip));
      const gross = money(
        (proceeds + remaining * exit - o.lots * entry) * o.lotSize,
      );
      return {
        ...trade,
        status: "Manual exit",
        exit,
        exitTime: t,
        exitAtOpen: true,
        gross,
        fees: o.fees,
        net: money(gross - o.fees),
        remainingLots: 0,
      };
    }
    const target = trade.firstHit ? t2 : t1;
    const stopped = bar.low <= stop;
    // If the candle opens through a target, that fill precedes any intrabar stop.
    const hitFirst =
      !trade.firstHit && bar.high >= t1 && (!stopped || bar.open >= t1);
    if (hitFirst) {
      trade.firstHit = true;
      if (o.split && !o.goalMode) {
        const partial = Math.floor(o.lots / 2);
        proceeds += partial * Math.max(0, t1 - o.slip);
        remaining -= partial;
      }
    }
    const hitSecond = bar.high >= t2 && (!stopped || bar.open >= t2);
    if (o.goalMode && hitFirst) {
      const exit = money(t1 - o.slip),
        gross = money((exit - entry) * o.lots * o.lotSize);
      return {
        ...trade,
        status: "Goal",
        exitTime: t + 60,
        exit,
        gross,
        fees: o.fees,
        net: money(gross - o.fees),
      };
    }
    if (
      stopped &&
      bar.open > stop &&
      bar.open < t2 &&
      bar.high >= (o.goalMode ? t1 : bar.open >= t1 ? t2 : target)
    )
      trade.ambiguous = true;
    if (!hitSecond && !stopped && t + 60 < deadline) continue;
    const exit = money(
      Math.max(
        0,
        (hitSecond ? t2 : stopped ? Math.min(bar.open, stop) : bar.close) -
          o.slip,
      ),
    );
    const gross = money(
      (proceeds + remaining * exit - o.lots * entry) * o.lotSize,
    );
    return {
      ...trade,
      status: hitSecond ? "T2" : stopped ? "Stop" : "Time exit",
      exitTime: t + 60,
      exit,
      gross,
      fees: o.fees,
      net: money(gross - o.fees),
    };
  }
  return { ...trade, status: "Incomplete trade" };
}
export function premiumSignal(
  spot: Map<number, Bar>,
  open: number,
  t: number,
  o: PremiumSettings,
) {
  if (o.strategy === "Big Bar EMA 9/15")
    return bigBarEmaSignal(spot, open, t, o);
  const boundary = open + Math.floor((t - open) / 300) * 300;
  const index = Array.from({ length: 5 }, (_, n) =>
    spot.get(boundary - 300 + n * 60),
  );
  if (index.some((b) => !b)) return;
  const a = index[0]!.open,
    b = index[4]!.close;
  if (a === b) return null;
  const side: Side = b > a ? "CE" : "PE";
  const strike = money(
    (Math.round(b / o.step) + (o.itm ? (side === "CE" ? -1 : 1) : 0)) * o.step,
  );
  return { side, strike };
}
export function bigBarEmaSignal(
  spot: Map<number, Bar>,
  open: number,
  t: number,
  o: PremiumSettings,
) {
  if (t - open < 16 * 300) return null;
  const bars = indexFiveMinuteBars(spot, open, t);
  if (!bars) return;
  const sign = direction(
    "bigbar",
    bars.slice(-12, -2),
    bars.at(-2)!,
    bars.at(-1)!,
  );
  if (!sign) return null;
  const fast = sessionEma(bars, 9);
  const slow = sessionEma(bars, 15);
  const previous = fast.at(-2)! - slow.at(-2)!;
  if (sign * previous > 0 || sign * (fast.at(-1)! - slow.at(-1)!) <= 0)
    return null;
  const strike = money(
    (Math.round(bars.at(-1)!.close / o.step) +
      (o.itm ? (sign > 0 ? -1 : 1) : 0)) *
      o.step,
  );
  return { side: sign > 0 ? ("CE" as const) : ("PE" as const), strike };
}

export function indexFiveMinuteBars(
  spot: Map<number, Bar>,
  open: number,
  t: number,
) {
  const bars: Bar[] = [];
  for (let end = open + 300; end <= t; end += 300) {
    const minutes = Array.from({ length: 5 }, (_, i) =>
      spot.get(end - 300 + i * 60),
    );
    if (minutes.some((b) => !b)) return;
    bars.push({
      time: end - 300,
      open: minutes[0]!.open,
      high: Math.max(...minutes.map((b) => b!.high)),
      low: Math.min(...minutes.map((b) => b!.low)),
      close: minutes[4]!.close,
    });
  }
  return bars;
}

// The first point belongs to the bar closing the initial SMA window.
export function sessionEma(bars: Bar[], period: 9 | 15) {
  if (bars.length < period) return [];
  let value =
    bars.slice(0, period).reduce((sum, b) => sum + b.close, 0) / period;
  const points = [value];
  for (const b of bars.slice(period)) {
    value += (2 / (period + 1)) * (b.close - value);
    points.push(value);
  }
  return points;
}
export function breakout(previous: Bar, bar: Bar) {
  return bar.close > bar.open && bar.close > previous.high;
}
function replay(
  day: string,
  s: Session,
  o: PremiumSettings,
  now: number,
): Trade {
  const open = Date.parse(day + "T09:15:00+05:30") / 1000;
  const cutoff = open + (o.opening || o.goalMode ? 900 : 22500);
  let missing = false;
  let setup: Partial<Trade> = {};
  for (let t = open + 300; t + 60 < cutoff && t + 60 <= now; t += 60) {
    const signal = premiumSignal(s.spot, open, t, o);
    if (!signal) {
      if (signal === undefined) missing = true;
      continue;
    }
    const { side, strike } = signal;
    if (o.strategy === "Big Bar EMA 9/15")
      setup = {
        side,
        strike,
        expiry: s.expiry,
        signalTime: open + Math.floor((t - open) / 300) * 300,
      };
    // Freeze the contract at signal time. The expiry is fixed for each supplied session.
    const series = s.options.get(side + "/" + strike);
    const prev = series?.get(t - 60),
      bar = series?.get(t);
    if (!series || !prev || !bar) {
      missing = true;
      continue;
    }
    if (!breakout(prev, bar)) continue;
    return simulate(
      {
        day,
        side,
        strike,
        expiry: s.expiry,
        signalTime: t + 60,
        status: "Confirmed",
      },
      series,
      t + 60,
      cutoff,
      o,
      now,
    );
  }
  return {
    day,
    ...setup,
    status: missing
      ? "Incomplete or unmatched data"
      : now < cutoff
        ? "Waiting for confirmation"
        : setup.signalTime
          ? "No option confirmation"
          : "No setup",
  };
}
export function backtest(
  rows: PremiumBar[],
  settings: PremiumSettings,
  now: number,
) {
  const o = premiumSettings.parse(settings);
  const days = new Map<string, Session>();

  for (const bar of rows) {
    if (bar.time + 60 > now) continue;
    const day = dateIST(bar.time);
    let s = days.get(day);
    if (!s) {
      s = { spot: new Map(), options: new Map() };
      days.set(day, s);
    }
    let series = s.spot;
    if (bar.side !== "INDEX") {
      if (s.expiry && s.expiry !== bar.expiry)
        throw Error("Use one expiry per session on " + day);
      s.expiry = bar.expiry;
      const key = bar.side + "/" + bar.strike;
      series = s.options.get(key) ?? new Map();
      s.options.set(key, series);
    }
    if (series.has(bar.time)) throw Error("Duplicate candle on " + day);
    series.set(bar.time, bar);
  }
  return [...days.keys()]
    .sort()
    .map((day) => replay(day, days.get(day)!, o, now));
}
export function summary(trades: Trade[], o: PremiumSettings) {
  const done = trades.filter((t) => t.net !== undefined);
  return {
    sessions: trades.length,
    trades: done.length,
    wins: done.filter((t) => t.net! > 0).length,
    net: money(done.reduce((a, t) => a + t.net!, 0)),
    goal: done.filter((t) => t.net! >= o.goal).length,
    stretch: done.filter((t) => t.net! >= o.stretch).length,
    ambiguous: done.filter((t) => t.ambiguous).length,
  };
}
