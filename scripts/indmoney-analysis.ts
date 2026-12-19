import {
  type BacktestTrade,
  tradeStrategies,
  settleSetup,
} from "../src/shared/research/toolbar-backtest";
import {
  premiumCutoff,
  type PremiumTrade,
} from "../src/shared/research/option-backtest";
import { defaults } from "../src/shared/research/config";
import { modules } from "../src/shared/research/engine";
import {
  prefix,
  toolbarRun,
  sessionCloses,
} from "../src/main/browser/viewport-history";
import type { Candle } from "../src/shared/chart-strategies";

// Independent baseline audit against the original, normalized minute series.
// Walk forward through the first touch, including gap fills and ambiguous touches.
export function checkFill(t: PremiumTrade, bars: Candle[]) {
  if (t.exit === undefined) return true;
  const { contract, entry, stop, target, quantity } = t;
  if (
    !contract ||
    !entry ||
    !stop ||
    !target ||
    contract.side !== (t.side === 1 ? "CE" : "PE") ||
    quantity !== contract.lotSize ||
    t.entryTime !== t.confirmed ||
    Math.abs(entry - stop - 10) > 1e-7 ||
    Math.abs(target - entry - 20) > 1e-7
  )
    return false;
  let time = t.confirmed;
  const cutoff = premiumCutoff(t);
  for (const bar of bars) {
    if (bar.time < time) continue;
    if (
      bar.time !== time ||
      time >= cutoff ||
      (time === t.confirmed && bar.open !== entry)
    )
      return false;
    const gap = bar.open <= stop || bar.open >= target;
    if (!gap && bar.low <= stop && bar.high >= target) return false;
    const hit = gap
      ? bar.open <= stop
        ? "stop"
        : "target"
      : bar.low <= stop
        ? "stop"
        : bar.high >= target
          ? "target"
          : time + 60 === cutoff
            ? "expired"
            : null;
    if (hit) {
      const fill = gap
        ? bar.open
        : hit === "expired"
          ? bar.close
          : hit === "stop"
            ? stop
            : target;
      return (
        t.outcome === hit &&
        t.barTime === time &&
        t.exit === fill &&
        t.points !== undefined &&
        t.netInr !== undefined &&
        Math.abs(t.points - (fill - entry)) < 1e-7 &&
        Math.abs(t.netInr - (fill - entry) * quantity) < 1e-7
      );
    }
    time += 60;
  }
  return false;
}

export const ratios = [1, 1.5, 2, 3, 4];
export const risks = [5, 10, 15, 20, 25].flatMap((premiumStopPoints) =>
  ratios.map((rewardRisk) => ({
    premiumStopPoints,
    rewardRisk,
    lots: 1,
    roundTripFee: 0,
    slippagePerSide: 0,
  })),
);
for (const [fee, slip] of [
  [40, 0],
  [0, 0.5],
  [40, 0.5],
] as const)
  risks.push({
    premiumStopPoints: 10,
    rewardRisk: 2,
    lots: 1,
    roundTripFee: fee,
    slippagePerSide: slip,
  });

export function signals(
  days: Map<number, Candle[]>,
  open: number,
  minutes: 1 | 5,
) {
  const bars = days.get(open) ?? [];
  const step = minutes * 60;
  if (!sessionCloses(bars, open, open + 22500, step)) return [];
  const run = toolbarRun(
    prefix(days, open, 6),
    open,
    {
      type: "research",
      mode: "INDmoney",
      follow: false,
      indices: ["NIFTY 50"],
      selected: [modules[0]!.name],
      settings: { ...defaults, primary: minutes },
      toolbar: true,
      draw: false,
      paper: false,
      layers: tradeStrategies.map(([id]) => id),
    },
    "NIFTY 50",
  );
  return run.signals
    .filter(
      (s) =>
        tradeStrategies.some(([, name]) => name === s.strategy) &&
        s.confirmed > open &&
        s.confirmed <= open + 22500,
    )
    .map(
      ({ strategy, confirmed, side, entry, stop, target }): BacktestTrade => ({
        strategy,
        confirmed,
        side,
        entry,
        stop,
        target,
        signalSpot: bars.find((b) => b.time === confirmed - step)?.close,
        outcome: "unavailable",
      }),
    );
}

export function indexTrade(
  s: BacktestTrade,
  bars: Candle[],
  step: number,
  rr: number,
) {
  const target =
    Math.round((s.entry + s.side * Math.abs(s.entry - s.stop) * rr) * 100) /
    100;
  return {
    ...s,
    target,
    ...settleSetup({ ...s, target }, bars, step, bars[0]!.time + 22500),
  };
}

export type Trade = BacktestTrade | PremiumTrade;
export function metrics(rows: Trade[], premium: boolean) {
  const resolved = rows
    .filter(
      (t) =>
        t.points !== undefined &&
        (!premium || ("netInr" in t && t.netInr !== undefined)),
    )
    .sort((a, b) => a.confirmed - b.confirmed);
  let profit = 0,
    loss = 0,
    points = 0,
    wins = 0,
    losses = 0,
    streak = 0,
    longest = 0,
    peak = 0,
    dd = 0,
    totalR = 0,
    lastEnd = 0,
    overlap = false;
  for (const t of resolved) {
    const value = premium ? (t as PremiumTrade).netInr! : t.points!;
    points += t.points!;
    if (value > 0) {
      profit += value;
      wins++;
    }
    if (value < 0) {
      loss += value;
      losses++;
      streak++;
    } else streak = 0;
    longest = Math.max(longest, streak);
    totalR +=
      value /
      (premium ? (t as PremiumTrade).riskInr! : Math.abs(t.entry! - t.stop!));
    if (t.confirmed <= lastEnd) overlap = true;
    lastEnd = Math.max(lastEnd, t.barTime ?? t.confirmed);
    peak = Math.max(peak, profit + loss);
    dd = Math.max(dd, peak - profit - loss);
  }
  const n = resolved.length;
  const count = (o: Trade["outcome"]) =>
    rows.filter((t) => t.outcome === o).length;
  return {
    setups: rows.length,
    resolved: n,
    wins,
    losses,
    flat: n - wins - losses,
    targets: count("target"),
    stops: count("stop"),
    timeExits: count("expired"),
    ambiguous: count("ambiguous"),
    missing: count("unavailable") + count("active"),
    noEntry: count("no-entry"),
    winPct: n ? (100 * wins) / n : null,
    unit: premium ? "INR" : "index points",
    grossProfit: n ? profit : null,
    grossLoss: n ? loss : null,
    netPoints: n ? points : null,
    netINR: n && premium ? profit + loss : null,
    profitFactor: loss ? profit / -loss : null,
    expectancy: n ? (profit + loss) / n : null,
    maxDrawdown: n && !overlap ? dd : null,
    consecutiveLosses: n && !overlap ? longest : null,
    averageRealizedR: n ? totalR / n : null,
    sample: n < 30 ? "small" : "descriptive",
    overlap,
  };
}
