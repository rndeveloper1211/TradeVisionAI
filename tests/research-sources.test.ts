import { it, expect, vi, afterEach } from "vitest";
import { runInNewContext } from "node:vm";
import { research, plotStructure } from "../src/main/browser/research";
import { normalizeAngelBars } from "../src/main/browser/angel-series";
import {
  scalpLineEnd,
  withoutSettlement,
  syncLayer,
} from "../src/main/browser/five-minute-patterns";
import {
  chartAccess,
  setDrawingVisibility,
} from "../src/main/browser/daily-levels";
import type { Capture } from "../src/main/capture/capture";
import type { IndexScanner } from "../src/main/indices/scanner";
import { modules } from "../src/shared/research/engine";
import { noVolume } from "../src/shared/research/model";
import { defaults } from "../src/shared/research/config";
import { indices } from "../src/shared/indices";
import type {
  Request,
  ChartHistoryRequest,
} from "../src/shared/research/request";
import { plotViewportHistory } from "../src/main/browser/viewport-history";
const start = Date.parse("2025-01-02T09:15:00+05:30") / 1000;
const time = start + 3600 + 8;
const candles = Array.from({ length: 60 }, (_, i) => ({
  time: start + i * 60,
  open: 100,
  high: 101,
  low: 99,
  close: 100,
}));
const bars = candles.filter((_, i) => i % 5 === 0);
it("normalizes mixed timestamp units and identical duplicates without admitting nonregular candles", () => {
  const b = bars[0]!;
  const end = start + 22500 + 60;
  expect(
    normalizeAngelBars(
      [
        { ...b, time: (start - 300) * 1000 },
        ...bars,
        { ...b, time: start * 1000 },
        { ...b, time: start + 22500 },
        { ...b, time: start + 22800 },
      ],
      start - 86400,
      end,
      300,
      "Angel chart export",
    ),
  ).toEqual(bars);
  expect(() =>
    normalizeAngelBars(
      [...bars, { ...b, high: 105 }],
      start,
      end,
      300,
      "Angel chart export",
    ),
  ).toThrow(/conflicting duplicate.*09:15 IST/);
  expect(() =>
    normalizeAngelBars(
      [...bars, { ...b, time: start + 1 }],
      start,
      end,
      300,
      "Angel broker history",
    ),
  ).toThrow(/Angel broker history: off-grid/);
  expect(normalizeAngelBars(bars, start, start + 302, 300, "test")).toEqual([
    b,
  ]);
});
it("excludes only flat 15:35 rows and keeps the final regular bar", () => {
  const row = {
    time: start + 380 * 60,
    open: 100,
    high: 100,
    low: 100,
    close: 100,
  };
  const last = { ...row, time: start + 370 * 60 },
    bad = { ...row, low: 99 };
  expect(withoutSettlement([last, row, bad])).toEqual([last, bad]);
});
it("aligns scalp lines with candle boundaries during a developing bar", () => {
  const at1020 = start + 65 * 60;
  expect(scalpLineEnd(at1020, 300, at1020 + 244)).toBe(at1020);
  expect(scalpLineEnd(at1020, 300, at1020 + 301)).toBe(at1020 + 300);
  expect(scalpLineEnd(at1020, 60, at1020 + 244)).toBe(at1020 + 240);
});
const req: Request = {
  type: "research",
  mode: "Angel One",
  follow: false,
  settings: { ...defaults, atr: 2 },
  tab: "tab",
  indices: [...indices],
  selected: modules.map((m) => m.name),
  draw: false,
};
afterEach(() => vi.restoreAllMocks());
function fixture(
  difference = 0,
  data = { candles, bars, time },
  flash = false,
) {
  const { candles, bars, time } = data;
  vi.spyOn(Date, "now").mockReturnValue(time * 1000);
  type Point = { time: number; price: number };
  const shapes = new Map<string, Point[]>();
  const labels = new Map<string, string>();
  const styles = new Map<string, Record<string, unknown>>();
  const visibility = new Map<string, boolean>();
  let seq = 0;
  const put = (
    points: Point[],
    options?: { text?: string; overrides?: Record<string, unknown> },
  ) => {
    const id = String(++seq);
    shapes.set(id, points);
    visibility.set(id, true);
    if (options?.text) labels.set(id, options.text);
    if (options?.overrides) styles.set(id, options.overrides);
    return id;
  };
  const chart = {
    symbol: () => "1_99926000",
    symbolExt: () => ({ description: "NIFTY" }),
    resolution: () => "5",
    getVisibleRange: () => ({ from: start, to: time }),
    chartType: () => 1,
    createShape: (
      point: Point,
      options?: { text?: string; overrides?: Record<string, unknown> },
    ) => put([point], options),
    createMultipointShape: put,
    removeEntity: (id: string) => {
      labels.delete(id);
      styles.delete(id);
      visibility.delete(id);
      return shapes.delete(id);
    },
    getAllShapes: () => [...shapes.keys()].map((id) => ({ id })),
    getShapeById: (id: string) => ({
      getPoints: () => shapes.get(id),
      getProperties: () => ({ text: labels.get(id) }),
      setProperties: (props: { visible: boolean }) =>
        visibility.set(id, props.visible),
    }),
    exportData: () => ({
      schema: [
        { type: "time" },
        ...["high", "low", "close", "open"].map((plotTitle) => ({
          sourceType: "series",
          plotTitle,
        })),
      ],
      data: bars.map((b) => [b.time, b.high, b.low, b.close, b.open]),
    }),
  };
  const feed = {
    resolveSymbol: (id: string, ok: (info: string) => void) => ok(id),
    getBars: (
      _: string,
      r: string,
      q: unknown,
      ok: (rows: unknown[]) => void,
    ) =>
      ok(
        r === "1"
          ? candles
          : bars.map((b) => ({
              ...b,
              time: b.time * 1000,
              high: b.high + difference,
            })),
      ),
  };
  const frame = {
    id: "tradingview_1",
    getBoundingClientRect: () => ({ width: 640 }),
  };
  const ctx = {
    location: {
      origin: flash ? "https://www.indmoney.com" : "https://www.angelone.in",
      pathname: flash
        ? "/indstocks/app/flash/nifty-50"
        : "/trade/tradeone/chart",
    },
    document: { querySelectorAll: () => [frame] },
    window: {
      setInterval: () => 1,
      clearInterval,
      tvWidget: { activeChart: () => chart },
      tradingview_1: { datafeed: feed },
    },
    Date,
    setTimeout,
    clearTimeout,
  };
  const wc = {
    executeJavaScript: (code: string) => runInNewContext(code, ctx),
  };
  const capture = {
    verify: async () => ({
      wc,
      source: flash ? "ind-flash" : "angel-one",
      current: { tab: { id: "tab" }, adapter: { fixture: false } },
      url: ctx.location.origin + ctx.location.pathname,
      proof: {},
    }),
  } as unknown as Capture;
  const scanner = {
    researchHistory: async () => new Map(indices.map((i) => [i, candles])),
  } as unknown as IndexScanner;
  return { capture, scanner, chart, shapes, labels, styles, visibility };
}
it("round-trips time and price on the owned layer and removes it without touching other drawings", async () => {
  const { capture, scanner, shapes } = fixture();
  shapes.set("user", [{ time: start, price: 120 }]);
  const q = { ...req, draw: true, follow: true };
  const [result] = await research(q, capture, scanner);
  expect(result?.issue).toBeUndefined();
  expect(shapes.size).toBeGreaterThan(1);
  const ids = [...shapes.keys()];
  await research(q, capture, scanner);
  expect([...shapes.keys()]).toEqual(ids);
  await research({ ...q, clear: true }, capture, scanner);
  expect([...shapes.keys()]).toEqual(["user"]);
});
it("reconciles exact duplicate requests within one refresh and replaces a moved owned reference with verified coordinates", async () => {
  const { capture, shapes, styles } = fixture();
  const user = [{ time: start, price: 130 }];
  shapes.set("user", user);
  const mark = {
    shape: "trend_line",
    text: "Support",
    color: "#16805b",
    points: [
      { time: start, price: 99 },
      { time: start + 300, price: 99 },
    ],
  };
  const { wc } = await capture.verify();
  const draw = () =>
    wc.executeJavaScript(
      `(${syncLayer.toString()})("research",${chartAccess.toString()},${JSON.stringify([mark, mark])},"1_99926000","5")`,
    );
  await draw();
  expect(shapes.size).toBe(2);
  const id = [...shapes.keys()].find((k) => k !== "user")!;
  expect(shapes.get(id)).toEqual(mark.points);
  expect(styles.get(id)?.linecolor).toBe(mark.color);
  await draw();
  expect([...shapes.keys()]).toEqual(["user", id]);
  shapes.set(id, [
    { time: start, price: 101 },
    { time: start + 300, price: 101 },
  ]);
  await draw();
  expect(shapes.size).toBe(2);
  expect(shapes.has(id)).toBe(false);
  expect([...shapes.values()]).toContainEqual(mark.points);
  expect(shapes.get("user")).toEqual(user);
});
it("plots native structure on reconciled broker data without touching user marks or requiring INDmoney", async () => {
  const bars = Array.from({ length: 18 }, (_, i) => ({
    time: start + i * 300,
    open: 100,
    high: 102,
    low: 98,
    close: 100,
  }));
  bars[5] = { ...bars[5]!, high: 106 };
  bars[10] = { ...bars[10]!, low: 94 };
  bars[14] = { ...bars[14]!, open: 101, low: 99 };
  bars[15] = { ...bars[15]!, high: 110, low: 99, close: 109 };
  bars[16] = { ...bars[16]!, open: 109, high: 110, low: 103, close: 105 };
  bars[17] = { ...bars[17]!, open: 105, high: 106, low: 103, close: 105 };
  const { capture, shapes } = fixture(0, {
    candles: bars,
    bars,
    time: start + 18 * 300 + 3,
  });
  shapes.set("user", [{ time: start, price: 120 }]);
  await plotStructure(capture, "tab");
  expect(shapes.has("user")).toBe(true);
  expect([...shapes.values()]).toContainEqual([
    { time: bars[14]!.time, price: 99 },
    { time: bars[17]!.time, price: 102 },
  ]);
  const ids = [...shapes.keys()];
  await plotStructure(capture, "tab");
  expect([...shapes.keys()]).toEqual(ids);
  const mismatch = fixture(0.1, {
    candles: bars,
    bars,
    time: start + 18 * 300 + 3,
  });
  mismatch.shapes.set("user", [{ time: start, price: 120 }]);
  await expect(plotStructure(mismatch.capture, "tab")).rejects.toThrow(
    /reconciled/,
  );
  expect([...mismatch.shapes.keys()]).toEqual(["user"]);
});
it("reads named Angel OHLC in a nonstandard order and restricts six requests to one active chart", async () => {
  const { capture, scanner } = fixture();
  const result = await research(req, capture, scanner);
  expect(result[0]?.run?.bars).toEqual(bars);
  expect(result[0]?.comparison?.matched).toBe(12);
  expect(result[0]?.run?.status[8]?.reason).toBe("No Valid Setup");
  expect(result.slice(1).every((r) => r.issue && !r.run)).toBe(true);
});
it("withholds results when the chart and history differ or the resolution changes", async () => {
  const { capture, scanner, chart } = fixture(0.1);
  const [result] = await research({ ...req, follow: true }, capture, scanner);
  expect(result?.comparison?.different).toBe(12);
  expect(result?.run).toBeUndefined();
  chart.resolution = () => "1";
  await expect(research(req, capture, scanner)).rejects.toThrow(/5m/);
});
it("compares aggregated hybrid data on identical timestamps and keeps direct requests independent", async () => {
  const { capture, scanner } = fixture();
  const [r] = await research(
    { ...req, mode: "Hybrid", follow: true },
    capture,
    scanner,
  );
  expect(r?.hybrid?.matched).toBe(12);
  expect(r?.run?.bars).toHaveLength(12);
  const direct = await research({ ...req, mode: "INDmoney" }, capture, scanner);
  expect(direct.filter((r) => r.run)).toHaveLength(6);
});
it("plots the verified full closed session in Hybrid toolbar without selecting or alert-enriching a paper trade", async () => {
  const primary = Array.from({ length: 75 }, (_, i) => ({
    time: start + i * 300,
    open: i < 16 ? 100 : 105,
    high: i < 16 ? 102 : 106,
    low: i < 16 ? 98 : 103,
    close: i < 16 ? 100 : 105,
  }));
  primary[5] = { ...primary[5]!, high: 106 };
  primary[10] = { ...primary[10]!, low: 94 };
  primary[14] = { ...primary[14]!, open: 101, low: 99 };
  primary[15] = { ...primary[15]!, high: 110, low: 99, close: 109 };
  primary[16] = { ...primary[16]!, open: 109, high: 110 };
  const full = primary.flatMap((b) =>
    Array.from({ length: 5 }, (_, i) => ({ ...b, time: b.time + i * 60 })),
  );
  const { capture, scanner, chart, shapes, labels } = fixture(0, {
    candles: full,
    bars: primary,
    time: start + 22500 + 54 * 60,
  });
  // TradeOne may export milliseconds, identical duplicate rows and settlement rows.
  const exportData = chart.exportData;
  chart.exportData = () => {
    const x = exportData();
    const data = x.data.map(([t, ...p]) => [t! * 1000, ...p]);
    return {
      ...x,
      data: [...data, data[0]!, [(start + 22800) * 1000, 101, 99, 100, 100]],
    };
  };
  scanner.canSelectPaper = vi.fn(() => true);
  scanner.enrich = vi.fn();
  scanner.selectPaper = vi.fn();
  const q: Request = {
    ...req,
    mode: "Hybrid",
    toolbar: true,
    follow: true,
    draw: true,
    paper: true,
    layers: ["orb", "structure"],
  };
  const [r] = await research(q, capture, scanner);
  expect(r?.issue).toBeUndefined();
  expect(r?.historical).toBe(true);
  expect(r?.asOf).toBe(start + 22500);
  expect(r?.run?.bars).toHaveLength(75);
  expect(r?.hybrid?.matched).toBe(75);
  expect(r?.run?.zones.map((z) => z.name)).toEqual(
    expect.arrayContaining(["ORB", "Support", "Demand zone"]),
  );
  expect([...shapes.values()]).toContainEqual([
    { time: primary[14]!.time, price: 99 },
    { time: primary[74]!.time, price: 102 },
  ]);
  expect(r?.candidates).toEqual([]);
  expect(shapes.size).toBeGreaterThan(0);
  expect(scanner.canSelectPaper).not.toHaveBeenCalled();
  expect(scanner.enrich).not.toHaveBeenCalled();
  expect(scanner.selectPaper).not.toHaveBeenCalled();
  // Regression for the reported real broker discrepancy: timestamps align
  // but 62 primary candles have a different price. Do not relax equality or
  // draw reference levels from mismatched INDmoney prices.
  scanner.researchHistory = async () =>
    new Map([
      [
        indices[0],
        full.map((b, i) => (i < 62 * 5 ? { ...b, high: b.high + 2.65 } : b)),
      ],
    ]);
  const [preview] = await research(q, capture, scanner);
  expect(preview?.issue).toBeUndefined();
  expect(preview?.chartOnly).toMatch(
    /62 OHLC differences, 0 missing INDmoney timestamps/,
  );
  expect(preview?.source).toBe("Angel One");
  expect(preview?.historical).toBe(true);
  expect(preview?.hybrid?.maxDeviation).toBeCloseTo(2.65);
  expect(preview?.run?.bars).toEqual(primary);
  expect(preview?.run?.zones.map((z) => z.name)).toEqual(
    expect.arrayContaining(["ORB", "Support", "Demand zone"]),
  );
  expect([...shapes.values()]).toContainEqual([
    { time: primary[14]!.time, price: 99 },
    { time: primary[74]!.time, price: 102 },
  ]);
  expect([...labels.values()]).toContain(
    "Angel One chart-only · Hybrid unverified",
  );
  expect(preview?.run?.signals).toEqual([]);
  expect(preview?.candidates).toEqual([]);
  expect(preview?.minutes).toBeUndefined();
  expect(preview?.pick).toBeUndefined();
  expect(scanner.canSelectPaper).not.toHaveBeenCalled();
  expect(scanner.enrich).not.toHaveBeenCalled();
  expect(scanner.selectPaper).not.toHaveBeenCalled();
  scanner.researchHistory = async () => new Map([[indices[0], full.slice(1)]]);
  const [missing] = await research(q, capture, scanner);
  expect(missing?.issue).toBeDefined();
  expect(missing?.run).toBeUndefined();
  expect(shapes.size).toBe(0);
  expect(scanner.selectPaper).not.toHaveBeenCalled();
});
it("draws chart-only references during live OHLC mismatch, restores Hybrid only after exact reconciliation", async () => {
  const { capture, scanner, shapes, labels } = fixture();
  scanner.canSelectPaper = vi.fn(() => true);
  scanner.enrich = vi.fn();
  scanner.selectPaper = vi.fn();
  scanner.snapshot = vi.fn() as IndexScanner["snapshot"];
  vi.mocked(scanner.snapshot).mockReturnValue(
    {} as ReturnType<IndexScanner["snapshot"]>,
  );
  scanner.researchHistory = async () =>
    new Map([
      [
        indices[0],
        candles.map((b, i) => (i === 2 ? { ...b, high: 101.5 } : b)),
      ],
    ]);
  const q: Request = {
    ...req,
    mode: "Hybrid",
    follow: true,
    draw: true,
    toolbar: true,
    paper: true,
    layers: ["orb", "structure"],
  };
  const [preview] = await research(q, capture, scanner);
  expect(preview?.chartOnly).toBeDefined();
  expect(preview?.historical).toBeUndefined();
  expect(preview?.source).toBe("Angel One");
  expect(preview?.run?.bars).toEqual(bars);
  expect(preview?.candidates).toEqual([]);
  expect(preview?.run?.signals).toEqual([]);
  expect(shapes.size).toBeGreaterThan(1);
  expect([...labels.values()]).toContain(
    "Angel One chart-only · Hybrid unverified",
  );
  expect(scanner.canSelectPaper).not.toHaveBeenCalled();
  expect(scanner.enrich).not.toHaveBeenCalled();
  expect(scanner.selectPaper).not.toHaveBeenCalled();
  scanner.researchHistory = async () => new Map([[indices[0], candles]]);
  const [verified] = await research(q, capture, scanner);
  expect(verified?.source).toBe("Hybrid");
  expect(verified?.chartOnly).toBeUndefined();
  expect([...labels.values()]).not.toContain(
    "Angel One chart-only · Hybrid unverified",
  );
  expect(scanner.enrich).toHaveBeenCalledTimes(1);
  expect(scanner.selectPaper).toHaveBeenCalledTimes(1);
  const invalid = fixture(0.1);
  invalid.scanner.researchHistory = async () =>
    new Map([[indices[0], candles.map((b) => ({ ...b, high: 102 }))]]);
  const [blocked] = await research(
    { ...q, paper: false },
    invalid.capture,
    invalid.scanner,
  );
  expect(blocked?.issue).toMatch(/broker history not reconciled/);
  expect(blocked?.chartOnly).toBeUndefined();
  expect(blocked?.run).toBeUndefined();
  expect(invalid.shapes.size).toBe(0);
});
it("does not use historical plotting to accept stale intraday data or incomplete closed sessions", async () => {
  const q: Request = {
    ...req,
    mode: "Hybrid",
    toolbar: true,
    follow: true,
    draw: true,
    layers: ["orb"],
  };
  const running = fixture(0, { candles, bars, time: time + 600 });
  const [stale] = await research(q, running.capture, running.scanner);
  expect(stale?.historical).toBeUndefined();
  expect(stale?.run).toBeUndefined();
  expect(running.shapes.size).toBe(0);
  const closed = fixture(0, { candles, bars, time: start + 22500 + 600 });
  const [incomplete] = await research(q, closed.capture, closed.scanner);
  expect(incomplete?.issue).toMatch(/Historical session missing or incomplete/);
  expect(incomplete?.run).toBeUndefined();
  expect(closed.shapes.size).toBe(0);
});
it("blocks a hybrid snapshot when one remote minute differs", async () => {
  const { capture, scanner } = fixture();
  scanner.researchHistory = async () =>
    new Map([
      [indices[0], candles.map((b, i) => (i === 2 ? { ...b, low: 95 } : b))],
    ]);
  const [r] = await research(
    { ...req, mode: "Hybrid", follow: true },
    capture,
    scanner,
  );
  expect(r?.hybrid).toMatchObject({
    matched: 12,
    different: 1,
    maxDeviation: 4,
  });
  expect(r?.run).toBeUndefined();
});
it("retains reported INDmoney volume without trusting spot volume, clearing marks on missing minutes", async () => {
  const { capture, scanner, shapes } = fixture();
  const q = {
    ...req,
    mode: "Hybrid" as const,
    follow: true,
    draw: true,
    layers: ["levels" as const],
  };
  scanner.researchHistory = async () =>
    new Map([[indices[0], candles.map((b) => ({ ...b, volume: 12 }))]]);
  const [verified] = await research(q, capture, scanner);
  expect(verified?.issue).toBeUndefined();
  expect(verified?.hybrid?.matched).toBeGreaterThan(0);
  expect(verified?.run?.bars.at(-1)?.volume).toBe(60);
  expect(verified?.run?.today.at(-1)?.volume).toBeUndefined();
  expect(verified?.run?.today.at(-1)?.vwap).toBeNaN();
  expect(
    verified?.run?.status
      .filter((s) => s.strategy.startsWith("VWAP"))
      .map((s) => s.reason),
  ).toEqual([noVolume, noVolume]);
  expect(verified?.candidates?.every((c) => !c.volume)).toBe(true);
  expect(shapes.size).toBeGreaterThan(0);
  scanner.researchHistory = async () =>
    new Map([[indices[0], candles.slice(1)]]);
  const [missing] = await research(q, capture, scanner);
  expect(missing?.run).toBeUndefined();
  expect(missing?.candidates).toBeUndefined();
  expect(shapes.size).toBe(0);
  scanner.researchHistory = async () =>
    new Map([[indices[0], candles.slice(0, -5)]]);
  const [stale] = await research({ ...q, mode: "INDmoney" }, capture, scanner);
  expect(stale?.issue).toMatch(/stale/);
});

