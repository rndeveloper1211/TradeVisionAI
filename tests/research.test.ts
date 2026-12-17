import { describe, expect, it } from "vitest";
import {
  compareBars,
  validateBars,
  type Candle,
} from "../src/shared/chart-strategies";
import { evaluate, modules } from "../src/shared/research/engine";
import { defaults, parameters } from "../src/shared/research/config";
import {
  aggregate,
  indicators,
  type Point,
} from "../src/shared/research/indicators";
import { readReplay } from "../src/shared/research/replay";
import {
  simulateReferences,
  statistics,
  walkForward,
} from "../src/shared/research/performance";
import { identifyIndex } from "../src/main/browser/angel-series";
import { drawings, fresh } from "../src/main/browser/research";
import { type Context } from "../src/shared/research/model";
import { indices } from "../src/shared/indices";
const open = Date.parse("2025-01-02T09:15:00+05:30") / 1000;
const at = (i: number) => open + i * 300;
function bar(i: number, o = 100, h = 101, l = 99, c = 100): Candle {
  return { time: at(i), open: o, high: h, low: l, close: c };
}
const selected = modules.map((m) => m.name);
const sample = [
  bar(0),
  bar(1),
  bar(2),
  bar(3, 100, 103, 100, 102),
  bar(4, 102, 102, 101, 101.5),
  bar(5, 101.5, 103, 101.4, 102.5),
  bar(6, 102.6, 108, 102, 106),
];
const settings = { ...defaults, atr: 2 };
describe("Verified timestamps and quotes", () => {
  it("limits chart matching to six spot descriptions", () => {
    expect(
      [
        "NIFTY",
        "NIFTY BANK",
        "FINNIFTY",
        "MIDCPNIFTY",
        "BSE SENSEX",
        "BANKEX",
      ].map(identifyIndex),
    ).toEqual([...indices]);
    expect(() => identifyIndex("NIFTY 23500 CE")).toThrow();
  });
  it("rejects impossible, duplicate, stale, future and off-grid candles", () => {
    for (const bad of [
      bar(1, 100, 99, 97, 98),
      bar(0),
      { ...bar(1), time: at(1) + 1 },
      bar(4),
    ])
      expect(() => validateBars([bar(0), bad], at(3))).toThrow();
    expect(fresh([bar(0)], at(2), 300)).toBe(false);
    expect(fresh([bar(0)], at(1), 300)).toBe(true);
    expect(validateBars([bar(0), bar(1)], at(1))).toHaveLength(1);
    expect(() => readReplay("time,open,high,low,close\n1,2,,1,2")).toThrow();
  });
  it("measures differences only at matching timestamps", () => {
    expect(
      compareBars([bar(0), bar(1)], [bar(0, 100, 101, 99, 100.5), bar(2)]),
    ).toEqual({
      matched: 1,
      different: 1,
      maxDeviation: 0.5,
      unmatched: 1,
      referenceOnly: 1,
    });
    expect(aggregate([bar(0), bar(2), bar(3)], 15, 5)).toEqual([]);
  });
});
describe("Research engine", () => {
  it("runs each version in isolation and together without changing its signals", () => {
    const full = evaluate(sample, at(7), settings, selected, 5);
    expect(full.status).toHaveLength(10);
    for (const m of modules) {
      const one = evaluate(sample, at(7), settings, [m.name], 5);
      expect(one.signals).toEqual(
        full.signals.filter((s) => s.strategy === m.name),
      );
      expect(one.status[0]!.version).toBe("1.0.0");
    }
  });
  it("confirms only after a distinct retest and fills at the next open without repaint", () => {
    const run = (n: number) =>
      evaluate(sample.slice(0, n), at(n), settings, [selected[0]!], 5);
    expect(run(5).signals).toEqual([]);
    const confirmed = run(6).signals[0]!;
    expect(confirmed).toMatchObject({
      detected: at(4),
      confirmed: at(6),
      entry: 102.5,
      side: 1,
    });
    expect(confirmed.execution).toBeUndefined();
    const later = run(7);
    expect(later.signals[0]).toMatchObject({
      ...confirmed,
      execution: { time: at(6), price: 102.6 },
    });
    const marks = drawings(later, {
      mode: "Angel One",
      type: "research",
      settings,
      indices: [indices[0]],
      follow: true,
      draw: true,
      selected,
    });
    expect(
      marks.some((m) => m.text === "ORB H" && m.points[0]?.price === 101),
    ).toBe(true);
    expect(marks.find((m) => m.text.endsWith(" ref"))?.points[0]).toEqual({
      time: at(5),
      price: 102.5,
    });
    expect(
      simulateReferences(later.signals, sample, settings, 5)[0]?.reason,
    ).toBe("Target");
  });
  it("supports mirrored bearish and direct ORB, rejects gaps in session history", () => {
    const bearish = sample.map((b) => ({
      ...b,
      open: 200 - b.open,
      high: 200 - b.low,
      low: 200 - b.high,
      close: 200 - b.close,
    }));
    expect(
      evaluate(bearish, at(7), settings, selected, 5).signals[0]?.side,
    ).toBe(-1);
    expect(
      evaluate(sample, at(7), { ...settings, directOrb: true }, selected, 5)
        .signals[0]?.confirmed,
    ).toBe(at(4));
    expect(
      evaluate(sample.slice(1), at(7), settings, selected, 5).signals,
    ).toHaveLength(0);
    expect(
      evaluate(sample, at(7), settings, selected, 5).status[2]?.reason,
    ).toMatch(/previous/);
  });
  it("requires complete previous sessions and classifies opening gaps", () => {
    const yesterday = Array.from({ length: 75 }, (_, i) => ({
      ...bar(i),
      time: at(i) - 86400,
    }));
    const gap = [
      bar(0, 102, 104, 101.8, 103),
      bar(1, 103, 103, 101, 102),
      bar(2, 102, 104, 102, 103),
    ];
    const scan = (prev: Candle[]) =>
      evaluate([...prev, ...gap], at(3), defaults, [selected[2]!], 5);
    expect(scan(yesterday).signals[0]?.note).toBe("Gap retest");
    expect(scan(yesterday.slice(1)).signals).toEqual([]);
  });
  it("uses actual weighted prices and resets VWAP on session boundaries", () => {
    const calc = indicators(defaults);
    calc({ ...bar(0), volume: 1 });
    const b = calc({ ...bar(1, 104, 105, 103, 104), volume: 3 });
    expect(b.vwap).toBe(103);
    expect(b.sd).toBeCloseTo(Math.sqrt(3));
    expect(calc(bar(2)).vwap).toBeNaN();
    expect(calc({ ...bar(0), time: open + 86400, volume: 2 }).vwap).toBe(100);
    const r = evaluate(sample, at(7), settings, selected, 5);
    for (const i of [7, 9]) expect(r.status[i]?.reason).toMatch(/volume/);
    expect(r.status[8]?.reason).toMatch(/timeframe/);
  });
  it("guards invalid R and incompatible timeframe parameters", () => {
    expect(parameters.safeParse({ ...defaults, targetR: 1 }).success).toBe(
      false,
    );
    expect(
      parameters.safeParse({ ...defaults, primary: 3, higher: 25 }).success,
    ).toBe(false);
  });
});
const point = (i: number, patch: Partial<Point> = {}): Point => ({
  ...indicators(defaults)(bar(i)),
  atr: 2,
  fast: 102,
  slow: 101,
  mf: 101,
  ms: 100,
  threshold: 0.2,
  width: 0.1,
  trend: 101,
  adx: 10,
  vwap: 100,
  sd: 1,
  ...patch,
});
function context(
  b: Point,
  history: Point[] = [],
  extra: Partial<Context> = {},
): Context {
  return {
    b,
    history,
    today: history,
    prev: history.at(-1),
    step: 300,
    now: b.time + 300,
    highs: [110, 102],
    lows: [98, 96],
    lower: [],
    zones: [],
    p: defaults,
    ...extra,
  };
}
it("requires a range expansion after five compression candles", () => {
  const scan = modules[5]!.create();
  for (let i = 0; i < 5; i++) expect(scan(context(point(i)))).toBeUndefined();
  expect(scan(context(point(5, bar(5, 100, 104, 100, 103))))).toMatchObject({
    side: 1,
    stop: 99,
  });
});
it("requires EMA slope and a later break of the Big Bar extreme", () => {
  const early = point(0, { fast: 101, slow: 100 }),
    large = point(1, bar(1, 100, 104, 100, 104));
  const scan = modules[4]!.create();
  expect(scan(context(large, [early]))).toBeUndefined();
  expect(
    scan(context(point(2, bar(2, 104, 106, 103, 105)), [early, large])),
  ).toMatchObject({ side: 1, stop: 100 });
  expect(
    modules[1]!.create()(
      context(
        large,
        Array.from({ length: 10 }, () => early),
      ),
    ),
  ).toMatchObject({ side: 1 });
});
it("requires CHoCH after a sweep, and midpoint and opposite boundary for traps", () => {
  const scan = modules[3]!.create();
  expect(scan(context(point(0, bar(0, 97, 101, 95, 99))))).toBeUndefined();
  expect(scan(context(point(1, bar(1, 99, 104, 97, 103))))).toMatchObject({
    side: 1,
    stop: 94.8,
  });
  const fake = modules[6]!.create(),
    ref = { opening: { high: 120, low: 96 } };
  fake(context(point(0, bar(0, 98, 100, 95, 99)), [], ref));
  expect(
    fake(context(point(1, bar(1, 99, 104, 97, 103)), [], ref)),
  ).toMatchObject({ side: 1, t1: 108, target: 120 });
});
it("requires a retest, closed higher bias and later lower confirmation for SMC", () => {
  const scan = modules[8]!.create(),
    zones: Context["zones"] = [];
  const first = point(0, bar(0, 101, 101, 98, 99)),
    second = point(1, bar(1, 99, 105, 99, 105));
  const third = point(2, bar(2, 105, 107, 103, 106));
  scan(context(second, [first], { zones }));
  scan(context(third, [first, second], { zones }));
  expect(zones.map((z) => z.name)).toEqual(["BOS", "Order block", "FVG"]);
  scan(context(point(3, bar(3, 105, 106, 102, 104)), [third], { zones }));
  expect(zones.at(-1)?.state).toBe("mitigated");
  const next = point(4, bar(4, 104, 107, 104, 106));
  expect(
    scan(context(next, [third], { zones, lower: [next], higher: second })),
  ).toMatchObject({ side: 1, note: "FVG" });
});
it("checks rejection and trend, and suppresses mean reversion when ADX is high", () => {
  const before = point(0, { trend: 99, close: 101 }),
    prev = point(1, { trend: 100, open: 100, low: 100, close: 101 }),
    b = point(2, bar(2, 101, 103, 100, 102));
  expect(modules[7]!.create()(context(b, [before, prev]))).toMatchObject({
    side: 1,
  });
  const touch = point(1, bar(1, 98, 98, 96, 97)),
    turn = point(2, bar(2, 97, 99, 97, 99));
  const scan = modules[9]!.create();
  expect(scan(context(turn, [touch]))).toMatchObject({ side: 1, target: 100 });
  expect(scan(context({ ...turn, adx: 25 }, [touch]))).toBeUndefined();
});
it("reports net statistics, uncertainty and chronological folds", () => {
  const trades = [2, -1].map((net, i) => ({
    net,
    strategy: "test",
    reason: "test",
    time: open + 86400 * i,
    exit: open + 86400 * i + 60,
  }));
  expect(statistics(trades)).toMatchObject({
    win: 0.5,
    n: 2,
    profitFactor: 2,
    expectancy: 0.5,
    drawdown: 1,
  });
  expect(walkForward(trades, [open, open + 86400])[0]).toMatchObject({
    n: 1,
    net: -1,
  });
});
