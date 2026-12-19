import { expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BacktestPanel } from "../src/renderer/features/browser/BacktestPanel";
import {
  backtestBatches,
  backtestRange,
  presetRange,
  sessionDate,
  dateOpen,
  settleSetup,
  summarizeTrades,
  type BacktestTrade,
} from "../src/shared/research/toolbar-backtest";
import { defaultBacktestRisk } from "../src/shared/research/backtest-risk";
import { backtestPlan } from "../src/main/browser/toolbar-backtest";
import type {
  ChartBacktestRequest,
  Request,
} from "../src/shared/research/request";
import { chartSetups } from "../src/main/browser/strategy-adapter";
import { evaluate, modules } from "../src/shared/research/engine";
import { defaults } from "../src/shared/research/config";
import { defaults as appDefaults } from "../src/shared/schemas/settings";
import { dayOpen, type Candle } from "../src/shared/chart-strategies";
import { drawings } from "../src/main/browser/research";

const open = dateOpen("2025-01-02"),
  step = 300,
  end = open + 22500;
const s = {
  strategy: "15m ORB",
  confirmed: open + 4 * step,
  side: 1 as const,
  entry: 100,
  stop: 95,
  target: 110,
};
const bar = (
  time: number,
  open = 100,
  high = 103,
  low = 98,
  close = 101,
): Candle => ({ time, open, high, low, close });

it("uses strict inclusive IST dates and bounds range", () => {
  expect(open).toBe(Date.parse("2025-01-02T09:15:00+05:30") / 1000);
  expect(backtestRange("2025-01-02", "2025-01-02", end)).toEqual({
    from: open,
    to: end,
  });
  expect(() => backtestRange("2025-02-30", "2025-03-02", end)).toThrow();
  expect(() => backtestRange("2024-11-01", "2025-01-02", end)).toThrow();
  expect(() => backtestRange("2025-01-03", "2025-01-03", end)).toThrow();
});
it("never settles the confirmation candle or a developing candle, and refuses gaps before a hit", () => {
  const confirm = bar(s.confirmed - step, 100, 120, 90, 100);
  const hit = bar(s.confirmed, 100, 110, 98, 105);
  expect(settleSetup(s, [confirm, hit], step, s.confirmed + step - 1)).toEqual({
    outcome: "active",
    barTime: undefined,
  });
  expect(settleSetup(s, [confirm, hit], step, s.confirmed + step)).toEqual({
    outcome: "target",
    barTime: s.confirmed,
    exit: 110,
    points: 10,
  });
  expect(
    settleSetup(
      s,
      [bar(s.confirmed + step, 100, 112, 98, 106)],
      step,
      s.confirmed + 2 * step,
    ).outcome,
  ).toBe("unavailable");
});
it("detects long and short stops and first hits without optimistic double touches", () => {
  expect(
    settleSetup(s, [bar(s.confirmed, 100, 110, 95, 101)], step, end),
  ).toEqual({ outcome: "ambiguous", barTime: s.confirmed });
  expect(
    settleSetup(
      s,
      [
        bar(s.confirmed, 100, 105, 95, 99),
        bar(s.confirmed + step, 100, 112, 98, 110),
      ],
      step,
      end,
    ),
  ).toEqual({ outcome: "stop", barTime: s.confirmed, exit: 95, points: -5 });
  const short = { ...s, side: -1 as const, target: 90, stop: 105 };
  expect(
    settleSetup(short, [bar(s.confirmed, 100, 104, 89, 91)], step, end),
  ).toEqual({ outcome: "target", barTime: s.confirmed, exit: 90, points: 10 });
  expect(
    settleSetup(short, [bar(s.confirmed, 100, 105, 90, 99)], step, end).outcome,
  ).toBe("ambiguous");
});
it("uses the candle open when a gap establishes the first exit", () => {
  expect(
    settleSetup(s, [bar(s.confirmed, 93, 112, 92, 104)], step, end),
  ).toEqual({ outcome: "stop", barTime: s.confirmed, exit: 93, points: -7 });
  expect(
    settleSetup(s, [bar(s.confirmed, 112, 115, 94, 100)], step, end),
  ).toEqual({ outcome: "target", barTime: s.confirmed, exit: 112, points: 12 });
});
it("respects scalp cutoff, EOD, and never uses the next session", () => {
  const scalp = { ...s, strategy: "Morning Scalp", confirmed: open + 100 * 60 };
  const next = bar(open + 105 * 60, 100, 115, 98, 110);
  expect(settleSetup(scalp, [bar(scalp.confirmed), next], step, end)).toEqual({
    outcome: "expired",
    barTime: scalp.confirmed,
    exit: 101,
    points: 1,
  });
  expect(
    settleSetup(
      { ...s, confirmed: end },
      [bar(open + 86400, 100, 111, 98, 110)],
      step,
      end,
    ).outcome,
  ).toBe("no-entry");
  expect(
    settleSetup(
      { ...s, confirmed: end - step },
      [bar(end - step), bar(open + 86400, 100, 115, 98, 110)],
      step,
      end,
    ),
  ).toEqual({ outcome: "expired", barTime: end - step, exit: 101, points: 1 });
});
it("calculates net points and resolved win rate per strategy, excluding ambiguous and unavailable", () => {
  const trades: BacktestTrade[] = [
    { ...s, outcome: "target", points: 10 },
    { ...s, outcome: "stop", points: -5 },
    { ...s, outcome: "expired", points: 0 },
    { ...s, outcome: "ambiguous" },
    { ...s, outcome: "unavailable" },
    { ...s, strategy: "FVG", outcome: "ambiguous" },
  ];
  const [orb, fvg] = summarizeTrades(trades, ["orb", "fvg"]);
  expect(orb).toMatchObject({
    setups: 5,
    target: 1,
    stop: 1,
    expired: 1,
    ambiguous: 1,
    unavailable: 1,
    wins: 1,
    losses: 1,
    breakeven: 1,
    netPoints: 5,
  });
  expect(orb?.winRate).toBeCloseTo(100 / 3);
  expect(fvg).toMatchObject({
    setups: 1,
    ambiguous: 1,
    netPoints: null,
    winRate: null,
  });
});
const orbDay = (
  start: number,
  mode: "target" | "ambiguous" | "stop" = "target",
) => {
  const rows = Array.from({ length: 75 }, (_, i) =>
    bar(start + i * step, 100, 102, 98, 100),
  );
  rows[3] = bar(start + 3 * step, 100, 105, 100, 104);
  rows[4] =
    mode === "target"
      ? bar(start + 4 * step, 104, 120, 103, 115)
      : mode === "ambiguous"
        ? bar(start + 4 * step, 104, 119, 98, 110)
        : bar(start + 4 * step, 104, 106, 97, 98);
  return rows;
};
const friday = open + 86400,
  monday = open + 4 * 86400,
  tuesday = open + 5 * 86400;