it("uses one settlement cutoff for direct history instead of subtracting it twice", async () => {
  const { capture, scanner } = fixture();
  vi.mocked(Date.now).mockReturnValue((start + 3602) * 1000);
  const read = vi.fn(async () => new Map([[indices[0], candles]]));
  scanner.researchHistory = read;
  const [r] = await research(
    { ...req, mode: "INDmoney", indices: [indices[0]] },
    capture,
    scanner,
  );
  expect(read).toHaveBeenCalledWith([indices[0]], start + 3602);
  expect(r?.asOf).toBe(start + 3600);
  expect(r?.run?.bars).toHaveLength(12);
});

it("withholds a paper result if a new minute closes during asynchronous enrichment", async () => {
  const { capture, scanner } = fixture();
  scanner.canSelectPaper = () => true;
  scanner.enrich = async () => {
    vi.mocked(Date.now).mockReturnValue((time + 60) * 1000);
  };
  scanner.selectPaper = vi.fn();
  scanner.snapshot = vi.fn() as IndexScanner["snapshot"];
  vi.mocked(scanner.snapshot).mockReturnValue(
    {} as ReturnType<IndexScanner["snapshot"]>,
  );
  const [r] = await research(
    {
      ...req,
      mode: "INDmoney",
      indices: [indices[0]],
      paper: true,
    },
    capture,
    scanner,
  );
  expect(r?.run).toBeUndefined();
  expect(r?.candidates).toBeUndefined();
  expect(scanner.selectPaper).toHaveBeenCalledWith([], time + 60, "research");
});

