import { dayOpen, type Candle } from "../chart-strategies";
import type { Signal } from "./engine";
import type { BacktestRisk } from "./backtest-risk";
import type { PremiumBacktestResult } from "./option-backtest";
import type { BigBarEmaSignal, BigBarEmaSummary } from "./big-bar-ema";
import type { OrbProRangeInfo, OrbProSignal, OrbProSummary } from "./orb-pro";

export const tradeStrategies = [
  ["orb", "15m ORB"],
  ["bigbar", "Big Bar"],
  ["sweep", "Liquidity Sweep"],
  ["fvg", "FVG"],
  ["scalp", "Morning Scalp"],
] as const;
export const orbReversal = "15m ORB Reversal";
export const orbConfirmDescription =
  "ORB? watches a 5m break of the 09:15–09:30 range for 3 candles. ORB OK confirms a retest. MOM confirms continuation without a retest. FAKE marks a return inside. RECLAIM needs the next strong close through the band. Chart target 1.5R.";
export const orbDescription =
  "09:15–09:30 IST range · First breakout plus support longs and resistance shorts on a 5m rejection or reclaim. Reversal SL beyond the wick and range edge. Chart target 1.5R.";
export const tradeSignals = [...tradeStrategies, ["orb", orbReversal]] as const;
export type TradeStrategy = (typeof tradeSignals)[number][1];
export type TradeLayer = (typeof tradeStrategies)[number][0];
export type Outcome =
  | "target"
  | "stop"
  | "breakeven"
  | "ambiguous"
  | "expired"
  | "active"
  | "unavailable"
  | "no-entry";
export const outcomeText: Record<Outcome, string> = {
  target: "TARGET HIT",
  stop: "SL HIT",
  breakeven: "BREAKEVEN",
  ambiguous: "AMBIGUOUS",
  expired: "TIME EXIT",
  active: "ACTIVE",
  unavailable: "DATA MISSING",
  "no-entry": "NO ENTRY",
};
export type Settlement = {
  outcome: Outcome;
  barTime?: number;
  exit?: number;
  points?: number;
};
export type BacktestTrade = Settlement & { signalSpot?: number } & Pick<
    Signal,
    "strategy" | "confirmed" | "side" | "entry" | "stop" | "target"
  >;
export type StrategyStats = {
  strategy: TradeStrategy;
  setups: number;
  target: number;
  stop: number;
  expired: number;
  ambiguous: number;
  active: number;
  unavailable: number;
  noEntry: number;
  wins: number;
  losses: number;
  breakeven: number;
  winRate: number | null;
  netPoints: number | null;
};
export type Coverage = {
  date: string;
  status:
    | "verified"
    | "incomplete"
    | "mismatch"
    | "no-data"
    | "weekend"
    | "unfinished"
    | "read-error";
};
export type BigBarCheck = {
  setup: number;
  setupClose: number;
  status: "pending" | "confirmed" | "expired" | "rejected";
  confirmed?: number;
  priorTrend: "Up" | "Down" | "Mixed" | "Warm-up";
  side: 1 | -1;
  rangeMultiple: number;
  bodyPercent: number;
  close: number;
  sma9: number;
  ema9: number;
  ema15?: number;
  reason?: string;
};
export const bigBarLabels = {
  pending: "BB?",
  confirmed: "BB",
  expired: "BB×",
  rejected: "Skipped BB",
};
export function bigBarStatus(check: BigBarCheck) {
  return check.reason ?? (check.status === "pending" ? "Awaiting next close" : "Confirmed");
}
export type BacktestReport = {
  symbol: string;
  instrument: string;
  resolution: string;
  from: string;
  to: string;
  coverage: Coverage[];
  stats: StrategyStats[];
  trades: BacktestTrade[];
  bigBarChecks?: BigBarCheck[];
  bigBarEmaSignals?: BigBarEmaSignal[];
  bigBarEmaSummary?: BigBarEmaSummary;
  orbProSignals?: OrbProSignal[];
  orbProRanges?: OrbProRangeInfo[];
  orbProSummary?: OrbProSummary;
  markers: number;
  markerIssue?: string;
  risk?: BacktestRisk;
  premium?: PremiumBacktestResult;
};

