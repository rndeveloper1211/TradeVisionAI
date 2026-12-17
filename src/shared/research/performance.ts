import { dayOpen, type Candle } from "../chart-strategies";
import type { Signal } from "./engine";
import type { Settings } from "./config";
export type Trade = {
  strategy: string;
  time: number;
  exit: number;
  net: number;
  reason: string;
};
export function simulateReferences(
  signals: Signal[],
  rows: Candle[],
  p: Settings,
  base = 1,
) {
  const active = new Map<string, number>(),
    trades: Trade[] = [];
  const positions = new Map(rows.map((row, i) => [row.time, i]));
  for (const s of signals) {
    const fill = s.execution;
    if (!fill || fill.time < (active.get(s.strategy) ?? 0)) continue;
    const first = positions.get(fill.time);
    if (first === undefined) continue;
    const end = dayOpen(fill.time) + 22500;
    active.set(s.strategy, end);
    for (let i = first; i < rows.length; i++) {
      const b = rows[i]!;
      if (b.time !== fill.time + (i - first) * base * 60 || b.time >= end)
        break;
      const stop = s.side === 1 ? b.low <= s.stop : b.high >= s.stop;
      const hit = s.side === 1 ? b.high >= s.target : b.low <= s.target;
      const gapTarget = (b.open - s.target) * s.side >= 0;
      const exit = b.time + base * 60;
      if (!stop && !hit && exit !== end) continue;
      const reason = gapTarget
        ? "Target"
        : stop
          ? "Stop"
          : hit
            ? "Target"
            : "Session close";
      const price =
        reason === "Target"
          ? s.target
          : stop
            ? (b.open - s.stop) * s.side < 0
              ? b.open
              : s.stop
            : b.close;
      trades.push({
        strategy: s.strategy,
        time: fill.time,
        exit,
        reason,
        net: s.side * (price - fill.price) - p.slippagePoints - p.costPoints,
      });
      active.set(s.strategy, exit);
      break;
    }
  }
  return trades;
}
export function wilson95(win: number, n: number) {
  const z = 1.96,
    denom = 1 + (z * z) / n,
    mid = (win + (z * z) / (2 * n)) / denom,
    delta =
      (z * Math.sqrt((win * (1 - win)) / n + (z * z) / (4 * n * n))) / denom;
  return [Math.max(0, mid - delta), Math.min(1, mid + delta)];
}
export function statistics(trades: Trade[]) {
  const n = trades.length;
  if (!n) return { n };
  const win = trades.filter((t) => t.net > 0).length / n;
  let equity = 0,
    peak = 0,
    drawdown = 0,
    gain = 0,
    loss = 0;
  for (const { net } of trades) {
    equity += net;
    peak = Math.max(peak, equity);
    drawdown = Math.max(drawdown, peak - equity);
    gain += Math.max(0, net);
    loss += Math.max(0, -net);
  }
  return {
    n,
    win,
    interval: wilson95(win, n),
    profitFactor: loss ? gain / loss : null,
    expectancy: equity / n,
    drawdown,
    net: equity,
  };
}
export function walkForward(
  trades: Trade[],
  days: number[],
  initial = Math.floor(days.length / 2),
  windowSize = 10,
) {
  if (initial < 1 || windowSize < 1)
    throw Error("Invalid walk-forward windows");
  const folds = [];
  for (let i = initial; i < days.length; i += windowSize) {
    const from = days[i]!,
      to = days[Math.min(days.length, i + windowSize) - 1]! + 86400;
    folds.push({
      trainingDays: i,
      from,
      to,
      ...statistics(trades.filter((t) => t.time >= from && t.time < to)),
    });
  }
  return folds;
}