it("rejects a changed scanner generation before drawing verified Hybrid results", async () => {
  const { capture, scanner, shapes } = fixture();
  let revision = 1;
  Object.defineProperty(scanner, "generation", { get: () => revision });
  scanner.researchHistory = async () => {
    revision++;
    return new Map([[indices[0], candles]]);
  };
  await expect(
    research(
      {
        ...req,
        mode: "Hybrid",
        follow: true,
        draw: true,
      },
      capture,
      scanner,
    ),
  ).rejects.toThrow(/settings changed/);
  expect(shapes.size).toBe(0);
});

const friday = Date.parse("2025-01-03T09:15:00+05:30") / 1000;
const monday = friday + 3 * 86400;
function twoSessions(incomplete = false, live = false) {
  const make = (day: number, base: number, count = 75) =>
    Array.from({ length: count }, (_, i) => ({
      time: day + i * 300,
      open: base,
      high: base + 2,
      low: base - 2,
      close: base,
    }));
  const prior = make(friday, 200);
  prior[5] = { ...prior[5]!, high: 206 };
  prior[10] = { ...prior[10]!, low: 194 };
  prior[14] = { ...prior[14]!, open: 201, low: 199 };
  prior[15] = { ...prior[15]!, high: 210, low: 199, close: 209 };
  const primary = [
    ...make(start, 100),
    ...prior.filter((_, i) => !incomplete || i !== 9),
    ...make(monday, 300, live ? 12 : 75),
  ];
  const candles = primary.flatMap((b) =>
    Array.from({ length: 5 }, (_, j) => ({ ...b, time: b.time + j * 60 })),
  );
  const time = monday + (live ? 3608 : 22500 + 1800);
  const f = fixture(0, { candles, bars: primary, time });
  f.chart.getVisibleRange = () => ({ from: friday, to: time });
  f.scanner.canSelectPaper = vi.fn(() => true);
  f.scanner.enrich = vi.fn();
  f.scanner.selectPaper = vi.fn();
  return { ...f, candles, primary };
}
const previousReq: Request = {
  ...req,
  mode: "Hybrid",
  follow: true,
  toolbar: true,
  draw: true,
  paper: true,
  previousSession: true,
  layers: ["levels", "orb", "structure", "bigbar", "fvg", "sweep", "scalp"],
};