export type BacktestFileStatus =
  | "COMPLETE"
  | "PARTIAL"
  | "NO_VERIFIED_DATA"
  | "FAILED";
export type BacktestFiles = {
  directory: string;
  text: string;
  status: BacktestFileStatus;
  summary?: string;
  trades?: string;
  coverage?: string;
  issue?: string;
};

// Date input and conversion in IST, independent of Electron/host time zone.
export function dateOpen(date: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date))
    throw Error("Choose a valid IST date.");
  const midnight = Date.parse(date + "T00:00:00Z");
  if (
    !Number.isFinite(midnight) ||
    new Date(midnight).toISOString().slice(0, 10) !== date
  )
    throw Error("Choose a valid IST date.");
  return midnight / 1000 + 13500;
}
export const sessionDate = (time: number) =>
  new Date((time + 19800) * 1000).toISOString().slice(0, 10);
const DAY = 86400;
const BATCH_DAYS = 30;
const REPORT_DAYS = 366;

function checkedRange(from: string, to: string, now: number, days: number) {
  const start = dateOpen(from),
    end = dateOpen(to);
  if (
    start <= 0 ||
    end < start ||
    end - start > (days - 1) * DAY ||
    end > dayOpen(now)
  )
    throw Error(
      `Choose an inclusive range of 1–${days} calendar days, not in the future (IST).`,
    );
  return { from: start, to: end + 22500 };
}

// A single chart export stays bounded by its original 30-day limit.
export function backtestRange(
  from: string,
  to: string,
  now = Date.now() / 1000,
) {
  return checkedRange(from, to, now, BATCH_DAYS);
}

// Larger reports partition dates, never increase the chart export candle cap.
export function backtestBatches(
  from: string,
  to: string,
  now = Date.now() / 1000,
) {
  const range = checkedRange(from, to, now, REPORT_DAYS);
  const batches: { from: string; to: string }[] = [];
  for (let open = range.from; open < range.to; open += BATCH_DAYS * DAY)
    batches.push({
      from: sessionDate(open),
      to: sessionDate(
        Math.min(open + (BATCH_DAYS - 1) * DAY, range.to - 22500),
      ),
    });
  return batches;
}

export const backtestPresets = [
  { id: "7d", label: "Last 7 days", days: 7 },
  { id: "30d", label: "Last 30 days", days: 30 },
  { id: "90d", label: "Last 90 days", days: 90 },
  { id: "6m", label: "Last 6 months", months: 6 },
  { id: "1y", label: "Last 1 year", months: 12 },
] as const;
export type BacktestPreset = (typeof backtestPresets)[number]["id"];

export function presetRange(id: BacktestPreset, now = Date.now() / 1000) {
  const preset = backtestPresets.find((p) => p.id === id);
  if (!preset) throw Error("Choose a backtest period.");
  // End at the latest completed regular weekday, in IST. No holiday guesses.
  let end = dayOpen(now);
  if (now < end + 22502) end -= DAY;
  while ([0, 6].includes(new Date(end * 1000).getUTCDay())) end -= DAY;
  let from: string;
  if ("days" in preset) from = sessionDate(end - (preset.days - 1) * DAY);
  else {
    // Calendar months, with month-end clamping. Work from the exclusive end
    // date so a full calendar year contains 365 or 366 inclusive days.
    const next = new Date((end + DAY) * 1000);
    const day = next.getUTCDate();
    next.setUTCDate(1);
    next.setUTCMonth(next.getUTCMonth() - preset.months);
    const last = new Date(next);
    last.setUTCMonth(last.getUTCMonth() + 1, 0);
    next.setUTCDate(Math.min(day, last.getUTCDate()));
    from = next.toISOString().slice(0, 10);
  }
  return { from, to: sessionDate(end) };
}