const tape = [
  ...orbDay(open),
  ...orbDay(friday, "ambiguous"),
  ...orbDay(monday).slice(0, -1),
  ...orbDay(tuesday),
];
const reference = tape.map((b) =>
  b.time === tuesday + step ? { ...b, high: b.high + 1 } : b,
);
const series: Parameters<typeof backtestPlan>[1] = {
  symbol: "NIFTY",
  description: "NIFTY",
  view: { resolution: "5", from: open, to: tuesday + 22500 },
  bars: tape,
  reference,
  minutes: undefined,
  developing: undefined,
  comparison: undefined,
  legend: undefined,
  asOf: tuesday + 22502,
  tab: "tab",
};
const req: ChartBacktestRequest = {
  type: "chartBacktest",
  from: "2025-01-02",
  to: "2025-01-07",
  layers: ["orb"],
  tab: "tab",
  draw: true,
};
it.each([1, 5] as const)(
  "requires a closed retest and aligned 15m bar on the %im precision toolbar",
  (primary) => {
    const seconds = primary * 60;
    const bars = Array.from({ length: 375 / primary }, (_, i) =>
      bar(open + i * seconds, 100, 101, 99, 100),
    );
    function set(i: number, h: number, l: number, c = 100, o = 100) {
      bars[i] = bar(open + i * seconds, o, h, l, c);
    }
    set(0, 140, 96);
    set(16, 125, 99);
    set(21, 101, 98);
    set(26, 103, 99);
    set(31, 101, 97);
    set(44, 101, 99, 100.5);
    set(45, 101, 95, 100, 97);
    set(46, 105, 99, 104);
    set(47, 106, 103, 105, 104);
    const replay = () =>
      backtestPlan(
        { ...req, precisionSweep: true, layers: ["sweep"], to: req.from },
        {
          ...series,
          bars,
          reference: bars,
          view: { ...series.view, resolution: primary === 1 ? "1" : "5" },
        },
      ).report.trades;
    const chart = (count: number) => {
      const settings = { ...defaults, primary };
      const selected = [modules[0]!.name];
      const run = evaluate(
        bars,
        open + count * seconds,
        settings,
        selected,
        primary,
      );
      chartSetups(run, {
        type: "research",
        mode: "Angel One",
        follow: true,
        indices: ["NIFTY 50"],
        selected,
        settings,
        toolbar: true,
        precisionSweep: true,
        draw: true,
        layers: ["sweep"],
      });
      return run.signals;
    };
    expect(chart(47)).toHaveLength(0);
    const expected = { confirmed: open + 48 * seconds, entry: 105, side: 1 };
    expect(chart(48)[0]).toMatchObject(expected);
    expect(replay()[0]).toMatchObject(expected);
    set(44, 101, 99, 99.5);
    expect(replay()).toHaveLength(0);
  },
);
it("counts only selected dates with independently complete matched candles and anchors actual exit labels", () => {
  const { marks, report } = backtestPlan(req, series);
  expect(report.coverage.map((d) => d.status)).toEqual([
    "verified",
    "verified",
    "weekend",
    "weekend",
    "incomplete",
    "mismatch",
  ]);
  expect(report.stats[0]).toMatchObject({
    setups: 2,
    target: 1,
    ambiguous: 1,
    netPoints: 15,
    winRate: 100,
  });
  expect(report.trades.map((t) => t.outcome)).toEqual(["target", "ambiguous"]);
  expect(marks).toContainEqual(
    expect.objectContaining({
      text: "15m ORB · TARGET HIT",
      points: [{ time: open + 4 * step, price: 119 }],
    }),
  );
  expect(marks).toContainEqual(
    expect.objectContaining({
      text: "15m ORB · AMBIGUOUS",
      points: [{ time: friday + 4 * step, price: 110 }],
    }),
  );
  expect(
    marks.every((m) => [open, friday].includes(dayOpen(m.points[0]!.time))),
  ).toBe(true);
  const single = backtestPlan(
    { ...req, from: "2025-01-03", to: "2025-01-03", draw: false },
    series,
  );
  expect(single.report.stats[0]).toMatchObject({
    setups: 1,
    ambiguous: 1,
    netPoints: null,
  });
  expect(single.marks).toEqual([]);
  const partial = backtestPlan(
    { ...req, from: "2025-01-02", to: "2025-01-02" },
    { ...series, asOf: open + 3600 },
  );
  expect(partial.report.coverage[0]?.status).toBe("unfinished");
  expect(partial.report.trades).toEqual([]);
});
it("applies configurable index R:R only to backtest targets and preserves the causal option strike reference", () => {
  const risk = { ...defaultBacktestRisk, rewardRisk: 2 };
  const index = backtestPlan({ ...req, mode: "index", risk }, series);
  const legacy = backtestPlan(req, series);
  expect(index.report.trades.length).toBeGreaterThan(0);
  for (const [i, trade] of index.report.trades.entries()) {
    expect(trade.confirmed).toBe(legacy.report.trades[i]?.confirmed);
    expect(trade.stop).toBe(legacy.report.trades[i]?.stop);
    expect(trade.target).toBeCloseTo(
      trade.entry + trade.side * Math.abs(trade.entry - trade.stop) * 2,
      2,
    );
  }
  const option = backtestPlan(
    { ...req, mode: "option-premium", draw: false },
    series,
  );
  expect(option.marks).toEqual([]);
  for (const trade of option.report.trades) {
    expect(trade.signalSpot).toBe(
      tape.find((b) => b.time === trade.confirmed - step)?.close,
    );
  }
});
it("historical target/SL annotations use the same settlement as the backtest and retain causal setups", () => {
  const q: Request = {
    type: "research",
    mode: "Angel One",
    follow: true,
    indices: ["NIFTY 50"],
    selected: [modules[0]!.name],
    settings: defaults,
    toolbar: true,
    draw: true,
    layers: ["orb"],
    showHistory: true,
  };
  const bars = orbDay(open);
  const full = evaluate(bars, end, defaults, q.selected, 5);
  chartSetups(full, q);
  for (let i = 1; i <= bars.length; i++) {
    const clock = open + i * step;
    const prefix = evaluate(bars, clock, defaults, q.selected, 5);
    chartSetups(prefix, q);
    expect(prefix.signals).toEqual(
      full.signals.filter((sig) => sig.confirmed <= clock),
    );
  }
  expect(drawings(full, q, true, undefined, true, true)).toContainEqual(
    expect.objectContaining({
      text: "15m ORB · TARGET HIT",
      points: [{ time: open + 4 * step, price: 119 }],
    }),
  );
});

