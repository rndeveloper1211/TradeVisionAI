import { runInNewContext } from "node:vm";
import {
  chartAccess,
  setDrawingVisibility,
} from "../src/main/browser/daily-levels";
import { expect, it, vi } from "vitest";
import type { Capture } from "../src/main/capture/capture";
import {
  compactFvg,
  analyzeOpeningRange,
  analyzeOpeningRanges,
  analyzeFiveMinuteBars,
  scanFiveMinute,
} from "../src/main/browser/five-minute-patterns";

const start = Date.UTC(2026, 11, 4, 4) / 1000;
const bars = [
  [100, 101, 99, 100],
  [100, 107, 100, 106],
  [106, 109, 104, 108],
  [108, 109, 102, 105],
  [105, 111, 104.5, 110],
].map(([open, high, low, close], i) => ({
  time: start + i * 300,
  open: open!,
  high: high!,
  low: low!,
  close: close!,
}));

it("builds the first 15-minute range and confirms the first 5-minute breakout", () => {
  const rangeStart = Date.UTC(2026, 11, 4, 3, 45) / 1000;
  const opening = [
    [100, 104, 99, 102],
    [102, 105, 101, 104],
    [104, 106, 103, 105],
    [105, 112, 104, 110],
  ].map(([open, high, low, close], i) => ({
    time: rangeStart + i * 300,
    open: open!,
    high: high!,
    low: low!,
    close: close!,
  }));
  expect(analyzeOpeningRange(opening, rangeStart + 4 * 300)).toEqual({
    high: 106,
    low: 99,
    from: rangeStart,
    to: rangeStart + 900,
    breakout: {
      direction: "bullish",
      time: rangeStart + 900,
      entry: 110,
      target10: 120,
      target15: 125,
    },
  });
});

it("finds opening ranges and breakouts across multiple trading days", () => {
  const day = Date.UTC(2026, 11, 4, 3, 45) / 1000;
  const makeDay = (offset: number, breakout: number) =>
    [
      [100 + offset, 104 + offset, 99 + offset, 102 + offset],
      [102 + offset, 105 + offset, 101 + offset, 104 + offset],
      [104 + offset, 106 + offset, 103 + offset, 105 + offset],
      [
        105 + offset,
        Math.max(105 + offset, breakout),
        Math.min(104 + offset, breakout - 1),
        breakout - 1,
      ],
    ].map(([open, high, low, close], i) => ({
      time: day + offset * 86400 + i * 300,
      open: open!,
      high: high!,
      low: low!,
      close: close!,
    }));
  const ranges = analyzeOpeningRanges(
    [...makeDay(0, 112), ...makeDay(1, 92)],
    day + 86400 + 4 * 300,
  );
  expect(ranges).toHaveLength(2);
  expect(ranges.map((range) => range.breakout?.direction)).toEqual([
    "bullish",
    "bearish",
  ]);
});

it("separates FVG sessions at arbitrary minute intervals and excludes unfinished bars", () => {
  for (const minutes of [1, 3, 5, 7, 15, 30, 60]) {
    const step = minutes * 60;
    const first = start - 900;
    const data = [0, 86400].flatMap((offset) =>
      bars
        .slice(0, 3)
        .map((b, i) => ({ ...b, time: first + offset + i * step })),
    );
    expect(
      analyzeFiveMinuteBars(data, first + 86400 + step * 3 - 1, step).patterns,
    ).toHaveLength(1);
    expect(
      analyzeFiveMinuteBars(data, first + 86400 + step * 3, step).patterns,
    ).toHaveLength(2);
  }
});
it("rejects missing opening data, gaps before a breakout and conflicting candles", () => {
  const opening = bars.map((b) => ({ ...b, time: b.time - 900 }));
  expect(analyzeOpeningRanges(opening.slice(1), start + 600)).toHaveLength(0);
  expect(
    analyzeOpeningRanges(
      [...opening, { ...opening[1]!, high: 109 }],
      start + 600,
    ),
  ).toHaveLength(0);
  expect(
    analyzeOpeningRange(
      opening.filter((_, i) => i !== 3),
      start + 600,
    )?.breakout,
  ).toBeUndefined();
});
it("uses a closed retest and requires a later closed candle to trigger the arrow", () => {
  const pending = analyzeFiveMinuteBars(bars, start + 1499);
  expect(pending.bars).toHaveLength(4);
  expect(pending.pattern?.retest).toEqual(bars[3]);
  expect(pending.pattern?.confirmation).toBeUndefined();
  const confirmed = analyzeFiveMinuteBars(bars, start + 1500).pattern;
  expect(confirmed?.gap).toMatchObject({
    direction: "bullish",
    low: 101,
    high: 104,
  });
  expect(confirmed?.confirmation).toEqual(bars[4]);
});