it("draws Friday and Monday independently, with Friday levels based only on the earlier closed tape", async () => {
  const { capture, scanner, shapes, labels } = twoSessions();
  shapes.set("user", [{ time: friday, price: 888 }]);
  const [r] = await research(previousReq, capture, scanner);
  expect(r?.issue).toBeUndefined();
  expect(r?.previousSession).toEqual({
    open: friday,
    objects: expect.any(Number),
  });
  expect(r!.previousSession!.objects).toBeGreaterThan(5);
  expect(
    [...labels.values()].some((label) =>
      label.startsWith("Previous session 2025-01-03 · historical refs"),
    ),
  ).toBe(true);
  const values = [...shapes.values()];
  // Friday ORB and previous-day levels use Friday and Thursday, never Monday.
  expect(values).toContainEqual([
    { time: friday, price: 202 },
    { time: friday + 74 * 300, price: 202 },
  ]);
  expect(values).toContainEqual([
    { time: friday, price: 102 },
    { time: friday + 74 * 300, price: 102 },
  ]);
  expect(values).toContainEqual([
    { time: monday, price: 302 },
    { time: monday + 74 * 300, price: 302 },
  ]);
  expect(r?.run?.today[0]?.time).toBe(monday);
  expect(r?.candidates).toEqual([]);
  expect(scanner.selectPaper).not.toHaveBeenCalled();
  const ids = [...shapes.keys()];
  await research(previousReq, capture, scanner);
  expect([...shapes.keys()]).toEqual(ids);
  const [hidden] = await research(
    { ...previousReq, hiddenLayers: ["orb"] },
    capture,
    scanner,
  );
  expect(hidden?.issue).toBeUndefined();
  expect([...shapes.values()]).not.toContainEqual([
    { time: friday, price: 202 },
    { time: friday + 74 * 300, price: 202 },
  ]);
  expect([...shapes.values()]).toContainEqual([
    { time: friday, price: 102 },
    { time: friday + 74 * 300, price: 102 },
  ]);
  await research({ ...previousReq, previousSession: false }, capture, scanner);
  expect(
    [...shapes.entries()]
      .filter(([id]) => id !== "user")
      .flatMap(([, points]) => points)
      .every((point) => point.time >= monday),
  ).toBe(true);
  expect(shapes.get("user")).toEqual([{ time: friday, price: 888 }]);
});

