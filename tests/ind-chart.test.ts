import { it, expect } from "vitest";
import { indPlan, chartRange } from "../src/main/indices/ind-chart";
import { dateOpen } from "../src/shared/research/toolbar-backtest";
import { defaultBacktestRisk } from "../src/shared/research/backtest-risk";
import { commandSchema } from "../src/shared/schemas/ipc";
import type { IndRequest } from "../src/shared/research/ind-chart";
const date = "2025-01-02",
  open = dateOpen(date),
  end = open + 22502;
const q: IndRequest = {
  type: "indChart",
  interval: 5,
  index: "NIFTY 50",
  layers: ["orb", "sweep", "fvg", "bigbar", "scalp"],
  range: { from: date, to: date },
  replay: { mode: "index", risk: defaultBacktestRisk },
};
const rows = Array.from({ length: 375 }, (_, i) => {
  const [o, h, l, c] =
    i >= 15 && i < 20
      ? [100, 105, 100, 104]
      : i >= 20 && i < 25
        ? [104, 120, 103, 115]
        : [100, 102, 98, 100];
  return { time: open + i * 60, open: o!, high: h!, low: l!, close: c! };
});
it.each([
  [1, 375],
  [5, 75],
  [15, 25],
  [30, 13],
  [60, 7],
] as const)("builds %im from direct index candles", (interval, count) => {
  const result = indPlan({ ...q, interval }, rows, end, 8);
  expect(result.bars).toHaveLength(count);
  const svg = renderToStaticMarkup(
    createElement(Plot, { data: result, interval, levels: true }),
  );
  expect(svg).toContain("INDmoney price candles");
  expect(svg).not.toMatch(/NaN|Infinity/);
  if (interval !== 1) expect(svg).toContain("15m ORB");
  expect(result.report.coverage[0]?.status).toBe("verified");
  expect(result.report.stats).toHaveLength(5);
  if (interval !== 1)
    expect(
      result.report.trades.find((t) => t.strategy === "15m ORB"),
    ).toMatchObject({
      confirmed: open + 1200,
      outcome: "target",
      entry: 104,
      side: 1,
    });
});
it("excludes missing sessions and avoids including unclosed or future minutes", () => {
  const gap = indPlan(q, rows.slice(1), end, 8);
  expect(gap.report.coverage[0]?.status).toBe("incomplete");
  expect(gap.signals).toEqual([]);
  const now = open + 19 * 60 + 4;
  const live = indPlan(
    { ...q, range: undefined, replay: undefined },
    rows,
    now,
    8,
    rows[19],
  );
  expect(live.bars).toHaveLength(3);
  expect(live.developing?.time).toBe(open + 900);
  expect(live.signals).toEqual([]);
  expect(live.report.trades).toEqual([]);
});
it("rejects invalid IPC parameters and future or oversized ranges", () => {
  expect(commandSchema.safeParse(q).success).toBe(true);
  expect(commandSchema.safeParse({ ...q, interval: 77 }).success).toBe(false);
  expect(() => chartRange(q, open - 86400)).toThrow();
  expect(() =>
    chartRange({ ...q, range: { from: "2024-11-01", to: date } }, end),
  ).toThrow();
});
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Plot } from "../src/renderer/features/indices/IndChart";