it("ignores nonconsecutive candles and invalidates a zone when price closes beyond its far edge", () => {
  expect(
    analyzeFiveMinuteBars([bars[0]!, bars[1]!, bars[3]!], start + 1500).pattern,
  ).toBeUndefined();
  const breached = {
    time: start + 1500,
    open: 110,
    high: 111,
    low: 99,
    close: 100,
  };
  expect(
    analyzeFiveMinuteBars([...bars, breached], start + 1800).pattern,
  ).toBeUndefined();
});

it("finds bearish gaps and applies the mirrored retest and confirmation rules", () => {
  const reverse = bars.map(({ time, open, high, low, close }) => ({
    time,
    open: 220 - open,
    high: 220 - low,
    low: 220 - high,
    close: 220 - close,
  }));
  const pattern = analyzeFiveMinuteBars(reverse, start + 1500).pattern;
  expect(pattern?.gap).toMatchObject({
    direction: "bearish",
    low: 116,
    high: 119,
  });
  expect(pattern?.confirmation).toEqual(reverse[4]);
});

it("still plots an older active gap after a newer gap is invalidated", () => {
  const series = [
    [100, 101, 99, 100],
    [100, 108, 99, 107],
    [107, 110, 104, 109],
    [109, 119, 105, 118],
    [118, 121, 114, 120],
    [120, 121, 109, 109],
  ].map(([open, high, low, close], i) => ({
    time: start + i * 300,
    open: open!,
    high: high!,
    low: low!,
    close: close!,
  }));
  const res = analyzeFiveMinuteBars(series, start + 1800);
  expect(res.detected).toBe(2);
  expect(res.activeCount).toBe(1);
  expect(res.zones).toEqual([
    {
      direction: "bullish",
      low: 101,
      high: 104,
      from: start,
      formed: start + 600,
    },
  ]);
});