// The entry is an idealized confirmation-close reference, not a real fill.
// Only later, contiguous CLOSED candles can settle it. Same-candle dual touches
// are unknown unless the opening price itself establishes the first hit.
export function settleSetup(
  s: Pick<
    Signal,
    "strategy" | "confirmed" | "side" | "entry" | "stop" | "target"
  >,
  bars: readonly Candle[],
  step: number,
  asOf: number,
): Settlement {
  const open = dayOpen(s.confirmed - 1);
  const cutoff = open + (s.strategy === "Morning Scalp" ? 105 * 60 : 22500);
  if (
    ![60, 300].includes(step) ||
    ![s.entry, s.stop, s.target].every((v) => Number.isFinite(v) && v > 0) ||
    ![1, -1].includes(s.side) ||
    !Number.isSafeInteger(s.confirmed) ||
    (s.confirmed - open) % step ||
    s.confirmed <= open ||
    s.confirmed > asOf ||
    s.side * (s.entry - s.stop) <= 0 ||
    s.side * (s.target - s.entry) <= 0
  )
    return { outcome: "unavailable" };
  if (s.confirmed >= cutoff) return { outcome: "no-entry" };
  const byTime = new Map(bars.map((b) => [b.time, b]));
  const finish = (
    outcome: "target" | "stop" | "expired",
    b: Candle,
    exit: number,
  ): Settlement => ({
    outcome,
    barTime: b.time,
    exit,
    points: s.side * (exit - s.entry),
  });
  let last: Candle | undefined;
  for (let t = s.confirmed; t < cutoff; t += step) {
    if (t + step > asOf) return { outcome: "active", barTime: last?.time };
    const b = byTime.get(t);
    if (!b) return { outcome: "unavailable", barTime: last?.time };
    last = b;
    const target = s.side === 1 ? b.high >= s.target : b.low <= s.target;
    const stop = s.side === 1 ? b.low <= s.stop : b.high >= s.stop;
    if (s.side * (b.open - s.stop) <= 0) return finish("stop", b, b.open);
    if (s.side * (b.open - s.target) >= 0) return finish("target", b, b.open);
    if (target && stop) return { outcome: "ambiguous", barTime: b.time };
    if (stop) return finish("stop", b, s.stop);
    if (target) return finish("target", b, s.target);
  }
  return last ? finish("expired", last, last.close) : { outcome: "no-entry" };
}

export function summarizeTrades(
  trades: readonly Pick<BacktestTrade, "strategy" | "outcome" | "points">[],
  layers: readonly TradeLayer[],
): StrategyStats[] {
  return tradeSignals
    .filter(([key, name]) => layers.includes(key) &&
      (name !== orbReversal || trades.some((t) => t.strategy === name)))
    .map(([, strategy]) => {
      const rows = trades.filter((t) => t.strategy === strategy);
      const count = (outcome: Outcome) =>
        rows.filter((t) => t.outcome === outcome).length;
      const resolved = rows.filter((t) => t.points !== undefined);
      const wins = resolved.filter((t) => t.points! > 0).length;
      const losses = resolved.filter((t) => t.points! < 0).length;
      return {
        strategy,
        setups: rows.length,
        target: count("target"),
        stop: count("stop"),
        expired: count("expired"),
        ambiguous: count("ambiguous"),
        active: count("active"),
        unavailable: count("unavailable"),
        noEntry: count("no-entry"),
        wins,
        losses,
        breakeven: resolved.length - wins - losses,
        winRate: resolved.length ? (wins / resolved.length) * 100 : null,
        netPoints: resolved.length
          ? resolved.reduce((sum, t) => sum + t.points!, 0)
          : null,
      };
    });
}
