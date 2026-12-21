export type AnalyticsTradeRow = {
  strategy: string;
  setupKind?: string;
  confirmed: number;
  points?: number;
  netInr?: number;
};

export type EquityPoint = {
  index: number;
  time: number;
  tradePnl: number;
  equity: number;
  peak: number;
  drawdown: number;
};

export type EquityCurveData = {
  points: EquityPoint[];
  finalPnl: number;
  maxDrawdown: number;
  maxEquity: number;
  minEquity: number;
};

export function buildEquityCurve(
  trades: readonly AnalyticsTradeRow[],
  useInr = false,
): EquityCurveData {
  const ordered = [...trades].sort((a, b) => a.confirmed - b.confirmed);
  const points: EquityPoint[] = [];
  let equity = 0;
  let peak = 0;
  let maxDrawdown = 0;
  let maxEquity = 0;
  let minEquity = 0;

  for (const t of ordered) {
    const val = useInr ? t.netInr : t.points;
    if (val === undefined || !Number.isFinite(val)) continue;
    equity += val;
    if (equity > peak) peak = equity;
    const dd = peak - equity;
    if (dd > maxDrawdown) maxDrawdown = dd;
    if (equity > maxEquity) maxEquity = equity;
    if (equity < minEquity) minEquity = equity;
    points.push({
      index: points.length + 1,
      time: t.confirmed,
      tradePnl: Number(val.toFixed(2)),
      equity: Number(equity.toFixed(2)),
      peak: Number(peak.toFixed(2)),
      drawdown: Number(dd.toFixed(2)),
    });
  }

  return {
    points,
    finalPnl: Number(equity.toFixed(2)),
    maxDrawdown: Number(maxDrawdown.toFixed(2)),
    maxEquity: Number(maxEquity.toFixed(2)),
    minEquity: Number(minEquity.toFixed(2)),
  };
}

export const IST_TRADING_HOURS = [9, 10, 11, 12, 13, 14, 15] as const;

export function istHour(timeSec: number): number {
  const ist = new Date((timeSec + 19_800) * 1000);
  return ist.getUTCHours();
}

export type HeatmapCell = {
  trades: number;
  wins: number;
  losses: number;
  pnl: number;
  winRate: number | null;
};

export type HeatmapRow = {
  label: string;
  cells: Record<number, HeatmapCell>;
  totalTrades: number;
  totalPnl: number;
};

export type HourHeatmapData = {
  hours: number[];
  rows: HeatmapRow[];
  hourTotals: Record<number, HeatmapCell>;
  bestHour?: { hour: number; pnl: number; trades: number };
  worstHour?: { hour: number; pnl: number; trades: number };
  maxAbsPnl: number;
};

const emptyCell = (): HeatmapCell => ({
  trades: 0,
  wins: 0,
  losses: 0,
  pnl: 0,
  winRate: null,
});

export function buildHourHeatmap(
  trades: readonly AnalyticsTradeRow[],
  useInr = false,
): HourHeatmapData {
  const rowMap = new Map<string, Record<number, HeatmapCell>>();
  const hourTotals: Record<number, HeatmapCell> = {};
  const usedHours = new Set<number>();

  for (const h of IST_TRADING_HOURS) hourTotals[h] = emptyCell();

  for (const t of trades) {
    const val = useInr ? t.netInr : t.points;
    if (val === undefined || !Number.isFinite(val)) continue;
    const h = istHour(t.confirmed);
    usedHours.add(h);
    const label = t.setupKind ? `${t.strategy} · ${t.setupKind}` : t.strategy;
    let row = rowMap.get(label);
    if (!row) {
      row = {};
      rowMap.set(label, row);
    }
    const cell = (row[h] ??= emptyCell());
    const tot = (hourTotals[h] ??= emptyCell());

    cell.trades++;
    tot.trades++;
    cell.pnl = Number((cell.pnl + val).toFixed(2));
    tot.pnl = Number((tot.pnl + val).toFixed(2));
    if (val > 0) {
      cell.wins++;
      tot.wins++;
    } else if (val < 0) {
      cell.losses++;
      tot.losses++;
    }
    cell.winRate = Number(((cell.wins / cell.trades) * 100).toFixed(1));
    tot.winRate = Number(((tot.wins / tot.trades) * 100).toFixed(1));
  }

  const hours = [...usedHours].sort((a, b) => a - b);
  let maxAbsPnl = 0;
  const rows: HeatmapRow[] = [];

  for (const [label, cells] of rowMap) {
    let totalTrades = 0;
    let totalPnl = 0;
    for (const h of hours) {
      const c = cells[h];
      if (!c) continue;
      totalTrades += c.trades;
      totalPnl += c.pnl;
      if (Math.abs(c.pnl) > maxAbsPnl) maxAbsPnl = Math.abs(c.pnl);
    }
    rows.push({
      label,
      cells,
      totalTrades,
      totalPnl: Number(totalPnl.toFixed(2)),
    });
  }
  rows.sort((a, b) => b.totalPnl - a.totalPnl);

  let bestHour: HourHeatmapData["bestHour"];
  let worstHour: HourHeatmapData["worstHour"];
  for (const h of hours) {
    const t = hourTotals[h];
    if (!t || t.trades === 0) continue;
    if (!bestHour || t.pnl > bestHour.pnl) {
      bestHour = { hour: h, pnl: t.pnl, trades: t.trades };
    }
    if (!worstHour || t.pnl < worstHour.pnl) {
      worstHour = { hour: h, pnl: t.pnl, trades: t.trades };
    }
  }

  return { hours, rows, hourTotals, bestHour, worstHour, maxAbsPnl };
}