it("withholds incomplete previous sessions without replacing them with an older date or stopping the complete latest session", async () => {
  const { capture, scanner, shapes } = twoSessions(true);
  const [r] = await research(previousReq, capture, scanner);
  expect(r?.issue).toBeUndefined();
  expect(r?.previousSession).toEqual({
    open: friday,
    issue: "Earlier session missing or incomplete",
  });
  expect([...shapes.values()].flat().every((p) => p.time >= monday)).toBe(true);
  expect(r?.run?.today).toHaveLength(75);
});

it("shows the prior-only viewport without any live signal, enrichment or daily selection", async () => {
  const { capture, scanner, chart, shapes } = twoSessions(false, true);
  chart.getVisibleRange = () => ({ from: friday, to: friday + 74 * 300 });
  const [r] = await research(previousReq, capture, scanner);
  expect(r?.issue).toBeUndefined();
  expect(r?.historyView).toBe(true);
  expect(r?.previousSession?.open).toBe(friday);
  expect(r?.run?.signals).toEqual([]);
  expect(r?.candidates).toEqual([]);
  expect(shapes.size).toBeGreaterThan(5);
  expect(
    [...shapes.values()]
      .flat()
      .every((point) => point.time >= friday && point.time < monday),
  ).toBe(true);
  expect(scanner.canSelectPaper).not.toHaveBeenCalled();
  expect(scanner.enrich).not.toHaveBeenCalled();
  expect(scanner.selectPaper).not.toHaveBeenCalled();
  const [blocked] = await research(
    { ...previousReq, previousSession: false },
    capture,
    scanner,
  );
  expect(blocked?.issue).toMatch(/Latest bars outside view/);
  expect(shapes.size).toBe(0);
  expect(scanner.canSelectPaper).not.toHaveBeenCalled();
  expect(scanner.enrich).not.toHaveBeenCalled();
  expect(scanner.selectPaper).not.toHaveBeenCalled();
});

it("keeps historical OHLC mismatches explicitly chart-only and plots the independently reconciled prices", async () => {
  const { capture, scanner, shapes, labels, candles } = twoSessions();
  scanner.researchHistory = async () =>
    new Map([
      [
        indices[0],
        candles.map((b) =>
          b.time >= friday && b.time < friday + 22500
            ? { ...b, high: b.high + 2.65 }
            : b,
        ),
      ],
    ]);
  const [r] = await research(previousReq, capture, scanner);
  expect(r?.chartOnly).toBeDefined();
  expect(r?.previousSession?.objects).toBeGreaterThan(5);
  expect(
    [...labels.values()].some(
      (label) =>
        label.includes("Previous session 2025-01-03") &&
        label.includes("Hybrid unverified"),
    ),
  ).toBe(true);
  expect([...shapes.values()]).toContainEqual([
    { time: friday, price: 202 },
    { time: friday + 74 * 300, price: 202 },
  ]);
  expect(r?.candidates).toEqual([]);
  expect(scanner.selectPaper).not.toHaveBeenCalled();
});

it("can hide one owned Hybrid group without affecting the other groups, native marks or manual shapes", async () => {
  const { capture, shapes, visibility } = fixture();
  shapes.set("user", [{ time: start, price: 111 }]);
  visibility.set("user", true);
  const { wc } = await capture.verify();
  const marks = [
    {
      shape: "trend_line",
      text: "ORB H",
      group: "orb",
      points: [
        { time: start, price: 105 },
        { time: start + 300, price: 105 },
      ],
    },
    {
      shape: "rectangle",
      text: "FVG",
      group: "fvg",
      points: [
        { time: start, price: 99 },
        { time: start + 300, price: 101 },
      ],
    },
  ];
  await wc.executeJavaScript(
    `(${syncLayer.toString()})("research",${chartAccess.toString()},${JSON.stringify(marks)},"1_99926000","5")`,
  );
  await wc.executeJavaScript(
    `(${syncLayer.toString()})("fvg",${chartAccess.toString()},${JSON.stringify([marks[1]])},"1_99926000","5")`,
  );
  const hide = (group: string, visible: boolean, researchOnly: boolean) =>
    wc.executeJavaScript(
      `(${setDrawingVisibility.toString()})(${chartAccess.toString()},${JSON.stringify(group)},${visible},${researchOnly})`,
    );
  expect(await hide("fvg", false, true)).toBe(1);
  expect([...visibility.values()]).toEqual([true, true, false, true]);
  expect(await hide("fvg", true, true)).toBe(1);
  expect([...visibility.values()].every(Boolean)).toBe(true);
  expect(await hide("orb", false, true)).toBe(1);
  expect([...visibility.values()]).toEqual([true, false, true, true]);
});

it("reads actual visible historical sessions far outside the live six-day range, pans and clears only its own history marks", async () => {
  const dates = [0, 1, 4, 5, 6].map((d) => start + d * 86400);
  const primary = dates.flatMap((open, i) =>
    Array.from({ length: 75 }, (_, j) => ({
      time: open + j * 300,
      open: 100 + i * 10,
      high: 102 + i * 10,
      low: 98 + i * 10,
      close: 100 + i * 10,
    })),
  );
  const { capture, chart, shapes, labels } = fixture(0, {
    bars: primary,
    candles: primary,
    time: start + 40 * 86400,
  });
  chart.getVisibleRange = () => ({ from: dates[1]!, to: dates[4]! + 22500 });
  shapes.set("user", [{ time: start, price: 999 }]);
  const q: ChartHistoryRequest = {
    type: "chartHistory",
    tab: "tab",
    layers: ["orb", "levels", "bigbar", "structure"],
    includeHistory: true,
  };
  const r = await plotViewportHistory(q, capture);
  expect(r.sessions).toBe(4);
  expect(r.issue).toBeUndefined();
  expect(
    [...labels.values()].filter((t) => t.startsWith("History ")),
  ).toHaveLength(4);
  expect([...shapes.values()]).toContainEqual([
    { time: dates[4], price: 142 },
    { time: dates[4]! + 74 * 300, price: 142 },
  ]);
  chart.getVisibleRange = () => ({ from: dates[1]!, to: dates[2]! + 22500 });
  const p = await plotViewportHistory(q, capture);
  expect(p.sessions).toBe(2);
  expect(
    [...shapes.entries()]
      .filter(([id]) => id !== "user")
      .flatMap(([, points]) => points)
      .every((p) => p.time >= dates[1]! && p.time < dates[3]!),
  ).toBe(true);
  await plotViewportHistory({ ...q, clear: true }, capture);
  expect([...shapes.keys()]).toEqual(["user"]);
});

