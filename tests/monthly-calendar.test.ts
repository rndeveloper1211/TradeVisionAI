import { describe, expect, it } from "vitest";
import {
  groupTradesByMonth,
  recentMonthRanges,
} from "../src/renderer/features/browser/MonthlyCalendar";
import { dateOpen } from "../src/shared/research/toolbar-backtest";

describe("MonthlyCalendar helpers", () => {
  it("generates month-wise IST ranges clamping current month to latest completed weekday", () => {
    // Sunday 2026-12-20 12:00 IST -> latest completed weekday is Friday 2026-12-18
    const nowSec = dateOpen("2026-12-20") + 3600;
    const ranges = recentMonthRanges(3, nowSec);
    expect(ranges).toEqual([
      {
        key: "2026-12",
        label: "Dec 2026",
        from: "2026-12-01",
        to: "2026-12-18",
      },
      {
        key: "2026-11",
        label: "Nov 2026",
        from: "2026-11-01",
        to: "2026-11-30",
      },
      {
        key: "2026-10",
        label: "Oct 2026",
        from: "2026-10-01",
        to: "2026-10-31",
      },
    ]);
  });

  it("groups trades by month and day with exact win rate, P&L, PF, and max drawdown", () => {
    const nov19 = dateOpen("2026-11-19") + 3600;
    const nov20 = dateOpen("2026-11-20") + 3600;
    const dec02 = dateOpen("2026-12-02") + 3600;
    const months = groupTradesByMonth([
      { confirmed: nov19, points: 80 },
      { confirmed: nov20, points: -40 },
      { confirmed: nov20 + 600, points: 0 },
      { confirmed: dec02, points: 100 },
    ]);
    expect(months).toHaveLength(2);
    expect(months[0]).toMatchObject({
      key: "2026-11",
      trades: 3,
      wins: 1,
      losses: 1,
      breakeven: 1,
      pnl: 40,
      maxDrawdown: 40,
      profitFactor: 2,
    });
    expect(months[0]!.days.get("2026-11-20")).toMatchObject({
      trades: 2,
      wins: 0,
      losses: 1,
      breakeven: 1,
      pnl: -40,
    });
    expect(months[1]).toMatchObject({
      key: "2026-12",
      trades: 1,
      wins: 1,
      pnl: 100,
    });
  });
});
