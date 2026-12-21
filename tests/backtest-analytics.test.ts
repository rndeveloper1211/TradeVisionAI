import { describe, expect, it } from "vitest";
import { dateOpen } from "../src/shared/research/toolbar-backtest";
import {
  buildEquityCurve,
  buildHourHeatmap,
  istHour,
} from "../src/shared/research/backtest-analytics";

describe("backtest analytics", () => {
  const day = dateOpen("2025-01-02"); // 09:15 IST

  it("builds cumulative equity curve, peak, and max drawdown accurately", () => {
    const curve = buildEquityCurve([
      { strategy: "15m ORB", confirmed: day + 900, points: 40 },
      { strategy: "15m ORB", confirmed: day + 3600, points: -25 },
      { strategy: "Big Bar", confirmed: day + 7200, points: -10 },
      { strategy: "15m ORB", confirmed: day + 10800, points: 30 },
    ]);
    expect(curve.points.map((p) => p.equity)).toEqual([40, 15, 5, 35]);
    expect(curve.finalPnl).toBe(35);
    expect(curve.maxDrawdown).toBe(35); // 40 -> 5
    expect(curve.maxEquity).toBe(40);
  });

  it("groups setup x IST hour heatmap and identifies best/worst hours", () => {
    expect(istHour(day)).toBe(9);
    expect(istHour(day + 9900)).toBe(12); // 09:15 + 2h45m = 12:00 IST

    const heatmap = buildHourHeatmap([
      { strategy: "15m ORB", setupKind: "Retest", confirmed: day + 900, points: 50 }, // 09:30 -> 9
      { strategy: "15m ORB", setupKind: "Retest", confirmed: day + 3600, points: 30 }, // 10:15 -> 10
      { strategy: "15m ORB", setupKind: "Momentum", confirmed: day + 9900, points: -40 }, // 12:00 -> 12
    ]);
    expect(heatmap.hours).toEqual([9, 10, 12]);
    expect(heatmap.bestHour).toEqual({ hour: 9, pnl: 50, trades: 1 });
    expect(heatmap.worstHour).toEqual({ hour: 12, pnl: -40, trades: 1 });
    expect(heatmap.rows.find((r) => r.label === "15m ORB · Retest")?.totalPnl).toBe(80);
    expect(heatmap.rows.find((r) => r.label === "15m ORB · Momentum")?.totalPnl).toBe(-40);
  });
});