it("hides and restores one historical strategy layer without touching user or sibling drawings", async () => {
  const { capture, shapes, visibility } = fixture();
  shapes.set("user", [{ time: start, price: 111 }]);
  visibility.set("user", true);
  const { wc } = await capture.verify();
  const marks = [
    {
      shape: "trend_line",
      text: "ORB H",
      group: "orb",
      points: [
        { time: start, price: 105 },
        { time: start + 300, price: 105 },
      ],
    },
    {
      shape: "rectangle",
      text: "FVG",
      group: "fvg",
      points: [
        { time: start, price: 99 },
        { time: start + 300, price: 101 },
      ],
    },
  ];
  await wc.executeJavaScript(
    `(${syncLayer.toString()})("history",${chartAccess.toString()},${JSON.stringify(marks)},"1_99926000","5")`,
  );
  const toggle = (group: string, visible: boolean, hybrid: boolean) =>
    wc.executeJavaScript(
      `(${setDrawingVisibility.toString()})(${chartAccess.toString()},${JSON.stringify(group)},${visible},${hybrid})`,
    );
  expect(await toggle("fvg", false, true)).toBe(1);
  expect([...visibility.values()]).toEqual([true, true, false]);
  expect(await toggle("fvg", true, true)).toBe(1);
  expect([...visibility.values()]).toEqual([true, true, true]);
  expect(await toggle("orb", false, false)).toBe(1);
  expect([...visibility.values()]).toEqual([true, false, true]);
});

it("keeps valid Flash drawings when another drawing fails coordinate verification", async () => {
  const { syncLayer } = await import("../src/main/browser/five-minute-patterns");
  const { chartAccess } = await import("../src/main/browser/daily-levels");
  const { capture, shapes, chart } = fixture(0, { candles, bars, time }, true);
  const { wc } = await capture.verify();
  const native = chart.createShape;
  vi.spyOn(chart, "createShape").mockImplementation((point, options) =>
    native(options?.text === "Misaligned" ? { ...point, price: point.price + 1 } : point, options),
  );
  const marks = [
    { shape: "arrow_down", text: "Misaligned", points: [{ time: start, price: 101 }] },
    { shape: "text", text: "Verified SL", points: [{ time: start, price: 103 }] },
  ];
  const result = await wc.executeJavaScript(
    `(${syncLayer.toString()})("structure", () => (${chartAccess.toString()})(false,true), ${JSON.stringify(marks)}, "1_99926000", "5", undefined, true, true)`,
  );
  expect(result).toEqual({ drawings: 1, arrows: 1 });
  expect([...shapes.values()]).toEqual([marks[1]!.points]);
});

it.each([true, false])(
  "runs an explicit date-range backtest and clears only owned outcome marks (Flash %s)",
  async (flash) => {
    const dates = [0, 1, 4].map((d) => start + d * 86400);
    const tape = dates.flatMap((open) =>
      Array.from({ length: 75 }, (_, i) => ({
        time: open + i * 300,
        open: i === 4 ? 104 : 100,
        high: i === 3 ? 105 : i === 4 ? 120 : 102,
        low: i === 3 ? 100 : i === 4 ? 103 : 98,
        close: i === 3 ? 104 : i === 4 ? 115 : 100,
      })),
    );
    const { capture, chart, shapes, labels } = fixture(
      0,
      {
        bars: tape,
        candles: tape,
        time: start + 40 * 86400,
      },
      flash,
    );
    const { runChartBacktest } = await import(
      "../src/main/browser/toolbar-backtest"
    );
    let visible = { from: dates[2]!, to: dates[2]! + 22500 };
    chart.getVisibleRange = () => visible;
    const navigate = vi.fn(async (v: { from: number; to: number }) => {
      visible = v;
    });
    Object.assign(chart, { setVisibleRange: navigate });
    shapes.set("user", [{ time: start, price: 999 }]);
    if (flash) {
      const { drawFlash } = await import("../src/main/browser/flash");
      const exported = vi.spyOn(chart, "exportData");
      await drawFlash(capture, "tab", false, 8, ["orb"], false);
      expect([...labels.values()]).toContain("15m ORB L entry ref");
      const ids = [...shapes.keys()];
      await drawFlash(capture, "tab", false, 8, ["orb"], false);
      expect([...shapes.keys()]).toEqual(ids);
      expect(exported).toHaveBeenCalledTimes(1);
      const summary = await drawFlash(
        capture,
        "tab",
        false,
        8,
        ["orb"],
        true,
      );
      expect(summary?.status).toContain("15m ORB Long");
      expect(exported).toHaveBeenCalledTimes(2);
      expect([...labels.values()]).not.toContain("15m ORB L entry ref");
      const withFib = (clean: boolean) => drawFlash(
        capture, "tab", false, 8, ["orb"], clean, undefined, undefined, false, undefined, false, true,
      );
      const fibView = await withFib(true);
      expect(fibView?.status).toContain("FibPulse only");
      expect(fibView?.insight).toEqual(summary?.insight);
      expect([...shapes.keys()]).toEqual(["user"]);
      await withFib(false);
      expect([...labels.values()]).toContain("15m ORB L entry ref");
      await drawFlash(capture, "tab", true, 8);
      expect([...shapes.keys()]).toEqual(["user"]);
    }
    const request = {
      type: "chartBacktest" as const,
      flashHistory: flash ? ("chart" as const) : undefined,
      tab: "tab",
      from: "2025-01-02",
      to: "2025-01-03",
      layers: ["orb" as const],
      draw: true,
    };
    const report = await runChartBacktest(request, capture);
    expect(navigate).toHaveBeenCalledWith(
      { from: start, to: dates[1]! + 22500 },
      { rejectByTimeout: 10000 },
    );
    expect(report?.coverage.map((d) => d.status)).toEqual([
      "verified",
      "verified",
    ]);
    expect(report?.stats[0]).toMatchObject({
      setups: 2,
      target: 2,
      netPoints: 30,
    });
    expect(report?.markers).toBe(flash ? 5 : 4);
    const week = [...labels.values()].find((label) => label.startsWith("Verified ORB week "));
    if (flash) expect(week).toContain("2 trades · TGT 2 · SL 0");
    else expect(week).toBeUndefined();
    expect(
      [...labels.values()].filter((t) => t.endsWith("TARGET HIT")),
    ).toHaveLength(2);
    await runChartBacktest({ ...request, clear: true }, capture);
    expect([...shapes.keys()]).toEqual(["user"]);
  },
);

