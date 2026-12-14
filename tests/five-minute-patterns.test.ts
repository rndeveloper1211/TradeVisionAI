import { runInNewContext } from "node:vm";
import { expect, it, vi } from "vitest";
import type { Capture } from "../src/main/capture/capture";
import {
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

it("switches a verified chart to 5m and creates only the missing native drawings", async () => {
  type Point = { time: number; price: number };
  type Shape = { shape: string; points: Point[] };
  let resolution = "15";
  const drawings = new Map<string, Shape>([
    [
      "manual",
      { shape: "horizontal_line", points: [{ time: start, price: 90 }] },
    ],
  ]);
  const create = (points: Point[], { shape }: { shape: string }) => {
    const id = String(drawings.size);
    drawings.set(id, { shape, points });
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
      Float64Array.of(time, open, high, low, close),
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
    getShapeById: (id: string) => ({
      getPoints: () => drawings.get(id)?.points,
    }),
    createMultipointShape: create,
    createShape: (point: Point, options: { shape: string }) =>
      create([point], options),
  };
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
        window: { tvWidget: { activeChart: () => chart } },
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
    const result = await scanFiveMinute(capture);
    expect(resolution).toBe("5");
    expect(result.markings).toEqual([
      "TV AI bullish FVG",
      "TV AI FVG retest",
      "TV AI retest setup",
    ]);
    expect([...drawings.values()].map((drawing) => drawing.shape)).toEqual([
      "horizontal_line",
      "rectangle",
      "text",
      "arrow_up",
    ]);
    await scanFiveMinute(capture);
    expect(drawings.size).toBe(4);
  } finally {
    date.mockRestore();
  }
});
