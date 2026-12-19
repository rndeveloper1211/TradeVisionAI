import { expect, it } from "vitest";
import { flashMarks } from "../src/main/browser/flash";
import {
  priceSignals,
  sessionAverages,
} from "../src/main/browser/price-action";
import { backtestPlan } from "../src/main/browser/toolbar-backtest";
import { dateOpen } from "../src/shared/research/toolbar-backtest";

const date = "2025-01-02";
const start = dateOpen(date);
const end = start + 22500;

function sample(
  step: number,
  side: number,
  prior = Array.from({ length: 15 }, (_, i) => 100 + i),
) {
  const bars = Array.from({ length: 22500 / step }, (_, i) => {
    const close = prior[i] ?? 122;
    const time = start + i * step;
    if (i === prior.length)
      return { time, open: 114, high: 120, low: 114, close: 119 };
    if (i === prior.length + 1)
      return { time, open: 119, high: 123, low: 118, close: 122 };
    return { time, open: close, high: close + 1, low: close - 1, close };
  });
  return side === 1
    ? bars
    : bars.map((b) => ({
        time: b.time,
        open: 300 - b.open,
        high: 300 - b.low,
        low: 300 - b.high,
        close: 300 - b.close,
      }));
}

function replay(bars: ReturnType<typeof sample>, step: number) {
  const view = {
    symbol: "NIFTY",
    resolution: String(step / 60),
    from: start,
    to: end,
  };
  const series = {
    view,
    symbol: view.symbol,
    description: "NIFTY 50",
    bars,
    reference: bars,
    minutes: undefined,
    developing: undefined,
    comparison: undefined,
    legend: undefined,
    asOf: end + 2,
    tab: "tab",
  };
  const chart = (now: number, clean = true) =>
    flashMarks(
      {
        view,
        description: series.description,
        rows: bars.map((b) => [b.time, b.open, b.high, b.low, b.close]),
      },
      now,
      8,
      ["bigbar"],
      false,
      clean,
    );
  const { report } = backtestPlan(
    {
      type: "chartBacktest",
      flashHistory: "chart",
      layers: ["bigbar"],
      from: date,
      to: date,
      draw: false,
      stopPoints: 8,
    },
    series,
  );
  return { chart, report };
}

it("seeds both EMAs, rolls the SMA and restarts all three after a gap", () => {
  const bars = sample(300, 1);
  const av = sessionAverages(bars, 300);
  expect(av[8]).toMatchObject({ sma9: 104, ema9: 104, ema15: NaN });
  expect(av[14]).toMatchObject({ sma9: 110, ema9: 110, ema15: 107 });
  expect(av[15]!.sma9).toBeCloseTo(111 + 4 / 9);
  expect(av[15]!.ema9).toBeCloseTo(111.8);
  expect(av[15]!.ema15).toBeCloseTo(108.5);
  const gap = bars.filter((_, i) => i !== 15);
  expect(sessionAverages(gap, 300)[15]).toMatchObject({
    sma9: NaN,
    ema9: NaN,
    ema15: NaN,
  });
});

for (const step of [60, 300])
  for (const side of [1, -1]) {
    it(`matches Flash and replay with separate setup and confirmation coordinates (${step}s, ${side})`, () => {
      const bars = sample(step, side);
      const { chart, report } = replay(bars, step);
      const setup = start + 15 * step,
        confirmed = setup + 2 * step;
      const entry = bars[16]!.close;
      expect(report.trades).toMatchObject([{ side, confirmed, entry }]);
      expect(report.bigBarChecks).toMatchObject([
        { side, setup, confirmed, rangeMultiple: 3 },
      ]);
      expect(report.bigBarChecks![0]!.bodyPercent).toBeCloseTo((100 * 5) / 6);
      expect(chart(confirmed + 1).signals).toBe(0);
      expect(chart(confirmed + 1).marks.some((m) => m.text === "BB")).toBe(
        false,
      );
      for (const clean of [true, false]) {
        const plan = chart(confirmed + 2, clean);
        expect(plan.insight.picks).toMatchObject([{ side, entry, confirmed }]);
        expect(plan.insight.lastBigBar).toEqual(report.bigBarChecks![0]);
        expect(plan.marks.find((m) => m.text === "BB")?.points[0]?.time).toBe(
          setup,
        );
        expect(
          plan.marks
            .filter((m) => m.shape === "path")
            .map((m) => m.text)
            .sort(),
        ).toEqual(["EMA 15", "EMA 9", "SMA 9"]);
        if (!clean)
          expect(
            plan.marks.find((m) => m.shape.startsWith("arrow"))?.points,
          ).toEqual([{ time: confirmed - step, price: entry }]);
      }
    });
  }

it("rejects a fresh crossover caused by the Big Bar itself", () => {
  const bars = sample(300, 1, Array(15).fill(114));
  const at = sessionAverages(bars, 300)[16]!;
  expect(at.close).toBeGreaterThan(at.ema9);
  expect(at.ema9).toBeGreaterThan(at.ema15);
  expect(priceSignals("bigbar", bars, 300, end, 8)).toHaveLength(1);
  const { chart, report } = replay(bars, 300);
  expect(report.bigBarChecks?.[0]?.reason).toMatch(/before Big Bar/);
  expect(report.trades).toEqual([]);
  expect(chart(end + 2).signals).toBe(0);
  expect(chart(end + 2).insight.lastBigBar).toEqual(report.bigBarChecks?.[0]);
});

it("vetoes an EMA-only trend when the SMA is still below EMA 15", () => {
  const bars = sample(300, 1, [
    ...Array(6).fill(114),
    ...Array(6).fill(107),
    114,
    114,
    114,
  ]);
  const at = sessionAverages(bars, 300)[14]!;
  expect(at.ema9).toBeGreaterThan(at.ema15);
  expect(at.sma9).toBeLessThan(at.ema15);
  expect(replay(bars, 300).report.bigBarChecks?.[0]?.reason).toMatch(
    /before Big Bar/,
  );
});

it("does not carry yesterday's warm-up into an early breakout", () => {
  const bars = sample(
    300,
    1,
    Array.from({ length: 13 }, (_, i) => 102 + i),
  );
  const previous = bars.map((b) => ({ ...b, time: b.time - 86400 }));
  expect(
    priceSignals("bigbar", [...previous, ...bars], 300, end, 8, true),
  ).toEqual([]);
  expect(replay(bars, 300).report.bigBarChecks?.[0]?.reason).toMatch(
    /15 prior/,
  );
});