it("real-chart verification smoke path requests recent completed history, verifies target/SL geometry and clears only temporary drawings (mock broker)", async () => {
  const { verifyAngel, readyAngelChart } = await import(
    "../src/main/browser/angel-verification"
  );
  const dates = [0, 1, 4, 5, 6].map((d) => start + d * 86400);
  const tape = dates.flatMap((open, d) =>
    Array.from({ length: 75 }, (_, i) => ({
      time: open + i * 300,
      open: i === 4 ? 104 : 100,
      high: i === 3 ? 105 : i === 4 ? (d === 0 ? 106 : 120) : 102,
      low: i === 3 ? 100 : i === 4 ? (d === 0 ? 97 : 103) : 98,
      close: i === 3 ? 104 : i === 4 ? (d === 0 ? 98 : 115) : 100,
    })),
  );
  const now = dates.at(-1)! + 22502;
  const { capture, chart, shapes, labels } = fixture(0, {
    bars: tape,
    candles: tape,
    time: now,
  });
  let visible = { from: dates.at(-1)!, to: now };
  chart.getVisibleRange = () => visible;
  const navigate = vi.fn(async (v: { from: number; to: number }) => {
    visible = v;
  });
  Object.assign(chart, { setVisibleRange: navigate });
  shapes.set("user", [{ time: start, price: 999 }]);
  expect(await readyAngelChart(capture)).toBe(true);
  const result = await verifyAngel(capture, 8, now);
  expect(navigate).toHaveBeenCalledWith(
    { from: start, to: dates.at(-1)! + 22500 },
    { rejectByTimeout: 10000 },
  );
  expect(result.status).toBe("PASS");
  expect(result.coverage?.filter((d) => d.status === "verified")).toHaveLength(
    5,
  );
  expect(result.checks).toContainEqual(
    expect.objectContaining({ name: "Target hit marking", status: "PASS" }),
  );
  expect(result.checks).toContainEqual(
    expect.objectContaining({ name: "Stop loss hit marking", status: "PASS" }),
  );
  expect(result.checks).toContainEqual(
    expect.objectContaining({
      name: "Temporary drawing cleanup",
      status: "PASS",
    }),
  );
  expect([...labels.values()]).toEqual([]);
  expect([...shapes.keys()]).toEqual(["user"]);
});
it("real verification refuses the local synthetic route and does not inspect the chart", async () => {
  const { verifyAngel, readyAngelChart } = await import(
    "../src/main/browser/angel-verification"
  );
  const executeJavaScript = vi.fn();
  const capture = {
    verify: async () => ({
      source: "angel-one",
      url: "tradevision-chart://local/chart",
      current: { adapter: { fixture: true } },
      wc: { executeJavaScript },
    }),
  } as unknown as Capture;
  expect(await readyAngelChart(capture)).toBe(false);
  expect((await verifyAngel(capture, 8)).status).toBe("FAIL");
  expect(executeJavaScript).not.toHaveBeenCalled();
});

it.each([1, 5])(
  "combines a multi-batch %im backtest once per date and plots only the final batch",
  async (minutes) => {
    const { runChartBacktest } = await import(
      "../src/main/browser/toolbar-backtest"
    );
    const { sessionDate } = await import(
      "../src/shared/research/toolbar-backtest"
    );
    // The two middle sessions are on opposite sides of a batch boundary;
    // preceding sessions can also appear as warm-up in the following export.
    const dates = [0, 29, 32, 60].map((d) => start + d * 86400);
    const tape = dates.flatMap((open, day) =>
      Array.from({ length: 375 / minutes }, (_, i) => {
        const j = Math.floor((i * minutes) / 5);
        const loss = day === 2;
        return {
          time: open + i * minutes * 60,
          open: j === 4 ? 104 : 100,
          high: j === 3 ? 105 : j === 4 ? (loss ? 106 : 120) : 102,
          low: j === 3 ? 100 : j === 4 ? (loss ? 97 : 103) : 98,
          close: j === 3 ? 104 : j === 4 ? (loss ? 98 : 115) : 100,
        };
      }),
    );
    const { capture, chart, shapes, labels } = fixture(0, {
      bars: tape,
      candles: tape,
      time: start + 100 * 86400,
    });
    chart.resolution = () => String(minutes);
    let visible = { from: start, to: start + 22500 };
    chart.getVisibleRange = () => visible;
    const navigate = vi.fn(async (v: typeof visible) => {
      visible = v;
    });
    const exportData = chart.exportData;
    Object.assign(chart, {
      setVisibleRange: navigate,
      exportData: (range: typeof visible) => {
        const raw = exportData();
        return {
          ...raw,
          data: raw.data.filter(([t]) => t! >= range.from && t! <= range.to),
        };
      },
    });
    shapes.set("user", [{ time: start, price: 999 }]);
    const result = await runChartBacktest(
      {
        type: "chartBacktest",
        tab: "tab",
        from: sessionDate(start),
        to: sessionDate(dates[3]!),
        layers: ["orb"],
        draw: true,
      },
      capture,
    );
    expect(navigate).toHaveBeenCalledTimes(3);
    expect(result?.coverage).toHaveLength(61);
    expect(new Set(result?.coverage.map((d) => d.date)).size).toBe(61);
    expect(
      result?.coverage
        .filter((d) => d.status === "verified")
        .map((d) => d.date),
    ).toEqual(dates.map(sessionDate));
    expect(result?.trades).toHaveLength(4);
    expect(result?.stats[0]).toMatchObject({
      setups: 4,
      target: 3,
      stop: 1,
      wins: 3,
      losses: 1,
      winRate: 75,
      netPoints: 39,
    });
    expect(result?.markers).toBe(2);
    expect(result?.markerIssue).toContain("final batch");
    expect(
      [...labels.values()].filter((t) => t.endsWith("TARGET HIT")),
    ).toHaveLength(1);
    expect(
      [...shapes.entries()]
        .filter(([id]) => id !== "user")
        .flatMap(([, pts]) => pts)
        .every((p) => p.time >= dates[3]!),
    ).toBe(true);
    expect(shapes.has("user")).toBe(true);
  },
);

it("marks a failed history batch as excluded, retains verified results from other batches, and rejects an instrument change", async () => {
  const { runChartBacktest } = await import(
    "../src/main/browser/toolbar-backtest"
  );
  const { sessionDate } = await import(
    "../src/shared/research/toolbar-backtest"
  );
  const dates = [start, start + 60 * 86400];
  const tape = dates.flatMap((open) =>
    Array.from({ length: 75 }, (_, i) => ({
      time: open + i * 300,
      open: i === 4 ? 104 : 100,
      high: i === 3 ? 105 : i === 4 ? 120 : 102,
      low: i === 3 ? 100 : i === 4 ? 103 : 98,
      close: i === 3 ? 104 : i === 4 ? 115 : 100,
    })),
  );
  const { capture, chart, shapes } = fixture(0, {
    bars: tape,
    candles: tape,
    time: start + 100 * 86400,
  });
  let visible = { from: start, to: start + 22500 };
  chart.getVisibleRange = () => visible;
  const navigate = vi.fn(async (v: typeof visible) => {
    if (v.from === start + 30 * 86400) throw Error("History unavailable");
    visible = v;
  });
  Object.assign(chart, { setVisibleRange: navigate });
  const request = {
    type: "chartBacktest" as const,
    tab: "tab",
    from: sessionDate(start),
    to: sessionDate(dates[1]!),
    layers: ["orb" as const],
    draw: false,
  };
  const result = await runChartBacktest(request, capture);
  expect(result?.coverage).toHaveLength(61);
  expect(
    result?.coverage.find((d) => d.date === sessionDate(start + 32 * 86400))
      ?.status,
  ).toBe("read-error");
  expect(result?.trades).toHaveLength(2);
  expect(result?.stats[0]).toMatchObject({
    setups: 2,
    target: 2,
    netPoints: 30,
  });
  expect(shapes.size).toBe(0);
  navigate.mockImplementation(async (v) => {
    visible = v;
    if (v.from === start + 30 * 86400) chart.symbol = () => "different-index";
  });
  await expect(runChartBacktest(request, capture)).rejects.toThrow(
    /changed during backtest/i,
  );
  expect(shapes.size).toBe(0);
});

