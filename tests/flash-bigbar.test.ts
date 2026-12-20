import { expect, it } from "vitest";
import { flashMarks } from "../src/main/browser/flash";
import {
  priceSignals,
  sessionAverages,
} from "../src/main/browser/price-action";
import { backtestPlan } from "../src/main/browser/toolbar-backtest";
import { dateOpen } from "../src/shared/research/toolbar-backtest";
import { indPlan } from "../src/main/indices/ind-chart";
import { Plot } from "../src/renderer/features/indices/IndChart";
import { BigBarChecks } from "../src/renderer/features/browser/BigBarChecks";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";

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
  const { report, marks } = backtestPlan(
    {
      type: "chartBacktest",
      flashHistory: "chart",
      layers: ["bigbar"],
      from: date,
      to: date,
      draw: true,
      stopPoints: 8,
    },
    series,
  );
  return { chart, report, marks };
}

function indChart(
  bars: ReturnType<typeof sample>,
  step: number,
  now = end + 2,
  interval: 1 | 5 | 15 = step === 60 ? 1 : 5,
) {
  const minutes = bars.flatMap((bar) =>
    Array.from({ length: step / 60 }, (_, i) => ({
      ...bar,
      time: bar.time + i * 60,
      close: i === step / 60 - 1 ? bar.close : bar.open,
    })),
  );
  const data = indPlan(
    { type: "indChart", index: "NIFTY 50", interval, layers: ["bigbar"] },
    minutes,
    now,
    8,
  );
  const svg = renderToStaticMarkup(
    createElement(Plot, { data, interval, levels: false }),
  );
  expect(svg).not.toMatch(/NaN|Infinity/);
  return { data, svg };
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
      const { chart, report, marks } = replay(bars, step);
      const setup = start + 15 * step,
        confirmed = setup + 2 * step;
      const entry = bars[16]!.close;
      expect(report.trades).toMatchObject([{ side, confirmed, entry }]);
      expect(report.bigBarChecks).toMatchObject([
        {
          side,
          setup,
          confirmed,
          rangeMultiple: 3,
          priorTrend: side === 1 ? "Up" : "Down",
        },
      ]);
      expect(report.bigBarChecks![0]!.bodyPercent).toBeCloseTo((100 * 5) / 6);
      expect(marks.find((m) => m.text === "BB")?.points).toEqual([
        { time: setup, price: side === 1 ? bars[15]!.high : bars[15]!.low },
      ]);
      const setupClose = setup + step;
      const forming = indChart(bars, step, setupClose + 1);
      expect(forming.data.report.bigBarChecks).toEqual([]);
      expect(forming.svg).not.toContain("data-setup");
      const early = indChart(bars, step, setupClose + 2);
      expect(early.data.report.bigBarChecks).toMatchObject([
        { setup, side, setupClose, status: "pending", confirmed: undefined },
      ]);
      expect(early.svg).toContain("</title>BB?</text>");
      expect(early.data.signals).toEqual([]);
      expect(early.data.report.trades).toEqual([]);
      expect(chart(setupClose + 1).insight.lastBigBar).toBeUndefined();
      for (const clean of [true, false]) {
        const pending = chart(setupClose + 2, clean);
        expect(pending.insight.lastBigBar).toEqual(
          early.data.report.bigBarChecks![0],
        );
        expect(
          pending.marks.find((m) => m.text === "BB?")?.points[0]?.time,
        ).toBe(setup);
        expect(pending.insight.picks).toHaveLength(0);
      }
      const live = indChart(bars, step, confirmed + 2);
      expect(live.svg).toContain("</title>BB</text>");
      expect(live.svg).toContain(`data-setup="${setup}"`);
      expect(live.svg).toContain('aria-label="SMA 9"');
      expect(live.svg).toContain('aria-label="EMA 15"');
      expect(live.data.signals).toMatchObject([{ side, confirmed, entry }]);
      expect(live.data.report.bigBarChecks).toEqual(report.bigBarChecks);
      expect(indChart(bars, step).data.report.bigBarChecks).toEqual(
        report.bigBarChecks,
      );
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

it("preserves a failed setup and never issues a trade on a later breakout", () => {
  const bars = sample(300, 1);
  const next = bars[16]!;
  bars[16] = { ...next, open: 119, close: 119.5, high: 120, low: 118 };
  const { chart, report, marks } = replay(bars, 300);
  const setupClose = start + 16 * 300;
  expect(chart(setupClose + 2).insight.lastBigBar?.status).toBe("pending");
  expect(report.trades).toEqual([]);
  expect(report.bigBarChecks).toMatchObject([
    { setupClose, status: "expired", confirmed: undefined },
  ]);
  expect(marks.map((m) => m.text)).toEqual(["BB×"]);
  expect(chart(end + 2).insight.picks).toEqual([]);
  expect(indChart(bars, 300).svg).toContain("</title>BB×</text>");
});

it("rejects a countertrend setup at its own close, without waiting for the next candle", () => {
  const bars = sample(300, 1, Array(15).fill(114));
  const plan = replay(bars, 300).chart(start + 16 * 300 + 2);
  expect(plan.insight.lastBigBar).toMatchObject({
    status: "rejected",
    priorTrend: "Mixed",
  });
  expect(plan.marks.some((m) => m.text.startsWith("BB"))).toBe(false);
});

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
  const { data, svg } = indChart(bars, 300);
  expect(data.signals).toEqual([]);
  expect(svg).not.toContain("data-setup");
  expect(
    renderToStaticMarkup(
      createElement(BigBarChecks, { checks: data.report.bigBarChecks! }),
    ),
  ).toContain("No matching trend before Big Bar");
});

it("never marks the containing 15m candle as a 5m Big Bar", () => {
  const { data, svg } = indChart(sample(300, 1), 300, end + 2, 15);
  expect(data.report.bigBarChecks).toHaveLength(1);
  expect(svg).toContain("Switch to 5m");
  expect(svg).not.toMatch(/data-setup|aria-label="SMA 9"/);
});

it("treats equal decimal averages as flat despite floating-point noise", () => {
  const bars = sample(300, 1, Array(15).fill(114)).map((b) => ({
    time: b.time,
    open: b.open + 25586.04,
    high: b.high + 25586.04,
    low: b.low + 25586.04,
    close: b.close + 25586.04,
  }));
  const { report, marks } = replay(bars, 300);
  expect(report.bigBarChecks?.[0]?.priorTrend).toBe("Mixed");
  expect(report.bigBarChecks?.[0]?.reason).toMatch(/before Big Bar/);
  expect(marks).toEqual([]);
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
  expect(replay(bars, 300).report.bigBarChecks?.[0]?.priorTrend).toBe(
    "Warm-up",
  );
  expect(
    priceSignals("bigbar", [...previous, ...bars], 300, end, 8, true),
  ).toEqual([]);
  expect(replay(bars, 300).report.bigBarChecks?.[0]?.reason).toMatch(
    /15 prior/,
  );
});