it.each([1, 5] as const)(
  "matches closed-prefix toolbar detection for all five strategies on %im",
  (minutes) => {
    const step = minutes * 60;
    const rows = Array.from({ length: 375 / minutes }, (_, i) =>
      bar(open + i * step, 100, 101, 99, 100),
    );
    const add = (i: number, ohlc: number[]) => {
      rows[i] = bar(open + i * step, ohlc[0], ohlc[1], ohlc[2], ohlc[3]);
    };
    const offset = minutes === 1 ? 16 : 0;
    [
      [100, 101, 99, 100],
      [100, 107, 100, 106],
      [106, 109, 104, 108],
      [108, 109, 102, 105],
      [105, 111, 104, 110],
      [110, 122, 105, 120],
      [120, 126, 118, 125],
    ].forEach((v, i) => add(offset + i, v));
    const big = minutes === 1 ? 40 : 30,
      sweep = minutes === 1 ? 55 : 45;
    add(big, [100, 104, 99.8, 103.9]);
    add(big + 1, [103.9, 106, 100, 105]);
    add(big + 2, [105, 121, 104, 120]);
    add(sweep, [100, 100.8, 97, 100.5]);
    add(sweep + 1, [100.5, 106, 100, 105]);
    add(sweep + 2, [105, 107, 96, 98]);
    const settings = { ...defaults, primary: minutes };
    const req: Request = {
      type: "research",
      mode: "Angel One",
      follow: true,
      indices: ["NIFTY 50"],
      selected: [modules[0]!.name],
      settings,
      toolbar: true,
      draw: true,
      layers: ["orb", "bigbar", "fvg", "sweep", "scalp"],
    };
    const full = evaluate(rows, end, settings, req.selected, minutes);
    chartSetups(full, req);
    expect([...new Set(full.signals.map((s) => s.strategy))].sort()).toEqual([
      "15m ORB",
      "Big Bar",
      "FVG",
      "Liquidity Sweep",
      "Morning Scalp",
    ]);
    for (let i = 1; i <= rows.length; i++) {
      const clock = open + i * step;
      const prior = evaluate(rows, clock, settings, req.selected, minutes);
      chartSetups(prior, req);
      expect(prior.signals, "prefix " + i).toEqual(
        full.signals.filter((s) => s.confirmed <= clock),
      );
    }
  },
);