it("runs all 13 batches for a full leap-year report larger than the single-export candle cap", async () => {
  const { runChartBacktest } = await import(
    "../src/main/browser/toolbar-backtest"
  );
  const { dateOpen, presetRange } = await import(
    "../src/shared/research/toolbar-backtest"
  );
  const clock = Date.parse("2024-12-31T16:00:00+05:30") / 1000;
  const period = presetRange("1y", clock);
  const dates = Array.from(
    { length: 366 },
    (_, i) => dateOpen(period.from) + i * 86400,
  ).filter((t) => ![0, 6].includes(new Date(t * 1000).getUTCDay()));
  const tape = dates.flatMap((open) =>
    Array.from({ length: 75 }, (_, i) => ({
      time: open + i * 300,
      open: i === 4 ? 104 : 100,
      high: i === 3 ? 105 : i === 4 ? 120 : 102,
      low: i === 3 ? 100 : i === 4 ? 103 : 98,
      close: i === 3 ? 104 : i === 4 ? 115 : 100,
    })),
  );
  expect(tape.length).toBeGreaterThan(15000);
  const { capture, chart, shapes } = fixture(0, {
    bars: tape,
    candles: tape,
    time: clock,
  });
  let visible = { from: dateOpen(period.to), to: clock };
  chart.getVisibleRange = () => visible;
  const navigate = vi.fn(async (v: typeof visible) => {
    visible = v;
  });
  const schema = chart.exportData().schema;
  Object.assign(chart, {
    setVisibleRange: navigate,
    exportData: (range: typeof visible) => ({
      schema,
      data: tape
        .filter((b) => b.time >= range.from && b.time <= range.to)
        .map((b) => [b.time, b.high, b.low, b.close, b.open]),
    }),
  });
  const result = await runChartBacktest(
    {
      type: "chartBacktest",
      tab: "tab",
      ...period,
      layers: ["orb"],
      draw: false,
    },
    capture,
  );
  expect(navigate).toHaveBeenCalledTimes(13);
  expect(result?.coverage).toHaveLength(366);
  expect(result?.coverage.filter((d) => d.status === "verified")).toHaveLength(
    dates.length,
  );
  expect(
    result?.coverage.every((d) => ["verified", "weekend"].includes(d.status)),
  ).toBe(true);
  expect(result?.stats[0]).toMatchObject({
    setups: dates.length,
    target: dates.length,
    winRate: 100,
    netPoints: dates.length * 15,
  });
  expect(result?.trades).toHaveLength(dates.length);
  expect(shapes.size).toBe(0);
}, 20000);

it("uses the dedicated native gate for every explicit backtest read and mark operation, not for live research", async () => {
  const { runChartBacktest } = await import(
    "../src/main/browser/toolbar-backtest"
  );
  const { readVerifiedChart } = await import(
    "../src/main/browser/angel-series"
  );
  const { capture } = fixture();
  const verify = vi.spyOn(capture, "verify");
  // Clear is an explicit native operation, and a start-to-finish backtest
  // must use the same gate for its identity probes, chart read and drawing.
  const request = {
    type: "chartBacktest" as const,
    tab: "tab",
    from: "2025-01-02",
    to: "2025-01-02",
    layers: ["orb" as const],
    draw: true,
  };
  await runChartBacktest({ ...request, clear: true }, capture);
  await runChartBacktest(request, capture);
  expect(verify.mock.calls.length).toBeGreaterThan(5);
  expect(
    verify.mock.calls.every(
      (call) => call[0] === undefined && call[3] === true,
    ),
  ).toBe(true);
  verify.mockClear();
  await readVerifiedChart(capture, 5, false);
  expect(verify.mock.calls.every((call) => !call[3])).toBe(true);
});

it("fails before accessing native charts if the native gate detects an order ticket", async () => {
  const { runChartBacktest } = await import(
    "../src/main/browser/toolbar-backtest"
  );
  const { capture, chart } = fixture();
  const read = vi.spyOn(chart, "exportData");
  const drawings = vi.spyOn(chart, "getAllShapes");
  vi.spyOn(capture, "verify").mockRejectedValue(
    Error("Order control or panel"),
  );
  await expect(
    runChartBacktest(
      {
        type: "chartBacktest",
        tab: "tab",
        from: "2025-01-02",
        to: "2025-01-02",
        layers: ["orb"],
        draw: true,
      },
      capture,
    ),
  ).rejects.toThrow("Order control or panel");
  expect(read).not.toHaveBeenCalled();
  expect(drawings).not.toHaveBeenCalled();
});

it.each([false, true])(
  "calculates verified report even when native drawing methods are unavailable (plot=%s)",
  async (draw) => {
    const { runChartBacktest } = await import(
      "../src/main/browser/toolbar-backtest"
    );
    const { dateOpen } = await import(
      "../src/shared/research/toolbar-backtest"
    );
    const open = dateOpen("2025-01-02");
    const tape = Array.from({ length: 75 }, (_, i) => ({
      time: open + i * 300,
      open: i === 4 ? 104 : 100,
      high: i === 3 ? 105 : i === 4 ? 120 : 102,
      low: i === 3 ? 100 : i === 4 ? 103 : 98,
      close: i === 3 ? 104 : i === 4 ? 115 : 100,
    }));
    const { capture, chart, shapes } = fixture(0, {
      bars: tape,
      candles: tape,
      time: open + 22502,
    });
    shapes.set("manual", [{ time: open, price: 999 }]);
    Object.assign(chart, {
      createShape: undefined,
      getAllShapes: undefined,
      getShapeById: undefined,
    });
    const trace: import("../src/main/browser/backtest-trace").BacktestTraceEntry[] =
      [];
    const result = await runChartBacktest(
      {
        type: "chartBacktest",
        tab: "tab",
        from: "2025-01-02",
        to: "2025-01-02",
        layers: ["orb"],
        draw,
      },
      capture,
      (event) => trace.push(event),
    );
    expect(result?.coverage).toEqual([
      { date: "2025-01-02", status: "verified" },
    ]);
    expect(result?.stats[0]).toMatchObject({
      setups: 1,
      target: 1,
      netPoints: 15,
    });
    expect(result?.markers).toBe(0);
    expect(shapes.has("manual")).toBe(true);
    expect(
      trace.find((e) => e.stage === "history-read" && e.status === "passed")
        ?.counts,
    ).toEqual({
      chartCandles: 75,
      brokerCandles: 75,
      referenceAvailable: true,
    });
    expect(
      trace.find((e) => e.stage === "reconciliation" && e.status === "passed")
        ?.counts,
    ).toEqual({
      verifiedSessions: 1,
      incompleteSessions: 0,
      mismatchSessions: 0,
      noDataSessions: 0,
      trades: 1,
    });
    if (draw) {
      expect(result?.markerIssue).toContain("markings could not be verified");
      expect(
        trace.some(
          (e) => e.stage === "clear-markings" && e.status === "failed",
        ),
      ).toBe(true);
    } else {
      expect(
        trace.some(
          (e) => e.stage === "clear-markings" || e.stage === "plot-markings",
        ),
      ).toBe(false);
      expect(result?.markerIssue).toBeUndefined();
    }
  },
);