it.each([1, 5])("caps clutter and bounds FVG width on %im", (minutes) => {
  const step = minutes * 60;
  const data = [0, 86400, 172800].flatMap((offset) =>
    Array.from({ length: 60 }, (_, i) => ({
      time: start + offset + i * step,
      open: 100 + i * 3,
      close: 101 + i * 3,
      high: 102 + i * 3,
      low: 99 + i * 3,
    })),
  );
  const { patterns, ends } = analyzeFiveMinuteBars(
    data,
    start + 3 * 86400,
    step,
  );
  const boxes = compactFvg(patterns, ends, step, start, start + 3 * 86400);
  expect(patterns.length).toBeGreaterThan(100);
  expect(boxes).toHaveLength(6);
  for (const box of boxes)
    expect(box.points[1]!.time - box.points[0]!.time).toBeLessThanOrEqual(
      step * 10,
    );
});
it("keeps the selected timeframe and creates only the missing native drawings", async () => {
  type Point = { time: number; price: number };
  type Shape = {
    shape: string;
    points: Point[];
    text?: string;
    visible?: boolean;
  };
  let resolution = "1";
  const drawings = new Map<string, Shape>([
    [
      "manual",
      { shape: "horizontal_line", points: [{ time: start, price: 90 }] },
    ],
  ]);
  let seq = 0;
  const create = (
    points: Point[],
    { shape, text }: { shape: string; text?: string },
  ) => {
    const id = String(++seq);
    drawings.set(id, { shape, points, text });
    return id;
  };
  const exportData = vi.fn(async () => ({
    schema: [
      { type: "time" },
      ...["Open", "High", "Low", "Close"].map((plotTitle) => ({
        type: "value",
        sourceType: "series",
        plotTitle,
      })),
    ],
    data: bars.map(({ time, open, high, low, close }) =>
      Float64Array.of(
        start + ((time - start) * Number(resolution)) / 5,
        open,
        high,
        low,
        close,
      ),
    ),
  }));
  const chart = {
    symbol: () => "NSE:NIFTY",
    symbolExt: () => ({ name: "NIFTY" }),
    resolution: () => resolution,
    setResolution: async (value: string) => {
      resolution = value;
      return true;
    },
    chartType: () => 1,
    exportData,
    getAllShapes: () =>
      [...drawings].map(([id, { shape }]) => ({ id, name: shape })),
    removeEntity: (id: string) => drawings.delete(id),
    getShapeById: (id: string) => ({
      getPoints: () => drawings.get(id)?.points,
      getProperties: () => drawings.get(id),
      setProperties: (props: object) => Object.assign(drawings.get(id)!, props),
    }),
    createMultipointShape: create,
    createShape: (point: Point, options: { shape: string }) =>
      create([point], options),
  };
  const widget = { activeChart: () => chart };
  const wc = {
    executeJavaScript: async (code: string) =>
      runInNewContext(code, {
        location: {
          origin: "https://www.angelone.in",
          pathname: "/trade/tradeone/chart",
        },
        document: {
          querySelectorAll: () => [
            {
              id: "tradingview_fixture",
              getBoundingClientRect: () => ({ width: 600 }),
            },
          ],
        },
        window: {
          tradingview_fixture: { datafeed: Reflect.get(chart, "feed") },
          tvWidget: widget,
        },
        setTimeout,
        clearTimeout,
        Date: { now: () => (start + 1500) * 1000 },
      }),
  };
  const current = {};
  const capture = {
    verify: async () => ({
      wc,
      current,
      source: "angel-one",
      version: 1,
      proof: { stamp: "test" },
    }),
  } as unknown as Capture;
  const date = vi.spyOn(Date, "now").mockReturnValue((start + 1500) * 1000);
  try {
    const result = await scanFiveMinute(capture, "fvg");
    expect(resolution).toBe("1");
    expect(result.markings).toEqual([
      "TV AI bullish FVG 1m",

      "TV AI retest setup",
    ]);
    expect([...drawings.values()].map((drawing) => drawing.shape)).toEqual([
      "horizontal_line",
      "rectangle",

      "arrow_up",
    ]);
    await scanFiveMinute(capture, "fvg");
    expect(drawings.size).toBe(3);
    expect(seq).toBe(2);
    drawings.set("legacy", {
      shape: "text",
      text: "TV AI FVG retest",
      points: [],
    });
    resolution = "5";
    await scanFiveMinute(capture, "fvg");
    expect(drawings.get("legacy")?.visible).toBe(false);
    expect(drawings.has("manual")).toBe(true);
    expect(drawings.has("1")).toBe(false);
    expect(drawings.size).toBe(4);
    expect(drawings.get("3")?.text).toBe("");
    expect(drawings.get("4")?.text).toBe("");
    for (const visible of [false, true]) {
      expect(
        await wc.executeJavaScript(
          `(${setDrawingVisibility.toString()})(${chartAccess.toString()},"fvg",${visible})`,
        ),
      ).toBe(visible ? 2 : 3);
      expect(drawings.get("3")?.visible).toBe(visible);
      expect(drawings.get("legacy")?.visible).toBe(false);
      expect(drawings.get("manual")?.visible).toBeUndefined();
    }
    resolution = "15";
    const day = start - 900 - 60 * 86400;
    Object.assign(chart, {
      symbol: () => "BSE:SENSEX",
      getVisibleRange: () => ({ from: day, to: day + 86400 + 1800 }),
    });
    const history = [0, 86400].flatMap((offset) =>
      bars.map((bar, i) => ({ ...bar, time: (day + offset + i * 300) * 1000 })),
    );
    const feed = {
      resolveSymbol: (_: string, cb: (data: unknown) => void) =>
        cb({ name: "SENSEX" }),
      getBars: (
        _: unknown,
        res: string,
        period: unknown,
        cb: (data: unknown) => void,
      ) => {
        expect(res).toBe("5");
        cb(history);
      },
    };
    Object.assign(chart, { feed });
    const orb = await scanFiveMinute(capture, "orb");
    expect(orb.plotError).toBeUndefined();
    expect(orb.symbol).toBe("BSE:SENSEX");
    expect(orb.openingRanges).toHaveLength(2);
    expect(orb.markings.filter((m) => m.includes("bullish"))).toHaveLength(2);
    expect(orb.markings.every((m) => m.includes("ORB"))).toBe(true);
    expect(resolution).toBe("15");
    expect(
      [...drawings.values()]
        .filter((d) => d.shape === "trend_line")
        .every((d) => d.points[1]!.time - d.points[0]!.time < 86400),
    ).toBe(true);
    await scanFiveMinute(capture, "orb");
    expect(drawings.size).toBe(14);
  } finally {
    date.mockRestore();
  }
});