it.each([60, 300])(
  "settles SHORT dual touches by opening evidence only at %is",
  (interval) => {
    const short = { ...s, side: -1 as const, stop: 105, target: 90 };
    const run = (price: number) =>
      settleSetup(
        short,
        [bar(s.confirmed, price, 110, 85, 100)],
        interval,
        end,
      );
    expect(run(100)).toEqual({ outcome: "ambiguous", barTime: s.confirmed });
    expect(run(108)).toMatchObject({ outcome: "stop", exit: 108, points: -8 });
    expect(run(87)).toMatchObject({ outcome: "target", exit: 87, points: 13 });
  },
);

it("plots a mirrored short ORB with identical results when drawings are disabled", () => {
  const bars = orbDay(open).map((b) => ({
    time: b.time,
    open: 200 - b.open,
    high: 200 - b.low,
    low: 200 - b.high,
    close: 200 - b.close,
  }));
  const data = { ...series, bars, reference: bars.map((b) => ({ ...b })) };
  const request = { ...req, to: req.from };
  const { report, marks } = backtestPlan(request, data);
  expect(report.trades).toEqual([
    expect.objectContaining({
      strategy: "15m ORB",
      side: -1,
      entry: 96,
      stop: 102,
      target: 81,
      outcome: "target",
      points: 15,
    }),
  ]);
  expect(marks).toContainEqual(
    expect.objectContaining({
      shape: "arrow_down",
      points: [{ time: open + 3 * step, price: 96 }],
    }),
  );
  expect(backtestPlan({ ...request, draw: false }, data)).toEqual({
    report,
    marks: [],
  });
  expect(() => backtestRange(req.to, req.from, series.asOf)).toThrow();
});

