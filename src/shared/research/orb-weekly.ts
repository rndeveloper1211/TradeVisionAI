import { dayOpen, type Candle } from "../chart-strategies";
import type { OrbProMark, OrbProSignal } from "./orb-pro";
import {
  orbReversal,
  sessionDate,
  type BacktestTrade,
} from "./toolbar-backtest";

type WeeklyTrade = {
  day: number;
  outcome: BacktestTrade["outcome"];
  points?: number;
  partialBooked?: boolean;
};

export type OrbWeek = {
  monday: number;
  firstDay: number;
  lastDay: number;
  sessions: number;
  trades: number;
  targets: number;
  stops: number;
  breakeven: number;
  partialBreakeven: number;
  timeExits: number;
  unresolved: number;
  netPoints: number | null;
};

const DAY = 86400;

function mondayOf(sessionOpen: number) {
  const weekday = new Date(sessionOpen * 1000).getUTCDay();
  return sessionOpen - ((weekday + 6) % 7) * DAY;
}

export function summarizeOrbWeeks(
  completeSessions: readonly number[],
  trades: readonly WeeklyTrade[],
): OrbWeek[] {
  const weeks = new Map<number, OrbWeek>();
  const sessions = new Set(completeSessions);
  for (const day of [...sessions].sort((a, b) => a - b)) {
    const monday = mondayOf(day);
    const week = weeks.get(monday);
    if (week) {
      week.lastDay = day;
      week.sessions++;
    } else {
      weeks.set(monday, {
        monday,
        firstDay: day,
        lastDay: day,
        sessions: 1,
        trades: 0,
        targets: 0,
        stops: 0,
        breakeven: 0,
        partialBreakeven: 0,
        timeExits: 0,
        unresolved: 0,
        netPoints: null,
      });
    }
  }

  for (const trade of trades) {
    if (!sessions.has(trade.day) || trade.outcome === "no-entry") continue;
    const week = weeks.get(mondayOf(trade.day))!;
    week.trades++;
    switch (trade.outcome) {
      case "target":
        week.targets++;
        break;
      case "stop":
        week.stops++;
        break;
      case "breakeven":
        if (trade.partialBooked) week.partialBreakeven++;
        else week.breakeven++;
        break;
      case "expired":
        week.timeExits++;
        break;
      default:
        week.unresolved++;
    }
    if (trade.points !== undefined && Number.isFinite(trade.points)) {
      week.netPoints = (week.netPoints ?? 0) + trade.points;
    }
  }

  return [...weeks.values()].map((week) => ({
    ...week,
    netPoints:
      week.netPoints === null
        ? week.trades
          ? null
          : 0
        : Number(week.netPoints.toFixed(2)),
  }));
}

export function orbProWeeklyTrades(
  signals: readonly OrbProSignal[],
): WeeklyTrade[] {
  return signals.map((signal) => ({
    day: signal.day,
    outcome: signal.settlement.outcome,
    points: signal.settlement.points,
    partialBooked: signal.settlement.partialBooked,
  }));
}

export function legacyOrbWeeklyTrades(
  trades: readonly BacktestTrade[],
): WeeklyTrade[] {
  return trades
    .filter(
      (trade) => trade.strategy === "15m ORB" || trade.strategy === orbReversal,
    )
    .map((trade) => ({
      day: dayOpen(trade.confirmed - 1),
      outcome: trade.outcome,
      points: trade.points,
    }));
}

export function orbNetPoints(points: number | null) {
  return points === null ? "—" : (points > 0 ? "+" : "") + points.toFixed(2);
}

export function drawOrbWeeks(
  weeks: readonly OrbWeek[],
  visible: readonly Candle[],
  verified = false,
): OrbProMark[] {
  if (!visible.length || !weeks.length) return [];
  const byWeek = new Map<number, Candle[]>();
  let low = Infinity;
  let high = -Infinity;
  for (const candle of visible) {
    const monday = mondayOf(dayOpen(candle.time));
    const weekBars = byWeek.get(monday) ?? [];
    weekBars.push(candle);
    byWeek.set(monday, weekBars);
    low = Math.min(low, candle.low);
    high = Math.max(high, candle.high);
  }
  const padding = (high - low) * 0.08;
  const price = Math.max(
    0.01,
    Number((verified ? high - padding : low + padding).toFixed(2)),
  );
  return weeks.flatMap((week) => {
    const bars = byWeek.get(week.monday)?.filter((bar) => {
      const day = dayOpen(bar.time);
      return day >= week.firstDay && day <= week.lastDay;
    });
    if (!bars?.length) return [];
    const anchor = bars[Math.floor((bars.length - 1) / 2)]!;
    const otherExits = [
      "BE " + week.breakeven,
      ...(week.partialBreakeven ? ["Partial+BE " + week.partialBreakeven] : []),
      ...(week.timeExits ? ["Time " + week.timeExits] : []),
      ...(week.unresolved ? ["Pending/unclear " + week.unresolved] : []),
    ];
    return [
      {
        group: "orb",
        shape: "text",
        color: "#2563eb",
        text:
          (verified ? "Verified ORB week " : "ORB week ") +
          sessionDate(week.monday).slice(5) +
          " · " +
          week.sessions +
          "d\n" +
          week.trades +
          " trades · TGT " +
          week.targets +
          " · SL " +
          week.stops +
          "\n" +
          otherExits.join(" · ") +
          " · " +
          orbNetPoints(week.netPoints) +
          " pts",
        points: [{ time: anchor.time, price }],
      },
    ];
  });
}