it("quick periods use the latest completed IST weekday rather than an intraday or weekend date", () => {
  const fridayClose = Date.parse("2026-12-18T15:30:02+05:30") / 1000;
  expect(presetRange("7d", fridayClose - 1)).toEqual({
    from: "2026-12-11",
    to: "2026-12-17",
  });
  const saturday = Date.parse("2026-12-19T20:00:00+05:30") / 1000;
  expect(presetRange("7d", saturday)).toEqual({
    from: "2026-12-12",
    to: "2026-12-18",
  });
  expect(presetRange("30d", saturday)).toEqual({
    from: "2026-11-19",
    to: "2026-12-18",
  });
  expect(presetRange("90d", saturday)).toEqual({
    from: "2026-09-20",
    to: "2026-12-18",
  });
  expect(presetRange("6m", saturday)).toEqual({
    from: "2026-06-19",
    to: "2026-12-18",
  });
  expect(presetRange("1y", saturday)).toEqual({
    from: "2025-12-19",
    to: "2026-12-18",
  });
});

it("partitions a leap year into 30-day reads with no overlap, gaps or future dates", () => {
  const clock = Date.parse("2024-12-31T16:00:00+05:30") / 1000;
  const period = presetRange("1y", clock);
  expect(period).toEqual({ from: "2024-01-01", to: "2024-12-31" });
  const batches = backtestBatches(period.from, period.to, clock);
  expect(batches).toHaveLength(13);
  expect(batches[0]).toEqual({ from: "2024-01-01", to: "2024-01-30" });
  expect(batches.at(-1)).toEqual({ from: "2024-12-26", to: "2024-12-31" });
  const all = batches.flatMap(({ from, to }) => {
    const range = backtestRange(from, to, clock);
    const days: string[] = [];
    for (let t = range.from; t < range.to; t += 86400)
      days.push(sessionDate(t));
    return days;
  });
  expect(all).toEqual(
    Array.from({ length: 366 }, (_, i) =>
      sessionDate(dateOpen(period.from) + i * 86400),
    ),
  );
  expect(() => backtestBatches("2023-12-31", period.to, clock)).toThrow(/366/);
  expect(() => backtestBatches(period.from, "2025-01-01", clock)).toThrow();
  expect(() => backtestBatches("2024-02-30", period.to, clock)).toThrow();
  expect(() => backtestBatches(period.to, period.from, clock)).toThrow();
  expect(backtestBatches(period.to, period.to, clock)).toEqual([
    { from: period.to, to: period.to },
  ]);
});

it("renders all quick backtest periods alongside custom dates without launching an unsolicited report", () => {
  const send = vi.fn();
  const markup = renderToStaticMarkup(
    createElement(BacktestPanel, {
      tab: "tab",
      stopPoints: 8,
      send,
      onClose: vi.fn(),
      runOnChart: send,
      settings: appDefaults,
    }),
  );
  for (const label of [
    "Last 7 days",
    "Last 30 days",
    "Last 90 days",
    "Last 6 months",
    "Last 1 year",
    "Custom range",
  ])
    expect(markup).toContain(label);
  expect(markup).toContain('aria-label="Backtest period"');
  expect(markup).toContain('aria-label="Backtest from date"');
  expect(markup).toContain("Run Backtest");
  expect(markup).toContain("Run report only");
  expect(markup).toContain("Index Backtest");
  expect(markup).toContain("Option Premium Backtest");
  expect(markup).toContain("Save risk settings");
  expect(markup).toContain("Open reports folder");
  expect(markup).toContain("Back to chart");
  expect(markup).toContain('class="backtest-page"');
  expect(markup).not.toContain("toolbar-backtest");
  expect(send).not.toHaveBeenCalled();
});
